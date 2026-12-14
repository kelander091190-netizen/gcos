-- GCOS MVP-05 · 0025 refund_lifecycle — PostgreSQL persistence
--
-- Authority: GCOS-MVP05-REFUND-LIFECYCLE-R2-PG16-PERSISTENCE-AND-RUNTIME-001
--            FOUNDER APPROVED — ISOLATED PG16 RUNTIME IMPLEMENTATION.
--            Target database (only): gcos_refund_r2_pg16_rt_001
--
-- Scope guardrails:
--   * 0001–0024 Up/Down files are NOT modified.
--   * postgres_migration_ledger_control_v2.sql and its baseline extension are
--     NOT modified. 0025 uses a separate isolated extension registry (step 27).
--   * PAY-SM / PAY-EI frozen semantics are NOT modified. No refund transition
--     is added to the payment state machine.
--   * R1 TypeScript refund state machine semantics are preserved exactly:
--     9 states, APPROVED gate, occupying set, single full-refund revoke.
--   * No existing role/table/policy/object of 0001–0024 is altered.
--   * Real Provider, real funds, settlement, payout and production are OUT.
--
-- Security model (mirrors the audited 0024 pattern):
--   * gcos_refund_owner is NOLOGIN / NOSUPERUSER / NOBYPASSRLS / NOINHERIT and
--     owns all new refund objects. Tenant context is explicitly established by
--     the caller via SET LOCAL app.tenant_id and asserted by DEFINER functions
--     against public.gcos_tenant_id().
--   * Platform rows are visible only when session_user is a member of
--     gcos_refund_platform_reader AND app.refund_platform = '1'. The reader is
--     granted only to the dedicated gcos_refund_platform_app role; gcos_app /
--     gcos_test_app are rejected as members by a precondition assertion.
--   * All DEFINER functions use fixed search_path = pg_catalog, public, pg_temp,
--     qualify objects as public.*, REVOKE PUBLIC and grant EXECUTE only to the
--     controlled service roles.
--   * Every new table is ENABLE + FORCE ROW LEVEL SECURITY.
--   * All DML by application roles goes through controlled DEFINER functions.
--   * Up is idempotent (IF NOT EXISTS / CREATE OR REPLACE / DROP POLICY IF EXISTS).

BEGIN;

-- ---------------------------------------------------------------------------
-- 0. Preconditions and dedicated owners.
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'gcos_app') THEN
    RAISE EXCEPTION 'REFUND_PRECONDITION_FAILED: gcos_app missing' USING ERRCODE = '55000';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'gcos_test_app') THEN
    RAISE EXCEPTION 'REFUND_PRECONDITION_FAILED: gcos_test_app missing' USING ERRCODE = '55000';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname = 'gcos_tenant_id'
  ) THEN
    RAISE EXCEPTION 'REFUND_PRECONDITION_FAILED: public.gcos_tenant_id() missing' USING ERRCODE = '55000';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_tables WHERE schemaname='public' AND tablename='customer_order') THEN
    RAISE EXCEPTION 'REFUND_PRECONDITION_FAILED: customer_order missing' USING ERRCODE = '55000';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_tables WHERE schemaname='public' AND tablename='order_item') THEN
    RAISE EXCEPTION 'REFUND_PRECONDITION_FAILED: order_item missing' USING ERRCODE = '55000';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_tables WHERE schemaname='public' AND tablename='delivery_entitlement') THEN
    RAISE EXCEPTION 'REFUND_PRECONDITION_FAILED: delivery_entitlement missing' USING ERRCODE = '55000';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_tables WHERE schemaname='public' AND tablename='guest_order_trust_anchor') THEN
    RAISE EXCEPTION 'REFUND_PRECONDITION_FAILED: guest_order_trust_anchor missing' USING ERRCODE = '55000';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_tables WHERE schemaname='public' AND tablename='order_fulfillment_bridge') THEN
    RAISE EXCEPTION 'REFUND_PRECONDITION_FAILED: order_fulfillment_bridge missing' USING ERRCODE = '55000';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_tables WHERE schemaname='public' AND tablename='quote') THEN
    RAISE EXCEPTION 'REFUND_PRECONDITION_FAILED: quote missing' USING ERRCODE = '55000';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_tables WHERE schemaname='public' AND tablename='journal') THEN
    RAISE EXCEPTION 'REFUND_PRECONDITION_FAILED: journal missing (0024 dependency)' USING ERRCODE = '55000';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_tables WHERE schemaname='public' AND tablename='financial_reversal_state') THEN
    RAISE EXCEPTION 'REFUND_PRECONDITION_FAILED: financial_reversal_state missing (0024 dependency)' USING ERRCODE = '55000';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'gcos_refund_owner') THEN
    CREATE ROLE gcos_refund_owner NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE
      NOREPLICATION NOBYPASSRLS NOINHERIT;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'gcos_refund_platform_reader') THEN
    CREATE ROLE gcos_refund_platform_reader NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE
      NOREPLICATION NOBYPASSRLS NOINHERIT;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'gcos_refund_platform_app') THEN
    CREATE ROLE gcos_refund_platform_app NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE
      NOREPLICATION NOBYPASSRLS NOINHERIT;
  END IF;

  IF EXISTS (
    SELECT 1
      FROM pg_catalog.pg_auth_members m
      JOIN pg_catalog.pg_roles r ON r.oid = m.roleid
      JOIN pg_catalog.pg_roles s ON s.oid = m.member
     WHERE r.rolname = 'gcos_refund_platform_reader'
       AND s.rolname IN ('gcos_app', 'gcos_test_app')
  ) THEN
    RAISE EXCEPTION 'REFUND_PRECONDITION_FAILED: platform reader granted to app role'
      USING ERRCODE = '55000';
  END IF;
END
$$;

GRANT USAGE ON SCHEMA public TO gcos_refund_platform_app;
GRANT gcos_refund_platform_reader TO gcos_refund_platform_app;

-- ---------------------------------------------------------------------------
-- 1. Trusted context helpers.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.gcos_refund_platform_visible()
RETURNS BOOLEAN
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $fn$
DECLARE
  v_session TEXT := session_user;
BEGIN
  IF current_setting('app.refund_platform', true) IS DISTINCT FROM '1' THEN
    RETURN FALSE;
  END IF;
  RETURN EXISTS (
    SELECT 1
      FROM pg_catalog.pg_auth_members m
      JOIN pg_catalog.pg_roles r ON r.oid = m.roleid
      JOIN pg_catalog.pg_roles s ON s.oid = m.member
     WHERE r.rolname = 'gcos_refund_platform_reader'
       AND s.rolname = v_session
  );
END
$fn$;

CREATE OR REPLACE FUNCTION public.gcos_refund_assert_tenant(p_tenant_id TEXT)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $fn$
BEGIN
  IF p_tenant_id IS NULL OR length(p_tenant_id) <> 26 THEN
    RAISE EXCEPTION 'REFUND_TENANT_CONTEXT_INVALID' USING ERRCODE = '42501';
  END IF;
  IF public.gcos_tenant_id() IS DISTINCT FROM p_tenant_id::CHARACTER(26) THEN
    RAISE EXCEPTION 'REFUND_TENANT_MISMATCH' USING ERRCODE = '42501';
  END IF;
END
$fn$;

CREATE OR REPLACE FUNCTION public.gcos_refund_assert_ulid(p_id TEXT, p_label TEXT)
RETURNS void
LANGUAGE plpgsql IMMUTABLE
SET search_path = pg_catalog, public, pg_temp
AS $fn$
BEGIN
  IF p_id IS NULL OR length(p_id) <> 26 OR p_id !~ '^[0-9A-HJKMNP-TV-Z]{26}$' THEN
    RAISE EXCEPTION 'REFUND_ULID_INVALID: %', p_label USING ERRCODE = '22023';
  END IF;
END
$fn$;

-- ---------------------------------------------------------------------------
-- 2. Business tables.
-- ---------------------------------------------------------------------------

