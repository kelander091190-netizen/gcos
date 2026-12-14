-- GCOS Phase 9 — auditable device-loss MFA recovery request state.
--
-- Internal-only. No real identity documents, no real email/SMS delivery.
-- The email verification token is stored as a SHA-256 digest only. A request
-- can never by itself disable MFA: it must be approved by a platform
-- OWNER/ADMIN with 'platform:account:recovery-approve' and completed with a
-- valid unused recovery code plus the matching email token. No DELETE grant
-- is given to gcos_app; recovery records are append/status-only.

BEGIN;

CREATE TABLE IF NOT EXISTS public.mfa_recovery_request (
  id                CHAR(26) PRIMARY KEY,
  user_id           CHAR(26) NOT NULL REFERENCES public.app_user(id),
  email_token_hash  CHAR(64) NOT NULL,
  status            TEXT NOT NULL DEFAULT 'PENDING_MANUAL_REVIEW'
                    CHECK (status IN ('PENDING_MANUAL_REVIEW','APPROVED','REJECTED','COMPLETED','EXPIRED')),
  reviewer_user_id  CHAR(26),
  reviewer_role     TEXT,
  review_reason     TEXT,
  evidence_ref      TEXT,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  reviewed_at       TIMESTAMPTZ,
  completed_at      TIMESTAMPTZ,
  expires_at        TIMESTAMPTZ NOT NULL
);

CREATE INDEX IF NOT EXISTS mfa_recovery_request_user_idx
  ON public.mfa_recovery_request (user_id, status, created_at DESC);

COMMENT ON TABLE public.mfa_recovery_request IS
  'Phase 9 device-loss MFA recovery workflow; digest-only tokens, manual platform approval, no raw identity material.';

REVOKE ALL ON public.mfa_recovery_request FROM PUBLIC;
GRANT SELECT, INSERT, UPDATE ON public.mfa_recovery_request TO gcos_app;
GRANT SELECT, INSERT, UPDATE ON public.mfa_recovery_request TO gcos_test_app;

COMMIT;
