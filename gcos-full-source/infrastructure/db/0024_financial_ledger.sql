-- GCOS MVP-05 · 0024 financial_ledger — PostgreSQL persistence
--
-- SQL FILE CREATION / SOURCE REVIEW ONLY.
-- NOT EXECUTED. NO DATABASE CONNECTION. NO MIGRATION RUN. NO ROLE CHANGE.
--
-- Authority: GCOS-MVP05-FINANCIAL-LEDGER-SOURCE-IMPLEMENTATION-001
--            FOUNDER APPROVED — SOURCE IMPLEMENTATION ONLY.
--
-- Frozen boundaries preserved:
--   * 0001–0023 Up/Down files are NOT modified.
--   * postgres_migration_ledger_control_v2.sql and its baseline extension are
--     NOT modified. 0024 registration requires separate execution authorization.
--   * PAY-SM reducer, payment.ts, webhook.ts, amount.ts and frozen order logic
--     are NOT modified.
--   * Existing roles, existing table privileges, existing RLS policies and the
--     historical DOWN test database are NOT changed by this source file.
--
-- Security model:
--   * gcos_financial_owner is NOLOGIN / NOSUPERUSER / NOBYPASSRLS and owns all
--     new financial objects. NOLOGIN, FORCE RLS and SECURITY DEFINER are not
--     treated as proof by themselves: tenant context is explicitly established
--     by withTenant() via SET LOCAL app.tenant_id and asserted by DEFINER
--     functions against public.gcos_tenant_id().
--   * Platform rows are visible only when session_user is a member of
--     gcos_financial_platform_reader AND app.financial_platform = '1'. The
--     reader is granted only to the dedicated gcos_financial_platform_app
--     role; gcos_app/gcos_test_app are explicitly rejected as members.
--   * All DEFINER functions use fixed search_path = pg_catalog, public, pg_temp,
--     qualify objects as public.*, REVOKE PUBLIC, and grant EXECUTE only to
--     controlled service roles.
--   * v1 policy is zero-fee + observation-only. Provider/merchant principal
--     facts never enter journal_line. Revenue recognition requires a separate
--     Finance-approved mapping policy.

BEGIN;

-- ---------------------------------------------------------------------------
-- 0. Preconditions and dedicated owners. Role declarations are source-only;
--    this file is not executed in the authorized source-implementation task.
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'gcos_app') THEN
    RAISE EXCEPTION 'FINANCIAL_LEDGER_PRECONDITION_FAILED: gcos_app missing' USING ERRCODE = '55000';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'gcos_test_app') THEN
    RAISE EXCEPTION 'FINANCIAL_LEDGER_PRECONDITION_FAILED: gcos_test_app missing' USING ERRCODE = '55000';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname = 'gcos_tenant_id'
  ) THEN
    RAISE EXCEPTION 'FINANCIAL_LEDGER_PRECONDITION_FAILED: public.gcos_tenant_id() missing' USING ERRCODE = '55000';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'gcos_financial_owner') THEN
    CREATE ROLE gcos_financial_owner NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE
      NOREPLICATION NOBYPASSRLS NOINHERIT;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'gcos_financial_platform_reader') THEN
    CREATE ROLE gcos_financial_platform_reader NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE
      NOREPLICATION NOBYPASSRLS NOINHERIT;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'gcos_financial_platform_app') THEN
    CREATE ROLE gcos_financial_platform_app NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE
      NOREPLICATION NOBYPASSRLS NOINHERIT;
  END IF;

  -- Ordinary tenant/application roles must never be able to satisfy the
  -- platform reader membership check merely by setting a GUC.
  IF EXISTS (
    SELECT 1
      FROM pg_catalog.pg_auth_members m
      JOIN pg_catalog.pg_roles r ON r.oid = m.roleid
      JOIN pg_catalog.pg_roles s ON s.oid = m.member
     WHERE r.rolname = 'gcos_financial_platform_reader'
       AND s.rolname IN ('gcos_app', 'gcos_test_app')
  ) THEN
    RAISE EXCEPTION 'FINANCIAL_LEDGER_PRECONDITION_FAILED: platform reader granted to app role'
      USING ERRCODE = '55000';
  END IF;
END
$$;

GRANT USAGE ON SCHEMA public TO gcos_financial_platform_app;
GRANT gcos_financial_platform_reader TO gcos_financial_platform_app;

-- ---------------------------------------------------------------------------
-- 1. Trusted context helpers.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.gcos_financial_platform_visible()
RETURNS BOOLEAN
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $fn$
DECLARE
  v_session TEXT := session_user;
BEGIN
  IF current_setting('app.financial_platform', true) IS DISTINCT FROM '1' THEN
    RETURN FALSE;
  END IF;
  RETURN EXISTS (
    SELECT 1
      FROM pg_catalog.pg_auth_members m
      JOIN pg_catalog.pg_roles r ON r.oid = m.roleid
      JOIN pg_catalog.pg_roles s ON s.oid = m.member
     WHERE r.rolname = 'gcos_financial_platform_reader'
       AND s.rolname = v_session
  );
END
$fn$;

CREATE OR REPLACE FUNCTION public.gcos_financial_assert_tenant(p_tenant_id TEXT)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $fn$
BEGIN
  IF p_tenant_id IS NULL OR length(p_tenant_id) <> 26 THEN
    RAISE EXCEPTION 'FINANCIAL_TENANT_CONTEXT_INVALID' USING ERRCODE = '42501';
  END IF;
  IF public.gcos_tenant_id() IS DISTINCT FROM p_tenant_id::CHARACTER(26) THEN
    RAISE EXCEPTION 'FINANCIAL_TENANT_MISMATCH' USING ERRCODE = '42501';
  END IF;
END
$fn$;

CREATE OR REPLACE FUNCTION public.gcos_financial_assert_owner_scope(
  p_owner_scope TEXT, p_tenant_id TEXT
)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $fn$
BEGIN
  IF p_owner_scope = 'TENANT' THEN
    PERFORM public.gcos_financial_assert_tenant(p_tenant_id);
  ELSIF p_owner_scope = 'PLATFORM' THEN
    IF p_tenant_id IS NOT NULL THEN
      RAISE EXCEPTION 'FINANCIAL_PLATFORM_TENANT_NOT_NULL' USING ERRCODE = '42501';
    END IF;
    IF NOT public.gcos_financial_platform_visible() THEN
      RAISE EXCEPTION 'FINANCIAL_PLATFORM_CONTEXT_REQUIRED' USING ERRCODE = '42501';
    END IF;
  ELSE
    RAISE EXCEPTION 'FINANCIAL_OWNER_SCOPE_INVALID' USING ERRCODE = '42501';
  END IF;
END
$fn$;

-- ---------------------------------------------------------------------------
-- 2. Chart of Accounts and platform mapping policy.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.financial_account (
  account_id        CHAR(26) PRIMARY KEY,
  code              TEXT NOT NULL,
  name              TEXT NOT NULL,
  account_type      TEXT NOT NULL CHECK (account_type IN (
    'ASSET','LIABILITY','EQUITY','REVENUE','CONTRA_REVENUE',
    'EXPENSE','CLEARING','MEMO_OBSERVATION')),
  normal_balance    TEXT NOT NULL CHECK (normal_balance IN ('DEBIT','CREDIT','NONE')),
  posting_enabled   BOOLEAN NOT NULL,
  requires_reason   BOOLEAN NOT NULL DEFAULT false,
  status            TEXT NOT NULL CHECK (status IN ('DRAFT','ENABLED','DISABLED','HISTORY')),
  policy_version    INT NOT NULL CHECK (policy_version > 0),
  effective_from    TIMESTAMPTZ NOT NULL,
  effective_to      TIMESTAMPTZ,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT financial_account_memo_no_posting_chk CHECK (
    account_type <> 'MEMO_OBSERVATION' OR posting_enabled = false),
  CONSTRAINT financial_account_normal_balance_chk CHECK (
    (account_type = 'MEMO_OBSERVATION' AND normal_balance = 'NONE') OR
    (account_type <> 'MEMO_OBSERVATION' AND normal_balance IN ('DEBIT','CREDIT'))),
  CONSTRAINT financial_account_code_version_uq
    UNIQUE (code, policy_version, effective_from),
  CONSTRAINT financial_account_period_chk
    CHECK (effective_to IS NULL OR effective_to > effective_from)
);

CREATE TABLE IF NOT EXISTS public.account_mapping_policy (
  policy_id           CHAR(26) PRIMARY KEY,
  policy_version      INT NOT NULL CHECK (policy_version > 0),
  event_type          TEXT NOT NULL,
  source_domain       TEXT NOT NULL CHECK (source_domain IN (
    'ORDER','PAYMENT','REFUND','PROVIDER','SETTLEMENT','FEE','RECONCILIATION')),
  fee_responsibility  TEXT,
  debit_account_code  TEXT NOT NULL,
  credit_account_code TEXT NOT NULL,
  currency_scope      TEXT NOT NULL DEFAULT 'TRANSACTION',
  status              TEXT NOT NULL CHECK (status IN ('DRAFT','ENABLED','DISABLED','HISTORY','OBSERVATION_ONLY')),
  effective_from      TIMESTAMPTZ NOT NULL,
  effective_to        TIMESTAMPTZ,
  requires_reason     BOOLEAN NOT NULL DEFAULT false,
  created_by          CHAR(26),
  approved_by         CHAR(26),
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT account_mapping_policy_period_chk
    CHECK (effective_to IS NULL OR effective_to > effective_from)
);
CREATE UNIQUE INDEX IF NOT EXISTS account_mapping_policy_version_uq
  ON public.account_mapping_policy (
    policy_version, event_type, source_domain,
    COALESCE(fee_responsibility, ''::text),
    debit_account_code, credit_account_code
  );

