-- GCOS Commercial V1 Phase 2 · 0026 commercial_v1_operations — UP
--
-- Authority: GCOS-COMMERCIAL-V1-PHASE2-IMPLEMENTATION-001 (founder approved D-1..D-5)
-- Scope (D-1 minimal): M26-A independent merchant_review, M26-B two ledger
-- platform list functions, M26-C six platform permission bits + two refund
-- reader _v2 functions. M26-D (mock refund no-authoritative-evidence) is a
-- SOURCE/UI policy only — no SQL in this migration.
--
-- FROZEN BOUNDARY: does not modify 0001-0025, the authoritative V2 control SQL
-- or baseline extension, PAY-SM/PAY-EI, or DR-REF decisions. Roles from 0024
-- (gcos_financial_*) and 0025 (gcos_refund_*) are left untouched.
--
-- RLS DESIGN NOTE (resolves decision-package UNKNOWN #5):
--   financial_event / journal (0024) and refund_request (0025) are ENABLE+FORCE
--   RLS. Their platform visibility helpers depend on session_user membership
--   plus a GUC (app.financial_platform / app.refund_platform). The Phase 2
--   reader path is token-hash DEFINER (D-5), which does not set that GUC. This
--   migration therefore introduces ONE dedicated NOLOGIN BYPASSRLS DEFINER
--   owner for the new read/audit functions. gcos_app is NOT a member of it and
--   gets only bounded EXECUTE on whitelist-projection functions. No LOGIN
--   reader role and no new connection pool are created (D-5).
--
-- AUDIT NOTE: gcos_financial_write_audit() requires PLATFORM scope +
--   gcos_financial_platform_visible() (session_user reader + GUC), so it cannot
--   be called from a token-hash DEFINER function. This migration writes the
--   MERCHANT_REVIEW_DECIDE audit line directly into public.financial_audit_log
--   via a dedicated BYPASSRLS DEFINER helper with the same audit_id derivation
--   as 0024, owner_scope=PLATFORM, tenant_id=NULL (tenant id in target_id).

BEGIN;

-- ---------------------------------------------------------------------------
-- 0. Dedicated DEFINER owner (NOLOGIN, BYPASSRLS). No LOGIN reader role.
-- ---------------------------------------------------------------------------
DO $role$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'gcos_commercial_v1_definer') THEN
    CREATE ROLE gcos_commercial_v1_definer NOLOGIN NOSUPERUSER NOCREATEDB
      NOCREATEROLE NOREPLICATION BYPASSRLS NOINHERIT;
  END IF;
END
$role$;

-- Fail closed if an ordinary application role could inherit the definer.
DO $guard$
BEGIN
  IF EXISTS (
    SELECT 1
      FROM pg_catalog.pg_auth_members m
      JOIN pg_catalog.pg_roles r ON r.oid = m.roleid
      JOIN pg_catalog.pg_roles s ON s.oid = m.member
     WHERE r.rolname = 'gcos_commercial_v1_definer'
       AND s.rolname IN ('gcos_app', 'gcos_test_app', 'public')
  ) THEN
    RAISE EXCEPTION 'COMMERCIAL_V1_0026_PRECONDITION_FAILED: definer granted to app role'
      USING ERRCODE = '55000';
  END IF;
END
$guard$;

GRANT USAGE ON SCHEMA public TO gcos_commercial_v1_definer;

-- Minimum table SELECT for the BYPASSRLS DEFINER (never granted to gcos_app).
GRANT SELECT ON public.financial_event, public.journal TO gcos_commercial_v1_definer;
GRANT SELECT ON public.refund_request TO gcos_commercial_v1_definer;
-- The MERCHANT_REVIEW_DECIDE audit helper (§1b) writes an append-only PLATFORM
-- line directly. BYPASSRLS alone does not grant table-level INSERT; and the
-- ON CONFLICT arbiter check on this FORCE-RLS table additionally needs SELECT.
GRANT SELECT, INSERT ON public.financial_audit_log TO gcos_commercial_v1_definer;

-- The DEFINER must be able to call the platform gate it relies on.
GRANT EXECUTE ON FUNCTION public.gcos_platform_require(TEXT, TEXT)
  TO gcos_commercial_v1_definer;

-- ---------------------------------------------------------------------------
-- 1. M26-A — merchant KYB review state (independent of tenant_status)
-- ---------------------------------------------------------------------------
DO $enum$
BEGIN
  CREATE TYPE public.merchant_review_state AS ENUM
    ('NOT_SUBMITTED', 'PENDING', 'APPROVED', 'REJECTED', 'NEEDS_INFO');
