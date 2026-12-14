-- GCOS Phase-1 internal platform completion: AUTH / ONB / SEC account security
-- and onboarding capability schema.
-- FILE CREATION ONLY -- NOT EXECUTED -- NO DATABASE CONNECTION.
-- This migration is deliberately NOT registered in any migration ledger control
-- file. Frozen migrations 0001-0029 remain byte-identical.
--
-- Scope (all INTERNAL_SIMULATION / no real Provider, no real funds):
--   * AUTH-001/002/005: consent capture, email verification tokens and password
--     reset tokens. Only SHA-256 token digests are persisted; raw tokens are
--     returned once to the (mock) delivery boundary and never logged.
--   * AUTH-003/004/007: session refresh rotation, TOTP MFA enrollment with
--     one-time recovery codes, account lockout/failed-attempt counters.
--   * AUTH-006/007 + SEC-005: append-only security/account audit events.
--   * ONB-001..005: merchant onboarding draft/submission, re-review/appeal,
--     provider onboarding status (DISPLAY ONLY, never grants capability),
--     product category admission policy.
--   * SEC-002/006: platform/merchant CSRF is code-level (double-submit), not DB.
--
-- Security model:
--   * app_user/app_session and the new AUTH token tables are GLOBAL identity
--     tables (no tenant_id, no RLS), reachable only by exact indexed keys and
--     always guarded in the service layer by actor ownership / server-derived
--     user id. No client-supplied user_id is accepted.
--   * Tenant-scoped ONB tables carry tenant_id with RLS ENABLE + FORCE and an
--     explicit tenant predicate in every adapter query.
--   * Append-only audit/history tables have no UPDATE/DELETE grant and a
--     BEFORE UPDATE OR DELETE guard trigger.
--   * NOTHING here grants payment, settlement, payout or Provider capability.
--     provider_onboarding_status is an observed status display only.

BEGIN;

-- ---------------------------------------------------------------------------
-- 0. Guards / helpers
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.gcos_phase1_append_only_guard()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $fn$
BEGIN
  RAISE EXCEPTION 'PHASE1_APPEND_ONLY_VIOLATION' USING ERRCODE = '42501';
END
$fn$;
REVOKE ALL ON FUNCTION public.gcos_phase1_append_only_guard() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.gcos_phase1_append_only_guard() TO gcos_app;

-- ---------------------------------------------------------------------------
-- 1. AUTH-001 consent capture (app_user additive columns)
-- ---------------------------------------------------------------------------
ALTER TABLE public.app_user
  ADD COLUMN IF NOT EXISTS consent_tos_version    TEXT,
  ADD COLUMN IF NOT EXISTS consent_privacy_version TEXT,
  ADD COLUMN IF NOT EXISTS consent_language       TEXT,
  ADD COLUMN IF NOT EXISTS consent_at             TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS email_verified_at      TIMESTAMPTZ;

-- AUTH-007 account lockout / failed-attempt state (additive, fail-closed).
ALTER TABLE public.app_user
  ADD COLUMN IF NOT EXISTS failed_login_attempts INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS locked_until          TIMESTAMPTZ;

-- ---------------------------------------------------------------------------
-- 2. AUTH-003 session refresh rotation (app_session additive columns)
-- ---------------------------------------------------------------------------
ALTER TABLE public.app_session
  ADD COLUMN IF NOT EXISTS refresh_token_hash TEXT,
  ADD COLUMN IF NOT EXISTS last_seen_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS replaced_by        CHAR(26);
CREATE UNIQUE INDEX IF NOT EXISTS app_session_refresh_uniq
  ON public.app_session(refresh_token_hash) WHERE refresh_token_hash IS NOT NULL;