-- 2.1 refund_allowed_transition — state-machine whitelist seed (R1 parity).
CREATE TABLE IF NOT EXISTS public.refund_allowed_transition (
  from_status     TEXT,
  to_status       TEXT NOT NULL CHECK (to_status IN (
    'REQUESTED','UNDER_REVIEW','APPROVED','REJECTED','PROCESSING',
    'SUCCEEDED','FAILED','UNKNOWN','CANCELLED')),
  manual_only     BOOLEAN NOT NULL DEFAULT FALSE,
  occupies_credit BOOLEAN NOT NULL DEFAULT FALSE,
  CHECK (from_status IS NULL OR from_status IN (
    'REQUESTED','UNDER_REVIEW','APPROVED','REJECTED','PROCESSING',
    'SUCCEEDED','FAILED','UNKNOWN','CANCELLED')),
  UNIQUE (from_status, to_status)
);

-- Seed equals R1 REFUND_TRANSITIONS exactly. NULL from_status = initial REQUESTED.
-- Use IS NOT DISTINCT FROM so the NULL-sentinel initial row is also idempotent
-- under replay (plain UNIQUE/ON CONFLICT treats NULL <> NULL and would duplicate).
INSERT INTO public.refund_allowed_transition (from_status, to_status, manual_only, occupies_credit)
SELECT x.from_status, x.to_status, x.manual_only, x.occupies_credit
  FROM (VALUES
    (NULL::TEXT, 'REQUESTED'::TEXT,   FALSE, FALSE),
    ('REQUESTED',   'UNDER_REVIEW',   FALSE, FALSE),
    ('REQUESTED',   'REJECTED',       FALSE, FALSE),
    ('REQUESTED',   'CANCELLED',      FALSE, FALSE),
    ('UNDER_REVIEW','APPROVED',       FALSE, TRUE),
    ('UNDER_REVIEW','REJECTED',       FALSE, FALSE),
    ('APPROVED',    'PROCESSING',     FALSE, TRUE),
    ('APPROVED',    'CANCELLED',      FALSE, FALSE),
    ('PROCESSING',  'SUCCEEDED',      FALSE, TRUE),
    ('PROCESSING',  'FAILED',         FALSE, FALSE),
    ('PROCESSING',  'UNKNOWN',        FALSE, TRUE),
    ('UNKNOWN',     'PROCESSING',     TRUE,  TRUE),
    ('UNKNOWN',     'SUCCEEDED',      TRUE,  TRUE),
    ('UNKNOWN',     'FAILED',         TRUE,  FALSE)
  ) AS x(from_status, to_status, manual_only, occupies_credit)
 WHERE NOT EXISTS (
   SELECT 1 FROM public.refund_allowed_transition t
    WHERE t.to_status = x.to_status
      AND t.from_status IS NOT DISTINCT FROM x.from_status
 );

-- 2.2 refund_request — authoritative R1 RefundRecord persistence.
CREATE TABLE IF NOT EXISTS public.refund_request (
  refund_id                 CHAR(26) PRIMARY KEY,
  tenant_id                 CHAR(26) NOT NULL REFERENCES public.tenant(id),
  order_id                  CHAR(26) NOT NULL,
  order_item_id             CHAR(26) NOT NULL,
  order_no                  TEXT NOT NULL,
  product_id                CHAR(26) NOT NULL,
  buyer_ref                 TEXT NOT NULL,
  amount_minor              BIGINT NOT NULL,
  principal_minor           BIGINT NOT NULL,
  currency                  CHAR(3) NOT NULL,
  reason                    TEXT NOT NULL,
  status                    TEXT NOT NULL CHECK (status IN (
    'REQUESTED','UNDER_REVIEW','APPROVED','REJECTED','PROCESSING',
    'SUCCEEDED','FAILED','UNKNOWN','CANCELLED')),
  generation                INT NOT NULL DEFAULT 1 CHECK (generation >= 1),
  reserved_minor            BIGINT NOT NULL DEFAULT 0,
  provider_status           TEXT NOT NULL DEFAULT 'NONE' CHECK (provider_status IN (
    'NONE','PENDING','SUCCEEDED','FAILED','UNKNOWN','DUPLICATE','CONFLICT')),
  provider_refund_reference TEXT,
  provider_fund_source      TEXT NOT NULL DEFAULT 'UNKNOWN' CHECK (provider_fund_source IN (
    'MERCHANT_PROCEEDS','GCOS_CASH_CLEARING','GCOS_SETTLEMENT_RECEIVABLE','UNKNOWN')),
  ledger_status             TEXT NOT NULL DEFAULT 'NOT_ATTEMPTED' CHECK (ledger_status IN (
    'NOT_ATTEMPTED','OBSERVED_ONLY','POSTED','DUPLICATE_NOOP','NEEDS_REVIEW',
    'REVERSAL_LIMIT_EXCEEDED','POSTING_REJECTED')),
  ledger_journal_id         CHAR(26),
  evidence_digest           CHAR(64),
  idempotency_key           TEXT NOT NULL,
  is_mock_refund            BOOLEAN NOT NULL DEFAULT TRUE,
  is_full_refund            BOOLEAN NOT NULL DEFAULT FALSE,
  cumulative_refund_minor   BIGINT NOT NULL DEFAULT 0,
  refund_increment_minor    BIGINT NOT NULL,
  entitlement_revoked       BOOLEAN NOT NULL DEFAULT FALSE,
  quote_snapshot_jsonb      JSONB NOT NULL,
  original_journal_id       CHAR(26) NOT NULL,
  ar_outstanding_minor      BIGINT NOT NULL DEFAULT 0,
  entitlement_id            CHAR(26),
  created_at                TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at                TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT refund_request_id_tenant_uq UNIQUE (refund_id, tenant_id),
  CONSTRAINT refund_request_request_idem_uq UNIQUE (tenant_id, order_item_id, idempotency_key),
  CONSTRAINT refund_request_provider_ref_uq UNIQUE (tenant_id, provider_refund_reference),
  CONSTRAINT refund_request_order_fk FOREIGN KEY (order_id, tenant_id)
    REFERENCES public.customer_order(id, tenant_id),
  CONSTRAINT refund_request_item_fk FOREIGN KEY (order_item_id, tenant_id)
    REFERENCES public.order_item(id, tenant_id),
  CONSTRAINT refund_request_amount_chk CHECK (
    amount_minor > 0 AND amount_minor <= 9007199254740991),
  CONSTRAINT refund_request_principal_chk CHECK (
    principal_minor >= amount_minor AND principal_minor <= 9007199254740991),
  CONSTRAINT refund_request_reserved_chk CHECK (
    reserved_minor >= 0 AND reserved_minor <= amount_minor),
  CONSTRAINT refund_request_digest_chk CHECK (
    evidence_digest IS NULL OR evidence_digest ~ '^[a-f0-9]{64}$'),
  CONSTRAINT refund_request_mock_chk CHECK (is_mock_refund = TRUE),
  CONSTRAINT refund_request_currency_chk CHECK (currency ~ '^[A-Z]{3}$'),
  CONSTRAINT refund_request_nonneg_chk CHECK (
    cumulative_refund_minor >= 0 AND refund_increment_minor >= 0 AND ar_outstanding_minor >= 0)
);

CREATE INDEX IF NOT EXISTS refund_request_tenant_order_idx
  ON public.refund_request (tenant_id, order_id);
CREATE INDEX IF NOT EXISTS refund_request_tenant_item_status_idx
  ON public.refund_request (tenant_id, order_item_id, status);
CREATE INDEX IF NOT EXISTS refund_request_tenant_status_idx
  ON public.refund_request (tenant_id, status);
CREATE INDEX IF NOT EXISTS refund_request_tenant_created_idx
  ON public.refund_request (tenant_id, created_at DESC);
CREATE INDEX IF NOT EXISTS refund_request_buyer_created_idx
  ON public.refund_request (buyer_ref, created_at DESC);

-- 2.3 refund_status_transition — append-only business state transitions.
CREATE TABLE IF NOT EXISTS public.refund_status_transition (
  transition_id    CHAR(26) PRIMARY KEY,
  refund_id        CHAR(26) NOT NULL,
  tenant_id        CHAR(26) NOT NULL,
  from_status      TEXT,
  to_status        TEXT NOT NULL CHECK (to_status IN (
    'REQUESTED','UNDER_REVIEW','APPROVED','REJECTED','PROCESSING',
    'SUCCEEDED','FAILED','UNKNOWN','CANCELLED')),
  actor_type       TEXT NOT NULL CHECK (actor_type IN ('BUYER','PLATFORM')),
  actor_id         TEXT NOT NULL,
  reason_code      TEXT NOT NULL,
  evidence_sha256  CHAR(64),
  idempotency_key  TEXT NOT NULL,
  from_generation  INT NOT NULL,
  to_generation    INT NOT NULL CHECK (to_generation >= 1),
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT refund_transition_refund_fk FOREIGN KEY (refund_id, tenant_id)
    REFERENCES public.refund_request(refund_id, tenant_id),
  CONSTRAINT refund_transition_uq UNIQUE (refund_id, idempotency_key, to_status, to_generation)
);