EXCEPTION WHEN duplicate_object THEN NULL;
END
$enum$;

CREATE TABLE IF NOT EXISTS public.merchant_review (
  tenant_id         CHAR(26) PRIMARY KEY REFERENCES public.tenant(id),
  state             public.merchant_review_state NOT NULL DEFAULT 'NOT_SUBMITTED',
  reason_code       TEXT,
  reviewer_user_id  CHAR(26),
  reviewed_at       TIMESTAMPTZ,
  policy_version    INT NOT NULL DEFAULT 1,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.merchant_review ENABLE  ROW LEVEL SECURITY;
ALTER TABLE public.merchant_review FORCE   ROW LEVEL SECURITY;
ALTER TABLE public.merchant_review OWNER TO gcos_commercial_v1_definer;

DROP POLICY IF EXISTS merchant_review_tenant_isolation ON public.merchant_review;
CREATE POLICY merchant_review_tenant_isolation ON public.merchant_review
  USING (tenant_id = public.gcos_tenant_id())
  WITH CHECK (tenant_id = public.gcos_tenant_id());

COMMENT ON TABLE public.merchant_review IS
  'Independent KYB review state. APPROVED never auto-activates tenant.status.';

-- Seed one NOT_SUBMITTED row per existing, non-deleted tenant (idempotent).
INSERT INTO public.merchant_review (tenant_id, state, policy_version)
SELECT t.id, 'NOT_SUBMITTED', 1
  FROM public.tenant t
 WHERE t.deleted_at IS NULL
ON CONFLICT (tenant_id) DO NOTHING;

-- Merchants may read their own single row under RLS. No table write grant.
GRANT SELECT ON public.merchant_review TO gcos_app, gcos_test_app;

-- ---------------------------------------------------------------------------
-- 1b. Dedicated audit helper (BYPASSRLS DEFINER) for MERCHANT_REVIEW_DECIDE
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.gcos_commercial_v1_write_audit(p_payload JSONB)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $fn$
DECLARE
  v_action TEXT := p_payload->>'action';
  v_target TEXT := p_payload->>'targetId';
  v_digest TEXT := p_payload->>'afterDigest';
BEGIN
  IF v_action IS NULL OR length(v_action) = 0 THEN
    RAISE EXCEPTION 'COMMERCIAL_V1_AUDIT_ACTION_INVALID' USING ERRCODE = '22023';
  END IF;
  INSERT INTO public.financial_audit_log (
    audit_id, owner_scope, tenant_id, actor_id, action, target_table,
    target_id, after_digest, reason_code, policy_version, request_id
  ) VALUES (
    substr(md5('financial-audit:commercial-v1:' || coalesce(p_payload->>'auditId', '') || ':' ||
              (p_payload->>'targetTable') || ':' || coalesce(v_target, '') || ':' ||
              coalesce(v_digest, '')), 1, 26),
    'PLATFORM', NULL::CHARACTER(26), (p_payload->>'actorId')::CHARACTER(26),
    v_action, p_payload->>'targetTable', v_target,
    NULLIF(v_digest, '')::CHARACTER(64), p_payload->>'reasonCode',
    coalesce((p_payload->>'policyVersion')::INT, 1), p_payload->>'requestId'
  )
  ON CONFLICT (audit_id) DO NOTHING;
END
$fn$;

-- ---------------------------------------------------------------------------
-- 1c. M26-A DEFINER functions — token-hash gated, whitelist projection
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.gcos_platform_merchant_review_list(
  p_token_hash TEXT, p_limit INT DEFAULT 100
)
RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $fn$
DECLARE
  v_actor CHAR(26);
  v_cap   INT;
  v       JSONB;
BEGIN
  v_actor := public.gcos_platform_require(p_token_hash, 'platform:merchant:read');
  v_cap := LEAST(GREATEST(coalesce(p_limit, 100), 1), 500);

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
      'tenantId', r.tenant_id::text,
      'state', r.state::text,
      'reasonCode', r.reason_code,
      'reviewerUserId', r.reviewer_user_id::text,
      'reviewedAt', r.reviewed_at::text,
      'policyVersion', r.policy_version,
      'createdAt', r.created_at::text,
      'updatedAt', r.updated_at::text
    ) ORDER BY r.updated_at DESC), '[]'::jsonb)
    INTO v
    FROM (
      SELECT * FROM public.merchant_review ORDER BY updated_at DESC LIMIT v_cap
    ) r;
  RETURN v;