INSERT INTO public.financial_account (
  account_id, code, name, account_type, normal_balance, posting_enabled,
  requires_reason, status, policy_version, effective_from
)
SELECT substr(md5('gcos-financial-account:' || v.code), 1, 26),
       v.code, v.name, v.account_type, v.normal_balance, v.posting_enabled,
       false, 'ENABLED', 1, TIMESTAMPTZ '2026-01-01T00:00:00Z'
FROM (VALUES
  ('1200-BUYER-FEE-AR', 'Buyer platform fee receivable', 'ASSET', 'DEBIT', true),
  ('1210-MERCH-COMM-AR', 'Merchant commission receivable', 'ASSET', 'DEBIT', true),
  ('1300-GCOS-CASH-CLEARING', 'GCOS cash clearing', 'CLEARING', 'DEBIT', true),
  ('2000-PROVIDER-FEE-AP', 'Provider fee payable', 'LIABILITY', 'CREDIT', false),
  ('4000-BUYER-FEE-REV', 'Buyer platform fee revenue', 'REVENUE', 'CREDIT', true),
  ('4010-MERCH-COMM-REV', 'Merchant commission revenue', 'REVENUE', 'CREDIT', true),
  ('4100-BUYER-FEE-CONTRA', 'Buyer platform fee contra revenue', 'CONTRA_REVENUE', 'DEBIT', true),
  ('4110-MERCH-COMM-CONTRA', 'Merchant commission contra revenue', 'CONTRA_REVENUE', 'DEBIT', true),
  ('5000-PROVIDER-PROCESSING-FEE', 'Provider processing fee', 'EXPENSE', 'DEBIT', false),
  ('5010-PROVIDER-REFUND-FEE', 'Provider refund fee', 'EXPENSE', 'DEBIT', false),
  ('5020-PROVIDER-DISPUTE-FEE', 'Provider dispute fee', 'EXPENSE', 'DEBIT', false),
  ('5030-PROVIDER-FX-FEE', 'Provider FX fee', 'EXPENSE', 'DEBIT', false),
  ('9000-MERCHANT-PROCEEDS-OBS', 'Merchant proceeds observation', 'MEMO_OBSERVATION', 'NONE', false),
  ('9010-PROVIDER-SETTLEMENT-OBS', 'Provider settlement observation', 'MEMO_OBSERVATION', 'NONE', false),
  ('9020-PROVIDER-FEE-OBS', 'Provider fee observation', 'MEMO_OBSERVATION', 'NONE', false)
) AS v(code, name, account_type, normal_balance, posting_enabled)
ON CONFLICT DO NOTHING;

INSERT INTO public.account_mapping_policy (
  policy_id, policy_version, event_type, source_domain, fee_responsibility,
  debit_account_code, credit_account_code, currency_scope, status,
  effective_from, requires_reason
)
SELECT substr(md5('gcos-financial-mapping:' || v.event_type || ':' || v.source_domain), 1, 26),
       1, v.event_type, v.source_domain, NULL,
       v.debit_account_code, v.credit_account_code, 'TRANSACTION', v.status,
       TIMESTAMPTZ '2026-01-01T00:00:00Z', false
FROM (VALUES
  ('PAYMENT_CAPTURED', 'PAYMENT', '9000-MERCHANT-PROCEEDS-OBS', '9010-PROVIDER-SETTLEMENT-OBS', 'OBSERVATION_ONLY'),
  ('ORDER_UNPAID', 'ORDER', '9000-MERCHANT-PROCEEDS-OBS', '9000-MERCHANT-PROCEEDS-OBS', 'OBSERVATION_ONLY'),
  ('REFUND_SUCCEEDED', 'REFUND', '9000-MERCHANT-PROCEEDS-OBS', '9000-MERCHANT-PROCEEDS-OBS', 'OBSERVATION_ONLY'),
  ('PROVIDER_FEE', 'PROVIDER', '9020-PROVIDER-FEE-OBS', '9020-PROVIDER-FEE-OBS', 'OBSERVATION_ONLY'),
  ('SETTLEMENT', 'SETTLEMENT', '9010-PROVIDER-SETTLEMENT-OBS', '9010-PROVIDER-SETTLEMENT-OBS', 'OBSERVATION_ONLY'),
  ('TAX', 'FEE', '9020-PROVIDER-FEE-OBS', '9020-PROVIDER-FEE-OBS', 'HISTORY')
) AS v(event_type, source_domain, debit_account_code, credit_account_code, status)
ON CONFLICT DO NOTHING;