-- 2.4 refund_evidence_identity — durable first-digest idempotency identity.
CREATE TABLE IF NOT EXISTS public.refund_evidence_identity (
  tenant_id                 CHAR(26) NOT NULL REFERENCES public.tenant(id),
  idempotency_key           TEXT NOT NULL,
  refund_id                 CHAR(26) NOT NULL,
  provider_refund_reference TEXT NOT NULL,
  first_evidence_sha256     CHAR(64) NOT NULL CHECK (first_evidence_sha256 ~ '^[a-f0-9]{64}$'),
  created_at                TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, idempotency_key),
  CONSTRAINT refund_evidence_ref_uq UNIQUE (refund_id, provider_refund_reference)
);

-- 2.5 entitlement_revoke_task — durable, retry-safe revoke work item.
CREATE TABLE IF NOT EXISTS public.entitlement_revoke_task (
  task_id         CHAR(26) PRIMARY KEY,
  refund_id       CHAR(26) NOT NULL,
  tenant_id       CHAR(26) NOT NULL,
  order_id        CHAR(26) NOT NULL,
  entitlement_id  CHAR(26),
  state           TEXT NOT NULL DEFAULT 'PENDING' CHECK (state IN (
    'PENDING','IN_PROGRESS','DONE','DEAD_LETTER')),
  generation      INT NOT NULL DEFAULT 1 CHECK (generation >= 1),
  attempts        INT NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  lease_owner     TEXT,
  lease_until     TIMESTAMPTZ,
  evidence_sha256 CHAR(64),
  last_error_code TEXT,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT revoke_task_refund_uq UNIQUE (refund_id),
  CONSTRAINT revoke_task_refund_fk FOREIGN KEY (refund_id, tenant_id)
    REFERENCES public.refund_request(refund_id, tenant_id)
);
CREATE INDEX IF NOT EXISTS revoke_task_state_lease_idx
  ON public.entitlement_revoke_task (state, lease_until);
CREATE INDEX IF NOT EXISTS revoke_task_tenant_refund_idx
  ON public.entitlement_revoke_task (tenant_id, refund_id);

-- 2.6 refund_audit_log — append-only audit.
CREATE TABLE IF NOT EXISTS public.refund_audit_log (
  audit_id        CHAR(26) PRIMARY KEY,
  refund_id       CHAR(26) NOT NULL,
  tenant_id       CHAR(26) NOT NULL,
  action          TEXT NOT NULL CHECK (action IN (
    'REQUEST','REVIEW','APPROVE','REJECT','SUBMIT','CONFIRM','FAIL','UNKNOWN',
    'CANCEL','RESOLVE','REVOKE','RESTORE','EVIDENCE_CONFLICT')),
  from_status     TEXT,
  to_status       TEXT,
  actor_type      TEXT NOT NULL CHECK (actor_type IN ('BUYER','PLATFORM')),
  actor_id        TEXT NOT NULL,
  reason_code     TEXT NOT NULL,
  evidence_sha256 CHAR(64),
  idempotency_key TEXT NOT NULL,
  request_id      TEXT,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT refund_audit_refund_fk FOREIGN KEY (refund_id, tenant_id)
    REFERENCES public.refund_request(refund_id, tenant_id)
);
CREATE INDEX IF NOT EXISTS refund_audit_refund_idx
  ON public.refund_audit_log (refund_id, created_at);

-- ---------------------------------------------------------------------------
-- 3. RLS: ENABLE + FORCE on all six tables, fail-closed tenant/platform policy.
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'refund_request','refund_status_transition','refund_evidence_identity',
    'entitlement_revoke_task','refund_audit_log','refund_allowed_transition'
  ]
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE public.%I FORCE  ROW LEVEL SECURITY', t);
  END LOOP;
END
$$;

-- Business tables carry tenant_id and use the standard fail-closed predicate.
DO $$
DECLARE
  t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'refund_request','refund_status_transition','refund_evidence_identity',
    'entitlement_revoke_task','refund_audit_log'
  ]
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_tenant_isolation', t);
    EXECUTE format($p$
      CREATE POLICY %I ON public.%I
        USING (tenant_id = public.gcos_tenant_id()
               OR public.gcos_refund_platform_visible())
        WITH CHECK (tenant_id = public.gcos_tenant_id()
               OR public.gcos_refund_platform_visible())
    $p$, t || '_tenant_isolation', t);
  END LOOP;
END
$$;

-- Metadata table: readable iff tenant context exists or platform visible; not
-- directly writable by application roles (only the owner/definer seeds it).
DROP POLICY IF EXISTS refund_allowed_transition_read ON public.refund_allowed_transition;
CREATE POLICY refund_allowed_transition_read ON public.refund_allowed_transition
  USING (public.gcos_tenant_id() IS NOT NULL OR public.gcos_refund_platform_visible())
  WITH CHECK (public.gcos_refund_platform_visible());

-- ---------------------------------------------------------------------------
-- 4. Append-only guards.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.gcos_refund_immutable_guard()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp
AS $fn$
BEGIN
  RAISE EXCEPTION 'REFUND_ROW_IMMUTABLE'
    USING ERRCODE = 'check_violation',
          DETAIL = format('table=%s op=%s', TG_TABLE_NAME, TG_OP);
END
$fn$;

DROP TRIGGER IF EXISTS trg_refund_transition_immutable ON public.refund_status_transition;
CREATE TRIGGER trg_refund_transition_immutable
  BEFORE UPDATE OR DELETE ON public.refund_status_transition
  FOR EACH ROW EXECUTE FUNCTION public.gcos_refund_immutable_guard();
DROP TRIGGER IF EXISTS trg_refund_audit_immutable ON public.refund_audit_log;
CREATE TRIGGER trg_refund_audit_immutable
  BEFORE UPDATE OR DELETE ON public.refund_audit_log
  FOR EACH ROW EXECUTE FUNCTION public.gcos_refund_immutable_guard();
DROP TRIGGER IF EXISTS trg_refund_evidence_identity_immutable ON public.refund_evidence_identity;
CREATE TRIGGER trg_refund_evidence_identity_immutable
  BEFORE UPDATE OR DELETE ON public.refund_evidence_identity
  FOR EACH ROW EXECUTE FUNCTION public.gcos_refund_immutable_guard();

-- ---------------------------------------------------------------------------
-- 5. Internal helpers.
-- ---------------------------------------------------------------------------

-- occupancy: single authoritative occupied-amount formula. reserved_minor is
-- never added again. CANCELLED/REJECTED/FAILED/SUCCEEDED do not occupy.
CREATE OR REPLACE FUNCTION public.gcos_refund_occupancy(p_tenant_id TEXT, p_order_item_id TEXT)
RETURNS BIGINT
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $fn$
  SELECT COALESCE(SUM(amount_minor), 0)::BIGINT
    FROM public.refund_request
   WHERE tenant_id = p_tenant_id::CHARACTER(26)
     AND order_item_id = p_order_item_id
     AND status IN ('APPROVED','PROCESSING','UNKNOWN','SUCCEEDED')
$fn$;

-- load trusted order context from persisted 0001–0024 objects.
CREATE OR REPLACE FUNCTION public.gcos_refund_load_order_context(
  p_tenant_id TEXT, p_order_id TEXT
)
RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $fn$
DECLARE
  v_ctx JSONB;
  v_item JSONB;
  v_ent  JSONB;
  v_journal_id CHAR(26);
  v_buyer_ref TEXT;
  v_quote_id CHAR(26);
  v_quote JSONB;
  v_ent_id CHAR(26);
  v_ent_status TEXT;
  v_signal TEXT := 'NONE';