END
$fn$;

CREATE OR REPLACE FUNCTION public.gcos_platform_merchant_review_decide(
  p_token_hash TEXT,
  p_tenant_id CHAR(26),
  p_decision TEXT,
  p_reason_code TEXT,
  p_reviewer_user_id CHAR(26)
)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $fn$
DECLARE
  v_actor CHAR(26);
  v_cur   public.merchant_review_state;
  v_next  public.merchant_review_state;
BEGIN
  v_actor := public.gcos_platform_require(p_token_hash, 'platform:merchant:suspend');

  IF p_tenant_id IS NULL OR length(p_tenant_id::text) <> 26 THEN
    RAISE EXCEPTION 'COMMERCIAL_V1_REVIEW_TENANT_INVALID' USING ERRCODE = '42501';
  END IF;
  IF p_reviewer_user_id IS NOT NULL AND p_reviewer_user_id <> v_actor THEN
    RAISE EXCEPTION 'COMMERCIAL_V1_REVIEW_ACTOR_MISMATCH' USING ERRCODE = '42501';
  END IF;
  IF p_decision IS NULL OR upper(p_decision) NOT IN
       ('PENDING','APPROVED','REJECTED','NEEDS_INFO') THEN
    RAISE EXCEPTION 'COMMERCIAL_V1_REVIEW_DECISION_INVALID' USING ERRCODE = '22023';
  END IF;
  v_next := upper(p_decision)::public.merchant_review_state;

  SELECT state INTO v_cur FROM public.merchant_review WHERE tenant_id = p_tenant_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'COMMERCIAL_V1_REVIEW_TENANT_UNKNOWN' USING ERRCODE = '42501';
  END IF;

  -- State transition whitelist. Terminal states (APPROVED/REJECTED) are immutable.
  IF v_cur = 'NOT_SUBMITTED' AND v_next = 'PENDING' THEN
    NULL;
  ELSIF v_cur = 'PENDING' AND v_next IN ('APPROVED','REJECTED','NEEDS_INFO') THEN
    NULL;
  ELSIF v_cur = 'NEEDS_INFO' AND v_next = 'PENDING' THEN
    NULL;
  ELSE
    RAISE EXCEPTION 'COMMERCIAL_V1_REVIEW_TRANSITION_INVALID: %->%', v_cur, v_next
      USING ERRCODE = '40001';
  END IF;

  UPDATE public.merchant_review
     SET state = v_next,
         reason_code = NULLIF(p_reason_code, ''),
         reviewer_user_id = v_actor,
         reviewed_at = now(),
         updated_at = now()
   WHERE tenant_id = p_tenant_id;

  PERFORM public.gcos_commercial_v1_write_audit(jsonb_build_object(
    'auditId', 'review:' || p_tenant_id::text || ':' || v_next::text || ':' ||
               to_char(now() AT TIME ZONE 'UTC', 'YYYYMMDDHH24MISSUS'),
    'actorId', v_actor::text,
    'action', 'MERCHANT_REVIEW_DECIDE',
    'targetTable', 'merchant_review',
    'targetId', p_tenant_id::text,
    'policyVersion', 1
  ));

  RETURN jsonb_build_object(
    'tenantId', p_tenant_id::text,
    'state', v_next::text,
    'reviewerUserId', v_actor::text,
    'reviewedAt', now()::text
  );
END
$fn$;

-- ---------------------------------------------------------------------------
-- 2. M26-B — Ledger platform list functions (fixed projection, cursor paging)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.gcos_financial_platform_list_events(
  p_token_hash TEXT,
  p_tenant_id CHAR(26) DEFAULT NULL,
  p_limit INT DEFAULT 100,
  p_after TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $fn$
DECLARE
  v_cap INT;
  v     JSONB;
BEGIN
  PERFORM public.gcos_platform_require(p_token_hash, 'platform:ledger:read');
  v_cap := LEAST(GREATEST(coalesce(p_limit, 100), 1), 500);

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
      'eventId', e.event_id::text,
      'tenantId', e.tenant_id::text,
      'ownerScope', e.owner_scope,
      'eventType', e.event_type,
      'sourceDomain', e.source_domain,
      'externalReference', e.external_reference,
      'digest', e.first_digest::text,
      'amountMinor', e.amount_minor::text,
      'currency', e.currency::text,
      'recordedState', e.recorded_state,
      'policyVersion', e.policy_version,
      'effectiveAt', e.effective_at::text
    ) ORDER BY e.event_id), '[]'::jsonb)
    INTO v
    FROM (
      SELECT * FROM public.financial_event fe
       WHERE (p_tenant_id IS NULL OR fe.tenant_id = p_tenant_id)
         AND (p_after IS NULL OR fe.event_id::text > p_after)
       ORDER BY fe.event_id
       LIMIT v_cap
    ) e;
  RETURN v;