-- ---------------------------------------------------------------------------
-- 3. AUTH-002 / AUTH-005 high-entropy one-time tokens (digests only)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.email_verification_token (
  id          CHAR(26) PRIMARY KEY,
  user_id     CHAR(26) NOT NULL REFERENCES public.app_user(id),
  email       TEXT     NOT NULL,
  token_hash  TEXT     NOT NULL UNIQUE,
  expires_at  TIMESTAMPTZ NOT NULL,
  used_at     TIMESTAMPTZ,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS email_verification_token_user_idx
  ON public.email_verification_token(user_id);

CREATE TABLE IF NOT EXISTS public.password_reset_token (
  id          CHAR(26) PRIMARY KEY,
  user_id     CHAR(26) NOT NULL REFERENCES public.app_user(id),
  token_hash  TEXT     NOT NULL UNIQUE,
  expires_at  TIMESTAMPTZ NOT NULL,
  used_at     TIMESTAMPTZ,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS password_reset_token_user_idx
  ON public.password_reset_token(user_id);

-- ---------------------------------------------------------------------------
-- 4. AUTH-004 TOTP MFA enrollment + one-time recovery codes
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.mfa_enrollment (
  id             CHAR(26) PRIMARY KEY,
  user_id        CHAR(26) NOT NULL UNIQUE REFERENCES public.app_user(id),
  secret_cipher  TEXT     NOT NULL,   -- AES-256-GCM ciphertext (base64)
  secret_iv      TEXT     NOT NULL,
  secret_tag     TEXT     NOT NULL,
  enabled        BOOLEAN  NOT NULL DEFAULT false,
  confirmed_at   TIMESTAMPTZ,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.mfa_recovery_code (
  id          CHAR(26) PRIMARY KEY,
  enrollment_id CHAR(26) NOT NULL REFERENCES public.mfa_enrollment(id) ON DELETE CASCADE,
  code_hash   TEXT     NOT NULL UNIQUE,
  used_at     TIMESTAMPTZ,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS mfa_recovery_code_enrollment_idx
  ON public.mfa_recovery_code(enrollment_id);

-- ---------------------------------------------------------------------------
-- 5. SEC-005 / AUTH-006/007 append-only security + account audit events
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.auth_security_event (
  id          CHAR(26) PRIMARY KEY,
  user_id     CHAR(26),             -- nullable: pre-auth events (failed login)
  event_type  TEXT     NOT NULL,    -- e.g. LOGIN_FAILED, MFA_CHANGED, ACCOUNT_LOCKED
  actor_id    CHAR(26),
  tenant_id   CHAR(26),
  ip_hash     TEXT,                 -- SHA-256 digest, never raw IP in audit rows
  result      TEXT     NOT NULL,    -- SUCCESS | DENIED | CHALLENGE | ERROR
  reason      TEXT,
  request_id  TEXT,
  metadata    JSONB    NOT NULL DEFAULT '{}'::jsonb,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- No password / token / signed URL / PAN fields exist in this table by design.
CREATE INDEX IF NOT EXISTS auth_security_event_user_idx ON public.auth_security_event(user_id);
CREATE INDEX IF NOT EXISTS auth_security_event_type_idx ON public.auth_security_event(event_type, created_at DESC);

CREATE TRIGGER auth_security_event_append_only
  BEFORE UPDATE OR DELETE ON public.auth_security_event
  FOR EACH ROW EXECUTE FUNCTION public.gcos_phase1_append_only_guard();

-- ---------------------------------------------------------------------------
-- 6. ONB-001/002/005 tenant-scoped onboarding + review/appeal events (RLS FORCE)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.merchant_onboarding (
  tenant_id       CHAR(26) PRIMARY KEY,
  status          TEXT NOT NULL DEFAULT 'draft'
                    CHECK (status IN ('draft','submitted','under_review','more_info',
                                      'approved','rejected','suspended','appeal')),
  legal_name      TEXT,
  business_type   TEXT,
  country_code    TEXT,
  public_profile  JSONB NOT NULL DEFAULT '{}'::jsonb,   -- public disclosure fields
  sensitive_ref   TEXT,          -- reference to encrypted identity objects, never raw PII
  submitted_at    TIMESTAMPTZ,
  version         INTEGER NOT NULL DEFAULT 1,
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.merchant_onboarding_event (
  id          CHAR(26) PRIMARY KEY,
  tenant_id   CHAR(26) NOT NULL,
  from_status TEXT,
  to_status   TEXT NOT NULL,
  actor_id    CHAR(26) NOT NULL,
  reason      TEXT NOT NULL,
  evidence_ref TEXT,
  version     INTEGER NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS merchant_onboarding_event_tenant_idx
  ON public.merchant_onboarding_event(tenant_id, created_at DESC);
CREATE TRIGGER merchant_onboarding_event_append_only
  BEFORE UPDATE OR DELETE ON public.merchant_onboarding_event
  FOR EACH ROW EXECUTE FUNCTION public.gcos_phase1_append_only_guard();

ALTER TABLE public.merchant_onboarding ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.merchant_onboarding FORCE  ROW LEVEL SECURITY;
ALTER TABLE public.merchant_onboarding_event ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.merchant_onboarding_event FORCE  ROW LEVEL SECURITY;

CREATE POLICY merchant_onboarding_isolation ON public.merchant_onboarding
  USING (tenant_id = public.gcos_tenant_id())
  WITH CHECK (tenant_id = public.gcos_tenant_id());
CREATE POLICY merchant_onboarding_event_isolation ON public.merchant_onboarding_event
  USING (tenant_id = public.gcos_tenant_id())
  WITH CHECK (tenant_id = public.gcos_tenant_id());

-- ---------------------------------------------------------------------------
-- 7. ONB-003 provider onboarding status (DISPLAY ONLY, tenant-scoped)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.provider_onboarding_status (
  tenant_id     CHAR(26) PRIMARY KEY,
  status        TEXT NOT NULL DEFAULT 'not_started'
                  CHECK (status IN ('not_started','in_progress','action_required',
                                    'pending_provider_review','enabled','restricted',
                                    'rejected','unknown')),
  status_source TEXT NOT NULL DEFAULT 'INTERNAL_SIMULATION',
  provider_ref  TEXT,
  updated_by    CHAR(26) NOT NULL,
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.provider_onboarding_status ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.provider_onboarding_status FORCE  ROW LEVEL SECURITY;
CREATE POLICY provider_onboarding_status_isolation ON public.provider_onboarding_status
  USING (tenant_id = public.gcos_tenant_id())
  WITH CHECK (tenant_id = public.gcos_tenant_id());
COMMENT ON TABLE public.provider_onboarding_status IS
  'Observed provider onboarding status for display only. Never grants payment/settlement/payout capability; GCOS approval != provider enabled.';

-- ---------------------------------------------------------------------------
-- 8. ONB-004 category admission policy (platform-managed, global read)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.product_category_policy (
  category_code TEXT PRIMARY KEY,
  status        TEXT NOT NULL CHECK (status IN ('allowed','restricted','review_required','prohibited')),
  policy_version TEXT NOT NULL,
  reason        TEXT,
  updated_by    CHAR(26) NOT NULL,
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------------
-- 9. Grants (least privilege; append-only tables have no UPDATE/DELETE)
-- ---------------------------------------------------------------------------
REVOKE ALL ON public.email_verification_token FROM PUBLIC;
REVOKE ALL ON public.password_reset_token FROM PUBLIC;
REVOKE ALL ON public.mfa_enrollment FROM PUBLIC;
REVOKE ALL ON public.mfa_recovery_code FROM PUBLIC;
REVOKE ALL ON public.auth_security_event FROM PUBLIC;
REVOKE ALL ON public.merchant_onboarding FROM PUBLIC;
REVOKE ALL ON public.merchant_onboarding_event FROM PUBLIC;
REVOKE ALL ON public.provider_onboarding_status FROM PUBLIC;
REVOKE ALL ON public.product_category_policy FROM PUBLIC;

GRANT SELECT, INSERT, UPDATE ON public.email_verification_token TO gcos_app;
GRANT SELECT, INSERT, UPDATE ON public.password_reset_token TO gcos_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.mfa_enrollment TO gcos_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.mfa_recovery_code TO gcos_app;
GRANT SELECT, INSERT ON public.auth_security_event TO gcos_app;          -- append-only
GRANT SELECT, INSERT, UPDATE ON public.merchant_onboarding TO gcos_app;
GRANT SELECT, INSERT ON public.merchant_onboarding_event TO gcos_app;    -- append-only
GRANT SELECT, INSERT, UPDATE ON public.provider_onboarding_status TO gcos_app;
GRANT SELECT, INSERT, UPDATE ON public.product_category_policy TO gcos_app;

COMMENT ON TABLE public.auth_security_event IS
  'Append-only account/security event log. No password/token/signed-URL/PAN columns by design; actor/action/result/reason/request-id captured.';
COMMENT ON TABLE public.merchant_onboarding IS
  'Merchant onboarding draft/submission with public/sensitive separation; review transitions recorded in append-only merchant_onboarding_event.';
COMMENT ON TABLE public.product_category_policy IS
  'Category admission policy; policy_version must be captured in order snapshots before publication/checkout.';

COMMIT;