BEGIN
  PERFORM public.gcos_refund_assert_tenant(p_tenant_id);
  PERFORM public.gcos_refund_assert_ulid(p_order_id, 'orderId');

  SELECT jsonb_build_object(
    'orderId', o.id, 'tenantId', o.tenant_id, 'orderNo', o.order_no,
    'productId', o.product_id, 'orderStatus', o.status,
    'orderAmountMinor', o.amount_minor, 'currency', o.pricing_currency
  ) INTO v_ctx
  FROM public.customer_order o
  WHERE o.id = p_order_id::CHARACTER(26) AND o.tenant_id = p_tenant_id::CHARACTER(26);

  IF v_ctx IS NULL THEN
    RAISE EXCEPTION 'REFUND_ORDER_CONTEXT_NOT_FOUND' USING ERRCODE = '22023';
  END IF;
  IF v_ctx->>'orderStatus' <> 'paid' THEN
    RAISE EXCEPTION 'REFUND_ORDER_NOT_PAID' USING ERRCODE = '22023';
  END IF;

  SELECT jsonb_agg(jsonb_build_object(
    'orderItemId', i.id, 'productId', i.product_id,
    'amountMinor', i.amount_minor, 'currency', i.pricing_currency
  )) INTO v_item
  FROM public.order_item i
  WHERE i.order_id = p_order_id::CHARACTER(26) AND i.tenant_id = p_tenant_id::CHARACTER(26);

  SELECT jsonb_agg(jsonb_build_object(
    'entitlementId', e.id, 'status', e.status
  )) INTO v_ent
  FROM public.delivery_entitlement e
  WHERE e.order_id = p_order_id::CHARACTER(26) AND e.tenant_id = p_tenant_id::CHARACTER(26);

  SELECT e.id, e.status INTO v_ent_id, v_ent_status
  FROM public.delivery_entitlement e
  WHERE e.order_id = p_order_id::CHARACTER(26) AND e.tenant_id = p_tenant_id::CHARACTER(26)
  ORDER BY e.created_at LIMIT 1;

  SELECT a.buyer_ref, a.quote_id INTO v_buyer_ref, v_quote_id
  FROM public.guest_order_trust_anchor a
  WHERE a.order_id = p_order_id::CHARACTER(26) AND a.tenant_id = p_tenant_id::CHARACTER(26)
    AND a.anchor_state = 'ACTIVE'
  ORDER BY a.created_at DESC LIMIT 1;

  IF v_quote_id IS NULL THEN
    SELECT b.quote_id INTO v_quote_id
      FROM public.order_fulfillment_bridge b
     WHERE b.order_id = p_order_id::CHARACTER(26) AND b.tenant_id = p_tenant_id::CHARACTER(26)
     ORDER BY b.created_at DESC LIMIT 1;
  END IF;
  IF v_signal IS NULL THEN v_signal := 'NONE'; END IF;
  SELECT CASE WHEN b.status = 'CANDIDATE' THEN 'CANDIDATE' ELSE 'NONE' END INTO v_signal
  FROM public.order_fulfillment_bridge b
  WHERE b.order_id = p_order_id::CHARACTER(26) AND b.tenant_id = p_tenant_id::CHARACTER(26)
  ORDER BY b.created_at DESC LIMIT 1;

  IF v_quote_id IS NOT NULL THEN
    SELECT jsonb_build_object(
      'quoteId', q.id, 'quoteHash', q.request_hash,
      'productAmountMinor', q.product_amount_minor::TEXT,
      'buyerPlatformFeeMinor', q.buyer_platform_fee_minor::TEXT,
      'merchantCommissionMinor', q.merchant_commission_minor::TEXT,
      'buyerPayableTotalMinor', q.buyer_payable_total_minor::TEXT,
      'merchantNetAmountMinor', q.merchant_net_amount_minor::TEXT,
      'pricingCurrency', q.pricing_currency,
      'transactionCurrency', q.transaction_currency,
      'feePolicyVersion', 1
    ) INTO v_quote
    FROM public.quote q
    WHERE q.id = v_quote_id AND q.tenant_id = p_tenant_id::CHARACTER(26);
  END IF;

  SELECT j.journal_id INTO v_journal_id
  FROM public.journal j
  WHERE j.tenant_id = p_tenant_id::CHARACTER(26)
    AND j.owner_scope = 'TENANT'
    AND j.reversal_of_journal_id IS NULL
  ORDER BY j.posted_at DESC, j.journal_id DESC
  LIMIT 1;

  RETURN v_ctx || jsonb_build_object(
    'buyerRef', v_buyer_ref,
    'items', COALESCE(v_item, '[]'::jsonb),
    'entitlements', COALESCE(v_ent, '[]'::jsonb),
    'entitlementId', v_ent_id,
    'entitlementStatus', v_ent_status,
    'quoteSnapshot', v_quote,
    'arOutstandingMinor', 0,
    'fulfillmentSignal', COALESCE(v_signal, 'NONE'),
    'originalJournalId', v_journal_id
  );
END
$fn$;

-- ---------------------------------------------------------------------------
-- 6. Controlled DEFINER mutators / readers.
-- ---------------------------------------------------------------------------

-- 6.1 insert request (idempotent) + initial audit + transition, in one call.
CREATE OR REPLACE FUNCTION public.gcos_refund_insert_request(p_payload JSONB)
RETURNS TEXT
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $fn$
DECLARE
  v_tenant      TEXT := p_payload->>'tenantId';
  v_refund_id   TEXT := p_payload->>'refundId';
  v_item_id     TEXT := p_payload->>'orderItemId';
  v_idem        TEXT := p_payload->>'idempotencyKey';
  v_amount      BIGINT := (p_payload->>'amountMinor')::BIGINT;
  v_principal   BIGINT := (p_payload->>'principalMinor')::BIGINT;
  v_occupied    BIGINT;
  v_item_amount BIGINT;
  v_existing    TEXT;
  v_ctx         JSONB;