END
$fn$;

CREATE OR REPLACE FUNCTION public.gcos_financial_platform_list_journals(
  p_token_hash TEXT,
  p_tenant_id CHAR(26) DEFAULT NULL,
  p_limit INT DEFAULT 100,
  p_after TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $fn$
DECLARE
  v_cap INT;
  v     JSONB;
BEGIN
  PERFORM public.gcos_platform_require(p_token_hash, 'platform:ledger:read');
  v_cap := LEAST(GREATEST(coalesce(p_limit, 100), 1), 500);

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
      'journalId', j.journal_id::text,
      'tenantId', j.tenant_id::text,
      'ownerScope', j.owner_scope,
      'journalType', j.journal_type,
      'currency', j.currency::text,
      'businessDate', j.business_date::text,
      'postedAt', j.posted_at::text,
      'sourceEventId', j.source_event_id::text,
      'reversalOfJournalId', j.reversal_of_journal_id::text,
      'journalDigest', j.journal_digest::text
    ) ORDER BY j.journal_id), '[]'::jsonb)
    INTO v
    FROM (
      SELECT * FROM public.journal jr
       WHERE (p_tenant_id IS NULL OR jr.tenant_id = p_tenant_id)
         AND (p_after IS NULL OR jr.journal_id::text > p_after)
       ORDER BY jr.journal_id
       LIMIT v_cap
    ) j;
  RETURN v;
END
$fn$;

-- ---------------------------------------------------------------------------
-- 3. M26-C — six platform permission bits (D-2 FINAL matrix)
--    refund:resolve is OWNER/ADMIN ONLY (founder final revision overrides the
--    older decision-package draft that granted it to SUPPORT).
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.gcos_platform_role_permissions(p_role platform_role_name)
RETURNS TEXT[]
LANGUAGE sql IMMUTABLE SET search_path = public AS $$
  SELECT CASE p_role
    WHEN 'PLATFORM_OWNER' THEN ARRAY[
      'platform:dashboard:read','platform:merchant:read','platform:store:read',
      'platform:product:read','platform:order:read','platform:merchant:suspend',
      'platform:audit:read','platform:role:manage',
      'platform:refund:read','platform:refund:decide','platform:refund:submit',
      'platform:refund:resolve','platform:ledger:read','platform:risk:read']
    WHEN 'PLATFORM_ADMIN' THEN ARRAY[
      'platform:dashboard:read','platform:merchant:read','platform:store:read',
      'platform:product:read','platform:order:read','platform:merchant:suspend',
      'platform:audit:read',
      'platform:refund:read','platform:refund:decide','platform:refund:submit',
      'platform:refund:resolve','platform:ledger:read','platform:risk:read']
    WHEN 'PLATFORM_SUPPORT' THEN ARRAY[
      'platform:dashboard:read','platform:merchant:read','platform:store:read',
      'platform:product:read','platform:order:read','platform:merchant:suspend',
      'platform:refund:read','platform:refund:decide','platform:refund:submit',
      'platform:risk:read']
    WHEN 'PLATFORM_VIEWER' THEN ARRAY[
      'platform:dashboard:read','platform:merchant:read','platform:store:read',
      'platform:product:read','platform:order:read',
      'platform:refund:read','platform:risk:read']
    ELSE ARRAY[]::TEXT[]
  END::TEXT[];
$$;

-- ---------------------------------------------------------------------------
-- 4. M26-C — refund reader _v2 (token-hash gate + 0025 fail-closed output)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.gcos_refund_platform_get_v2(
  p_token_hash TEXT, p_refund_id CHAR(26)
)
RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $fn$
DECLARE
  v JSONB;