-- ---------------------------------------------------------------------------
-- 3. Idempotency, immutable financial facts, state transitions and journal.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.financial_idempotency (
  id                CHAR(26) PRIMARY KEY,
  scope             TEXT NOT NULL,
  tenant_id         CHAR(26),
  idempotency_key   TEXT NOT NULL,
  request_hash      CHAR(64) NOT NULL,
  first_event_id    CHAR(26) NOT NULL,
  first_journal_id  CHAR(26),
  outcome           TEXT NOT NULL CHECK (outcome IN (
    'INSERTED','DUPLICATE_NOOP','FINANCIAL_IDEMPOTENCY_CONFLICT','NEEDS_REVIEW')),
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS financial_idempotency_scope_tenant_key_uq
  ON public.financial_idempotency (scope, COALESCE(tenant_id, ''::text), idempotency_key);

CREATE TABLE IF NOT EXISTS public.financial_event (
  event_id           CHAR(26) PRIMARY KEY,
  owner_scope        TEXT NOT NULL CHECK (owner_scope IN ('TENANT','PLATFORM')),
  tenant_id          CHAR(26),
  event_type         TEXT NOT NULL,
  source_domain      TEXT NOT NULL CHECK (source_domain IN (
    'ORDER','PAYMENT','REFUND','PROVIDER','SETTLEMENT','FEE','RECONCILIATION')),
  external_reference TEXT,
  idempotency_scope  TEXT NOT NULL,
  idempotency_key    TEXT NOT NULL,
  request_hash       CHAR(64) NOT NULL,
  first_digest       CHAR(64) NOT NULL,
  amount_minor       BIGINT NOT NULL CHECK (
    amount_minor >= 0 AND amount_minor <= 9007199254740991),
  currency           CHAR(3) NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
  source_currency    CHAR(3),
  settlement_currency CHAR(3),
  fx_rate            TEXT,
  fx_provider        TEXT,
  fx_timestamp       TIMESTAMPTZ,
  rounding_delta     BIGINT,
  effective_at       TIMESTAMPTZ NOT NULL,
  recorded_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  policy_version     INT NOT NULL,
  payload_sha256     CHAR(64) NOT NULL,
  recorded_state     TEXT NOT NULL CHECK (recorded_state IN ('OBSERVED','NEEDS_REVIEW')),
  CONSTRAINT financial_event_scope_chk CHECK (
    (owner_scope = 'TENANT' AND tenant_id IS NOT NULL) OR
    (owner_scope = 'PLATFORM' AND tenant_id IS NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS financial_event_scope_tenant_idem_uq
  ON public.financial_event (idempotency_scope, COALESCE(tenant_id, ''::text), idempotency_key);
CREATE INDEX IF NOT EXISTS financial_event_source_ref_idx
  ON public.financial_event (source_domain, external_reference);

CREATE TABLE IF NOT EXISTS public.financial_event_state_transition (
  transition_id   CHAR(26) PRIMARY KEY,
  event_id        CHAR(26) NOT NULL REFERENCES public.financial_event(event_id),
  owner_scope     TEXT NOT NULL CHECK (owner_scope IN ('TENANT','PLATFORM')),
  tenant_id       CHAR(26),
  state           TEXT NOT NULL CHECK (state IN (
    'OBSERVED','POSTED','REVERSED','SUPERSEDED','CANCELLED','NEEDS_REVIEW')),
  reason_code     TEXT,
  evidence_ref    TEXT,
  recorded_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT financial_event_transition_scope_chk CHECK (
    (owner_scope = 'TENANT' AND tenant_id IS NOT NULL) OR
    (owner_scope = 'PLATFORM' AND tenant_id IS NULL)),
  CONSTRAINT financial_event_transition_once_uq UNIQUE (event_id, state)
);
CREATE INDEX IF NOT EXISTS financial_event_transition_event_idx
  ON public.financial_event_state_transition (event_id, recorded_at);

CREATE TABLE IF NOT EXISTS public.journal (
  journal_id             CHAR(26) PRIMARY KEY,
  owner_scope            TEXT NOT NULL CHECK (owner_scope IN ('TENANT','PLATFORM')),
  tenant_id              CHAR(26),
  journal_type           TEXT NOT NULL,
  currency               CHAR(3) NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
  business_date          DATE NOT NULL,
  posted_at              TIMESTAMPTZ NOT NULL DEFAULT now(),
  source_event_id        CHAR(26) NOT NULL REFERENCES public.financial_event(event_id),
  reversal_of_journal_id CHAR(26) REFERENCES public.journal(journal_id),
  idempotency_scope      TEXT NOT NULL,
  idempotency_key        TEXT NOT NULL,
  journal_digest         CHAR(64) NOT NULL,
  CONSTRAINT journal_scope_chk CHECK (
    (owner_scope = 'TENANT' AND tenant_id IS NOT NULL) OR
    (owner_scope = 'PLATFORM' AND tenant_id IS NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS journal_scope_tenant_idem_uq
  ON public.journal (idempotency_scope, COALESCE(tenant_id, ''::text), idempotency_key);
CREATE INDEX IF NOT EXISTS journal_source_event_idx ON public.journal (source_event_id);

CREATE TABLE IF NOT EXISTS public.journal_line (
  line_id          CHAR(26) PRIMARY KEY,
  journal_id       CHAR(26) NOT NULL REFERENCES public.journal(journal_id),
  owner_scope      TEXT NOT NULL CHECK (owner_scope IN ('TENANT','PLATFORM')),
  tenant_id        CHAR(26),
  line_no          INT NOT NULL CHECK (line_no > 0),
  account_id       CHAR(26) NOT NULL REFERENCES public.financial_account(account_id),
  direction        TEXT NOT NULL CHECK (direction IN ('DEBIT','CREDIT')),
  amount_minor     BIGINT NOT NULL CHECK (
    amount_minor > 0 AND amount_minor <= 9007199254740991),
  currency         CHAR(3) NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
  fee_type         TEXT,
  tax_code         TEXT,
  memo             TEXT,
  source_reference TEXT,
  CONSTRAINT journal_line_scope_chk CHECK (
    (owner_scope = 'TENANT' AND tenant_id IS NOT NULL) OR
    (owner_scope = 'PLATFORM' AND tenant_id IS NULL)),
  CONSTRAINT journal_line_no_uq UNIQUE (journal_id, line_no)
);
CREATE INDEX IF NOT EXISTS journal_line_account_idx
  ON public.journal_line (account_id, currency);

CREATE TABLE IF NOT EXISTS public.financial_observation (
  observation_id     CHAR(26) PRIMARY KEY,
  owner_scope        TEXT NOT NULL CHECK (owner_scope IN ('TENANT','PLATFORM')),
  tenant_id          CHAR(26),
  account_code       TEXT NOT NULL,
  source_event_id    CHAR(26) NOT NULL REFERENCES public.financial_event(event_id),
  amount_minor       BIGINT CHECK (amount_minor >= 0),
  currency           CHAR(3),
  provider_reference TEXT,
  payload_sha256     CHAR(64) NOT NULL,
  observed_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT financial_observation_scope_chk CHECK (
    (owner_scope = 'TENANT' AND tenant_id IS NOT NULL) OR
    (owner_scope = 'PLATFORM' AND tenant_id IS NULL)),
  CONSTRAINT financial_observation_memo_chk CHECK (account_code LIKE '9%')
);

CREATE TABLE IF NOT EXISTS public.financial_operation (
  operation_id       CHAR(26) PRIMARY KEY,
  owner_scope        TEXT NOT NULL CHECK (owner_scope IN ('TENANT','PLATFORM')),
  tenant_id          CHAR(26),
  idempotency_key    TEXT NOT NULL,
  status             TEXT NOT NULL CHECK (status IN (
    'IN_PROGRESS','CONFIRMED_COMMITTED','CONFIRMED_ROLLED_BACK','UNKNOWN')),
  expected_generation INT NOT NULL CHECK (expected_generation >= 1),
  active_attempt_id  TEXT,
  result_digest      CHAR(64),
  last_error         TEXT,
  completed_at       TIMESTAMPTZ,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT financial_operation_scope_chk CHECK (
    (owner_scope = 'TENANT' AND tenant_id IS NOT NULL) OR
    (owner_scope = 'PLATFORM' AND tenant_id IS NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS financial_operation_scope_tenant_idem_uq
  ON public.financial_operation (owner_scope, COALESCE(tenant_id, ''::text), idempotency_key);

CREATE TABLE IF NOT EXISTS public.financial_reversal_state (
  original_journal_id      CHAR(26) NOT NULL REFERENCES public.journal(journal_id),
  currency                 CHAR(3) NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
  fee_type                 TEXT NOT NULL CHECK (fee_type IN ('BUYER_FEE','MERCHANT_COMMISSION')),
  owner_scope              TEXT NOT NULL CHECK (owner_scope IN ('TENANT','PLATFORM')),
  tenant_id                CHAR(26),
  Rcum                     BIGINT NOT NULL CHECK (Rcum >= 0),
  rBPrev                   BIGINT NOT NULL CHECK (rBPrev >= 0),
  rMPrev                   BIGINT NOT NULL CHECK (rMPrev >= 0),
  provider_evidence_digest CHAR(64) NOT NULL,
  generation               INT NOT NULL CHECK (generation >= 1),
  rounding_delta_scaled_B  BIGINT NOT NULL,
  rounding_delta_scaled_M  BIGINT NOT NULL,
  updated_at               TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT financial_reversal_state_pkey
    PRIMARY KEY (original_journal_id, currency, fee_type),
  CONSTRAINT financial_reversal_state_scope_chk CHECK (
    (owner_scope = 'TENANT' AND tenant_id IS NOT NULL) OR
    (owner_scope = 'PLATFORM' AND tenant_id IS NULL))
);

CREATE TABLE IF NOT EXISTS public.ledger_recovery_task (
  task_id        CHAR(26) PRIMARY KEY,
  operation_id   CHAR(26) NOT NULL REFERENCES public.financial_operation(operation_id),
  owner_scope    TEXT NOT NULL CHECK (owner_scope IN ('TENANT','PLATFORM')),
  tenant_id      CHAR(26),
  task_type      TEXT NOT NULL CHECK (task_type IN (
    'UNKNOWN_RECOVERY','POSTING_RETRY','RECONCILIATION')),
  state          TEXT NOT NULL CHECK (state IN ('PENDING','IN_PROGRESS','DONE','DEAD_LETTER')),
  generation     INT NOT NULL DEFAULT 1,
  attempts       INT NOT NULL DEFAULT 0,
  lease_owner    TEXT,
  lease_until    TIMESTAMPTZ,
  last_error     TEXT,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT ledger_recovery_task_scope_chk CHECK (
    (owner_scope = 'TENANT' AND tenant_id IS NOT NULL) OR
    (owner_scope = 'PLATFORM' AND tenant_id IS NULL))
);

CREATE TABLE IF NOT EXISTS public.settlement_report_batch (
  batch_id      CHAR(26) PRIMARY KEY,
  provider      TEXT NOT NULL,
  file_sha256   CHAR(64) NOT NULL,
  period_start  TIMESTAMPTZ NOT NULL,
  period_end    TIMESTAMPTZ NOT NULL,
  status        TEXT NOT NULL CHECK (status IN ('IMPORTED','PROCESSING','FAILED','CLOSED')),
  imported_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT settlement_batch_hash_uq UNIQUE (provider, file_sha256),
  CONSTRAINT settlement_batch_period_chk CHECK (period_end >= period_start)
);

CREATE TABLE IF NOT EXISTS public.reconciliation_case (
  case_id             CHAR(26) PRIMARY KEY,
  owner_scope         TEXT NOT NULL CHECK (owner_scope IN ('TENANT','PLATFORM')),
  tenant_id           CHAR(26),
  source_event_id     CHAR(26) REFERENCES public.financial_event(event_id),
  settlement_batch_id CHAR(26) REFERENCES public.settlement_report_batch(batch_id),
  expected_minor      BIGINT NOT NULL CHECK (
    expected_minor >= 0 AND expected_minor <= 9007199254740991),
  actual_minor        BIGINT NOT NULL CHECK (
    actual_minor >= 0 AND actual_minor <= 9007199254740991),
  currency            CHAR(3) NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
  difference_minor    BIGINT NOT NULL,
  reason_code         TEXT,
  status              TEXT NOT NULL CHECK (status IN ('OPEN','IN_REVIEW','RESOLVED','REJECTED')),
  owner               CHAR(26),
  evidence_refs       JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  resolved_at         TIMESTAMPTZ,
  CONSTRAINT reconciliation_case_scope_chk CHECK (
    (owner_scope = 'TENANT' AND tenant_id IS NOT NULL) OR
    (owner_scope = 'PLATFORM' AND tenant_id IS NULL))
);

CREATE TABLE IF NOT EXISTS public.financial_audit_log (
  audit_id       CHAR(26) PRIMARY KEY,
  owner_scope    TEXT NOT NULL CHECK (owner_scope IN ('TENANT','PLATFORM')),
  tenant_id      CHAR(26),
  actor_id       CHAR(26),
  action         TEXT NOT NULL,
  target_table   TEXT NOT NULL,
  target_id      TEXT NOT NULL,
  before_digest  CHAR(64),
  after_digest   CHAR(64),
  reason_code    TEXT,
  policy_version INT,
  request_id     TEXT,
  recorded_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT financial_audit_scope_chk CHECK (
    (owner_scope = 'TENANT' AND tenant_id IS NOT NULL) OR
    (owner_scope = 'PLATFORM' AND tenant_id IS NULL))
);

-- ---------------------------------------------------------------------------
-- 4. RLS ENABLE + FORCE. Platform rows require an explicit platform session.
-- ---------------------------------------------------------------------------
ALTER TABLE public.financial_idempotency             ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.financial_idempotency             FORCE  ROW LEVEL SECURITY;
DROP POLICY IF EXISTS financial_idempotency_tenant_isolation ON public.financial_idempotency;
CREATE POLICY financial_idempotency_tenant_isolation ON public.financial_idempotency
  USING (tenant_id = public.gcos_tenant_id()
         OR (tenant_id IS NULL AND public.gcos_financial_platform_visible()))
  WITH CHECK (tenant_id = public.gcos_tenant_id()
              OR (tenant_id IS NULL AND public.gcos_financial_platform_visible()));

-- Helper macro pattern is repeated explicitly; no dynamic policy generation.
ALTER TABLE public.financial_event                    ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.financial_event                    FORCE  ROW LEVEL SECURITY;
DROP POLICY IF EXISTS financial_event_tenant_isolation ON public.financial_event;
CREATE POLICY financial_event_tenant_isolation ON public.financial_event
  USING ((owner_scope = 'TENANT' AND tenant_id = public.gcos_tenant_id())
         OR (owner_scope = 'PLATFORM' AND public.gcos_financial_platform_visible()))
  WITH CHECK ((owner_scope = 'TENANT' AND tenant_id = public.gcos_tenant_id())
              OR (owner_scope = 'PLATFORM' AND public.gcos_financial_platform_visible()));

ALTER TABLE public.financial_event_state_transition ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.financial_event_state_transition FORCE  ROW LEVEL SECURITY;
DROP POLICY IF EXISTS financial_event_state_transition_tenant_isolation ON public.financial_event_state_transition;
CREATE POLICY financial_event_state_transition_tenant_isolation ON public.financial_event_state_transition
  USING ((owner_scope = 'TENANT' AND tenant_id = public.gcos_tenant_id())
         OR (owner_scope = 'PLATFORM' AND public.gcos_financial_platform_visible()))
  WITH CHECK ((owner_scope = 'TENANT' AND tenant_id = public.gcos_tenant_id())
              OR (owner_scope = 'PLATFORM' AND public.gcos_financial_platform_visible()));

ALTER TABLE public.journal ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.journal FORCE  ROW LEVEL SECURITY;
DROP POLICY IF EXISTS journal_tenant_isolation ON public.journal;
CREATE POLICY journal_tenant_isolation ON public.journal
  USING ((owner_scope = 'TENANT' AND tenant_id = public.gcos_tenant_id())
         OR (owner_scope = 'PLATFORM' AND public.gcos_financial_platform_visible()))
  WITH CHECK ((owner_scope = 'TENANT' AND tenant_id = public.gcos_tenant_id())
              OR (owner_scope = 'PLATFORM' AND public.gcos_financial_platform_visible()));

ALTER TABLE public.journal_line ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.journal_line FORCE  ROW LEVEL SECURITY;
DROP POLICY IF EXISTS journal_line_tenant_isolation ON public.journal_line;
CREATE POLICY journal_line_tenant_isolation ON public.journal_line
  USING ((owner_scope = 'TENANT' AND tenant_id = public.gcos_tenant_id())
         OR (owner_scope = 'PLATFORM' AND public.gcos_financial_platform_visible()))
  WITH CHECK ((owner_scope = 'TENANT' AND tenant_id = public.gcos_tenant_id())
              OR (owner_scope = 'PLATFORM' AND public.gcos_financial_platform_visible()));

ALTER TABLE public.financial_observation ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.financial_observation FORCE  ROW LEVEL SECURITY;
DROP POLICY IF EXISTS financial_observation_tenant_isolation ON public.financial_observation;
CREATE POLICY financial_observation_tenant_isolation ON public.financial_observation
  USING ((owner_scope = 'TENANT' AND tenant_id = public.gcos_tenant_id())
         OR (owner_scope = 'PLATFORM' AND public.gcos_financial_platform_visible()))
  WITH CHECK ((owner_scope = 'TENANT' AND tenant_id = public.gcos_tenant_id())
              OR (owner_scope = 'PLATFORM' AND public.gcos_financial_platform_visible()));

ALTER TABLE public.financial_operation ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.financial_operation FORCE  ROW LEVEL SECURITY;
DROP POLICY IF EXISTS financial_operation_tenant_isolation ON public.financial_operation;
CREATE POLICY financial_operation_tenant_isolation ON public.financial_operation
  USING ((owner_scope = 'TENANT' AND tenant_id = public.gcos_tenant_id())
         OR (owner_scope = 'PLATFORM' AND public.gcos_financial_platform_visible()))
  WITH CHECK ((owner_scope = 'TENANT' AND tenant_id = public.gcos_tenant_id())
              OR (owner_scope = 'PLATFORM' AND public.gcos_financial_platform_visible()));

ALTER TABLE public.financial_reversal_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.financial_reversal_state FORCE  ROW LEVEL SECURITY;
DROP POLICY IF EXISTS financial_reversal_state_tenant_isolation ON public.financial_reversal_state;
CREATE POLICY financial_reversal_state_tenant_isolation ON public.financial_reversal_state
  USING ((owner_scope = 'TENANT' AND tenant_id = public.gcos_tenant_id())
         OR (owner_scope = 'PLATFORM' AND public.gcos_financial_platform_visible()))
  WITH CHECK ((owner_scope = 'TENANT' AND tenant_id = public.gcos_tenant_id())
              OR (owner_scope = 'PLATFORM' AND public.gcos_financial_platform_visible()));

ALTER TABLE public.ledger_recovery_task ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ledger_recovery_task FORCE  ROW LEVEL SECURITY;
DROP POLICY IF EXISTS ledger_recovery_task_tenant_isolation ON public.ledger_recovery_task;
CREATE POLICY ledger_recovery_task_tenant_isolation ON public.ledger_recovery_task
  USING ((owner_scope = 'TENANT' AND tenant_id = public.gcos_tenant_id())
         OR (owner_scope = 'PLATFORM' AND public.gcos_financial_platform_visible()))
  WITH CHECK ((owner_scope = 'TENANT' AND tenant_id = public.gcos_tenant_id())
              OR (owner_scope = 'PLATFORM' AND public.gcos_financial_platform_visible()));

ALTER TABLE public.reconciliation_case ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.reconciliation_case FORCE  ROW LEVEL SECURITY;
DROP POLICY IF EXISTS reconciliation_case_tenant_isolation ON public.reconciliation_case;
CREATE POLICY reconciliation_case_tenant_isolation ON public.reconciliation_case
  USING ((owner_scope = 'TENANT' AND tenant_id = public.gcos_tenant_id())
         OR (owner_scope = 'PLATFORM' AND public.gcos_financial_platform_visible()))
  WITH CHECK ((owner_scope = 'TENANT' AND tenant_id = public.gcos_tenant_id())
              OR (owner_scope = 'PLATFORM' AND public.gcos_financial_platform_visible()));

ALTER TABLE public.financial_audit_log ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.financial_audit_log FORCE  ROW LEVEL SECURITY;
DROP POLICY IF EXISTS financial_audit_log_tenant_isolation ON public.financial_audit_log;
CREATE POLICY financial_audit_log_tenant_isolation ON public.financial_audit_log
  USING ((owner_scope = 'TENANT' AND tenant_id = public.gcos_tenant_id())
         OR (owner_scope = 'PLATFORM' AND public.gcos_financial_platform_visible()))
  WITH CHECK ((owner_scope = 'TENANT' AND tenant_id = public.gcos_tenant_id())
              OR (owner_scope = 'PLATFORM' AND public.gcos_financial_platform_visible()));

-- ---------------------------------------------------------------------------
-- 5. Append-only guards.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.gcos_financial_immutable_guard()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp
AS $fn$
BEGIN
  RAISE EXCEPTION 'FINANCIAL_ROW_IMMUTABLE'
    USING ERRCODE = 'check_violation',
          DETAIL = format('table=%s op=%s', TG_TABLE_NAME, TG_OP);
END
$fn$;

DROP TRIGGER IF EXISTS trg_financial_event_immutable ON public.financial_event;
CREATE TRIGGER trg_financial_event_immutable
  BEFORE UPDATE OR DELETE ON public.financial_event
  FOR EACH ROW EXECUTE FUNCTION public.gcos_financial_immutable_guard();
DROP TRIGGER IF EXISTS trg_financial_event_state_transition_immutable ON public.financial_event_state_transition;
CREATE TRIGGER trg_financial_event_state_transition_immutable
  BEFORE UPDATE OR DELETE ON public.financial_event_state_transition
  FOR EACH ROW EXECUTE FUNCTION public.gcos_financial_immutable_guard();
DROP TRIGGER IF EXISTS trg_journal_immutable ON public.journal;
CREATE TRIGGER trg_journal_immutable
  BEFORE UPDATE OR DELETE ON public.journal
  FOR EACH ROW EXECUTE FUNCTION public.gcos_financial_immutable_guard();
DROP TRIGGER IF EXISTS trg_journal_line_immutable ON public.journal_line;
CREATE TRIGGER trg_journal_line_immutable
  BEFORE UPDATE OR DELETE ON public.journal_line
  FOR EACH ROW EXECUTE FUNCTION public.gcos_financial_immutable_guard();
DROP TRIGGER IF EXISTS trg_financial_observation_immutable ON public.financial_observation;
CREATE TRIGGER trg_financial_observation_immutable
  BEFORE UPDATE OR DELETE ON public.financial_observation
  FOR EACH ROW EXECUTE FUNCTION public.gcos_financial_immutable_guard();
DROP TRIGGER IF EXISTS trg_financial_audit_immutable ON public.financial_audit_log;
CREATE TRIGGER trg_financial_audit_immutable
  BEFORE UPDATE OR DELETE ON public.financial_audit_log
  FOR EACH ROW EXECUTE FUNCTION public.gcos_financial_immutable_guard();
DROP TRIGGER IF EXISTS trg_account_mapping_policy_immutable ON public.account_mapping_policy;
CREATE TRIGGER trg_account_mapping_policy_immutable
  BEFORE UPDATE OR DELETE ON public.account_mapping_policy
  FOR EACH ROW EXECUTE FUNCTION public.gcos_financial_immutable_guard();

-- ---------------------------------------------------------------------------
-- 6. Financial event recording and reads.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.gcos_financial_record_event(p_payload JSONB)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $fn$
DECLARE
  v_owner_scope TEXT := COALESCE(p_payload->>'ownerScope', 'TENANT');
  v_tenant TEXT := NULLIF(p_payload->>'tenantId', '');
  v_event_id TEXT := p_payload->>'eventId';
  v_digest TEXT := p_payload->>'digest';
  v_amount BIGINT;
  v_existing public.financial_event%ROWTYPE;
  v_row public.financial_event%ROWTYPE;
BEGIN
  PERFORM public.gcos_financial_assert_owner_scope(v_owner_scope, v_tenant);
  IF v_event_id IS NULL OR length(v_event_id) <> 26 THEN
    RAISE EXCEPTION 'FINANCIAL_EVENT_ID_INVALID' USING ERRCODE = '22023';
  END IF;
  IF v_digest !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'FINANCIAL_EVENT_DIGEST_INVALID' USING ERRCODE = '22023';
  END IF;
  IF p_payload->>'payloadSha256' !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'FINANCIAL_EVENT_PAYLOAD_SHA_INVALID' USING ERRCODE = '22023';
  END IF;
  v_amount := (p_payload->>'amountMinor')::BIGINT;
  IF v_amount < 0 OR v_amount > 9007199254740991 THEN
    RAISE EXCEPTION 'FINANCIAL_EVENT_AMOUNT_INVALID' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_existing
    FROM public.financial_event
   WHERE idempotency_scope = p_payload->>'idempotencyScope'
     AND COALESCE(tenant_id::text, '') = COALESCE(v_tenant, '')
     AND idempotency_key = p_payload->>'idempotencyKey';
  IF FOUND THEN
    IF v_existing.first_digest IS DISTINCT FROM v_digest::CHARACTER(64) THEN
      RAISE EXCEPTION 'FINANCIAL_EVENT_DIGEST_CONFLICT' USING ERRCODE = '23505';
    END IF;
    RETURN public.gcos_financial_get_event(
      v_tenant, p_payload->>'idempotencyScope', p_payload->>'idempotencyKey');
  END IF;

  INSERT INTO public.financial_event (
    event_id, owner_scope, tenant_id, event_type, source_domain,
    external_reference, idempotency_scope, idempotency_key, request_hash,
    first_digest, amount_minor, currency, effective_at, policy_version,
    payload_sha256, recorded_state
  ) VALUES (
    v_event_id::CHARACTER(26), v_owner_scope, v_tenant::CHARACTER(26),
    p_payload->>'eventType', p_payload->>'sourceDomain',
    p_payload->>'externalReference', p_payload->>'idempotencyScope',
    p_payload->>'idempotencyKey', v_digest::CHARACTER(64), v_digest::CHARACTER(64),
    v_amount, (p_payload->>'currency')::CHARACTER(3),
    (p_payload->>'effectiveAt')::TIMESTAMPTZ,
    (p_payload->>'policyVersion')::INT,
    (p_payload->>'payloadSha256')::CHARACTER(64), 'OBSERVED'
  ) RETURNING * INTO v_row;

  INSERT INTO public.financial_event_state_transition (
    transition_id, event_id, owner_scope, tenant_id, state, reason_code, evidence_ref
  ) VALUES (
    substr(md5('financial-event-observed:' || v_event_id), 1, 26),
    v_row.event_id, v_row.owner_scope, v_row.tenant_id, 'OBSERVED',
    'INITIAL_RECORD', NULL
  );

  RETURN public.gcos_financial_get_event(
    v_tenant, p_payload->>'idempotencyScope', p_payload->>'idempotencyKey');
END
$fn$;

CREATE OR REPLACE FUNCTION public.gcos_financial_get_event(
  p_tenant_id TEXT, p_scope TEXT, p_key TEXT
)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $fn$
DECLARE
  v public.financial_event%ROWTYPE;
BEGIN
  IF p_tenant_id IS NULL THEN
    IF NOT public.gcos_financial_platform_visible() THEN
      RETURN NULL;
    END IF;
  ELSE
    PERFORM public.gcos_financial_assert_tenant(p_tenant_id);
  END IF;

  SELECT * INTO v
    FROM public.financial_event
   WHERE idempotency_scope = p_scope
     AND COALESCE(tenant_id::text, '') = COALESCE(p_tenant_id, '')
     AND idempotency_key = p_key;
  IF NOT FOUND THEN RETURN NULL; END IF;

  RETURN jsonb_build_object(
    'eventId', v.event_id::text,
    'tenantId', v.tenant_id::text,
    'ownerScope', v.owner_scope,
    'eventType', v.event_type,
    'sourceDomain', v.source_domain,
    'externalReference', v.external_reference,
    'idempotencyScope', v.idempotency_scope,
    'idempotencyKey', v.idempotency_key,
    'digest', v.first_digest::text,
    'firstDigest', v.first_digest::text,
    'amountMinor', v.amount_minor::text,
    'currency', v.currency::text,
    'effectiveAt', v.effective_at::text,
    'policyVersion', v.policy_version,
    'payloadSha256', v.payload_sha256::text,
    'recordedState', v.recorded_state
  );
END
$fn$;

CREATE OR REPLACE FUNCTION public.gcos_financial_transition_event(p_payload JSONB)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $fn$
DECLARE
  v_event public.financial_event%ROWTYPE;
  v_transition_id TEXT := p_payload->>'transitionId';
BEGIN
  SELECT * INTO v_event FROM public.financial_event
   WHERE event_id = p_payload->>'eventId';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'FINANCIAL_EVENT_NOT_FOUND' USING ERRCODE = '22023';
  END IF;
  PERFORM public.gcos_financial_assert_owner_scope(
    v_event.owner_scope, v_event.tenant_id::text);
  IF v_transition_id IS NULL OR length(v_transition_id) <> 26 THEN
    RAISE EXCEPTION 'FINANCIAL_TRANSITION_ID_INVALID' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.financial_event_state_transition (
    transition_id, event_id, owner_scope, tenant_id, state, reason_code, evidence_ref
  ) VALUES (
    v_transition_id::CHARACTER(26), v_event.event_id, v_event.owner_scope,
    v_event.tenant_id, p_payload->>'state', p_payload->>'reasonCode',
    p_payload->>'evidenceRef'
  )
  ON CONFLICT (event_id, state) DO NOTHING;
END
$fn$;

-- ---------------------------------------------------------------------------
-- 7. Platform-level idempotency functions. NULL tenant uses COALESCE index.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.gcos_financial_idempotency_get(
  p_scope TEXT, p_tenant_id TEXT, p_key TEXT
)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $fn$
DECLARE
  v public.financial_idempotency%ROWTYPE;
BEGIN
  IF p_tenant_id IS NULL THEN
    IF NOT public.gcos_financial_platform_visible() THEN RETURN NULL; END IF;
  ELSE
    PERFORM public.gcos_financial_assert_tenant(p_tenant_id);
  END IF;

  SELECT * INTO v FROM public.financial_idempotency
   WHERE scope = p_scope
     AND COALESCE(tenant_id::text, '') = COALESCE(p_tenant_id, '')
     AND idempotency_key = p_key;
  IF NOT FOUND THEN RETURN NULL; END IF;

  RETURN jsonb_build_object(
    'idempotencyKey', jsonb_build_object(
      'scope', v.scope, 'tenantId', v.tenant_id::text, 'key', v.idempotency_key),
    'requestHash', v.request_hash::text,
    'firstEventId', v.first_event_id::text,
    'firstJournalId', v.first_journal_id::text,
    'outcome', v.outcome
  );
END
$fn$;

CREATE OR REPLACE FUNCTION public.gcos_financial_idempotency_insert(p_payload JSONB)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $fn$
DECLARE
  v_key JSONB := p_payload->'idempotencyKey';
  v_scope TEXT := v_key->>'scope';
  v_tenant TEXT := NULLIF(v_key->>'tenantId', '');
  v_idempotency_key TEXT := v_key->>'key';
  v_existing public.financial_idempotency%ROWTYPE;
BEGIN
  IF v_tenant IS NULL THEN
    IF NOT public.gcos_financial_platform_visible() THEN
      RAISE EXCEPTION 'FINANCIAL_PLATFORM_CONTEXT_REQUIRED' USING ERRCODE = '42501';
    END IF;
  ELSE
    PERFORM public.gcos_financial_assert_tenant(v_tenant);
  END IF;

  SELECT * INTO v_existing FROM public.financial_idempotency
   WHERE scope = v_scope
     AND COALESCE(tenant_id::text, '') = COALESCE(v_tenant, '')
     AND idempotency_key = v_idempotency_key;
  IF FOUND THEN
    IF v_existing.request_hash IS DISTINCT FROM (p_payload->>'requestHash')::CHARACTER(64) THEN
      RAISE EXCEPTION 'FINANCIAL_IDEMPOTENCY_DIGEST_CONFLICT' USING ERRCODE = '23505';
    END IF;
    RETURN;
  END IF;

  INSERT INTO public.financial_idempotency (
    id, scope, tenant_id, idempotency_key, request_hash,
    first_event_id, first_journal_id, outcome
  ) VALUES (
    substr(md5('financial-idempotency:' || v_scope || ':' || COALESCE(v_tenant, '') || ':' || v_idempotency_key), 1, 26),
    v_scope, v_tenant::CHARACTER(26), v_idempotency_key,
    (p_payload->>'requestHash')::CHARACTER(64),
    (p_payload->>'firstEventId')::CHARACTER(26), NULL, p_payload->>'outcome'
  );
END
$fn$;

CREATE OR REPLACE FUNCTION public.gcos_financial_idempotency_finalize(
  p_scope TEXT, p_tenant_id TEXT, p_key TEXT,
  p_journal_id TEXT, p_outcome TEXT
)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $fn$
DECLARE
  v_count INT;
BEGIN
  IF p_tenant_id IS NULL THEN
    IF NOT public.gcos_financial_platform_visible() THEN
      RAISE EXCEPTION 'FINANCIAL_PLATFORM_CONTEXT_REQUIRED' USING ERRCODE = '42501';
    END IF;
  ELSE
    PERFORM public.gcos_financial_assert_tenant(p_tenant_id);
  END IF;

  UPDATE public.financial_idempotency
     SET first_journal_id = COALESCE(NULLIF(p_journal_id, ''), first_journal_id),
         outcome = p_outcome
   WHERE scope = p_scope
     AND COALESCE(tenant_id::text, '') = COALESCE(p_tenant_id, '')
     AND idempotency_key = p_key;
  GET DIAGNOSTICS v_count = ROW_COUNT;
  IF v_count = 0 THEN
    RAISE EXCEPTION 'FINANCIAL_IDEMPOTENCY_MISSING' USING ERRCODE = '22023';
  END IF;
END
$fn$;

-- ---------------------------------------------------------------------------
-- 8. Journal posting and reads. DB validates balance, currency and account.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.gcos_financial_post_journal(p_payload JSONB)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $fn$
DECLARE
  v_owner_scope TEXT := COALESCE(p_payload->>'ownerScope', 'TENANT');
  v_tenant TEXT := NULLIF(p_payload->>'tenantId', '');
  v_journal_id TEXT := p_payload->>'journalId';
  v_scope TEXT := p_payload->>'idempotencyScope';
  v_key TEXT := p_payload->>'idempotencyKey';
  v_digest TEXT := p_payload->>'digest';
  v_currency TEXT := p_payload->>'currency';
  v_business_date DATE := (p_payload->>'businessDate')::DATE;
  v_source_event_id TEXT := p_payload->>'sourceEventId';
  v_reversal_of TEXT := NULLIF(p_payload->>'reversalOfJournalId', '');
  v_existing JSONB;
  v_line JSONB;
  v_amount BIGINT;
  v_account_id TEXT;
  v_debit BIGINT := 0;
  v_credit BIGINT := 0;
  v_line_count INT := 0;
  v_line_numbers INT := 0;
BEGIN
  PERFORM public.gcos_financial_assert_owner_scope(v_owner_scope, v_tenant);
  IF v_journal_id IS NULL OR length(v_journal_id) <> 26 THEN
    RAISE EXCEPTION 'FINANCIAL_JOURNAL_ID_INVALID' USING ERRCODE = '22023';
  END IF;
  IF v_digest !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'FINANCIAL_JOURNAL_DIGEST_INVALID' USING ERRCODE = '22023';
  END IF;
  IF v_currency !~ '^[A-Z]{3}$' THEN
    RAISE EXCEPTION 'FINANCIAL_JOURNAL_CURRENCY_INVALID' USING ERRCODE = '22023';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.financial_event WHERE event_id = v_source_event_id) THEN
    RAISE EXCEPTION 'FINANCIAL_JOURNAL_SOURCE_EVENT_MISSING' USING ERRCODE = '22023';
  END IF;
  IF v_reversal_of IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM public.journal WHERE journal_id = v_reversal_of) THEN
    RAISE EXCEPTION 'FINANCIAL_JOURNAL_REVERSAL_TARGET_MISSING' USING ERRCODE = '22023';
  END IF;

  v_existing := public.gcos_financial_get_journal(v_tenant, v_scope, v_key);
  IF v_existing IS NOT NULL THEN
    IF v_existing->>'digest' IS DISTINCT FROM v_digest THEN
      RAISE EXCEPTION 'FINANCIAL_JOURNAL_DIGEST_CONFLICT' USING ERRCODE = '23505';
    END IF;
    RETURN v_existing;
  END IF;

  SELECT count(*), count(DISTINCT t.line->>'lineNo')
    INTO v_line_count, v_line_numbers
    FROM jsonb_array_elements(p_payload->'lines') AS t(line);
  IF v_line_count < 2 OR v_line_count <> v_line_numbers THEN
    RAISE EXCEPTION 'FINANCIAL_JOURNAL_LINES_INVALID' USING ERRCODE = '22023';
  END IF;

  FOR v_line IN SELECT t.line FROM jsonb_array_elements(p_payload->'lines') AS t(line) LOOP
    IF v_line->>'currency' IS DISTINCT FROM v_currency THEN
      RAISE EXCEPTION 'FINANCIAL_JOURNAL_CURRENCY_MISMATCH' USING ERRCODE = '22023';
    END IF;
    IF (v_line->>'lineNo')::INT <= 0 THEN
      RAISE EXCEPTION 'FINANCIAL_JOURNAL_LINE_NO_INVALID' USING ERRCODE = '22023';
    END IF;
    v_amount := (v_line->>'amountMinor')::BIGINT;
    IF v_amount <= 0 OR v_amount > 9007199254740991 THEN
      RAISE EXCEPTION 'FINANCIAL_JOURNAL_LINE_AMOUNT_INVALID' USING ERRCODE = '22023';
    END IF;
    IF v_line->>'direction' = 'DEBIT' THEN
      v_debit := v_debit + v_amount;
    ELSIF v_line->>'direction' = 'CREDIT' THEN
      v_credit := v_credit + v_amount;
    ELSE
      RAISE EXCEPTION 'FINANCIAL_JOURNAL_DIRECTION_INVALID' USING ERRCODE = '22023';
    END IF;

    SELECT a.account_id::text INTO v_account_id
      FROM public.financial_account a
     WHERE a.code = v_line->>'accountCode'
       AND a.status = 'ENABLED'
       AND a.posting_enabled = TRUE;
    IF v_account_id IS NULL THEN
      RAISE EXCEPTION 'FINANCIAL_ACCOUNT_NOT_POSTABLE' USING ERRCODE = '22023';
    END IF;
  END LOOP;

  IF v_debit <> v_credit THEN
    RAISE EXCEPTION 'FINANCIAL_JOURNAL_NOT_BALANCED' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.journal (
    journal_id, owner_scope, tenant_id, journal_type, currency,
    business_date, source_event_id, reversal_of_journal_id,
    idempotency_scope, idempotency_key, journal_digest
  ) VALUES (
    v_journal_id::CHARACTER(26), v_owner_scope, v_tenant::CHARACTER(26),
    p_payload->>'journalType', v_currency::CHARACTER(3), v_business_date,
    v_source_event_id::CHARACTER(26), v_reversal_of::CHARACTER(26),
    v_scope, v_key, v_digest::CHARACTER(64)
  );

  INSERT INTO public.journal_line (
    line_id, journal_id, owner_scope, tenant_id, line_no, account_id,
    direction, amount_minor, currency, fee_type, tax_code, memo, source_reference
  )
  SELECT substr(md5('financial-journal-line:' || v_journal_id || ':' || (t.line->>'lineNo')), 1, 26),
         v_journal_id::CHARACTER(26), v_owner_scope, v_tenant::CHARACTER(26),
         (t.line->>'lineNo')::INT,
         substr(md5('gcos-financial-account:' || (t.line->>'accountCode')), 1, 26)::CHARACTER(26),
         t.line->>'direction', (t.line->>'amountMinor')::BIGINT,
         (t.line->>'currency')::CHARACTER(3), t.line->>'feeType',
         t.line->>'taxCode', t.line->>'memo', t.line->>'sourceReference'
    FROM jsonb_array_elements(p_payload->'lines') AS t(line);

  RETURN public.gcos_financial_get_journal(v_tenant, v_scope, v_key);
END
$fn$;

CREATE OR REPLACE FUNCTION public.gcos_financial_get_journal(
  p_tenant_id TEXT, p_scope TEXT, p_key TEXT
)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $fn$
DECLARE
  j public.journal%ROWTYPE;
  v_lines JSONB;
BEGIN
  IF p_tenant_id IS NULL THEN
    IF NOT public.gcos_financial_platform_visible() THEN RETURN NULL; END IF;
  ELSE
    PERFORM public.gcos_financial_assert_tenant(p_tenant_id);
  END IF;

  SELECT * INTO j FROM public.journal
   WHERE idempotency_scope = p_scope
     AND COALESCE(tenant_id::text, '') = COALESCE(p_tenant_id, '')
     AND idempotency_key = p_key;
  IF NOT FOUND THEN RETURN NULL; END IF;

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'lineNo', l.line_no,
    'accountCode', a.code,
    'direction', l.direction,
    'amountMinor', l.amount_minor::text,
    'currency', l.currency::text,
    'feeType', l.fee_type,
    'memo', l.memo
  ) ORDER BY l.line_no), '[]'::jsonb)
    INTO v_lines
    FROM public.journal_line l
    JOIN public.financial_account a ON a.account_id = l.account_id
   WHERE l.journal_id = j.journal_id;

  RETURN jsonb_build_object(
    'journalId', j.journal_id::text,
    'digest', j.journal_digest::text,
    'draft', jsonb_build_object(
      'journalType', j.journal_type,
      'ownerScope', j.owner_scope,
      'tenantId', j.tenant_id::text,
      'currency', j.currency::text,
      'businessDate', j.business_date::text,
      'sourceEventId', j.source_event_id::text,
      'reversalOfJournalId', j.reversal_of_journal_id::text,
      'idempotencyScope', j.idempotency_scope,
      'idempotencyKey', j.idempotency_key,
      'lines', v_lines
    )
  );
END
$fn$;

-- ---------------------------------------------------------------------------
-- 9. Observation-only facts. MEMO accounts never enter journal_line.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.gcos_financial_record_observation(p_payload JSONB)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $fn$
DECLARE
  v_tenant TEXT := NULLIF(p_payload->>'tenantId', '');
BEGIN
  PERFORM public.gcos_financial_assert_owner_scope('TENANT', v_tenant);
  IF p_payload->>'accountCode' NOT LIKE '9%' THEN
    RAISE EXCEPTION 'FINANCIAL_OBSERVATION_ACCOUNT_INVALID' USING ERRCODE = '22023';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.financial_account a
     WHERE a.code = p_payload->>'accountCode'
       AND a.account_type = 'MEMO_OBSERVATION'
       AND a.status = 'ENABLED'
       AND a.posting_enabled = FALSE
  ) THEN
    RAISE EXCEPTION 'FINANCIAL_OBSERVATION_ACCOUNT_UNKNOWN' USING ERRCODE = '22023';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.financial_event e WHERE e.event_id = p_payload->>'sourceEventId'
  ) THEN
    RAISE EXCEPTION 'FINANCIAL_OBSERVATION_EVENT_MISSING' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.financial_observation (
    observation_id, owner_scope, tenant_id, account_code, source_event_id,
    amount_minor, currency, provider_reference, payload_sha256
  ) VALUES (
    substr(md5('financial-observation:' || (p_payload->>'sourceEventId') || ':' ||
              (p_payload->>'accountCode') || ':' || (p_payload->>'payloadSha256')), 1, 26),
    'TENANT', v_tenant::CHARACTER(26), p_payload->>'accountCode',
    (p_payload->>'sourceEventId')::CHARACTER(26),
    (p_payload->>'amountMinor')::BIGINT, (p_payload->>'currency')::CHARACTER(3),
    p_payload->>'providerReference', (p_payload->>'payloadSha256')::CHARACTER(64)
  )
  ON CONFLICT (observation_id) DO NOTHING;
END
$fn$;

-- ---------------------------------------------------------------------------
-- 10. Reversal state and account direction. Lock order after idempotency:
--     financial_reversal_state -> financial_event -> journal.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.gcos_financial_get_reversal_state(
  p_original_journal_id TEXT, p_currency TEXT, p_fee_type TEXT, p_for_update BOOLEAN
)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $fn$
DECLARE
  j public.journal%ROWTYPE;
  v public.financial_reversal_state%ROWTYPE;
BEGIN
  SELECT * INTO j FROM public.journal WHERE journal_id = p_original_journal_id;
  IF NOT FOUND THEN RETURN NULL; END IF;
  PERFORM public.gcos_financial_assert_owner_scope(j.owner_scope, j.tenant_id::text);

  IF p_for_update THEN
    SELECT * INTO v FROM public.financial_reversal_state
     WHERE original_journal_id = p_original_journal_id::CHARACTER(26)
       AND currency = p_currency::CHARACTER(3)
       AND fee_type = p_fee_type FOR UPDATE;
  ELSE
    SELECT * INTO v FROM public.financial_reversal_state
     WHERE original_journal_id = p_original_journal_id::CHARACTER(26)
       AND currency = p_currency::CHARACTER(3)
       AND fee_type = p_fee_type;
  END IF;
  IF NOT FOUND THEN RETURN NULL; END IF;

  RETURN jsonb_build_object(
    'originalJournalId', v.original_journal_id::text,
    'currency', v.currency::text,
    'Rcum', v.Rcum::text,
    'rBPrev', v.rBPrev::text,
    'rMPrev', v.rMPrev::text,
    'providerEvidenceDigest', v.provider_evidence_digest::text,
    'generation', v.generation,
    'roundingDeltaScaledB', v.rounding_delta_scaled_B::text,
    'roundingDeltaScaledM', v.rounding_delta_scaled_M::text
  );
END
$fn$;

CREATE OR REPLACE FUNCTION public.gcos_financial_upsert_reversal_state(p_payload JSONB)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $fn$
DECLARE
  v_journal_id TEXT := p_payload->>'originalJournalId';
  j public.journal%ROWTYPE;
BEGIN
  SELECT * INTO j FROM public.journal WHERE journal_id = v_journal_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'FINANCIAL_REVERSAL_JOURNAL_MISSING' USING ERRCODE = '22023';
  END IF;
  PERFORM public.gcos_financial_assert_owner_scope(j.owner_scope, j.tenant_id::text);

  INSERT INTO public.financial_reversal_state (
    original_journal_id, currency, fee_type, owner_scope, tenant_id,
    Rcum, rBPrev, rMPrev, provider_evidence_digest, generation,
    rounding_delta_scaled_B, rounding_delta_scaled_M
  ) VALUES (
    v_journal_id::CHARACTER(26), (p_payload->>'currency')::CHARACTER(3),
    p_payload->>'feeType', j.owner_scope, j.tenant_id,
    (p_payload->>'Rcum')::BIGINT, (p_payload->>'rBPrev')::BIGINT,
    (p_payload->>'rMPrev')::BIGINT,
    (p_payload->>'providerEvidenceDigest')::CHARACTER(64),
    (p_payload->>'generation')::INT,
    (p_payload->>'roundingDeltaScaledB')::BIGINT,
    (p_payload->>'roundingDeltaScaledM')::BIGINT
  )
  ON CONFLICT (original_journal_id, currency, fee_type) DO UPDATE
     SET Rcum = EXCLUDED.Rcum,
         rBPrev = EXCLUDED.rBPrev,
         rMPrev = EXCLUDED.rMPrev,
         provider_evidence_digest = EXCLUDED.provider_evidence_digest,
         generation = EXCLUDED.generation,
         rounding_delta_scaled_B = EXCLUDED.rounding_delta_scaled_B,
         rounding_delta_scaled_M = EXCLUDED.rounding_delta_scaled_M,
         updated_at = now()
   WHERE public.financial_reversal_state.generation < EXCLUDED.generation;
END
$fn$;

CREATE OR REPLACE FUNCTION public.gcos_financial_resolve_reversal_accounts(p_payload JSONB)
RETURNS TABLE(debit TEXT, credit TEXT)
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $fn$
DECLARE
  v_journal_id TEXT := p_payload->>'originalJournalId';
  j public.journal%ROWTYPE;
  v_delta BIGINT := (p_payload->>'delta')::BIGINT;
  v_ar BIGINT := (p_payload->>'arOutstandingMinor')::BIGINT;
  v_source TEXT := p_payload->>'providerFundSource';
  v_credit TEXT;
BEGIN
  SELECT * INTO j FROM public.journal WHERE journal_id = v_journal_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'FINANCIAL_REVERSAL_JOURNAL_MISSING' USING ERRCODE = '22023';
  END IF;
  PERFORM public.gcos_financial_assert_owner_scope(j.owner_scope, j.tenant_id::text);

  IF p_payload->>'providerRefundConfirmed' IS DISTINCT FROM 'true' OR v_delta <= 0 THEN
    RETURN QUERY SELECT 'NO_JOURNAL'::TEXT, 'NO_JOURNAL'::TEXT;
    RETURN;
  END IF;
  IF v_source = 'UNKNOWN' THEN
    RAISE EXCEPTION 'PROVIDER_FUND_SOURCE_UNKNOWN' USING ERRCODE = '22023';
  END IF;
  IF v_source = 'MERCHANT_PROCEEDS' THEN
    RAISE EXCEPTION 'GCOS_FEE_FROM_MERCHANT_PROCEEDS_NEEDS_POLICY' USING ERRCODE = '22023';
  END IF;
  IF v_ar < 0 THEN
    RAISE EXCEPTION 'AR_OUTSTANDING_UNKNOWN' USING ERRCODE = '22023';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.financial_account a
     WHERE a.code = p_payload->>'contraRevenueCode'
       AND a.status = 'ENABLED' AND a.posting_enabled = TRUE
  ) THEN
    RAISE EXCEPTION 'FINANCIAL_ACCOUNT_NOT_POSTABLE' USING ERRCODE = '22023';
  END IF;

  IF v_ar >= v_delta THEN
    v_credit := p_payload->>'originalArCode';
  ELSIF v_source = 'GCOS_SETTLEMENT_RECEIVABLE' THEN
    v_credit := COALESCE(NULLIF(p_payload->>'settlementReceivableCode', ''), '1300-GCOS-CASH-CLEARING');
  ELSE
    v_credit := '1300-GCOS-CASH-CLEARING';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.financial_account a
     WHERE a.code = v_credit
       AND a.status = 'ENABLED' AND a.posting_enabled = TRUE
  ) THEN
    RAISE EXCEPTION 'FINANCIAL_ACCOUNT_NOT_POSTABLE' USING ERRCODE = '22023';
  END IF;

  RETURN QUERY SELECT p_payload->>'contraRevenueCode', v_credit;
END
$fn$;

-- ---------------------------------------------------------------------------
-- 11. Audit and reconciliation. Differences are never auto-posted.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.gcos_financial_write_audit(p_payload JSONB)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $fn$
DECLARE
  v_tenant TEXT := NULLIF(p_payload->>'tenantId', '');
  v_owner TEXT := COALESCE(p_payload->>'ownerScope', CASE WHEN v_tenant IS NULL THEN 'PLATFORM' ELSE 'TENANT' END);
BEGIN
  PERFORM public.gcos_financial_assert_owner_scope(v_owner, v_tenant);
  INSERT INTO public.financial_audit_log (
    audit_id, owner_scope, tenant_id, actor_id, action, target_table,
    target_id, after_digest, reason_code, policy_version, request_id
  ) VALUES (
    substr(md5('financial-audit:' || coalesce(p_payload->>'auditId', '') || ':' ||
              (p_payload->>'targetTable') || ':' || (p_payload->>'targetId') || ':' ||
              (p_payload->>'afterDigest')), 1, 26),
    v_owner, v_tenant::CHARACTER(26), (p_payload->>'actorId')::CHARACTER(26),
    p_payload->>'action', p_payload->>'targetTable', p_payload->>'targetId',
    (p_payload->>'afterDigest')::CHARACTER(64), p_payload->>'reasonCode',
    (p_payload->>'policyVersion')::INT, p_payload->>'requestId'
  )
  ON CONFLICT (audit_id) DO NOTHING;
END
$fn$;

CREATE OR REPLACE FUNCTION public.gcos_financial_open_reconciliation(p_payload JSONB)
RETURNS TEXT
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $fn$
DECLARE
  v_tenant TEXT := NULLIF(p_payload->>'tenantId', '');
  v_owner TEXT := COALESCE(p_payload->>'ownerScope', CASE WHEN v_tenant IS NULL THEN 'PLATFORM' ELSE 'TENANT' END);
  v_case_id TEXT := p_payload->>'caseId';
BEGIN
  PERFORM public.gcos_financial_assert_owner_scope(v_owner, v_tenant);
  IF v_case_id IS NULL OR length(v_case_id) <> 26 THEN
    RAISE EXCEPTION 'FINANCIAL_RECONCILIATION_ID_INVALID' USING ERRCODE = '22023';
  END IF;
  IF jsonb_array_length(p_payload->'evidenceRefs') = 0 THEN
    RAISE EXCEPTION 'RECONCILIATION_EVIDENCE_MISSING' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.reconciliation_case (
    case_id, owner_scope, tenant_id, source_event_id, settlement_batch_id,
    expected_minor, actual_minor, difference_minor, currency, reason_code,
    status, evidence_refs
  ) VALUES (
    v_case_id::CHARACTER(26), v_owner, v_tenant::CHARACTER(26),
    NULLIF(p_payload->>'sourceEventId', '')::CHARACTER(26),
    NULLIF(p_payload->>'settlementBatchId', '')::CHARACTER(26),
    (p_payload->>'expectedMinor')::BIGINT, (p_payload->>'actualMinor')::BIGINT,
    (p_payload->>'differenceMinor')::BIGINT,
    (p_payload->>'currency')::CHARACTER(3), p_payload->>'reasonCode',
    'OPEN', COALESCE(p_payload->'evidenceRefs', '[]'::jsonb)
  );
  RETURN v_case_id;
END
$fn$;

-- ---------------------------------------------------------------------------
-- 12. Ownership and least privilege. No existing role/object is altered.
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  t RECORD;
BEGIN
  FOR t IN
    SELECT tablename FROM pg_tables
     WHERE schemaname = 'public'
       AND tablename IN (
         'financial_account','account_mapping_policy','financial_idempotency',
         'financial_event','financial_event_state_transition','journal',
         'journal_line','financial_observation','financial_operation',
         'financial_reversal_state','ledger_recovery_task',
         'settlement_report_batch','reconciliation_case','financial_audit_log')
  LOOP
    EXECUTE format('ALTER TABLE public.%I OWNER TO gcos_financial_owner', t.tablename);
    EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC, gcos_app, gcos_test_app', t.tablename);
  END LOOP;
END
$$;

DO $$
DECLARE
  f RECORD;
BEGIN
  FOR f IN
    SELECT p.oid::regprocedure AS sig
      FROM pg_proc p
      JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname = 'public'
       AND p.proname IN (
         'gcos_financial_platform_visible','gcos_financial_assert_tenant',
         'gcos_financial_assert_owner_scope','gcos_financial_immutable_guard',
         'gcos_financial_record_event','gcos_financial_get_event',
         'gcos_financial_transition_event','gcos_financial_idempotency_get',
         'gcos_financial_idempotency_insert','gcos_financial_idempotency_finalize',
         'gcos_financial_post_journal','gcos_financial_get_journal',
         'gcos_financial_record_observation','gcos_financial_get_reversal_state',
         'gcos_financial_upsert_reversal_state','gcos_financial_resolve_reversal_accounts',
         'gcos_financial_write_audit','gcos_financial_open_reconciliation')
  LOOP
    EXECUTE format('ALTER FUNCTION %s OWNER TO gcos_financial_owner', f.sig);
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, gcos_app, gcos_test_app, gcos_financial_platform_app', f.sig);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO gcos_app, gcos_financial_platform_app', f.sig);
  END LOOP;
END
$$;

-- RLS policies call these helpers under the caller, so they need bounded EXECUTE.
GRANT EXECUTE ON FUNCTION public.gcos_financial_platform_visible()
  TO gcos_app, gcos_test_app, gcos_financial_platform_app;
GRANT EXECUTE ON FUNCTION public.gcos_financial_assert_tenant(TEXT) TO gcos_app, gcos_test_app;
GRANT EXECUTE ON FUNCTION public.gcos_financial_assert_owner_scope(TEXT, TEXT)
  TO gcos_app, gcos_test_app, gcos_financial_platform_app;

COMMENT ON TABLE public.financial_event IS
  'Immutable financial fact. Current state is derived from append-only financial_event_state_transition.';
COMMENT ON TABLE public.journal IS
  'Immutable balanced journal. MEMO_OBSERVATION accounts never enter journal_line.';
COMMENT ON TABLE public.financial_reversal_state IS
  'Cumulative refund state; update is fenced by generation and locked before journal.';
COMMENT ON FUNCTION public.gcos_financial_platform_visible() IS
  'Fail-closed platform context: session_user membership plus app.financial_platform=1.';

COMMIT;