BEGIN
  PERFORM public.gcos_refund_assert_tenant(v_tenant);
  PERFORM public.gcos_refund_assert_ulid(v_refund_id, 'refundId');
  PERFORM public.gcos_refund_assert_ulid(p_payload->>'orderId', 'orderId');
  PERFORM public.gcos_refund_assert_ulid(v_item_id, 'orderItemId');
  PERFORM public.gcos_refund_assert_ulid(p_payload->>'productId', 'productId');
  -- buyer_ref is a server-derived guest reference: guest_<ULID> (6+26=32 chars)
  -- or a bare 26-char ULID. Never accept an empty/unbounded value.
  IF p_payload->>'buyerRef' IS NULL
     OR (length(p_payload->>'buyerRef') <> 26
         AND NOT (length(p_payload->>'buyerRef') = 32
                  AND left(p_payload->>'buyerRef', 6) = 'guest_'))
     OR length(p_payload->>'buyerRef') > 64 THEN
    RAISE EXCEPTION 'REFUND_BUYER_REF_INVALID' USING ERRCODE = '22023';
  END IF;
  PERFORM public.gcos_refund_assert_ulid(p_payload->>'originalJournalId', 'originalJournalId');

  -- Idempotent replay: return the first refund id bound to this request key.
  SELECT refund_id INTO v_existing
    FROM public.refund_request
   WHERE tenant_id = v_tenant::CHARACTER(26)
     AND order_item_id = v_item_id
     AND idempotency_key = v_idem;
  IF FOUND THEN
    -- Same key with different financial content is a conflict, not a silent
    -- duplicate (DR-REF / I-02). Amount, currency and reason must match.
    IF (SELECT amount_minor FROM public.refund_request
         WHERE refund_id = v_existing AND tenant_id = v_tenant::CHARACTER(26))
       IS DISTINCT FROM v_amount
       OR (SELECT currency FROM public.refund_request
            WHERE refund_id = v_existing AND tenant_id = v_tenant::CHARACTER(26))
          IS DISTINCT FROM (p_payload->>'currency')::CHARACTER(3)
       OR (SELECT reason FROM public.refund_request
            WHERE refund_id = v_existing AND tenant_id = v_tenant::CHARACTER(26))
          IS DISTINCT FROM (p_payload->>'reason') THEN
      RAISE EXCEPTION 'REFUND_STATE_CONFLICT: same idempotency key, different request'
        USING ERRCODE = '22023';
    END IF;
    RETURN v_existing;
  END IF;

  IF v_amount IS NULL OR v_amount <= 0 OR v_amount > 9007199254740991 THEN
    RAISE EXCEPTION 'REFUND_AMOUNT_INVALID' USING ERRCODE = '22023';
  END IF;
  IF v_principal IS NULL OR v_principal < v_amount OR v_principal > 9007199254740991 THEN
    RAISE EXCEPTION 'REFUND_PRINCIPAL_INVALID' USING ERRCODE = '22023';
  END IF;

  v_ctx := public.gcos_refund_load_order_context(v_tenant, p_payload->>'orderId');
  SELECT amount_minor INTO v_item_amount
    FROM public.order_item
   WHERE id = v_item_id::CHARACTER(26) AND tenant_id = v_tenant::CHARACTER(26);
  IF v_item_amount IS NULL THEN
    RAISE EXCEPTION 'REFUND_ORDER_ITEM_NOT_FOUND' USING ERRCODE = '22023';
  END IF;
  IF (p_payload->>'currency') IS NULL OR (p_payload->>'currency') <> v_ctx->>'currency' THEN
    RAISE EXCEPTION 'REFUND_CURRENCY_MISMATCH' USING ERRCODE = '22023';
  END IF;

  v_occupied := public.gcos_refund_occupancy(v_tenant, v_item_id);
  IF v_occupied + v_amount > v_item_amount THEN
    RAISE EXCEPTION 'REFUND_LIMIT_EXCEEDED_ITEM' USING ERRCODE = '23514';
  END IF;
  IF v_occupied + v_amount > v_principal THEN
    RAISE EXCEPTION 'REFUND_LIMIT_EXCEEDED_PRINCIPAL' USING ERRCODE = '23514';
  END IF;

  INSERT INTO public.refund_request (
    refund_id, tenant_id, order_id, order_item_id, order_no, product_id, buyer_ref,
    amount_minor, principal_minor, currency, reason, status, generation, reserved_minor,
    provider_status, provider_fund_source, ledger_status, idempotency_key,
    is_mock_refund, is_full_refund, cumulative_refund_minor, refund_increment_minor,
    quote_snapshot_jsonb, original_journal_id, ar_outstanding_minor, entitlement_id
  ) VALUES (
    v_refund_id::CHARACTER(26), v_tenant::CHARACTER(26),
    (p_payload->>'orderId')::CHARACTER(26), v_item_id::CHARACTER(26),
    v_ctx->>'orderNo', (p_payload->>'productId')::CHARACTER(26),
    (p_payload->>'buyerRef')::CHARACTER(26),
    v_amount, v_principal, (p_payload->>'currency')::CHARACTER(3),
    p_payload->>'reason', 'REQUESTED', 1, 0,
    'NONE', 'UNKNOWN', 'NOT_ATTEMPTED', v_idem,
    TRUE, COALESCE((p_payload->>'isFullRefund')::BOOLEAN, FALSE),
    0, 0,
    COALESCE(p_payload->'quoteSnapshot', '{}'::jsonb),
    (p_payload->>'originalJournalId')::CHARACTER(26),
    COALESCE((p_payload->>'arOutstandingMinor')::BIGINT, 0),
    NULLIF(p_payload->>'entitlementId', '')::CHARACTER(26)
  );

  INSERT INTO public.refund_status_transition (
    transition_id, refund_id, tenant_id, from_status, to_status, actor_type,
    actor_id, reason_code, idempotency_key, from_generation, to_generation
  ) VALUES (
    p_payload->>'transitionId', v_refund_id::CHARACTER(26), v_tenant::CHARACTER(26),
    NULL, 'REQUESTED', 'BUYER', p_payload->>'actorId',
    p_payload->>'reasonCode', v_idem, 0, 1
  );

  INSERT INTO public.refund_audit_log (
    audit_id, refund_id, tenant_id, action, from_status, to_status, actor_type,
    actor_id, reason_code, idempotency_key, request_id
  ) VALUES (
    p_payload->>'auditId', v_refund_id::CHARACTER(26), v_tenant::CHARACTER(26),
    'REQUEST', NULL, 'REQUESTED', 'BUYER', p_payload->>'actorId',
    p_payload->>'reasonCode', v_idem, p_payload->>'requestId'
  );

  RETURN v_refund_id;
END
$fn$;

-- 6.2 transition: whitelist + generation CAS + occupancy guard + reserved + audit.
CREATE OR REPLACE FUNCTION public.gcos_refund_transition(p_payload JSONB)
RETURNS INT
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $fn$
DECLARE
  v_tenant    TEXT := p_payload->>'tenantId';
  v_refund_id TEXT := p_payload->>'refundId';
  v_from      TEXT;
  v_to        TEXT := p_payload->>'toStatus';
  v_gen       INT := (p_payload->>'generation')::INT;
  v_new_gen   INT;
  v_amount    BIGINT;
  v_item      TEXT;
  v_occ       BIGINT;
  v_item_amt  BIGINT;
  v_principal BIGINT;
  v_manual    BOOLEAN;
  v_occupies  BOOLEAN;
  v_actor     TEXT := p_payload->>'actorType';
  v_platform  BOOLEAN;
BEGIN
  PERFORM public.gcos_refund_assert_tenant(v_tenant);
  v_platform := public.gcos_refund_platform_visible();

  SELECT status, generation, amount_minor, order_item_id, principal_minor
    INTO v_from, v_gen, v_amount, v_item, v_principal
    FROM public.refund_request
   WHERE refund_id = v_refund_id::CHARACTER(26)
     AND tenant_id = v_tenant::CHARACTER(26)
   FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'REFUND_NOT_FOUND' USING ERRCODE = '22023';
  END IF;
  IF v_gen <> (p_payload->>'generation')::INT THEN
    RAISE EXCEPTION 'REFUND_GENERATION_CONFLICT' USING ERRCODE = '40001';
  END IF;

  SELECT manual_only, occupies_credit INTO v_manual, v_occupies
    FROM public.refund_allowed_transition
   WHERE from_status = v_from AND to_status = v_to;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'REFUND_ILLEGAL_TRANSITION: % -> %', v_from, v_to USING ERRCODE = '23514';
  END IF;
  IF v_manual AND NOT v_platform THEN
    RAISE EXCEPTION 'REFUND_PLATFORM_ONLY_TRANSITION' USING ERRCODE = '42501';
  END IF;

  IF v_occupies THEN
    SELECT amount_minor INTO v_item_amt
      FROM public.order_item
     WHERE id = v_item::CHARACTER(26) AND tenant_id = v_tenant::CHARACTER(26);
    -- Exclude this refund's own current occupancy: a state advance from
    -- APPROVED->PROCESSING->SUCCEEDED must not double-count the same amount.
    -- Only *other* occupying refunds constrain the candidate.
    SELECT COALESCE(SUM(amount_minor), 0) INTO v_occ
      FROM public.refund_request
     WHERE tenant_id = v_tenant::CHARACTER(26)
       AND order_item_id = v_item
       AND refund_id <> v_refund_id::CHARACTER(26)
       AND status IN ('APPROVED','PROCESSING','UNKNOWN','SUCCEEDED');
    IF v_occ + v_amount > v_item_amt OR v_occ + v_amount > v_principal THEN
      RAISE EXCEPTION 'REFUND_LIMIT_EXCEEDED_ON_TRANSITION' USING ERRCODE = '23514';
    END IF;
  END IF;

  v_new_gen := v_gen + 1;
  UPDATE public.refund_request
     SET status = v_to,
         generation = v_new_gen,
         reserved_minor = CASE
           WHEN v_to IN ('APPROVED','PROCESSING','UNKNOWN') THEN amount_minor
           ELSE 0 END,
         updated_at = now()
   WHERE refund_id = v_refund_id::CHARACTER(26) AND tenant_id = v_tenant::CHARACTER(26);

  INSERT INTO public.refund_status_transition (
    transition_id, refund_id, tenant_id, from_status, to_status, actor_type,
    actor_id, reason_code, evidence_sha256, idempotency_key, from_generation, to_generation
  ) VALUES (
    p_payload->>'transitionId', v_refund_id::CHARACTER(26), v_tenant::CHARACTER(26),
    v_from, v_to, v_actor, p_payload->>'actorId', p_payload->>'reasonCode',
    NULLIF(p_payload->>'evidenceSha256', '')::CHARACTER(64),
    p_payload->>'idempotencyKey', v_gen, v_new_gen
  );

  INSERT INTO public.refund_audit_log (
    audit_id, refund_id, tenant_id, action, from_status, to_status, actor_type,
    actor_id, reason_code, evidence_sha256, idempotency_key, request_id
  ) VALUES (
    p_payload->>'auditId', v_refund_id::CHARACTER(26), v_tenant::CHARACTER(26),
    p_payload->>'action', v_from, v_to, v_actor, p_payload->>'actorId',
    p_payload->>'reasonCode', NULLIF(p_payload->>'evidenceSha256', '')::CHARACTER(64),
    p_payload->>'idempotencyKey', p_payload->>'requestId'
  );

  RETURN v_new_gen;