BEGIN
  PERFORM public.gcos_platform_require(p_token_hash, 'platform:refund:read');
  IF p_refund_id IS NULL OR length(p_refund_id::text) <> 26 THEN
    RAISE EXCEPTION 'REFUND_PLATFORM_CONTEXT_REQUIRED' USING ERRCODE = '42501';
  END IF;
  SELECT jsonb_build_object(
      'refundId', r.refund_id::text,
      'tenantId', r.tenant_id::text,
      'orderId', r.order_id::text,
      'orderNo', r.order_no,
      'amountMinor', r.amount_minor::text,
      'principalMinor', r.principal_minor::text,
      'currency', r.currency::text,
      'status', r.status,
      'generation', r.generation,
      'ledgerStatus', r.ledger_status,
      'providerStatus', r.provider_status,
      'evidenceDigest', r.evidence_digest::text,
      'createdAt', r.created_at::text,
      'updatedAt', r.updated_at::text
    ) INTO v
    FROM public.refund_request r WHERE r.refund_id = p_refund_id;
  RETURN v;
END
$fn$;

CREATE OR REPLACE FUNCTION public.gcos_refund_platform_list_v2(
  p_token_hash TEXT,
  p_tenant_id CHAR(26) DEFAULT NULL,
  p_limit INT DEFAULT 100,
  p_after TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $fn$
DECLARE
  v_cap INT;
  v     JSONB;
BEGIN
  PERFORM public.gcos_platform_require(p_token_hash, 'platform:refund:read');
  v_cap := LEAST(GREATEST(coalesce(p_limit, 100), 1), 500);

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
      'refundId', r.refund_id::text,
      'tenantId', r.tenant_id::text,
      'orderId', r.order_id::text,
      'orderNo', r.order_no,
      'amountMinor', r.amount_minor::text,
      'principalMinor', r.principal_minor::text,
      'currency', r.currency::text,
      'status', r.status,
      'generation', r.generation,
      'ledgerStatus', r.ledger_status,
      'providerStatus', r.provider_status,
      'evidenceDigest', r.evidence_digest::text,
      'createdAt', r.created_at::text
    ) ORDER BY r.refund_id), '[]'::jsonb)
    INTO v
    FROM (
      SELECT * FROM public.refund_request rr
       WHERE (p_tenant_id IS NULL OR rr.tenant_id = p_tenant_id)
         AND (p_after IS NULL OR rr.refund_id::text > p_after)
       ORDER BY rr.refund_id
       LIMIT v_cap
    ) r;
  RETURN v;
END
$fn$;

-- ---------------------------------------------------------------------------
-- 5. ACL — exact owner + REVOKE PUBLIC + bounded GRANT
-- ---------------------------------------------------------------------------
DO $acl$
DECLARE
  f RECORD;
BEGIN
  FOR f IN
    SELECT p.oid::regprocedure AS sig
      FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname = 'public'
       AND p.proname IN (
         'gcos_commercial_v1_write_audit',
         'gcos_platform_merchant_review_list',
         'gcos_platform_merchant_review_decide',
         'gcos_financial_platform_list_events',
         'gcos_financial_platform_list_journals',
         'gcos_refund_platform_get_v2',
         'gcos_refund_platform_list_v2')
  LOOP
    EXECUTE format('ALTER FUNCTION %s OWNER TO gcos_commercial_v1_definer', f.sig);
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, gcos_test_app, gcos_financial_platform_app, gcos_refund_platform_app', f.sig);
  END LOOP;
END
$acl$;

GRANT EXECUTE ON FUNCTION public.gcos_platform_merchant_review_list(TEXT, INT),
  public.gcos_platform_merchant_review_decide(TEXT, CHAR(26), TEXT, TEXT, CHAR(26)),
  public.gcos_financial_platform_list_events(TEXT, CHAR(26), INT, TEXT),
  public.gcos_financial_platform_list_journals(TEXT, CHAR(26), INT, TEXT),
  public.gcos_refund_platform_get_v2(TEXT, CHAR(26)),
  public.gcos_refund_platform_list_v2(TEXT, CHAR(26), INT, TEXT)
  TO gcos_app, gcos_test_app;

COMMENT ON FUNCTION public.gcos_platform_role_permissions(platform_role_name) IS
  'Commercial V1 Phase 2: six Phase 2 bits appended; refund:resolve is OWNER/ADMIN only.';
COMMENT ON FUNCTION public.gcos_financial_platform_list_events(TEXT, CHAR(26), INT, TEXT) IS
  'Token-hash gated ledger event list. Fixed projection; no journal_line detail.';
COMMENT ON FUNCTION public.gcos_refund_platform_list_v2(TEXT, CHAR(26), INT, TEXT) IS
  'Token-hash gated refund reader v2; 0025 reader signatures are unchanged.';

COMMIT;