END
$fn$;

-- 6.3 metadata-only update (provider/ledger facts); does not advance generation.
CREATE OR REPLACE FUNCTION public.gcos_refund_update_metadata(p_payload JSONB)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $fn$
DECLARE
  v_tenant TEXT := p_payload->>'tenantId';
  v_id     TEXT := p_payload->>'refundId';
  v_gen    INT := (p_payload->>'generation')::INT;
BEGIN
  PERFORM public.gcos_refund_assert_tenant(v_tenant);
  UPDATE public.refund_request
     SET provider_status = COALESCE(p_payload->>'providerStatus', provider_status),
         provider_refund_reference = COALESCE(
           NULLIF(p_payload->>'providerRefundReference', ''), provider_refund_reference),
         provider_fund_source = COALESCE(p_payload->>'providerFundSource', provider_fund_source),
         ledger_status = COALESCE(p_payload->>'ledgerStatus', ledger_status),
         ledger_journal_id = COALESCE(
           NULLIF(p_payload->>'ledgerJournalId', '')::CHARACTER(26), ledger_journal_id),
         evidence_digest = COALESCE(
           NULLIF(p_payload->>'evidenceDigest', '')::CHARACTER(64), evidence_digest),
         cumulative_refund_minor = COALESCE(
           (p_payload->>'cumulativeRefundMinor')::BIGINT, cumulative_refund_minor),
         refund_increment_minor = COALESCE(
           (p_payload->>'refundIncrementMinor')::BIGINT, refund_increment_minor),
         entitlement_revoked = COALESCE(
           (p_payload->>'entitlementRevoked')::BOOLEAN, entitlement_revoked),
         updated_at = now()
   WHERE refund_id = v_id::CHARACTER(26)
     AND tenant_id = v_tenant::CHARACTER(26)
     AND generation = v_gen;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'REFUND_METADATA_GENERATION_CONFLICT' USING ERRCODE = '40001';
  END IF;
END
$fn$;

-- 6.4 evidence identity: first digest immutable, conflict isolated. Key does
-- NOT contain the digest. Returns JSON {outcome, refundId, firstDigest}.
CREATE OR REPLACE FUNCTION public.gcos_refund_record_evidence(p_payload JSONB)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $fn$
DECLARE
  v_tenant TEXT := p_payload->>'tenantId';
  v_key    TEXT := p_payload->>'idempotencyKey';
  v_refund TEXT := p_payload->>'refundId';
  v_ref    TEXT := p_payload->>'providerRefundReference';
  v_digest TEXT := p_payload->>'evidenceSha256';
  v_first  TEXT;
  v_bound_refund TEXT;
BEGIN
  PERFORM public.gcos_refund_assert_tenant(v_tenant);
  IF v_key IS NULL OR v_ref IS NULL OR v_digest IS NULL
     OR v_digest !~ '^[a-f0-9]{64}$' THEN
    RAISE EXCEPTION 'REFUND_EVIDENCE_INPUT_INVALID' USING ERRCODE = '22023';
  END IF;

  SELECT first_evidence_sha256, refund_id INTO v_first, v_bound_refund
    FROM public.refund_evidence_identity
   WHERE tenant_id = v_tenant::CHARACTER(26) AND idempotency_key = v_key;

  IF FOUND THEN
    IF v_first = v_digest THEN
      RETURN jsonb_build_object(
        'outcome', 'DUPLICATE_NOOP', 'refundId', v_bound_refund, 'firstDigest', v_first);
    END IF;
    -- Same key, different digest: never mutate the first digest; emit conflict.
    INSERT INTO public.refund_audit_log (
      audit_id, refund_id, tenant_id, action, actor_type, actor_id,
      reason_code, evidence_sha256, idempotency_key
    ) VALUES (
      p_payload->>'auditId', v_bound_refund, v_tenant::CHARACTER(26),
      'EVIDENCE_CONFLICT', 'PLATFORM', p_payload->>'actorId',
      'EVENT_ID_CONFLICT', v_digest::CHARACTER(64), v_key
    );
    RETURN jsonb_build_object(
      'outcome', 'EVENT_ID_CONFLICT', 'refundId', v_bound_refund, 'firstDigest', v_first);
  END IF;

  INSERT INTO public.refund_evidence_identity (
    tenant_id, idempotency_key, refund_id, provider_refund_reference, first_evidence_sha256
  ) VALUES (
    v_tenant::CHARACTER(26), v_key, v_refund::CHARACTER(26), v_ref, v_digest::CHARACTER(64)
  );
  RETURN jsonb_build_object(
    'outcome', 'FIRST_RECORDED', 'refundId', v_refund, 'firstDigest', v_digest);
END
$fn$;

-- 6.5 append audit only (controlled).
CREATE OR REPLACE FUNCTION public.gcos_refund_append_audit(p_payload JSONB)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $fn$
BEGIN
  PERFORM public.gcos_refund_assert_tenant(p_payload->>'tenantId');
  INSERT INTO public.refund_audit_log (
    audit_id, refund_id, tenant_id, action, from_status, to_status, actor_type,
    actor_id, reason_code, evidence_sha256, idempotency_key, request_id
  ) VALUES (
    p_payload->>'auditId', p_payload->>'refundId', (p_payload->>'tenantId')::CHARACTER(26),
    p_payload->>'action', p_payload->>'fromStatus', p_payload->>'toStatus',
    p_payload->>'actorType', p_payload->>'actorId', p_payload->>'reasonCode',
    NULLIF(p_payload->>'evidenceSha256', '')::CHARACTER(64),
    p_payload->>'idempotencyKey', p_payload->>'requestId'
  ) ON CONFLICT (audit_id) DO NOTHING;
END
$fn$;

-- 6.6 readers (tenant-scoped and platform-scoped).
CREATE OR REPLACE FUNCTION public.gcos_refund_get(p_tenant_id TEXT, p_refund_id TEXT)
RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $fn$
DECLARE
  v JSONB;
BEGIN
  PERFORM public.gcos_refund_assert_tenant(p_tenant_id);
  SELECT to_jsonb(r) INTO v
    FROM public.refund_request r
   WHERE r.refund_id = p_refund_id::CHARACTER(26)
     AND r.tenant_id = p_tenant_id::CHARACTER(26);
  RETURN v;
END
$fn$;

CREATE OR REPLACE FUNCTION public.gcos_refund_get_audits(
  p_tenant_id TEXT, p_refund_id TEXT
)
RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $fn$
DECLARE
  v JSONB;
BEGIN
  PERFORM public.gcos_refund_assert_tenant(p_tenant_id);
  SELECT COALESCE(jsonb_agg(to_jsonb(a) ORDER BY a.created_at, a.audit_id), '[]'::jsonb) INTO v
    FROM public.refund_audit_log a
   WHERE a.tenant_id = p_tenant_id::CHARACTER(26)
     AND a.refund_id = p_refund_id::CHARACTER(26);
  RETURN v;
END
$fn$;

CREATE OR REPLACE FUNCTION public.gcos_refund_list_by_tenant(p_tenant_id TEXT)
RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $fn$
DECLARE
  v JSONB;
BEGIN
  PERFORM public.gcos_refund_assert_tenant(p_tenant_id);
  SELECT COALESCE(jsonb_agg(to_jsonb(r) ORDER BY r.created_at DESC), '[]'::jsonb) INTO v
    FROM public.refund_request r WHERE r.tenant_id = p_tenant_id::CHARACTER(26);
  RETURN v;
END
$fn$;

CREATE OR REPLACE FUNCTION public.gcos_refund_list_by_buyer(p_tenant_id TEXT, p_buyer_ref TEXT)
RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $fn$
DECLARE
  v JSONB;
BEGIN
  PERFORM public.gcos_refund_assert_tenant(p_tenant_id);
  SELECT COALESCE(jsonb_agg(to_jsonb(r) ORDER BY r.created_at DESC), '[]'::jsonb) INTO v
    FROM public.refund_request r
   WHERE r.tenant_id = p_tenant_id::CHARACTER(26) AND r.buyer_ref = p_buyer_ref;
  RETURN v;
END
$fn$;

-- 6.6a Buyer-path tenant resolution (controlled DEFINER). R1 buyer ports have
-- no caller-supplied tenantId. These helpers expose only an identity linkage;
-- RefundService still binds buyerRef before any state write. No caller may
-- specify an arbitrary tenant for a refund or order.
CREATE OR REPLACE FUNCTION public.gcos_refund_resolve_order_tenant(p_order_id TEXT)
RETURNS TEXT
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $fn$
DECLARE
  v_tenant TEXT;
BEGIN
  PERFORM public.gcos_refund_assert_ulid(p_order_id, 'orderId');
  SELECT tenant_id::TEXT INTO v_tenant
    FROM public.customer_order WHERE id = p_order_id::CHARACTER(26);
  IF v_tenant IS NULL THEN
    RAISE EXCEPTION 'REFUND_ORDER_CONTEXT_NOT_FOUND' USING ERRCODE = '22023';
  END IF;
  RETURN v_tenant;
END
$fn$;

CREATE OR REPLACE FUNCTION public.gcos_refund_resolve_refund_tenant(p_refund_id TEXT)
RETURNS TEXT
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $fn$
DECLARE
  v_tenant TEXT;
BEGIN
  PERFORM public.gcos_refund_assert_ulid(p_refund_id, 'refundId');
  SELECT tenant_id::TEXT INTO v_tenant
    FROM public.refund_request WHERE refund_id = p_refund_id::CHARACTER(26);
  IF v_tenant IS NULL THEN
    RAISE EXCEPTION 'REFUND_NOT_FOUND' USING ERRCODE = '22023';
  END IF;
  RETURN v_tenant;
END
$fn$;

CREATE OR REPLACE FUNCTION public.gcos_refund_list_refunds_by_buyer(p_buyer_ref TEXT)
RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $fn$
DECLARE
  v JSONB;
BEGIN
  IF p_buyer_ref IS NULL OR length(p_buyer_ref) = 0 OR length(p_buyer_ref) > 64 THEN
    RAISE EXCEPTION 'REFUND_BUYER_REF_INVALID' USING ERRCODE = '22023';
  END IF;
  SELECT COALESCE(jsonb_agg(to_jsonb(r) ORDER BY r.created_at DESC), '[]'::jsonb) INTO v
    FROM public.refund_request r WHERE r.buyer_ref = p_buyer_ref;
  RETURN v;
END
$fn$;

CREATE OR REPLACE FUNCTION public.gcos_refund_platform_get(p_refund_id TEXT)
RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $fn$
DECLARE
  v JSONB;
BEGIN
  IF NOT public.gcos_refund_platform_visible() THEN
    RAISE EXCEPTION 'REFUND_PLATFORM_CONTEXT_REQUIRED' USING ERRCODE = '42501';
  END IF;
  SELECT to_jsonb(r) INTO v
    FROM public.refund_request r WHERE r.refund_id = p_refund_id::CHARACTER(26);
  RETURN v;
END
$fn$;

CREATE OR REPLACE FUNCTION public.gcos_refund_platform_list(p_tenant_id TEXT)
RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $fn$
DECLARE
  v JSONB;
BEGIN
  IF NOT public.gcos_refund_platform_visible() THEN
    RAISE EXCEPTION 'REFUND_PLATFORM_CONTEXT_REQUIRED' USING ERRCODE = '42501';
  END IF;
  SELECT COALESCE(jsonb_agg(to_jsonb(r) ORDER BY r.created_at DESC), '[]'::jsonb) INTO v
    FROM public.refund_request r
   WHERE p_tenant_id IS NULL OR r.tenant_id = p_tenant_id::CHARACTER(26);
  RETURN v;
END
$fn$;

-- 6.6b evidence/request idempotency read helpers (port mapping).
CREATE OR REPLACE FUNCTION public.gcos_refund_get_by_request_idem(p_key TEXT)
RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $fn$
DECLARE
  v JSONB;
BEGIN
  SELECT to_jsonb(r) INTO v
    FROM public.refund_request r
   WHERE r.tenant_id = public.gcos_tenant_id()
     AND r.idempotency_key = p_key
   LIMIT 1;
  RETURN v;
END
$fn$;

-- Returns evidence identity binding (refundId + firstDigest) for the key.
CREATE OR REPLACE FUNCTION public.gcos_refund_find_evidence(p_key TEXT)
RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $fn$
DECLARE
  v JSONB;
BEGIN
  SELECT jsonb_build_object('refundId', e.refund_id,
                            'firstDigest', e.first_evidence_sha256,
                            'providerRefundReference', e.provider_refund_reference)
    INTO v
    FROM public.refund_evidence_identity e
   WHERE e.tenant_id = public.gcos_tenant_id()
     AND e.idempotency_key = p_key
   LIMIT 1;
  RETURN v;
END
$fn$;

CREATE OR REPLACE FUNCTION public.gcos_refund_get_first_evidence(
  p_refund_id TEXT, p_provider_ref TEXT
)
RETURNS TEXT
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $fn$
DECLARE
  v TEXT;
BEGIN
  SELECT first_evidence_sha256 INTO v
    FROM public.refund_evidence_identity
   WHERE tenant_id = public.gcos_tenant_id()
     AND refund_id = p_refund_id::CHARACTER(26)
     AND provider_refund_reference = p_provider_ref
   LIMIT 1;
  RETURN v;
END
$fn$;

-- 6.7 revoke task: idempotent create on full success, claim and finish.
CREATE OR REPLACE FUNCTION public.gcos_refund_ensure_revoke_task(p_payload JSONB)
RETURNS TEXT
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $fn$
DECLARE
  v_tenant TEXT := p_payload->>'tenantId';
  v_refund TEXT := p_payload->>'refundId';
  v_task   TEXT := p_payload->>'taskId';
  v_exist  TEXT;
BEGIN
  PERFORM public.gcos_refund_assert_tenant(v_tenant);
  SELECT task_id INTO v_exist FROM public.entitlement_revoke_task
   WHERE refund_id = v_refund::CHARACTER(26) AND tenant_id = v_tenant::CHARACTER(26);
  IF FOUND THEN RETURN v_exist; END IF;

  INSERT INTO public.entitlement_revoke_task (
    task_id, refund_id, tenant_id, order_id, entitlement_id, state,
    generation, attempts, evidence_sha256
  ) VALUES (
    v_task::CHARACTER(26), v_refund::CHARACTER(26), v_tenant::CHARACTER(26),
    (p_payload->>'orderId')::CHARACTER(26),
    NULLIF(p_payload->>'entitlementId', '')::CHARACTER(26),
    'PENDING', 1, 0,
    NULLIF(p_payload->>'evidenceSha256', '')::CHARACTER(64)
  );
  RETURN v_task;
END
$fn$;

-- Scoped worker read for a specific refund. The generic claim function is
-- intentionally oldest-first for queue workers and must not be used to inspect
-- one refund's task.
CREATE OR REPLACE FUNCTION public.gcos_refund_get_revoke_task(
  p_tenant_id TEXT, p_refund_id TEXT
)
RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $fn$
DECLARE
  v JSONB;
BEGIN
  PERFORM public.gcos_refund_assert_tenant(p_tenant_id);
  SELECT jsonb_build_object(
    'taskId', t.task_id, 'refundId', t.refund_id, 'state', t.state,
    'generation', t.generation, 'attempts', t.attempts,
    'entitlementId', t.entitlement_id, 'evidenceSha256', t.evidence_sha256
  ) INTO v
    FROM public.entitlement_revoke_task t
   WHERE t.tenant_id = p_tenant_id::CHARACTER(26)
     AND t.refund_id = p_refund_id::CHARACTER(26);
  RETURN v;
END
$fn$;

CREATE OR REPLACE FUNCTION public.gcos_refund_claim_revoke_task(
  p_tenant_id TEXT, p_lease_owner TEXT
)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $fn$
DECLARE
  v_task RECORD;
BEGIN
  PERFORM public.gcos_refund_assert_tenant(p_tenant_id);
  SELECT * INTO v_task
    FROM public.entitlement_revoke_task
   WHERE tenant_id = p_tenant_id::CHARACTER(26)
     AND (state = 'PENDING'
          OR (state = 'IN_PROGRESS' AND lease_until < now()))
   ORDER BY created_at
   FOR UPDATE SKIP LOCKED
   LIMIT 1;
  IF NOT FOUND THEN RETURN NULL; END IF;

  UPDATE public.entitlement_revoke_task
     SET state = 'IN_PROGRESS', lease_owner = p_lease_owner,
         lease_until = now() + INTERVAL '60 seconds',
         attempts = attempts + 1, generation = generation + 1, updated_at = now()
   WHERE task_id = v_task.task_id;
  RETURN jsonb_build_object('taskId', v_task.task_id, 'refundId', v_task.refund_id,
    'orderId', v_task.order_id, 'entitlementId', v_task.entitlement_id,
    'attempts', v_task.attempts + 1);
END
$fn$;

CREATE OR REPLACE FUNCTION public.gcos_refund_finish_revoke_task(p_payload JSONB)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $fn$
DECLARE
  v_tenant TEXT := p_payload->>'tenantId';
  v_task   TEXT := p_payload->>'taskId';
  v_gen    INT := (p_payload->>'generation')::INT;
  v_state  TEXT := p_payload->>'state';
  v_ent    CHARACTER(26);
  v_ok     BOOLEAN;
BEGIN
  PERFORM public.gcos_refund_assert_tenant(v_tenant);
  IF v_state NOT IN ('DONE','DEAD_LETTER') THEN
    RAISE EXCEPTION 'REFUND_REVOKE_FINAL_STATE_INVALID' USING ERRCODE = '22023';
  END IF;
  UPDATE public.entitlement_revoke_task
     SET state = v_state, lease_owner = NULL, lease_until = NULL,
         last_error_code = p_payload->>'lastErrorCode',
         generation = generation + 1, updated_at = now()
   WHERE task_id = v_task::CHARACTER(26)
     AND tenant_id = v_tenant::CHARACTER(26)
     AND generation = v_gen
     AND state = 'IN_PROGRESS';
  GET DIAGNOSTICS v_ok = ROW_COUNT;
  IF NOT v_ok THEN
    RAISE EXCEPTION 'REFUND_REVOKE_TASK_GENERATION_CONFLICT' USING ERRCODE = '40001';
  END IF;
  -- A DONE task is the authoritative signal to revoke digital entitlement.
  -- Same transaction as the task state transition; retry-safe (status active
  -- predicate). DEAD_LETTER never revokes.
  IF v_state = 'DONE' THEN
    SELECT entitlement_id INTO v_ent
      FROM public.entitlement_revoke_task
     WHERE task_id = v_task::CHARACTER(26) AND tenant_id = v_tenant::CHARACTER(26);
    IF v_ent IS NOT NULL THEN
      UPDATE public.delivery_entitlement
         SET status = 'revoked'
       WHERE id = v_ent AND tenant_id = v_tenant::CHARACTER(26) AND status = 'active';
    END IF;
  END IF;
END
$fn$;

-- ---------------------------------------------------------------------------
-- 7. Ownership and least privilege. No existing 0001–0024 object is altered.
-- ---------------------------------------------------------------------------
-- DEFINER functions must read trusted order/ledger context owned by earlier
-- migrations. Grant SELECT only to the dedicated owner (never to app roles,
-- preserving R-04). This changes no table structure and no existing owner.
GRANT SELECT ON public.tenant, public.customer_order, public.order_item,
  public.delivery_entitlement, public.journal, public.financial_reversal_state,
  public.file_object, public.product, public.store, public.financial_event,
  public.guest_order_trust_anchor, public.order_fulfillment_bridge, public.quote
  TO gcos_refund_owner;
-- Revocation is a controlled narrow UPDATE by the dedicated refund owner.
GRANT UPDATE (status) ON public.delivery_entitlement TO gcos_refund_owner;
-- RLS policies on the trusted source tables call 0024/0001 helper functions.
GRANT EXECUTE ON FUNCTION public.gcos_tenant_id(),
  public.gcos_financial_platform_visible()
  TO gcos_refund_owner;

DO $$
DECLARE
  t RECORD;
BEGIN
  FOR t IN
    SELECT tablename FROM pg_tables
     WHERE schemaname = 'public'
       AND tablename IN (
         'refund_request','refund_status_transition','refund_evidence_identity',
         'entitlement_revoke_task','refund_audit_log','refund_allowed_transition')
  LOOP
    EXECUTE format('ALTER TABLE public.%I OWNER TO gcos_refund_owner', t.tablename);
    EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC, gcos_app, gcos_test_app', t.tablename);
    EXECUTE format('GRANT SELECT ON TABLE public.%I TO gcos_refund_platform_app', t.tablename);
  END LOOP;
END
$$;

DO $$
DECLARE
  f RECORD;
BEGIN
  FOR f IN
    SELECT p.oid::regprocedure AS sig
      FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname = 'public'
       AND p.proname IN (
         'gcos_refund_platform_visible','gcos_refund_assert_tenant',
         'gcos_refund_assert_ulid','gcos_refund_immutable_guard',
         'gcos_refund_occupancy','gcos_refund_load_order_context',
         'gcos_refund_insert_request','gcos_refund_transition',
         'gcos_refund_update_metadata','gcos_refund_record_evidence',
         'gcos_refund_append_audit','gcos_refund_get','gcos_refund_get_audits',
         'gcos_refund_get_by_request_idem','gcos_refund_find_evidence',
         'gcos_refund_get_first_evidence',
         'gcos_refund_resolve_order_tenant','gcos_refund_resolve_refund_tenant',
         'gcos_refund_list_refunds_by_buyer',
         'gcos_refund_list_by_tenant','gcos_refund_list_by_buyer',
         'gcos_refund_platform_get','gcos_refund_platform_list',
         'gcos_refund_ensure_revoke_task','gcos_refund_get_revoke_task',
         'gcos_refund_claim_revoke_task','gcos_refund_finish_revoke_task')
  LOOP
    EXECUTE format('ALTER FUNCTION %s OWNER TO gcos_refund_owner', f.sig);
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, gcos_app, gcos_test_app, gcos_refund_platform_app', f.sig);
  END LOOP;
END
$$;

-- RLS policy helpers need bounded EXECUTE under the caller.
GRANT EXECUTE ON FUNCTION public.gcos_refund_platform_visible()
  TO gcos_app, gcos_test_app, gcos_refund_platform_app;
GRANT EXECUTE ON FUNCTION public.gcos_refund_occupancy(TEXT, TEXT),
  public.gcos_refund_load_order_context(TEXT, TEXT),
  public.gcos_refund_insert_request(JSONB),
  public.gcos_refund_transition(JSONB),
  public.gcos_refund_update_metadata(JSONB),
  public.gcos_refund_record_evidence(JSONB),
  public.gcos_refund_append_audit(JSONB),
  public.gcos_refund_get(TEXT, TEXT),
  public.gcos_refund_get_audits(TEXT, TEXT),
  public.gcos_refund_get_by_request_idem(TEXT),
  public.gcos_refund_find_evidence(TEXT),
  public.gcos_refund_get_first_evidence(TEXT, TEXT),
  public.gcos_refund_resolve_order_tenant(TEXT),
  public.gcos_refund_resolve_refund_tenant(TEXT),
  public.gcos_refund_list_refunds_by_buyer(TEXT),
  public.gcos_refund_list_by_tenant(TEXT),
  public.gcos_refund_list_by_buyer(TEXT, TEXT),
  public.gcos_refund_ensure_revoke_task(JSONB),
  public.gcos_refund_get_revoke_task(TEXT, TEXT),
  public.gcos_refund_claim_revoke_task(TEXT, TEXT),
  public.gcos_refund_finish_revoke_task(JSONB)
  TO gcos_app, gcos_test_app;
-- Platform-only readers.
GRANT EXECUTE ON FUNCTION public.gcos_refund_platform_get(TEXT),
  public.gcos_refund_platform_list(TEXT)
  TO gcos_refund_platform_app;

COMMENT ON TABLE public.refund_request IS
  'Authoritative R1 RefundRecord persistence. Occupancy = APPROVED/PROCESSING/UNKNOWN/SUCCEEDED only.';
COMMENT ON TABLE public.refund_evidence_identity IS
  'First-digest idempotency identity; key excludes digest; first digest immutable.';
COMMENT ON FUNCTION public.gcos_refund_platform_visible() IS
  'Fail-closed platform context: session_user membership plus app.refund_platform=1.';

COMMIT;
