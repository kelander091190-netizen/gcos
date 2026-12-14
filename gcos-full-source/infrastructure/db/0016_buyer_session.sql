-- GCOS S1 Buyer / Guest Session
-- FILE CREATION ONLY — NOT EXECUTED — NO DATABASE CONNECTION
-- Authorised by GCOS-MVP05-S1-BUYER-GUEST-SESSION-IMPLEMENTATION-AUTHORIZED-001.
-- Frozen migrations and the migration ledger are intentionally untouched.
--
-- Security model: credential and audit tables are exact-key trust domains,
-- equivalent to app_session/order_access. They carry no tenant_id and no RLS;
-- application code must only access them by unique digest or exact resource id.
-- expires_at is deliberately NOT in the UPDATE grant: absolute expiry cannot be
-- extended by the application role.

BEGIN;

CREATE TABLE IF NOT EXISTS public.buyer_session (
  id                CHAR(26)     PRIMARY KEY,
  token_hash        CHAR(64)     NOT NULL UNIQUE,
  csrf_hash         CHAR(64)     NOT NULL,
  buyer_ref         TEXT         NOT NULL,
  app_user_id       CHAR(26)     NULL REFERENCES public.app_user(id),
  email             TEXT         NULL,
  email_verified_at TIMESTAMPTZ  NULL,
  risk_state        TEXT         NOT NULL DEFAULT 'active',
  expires_at        TIMESTAMPTZ  NOT NULL,
  last_seen_at      TIMESTAMPTZ  NOT NULL DEFAULT now(),
  revoked_at        TIMESTAMPTZ  NULL,
  created_at        TIMESTAMPTZ  NOT NULL DEFAULT now(),
  updated_at        TIMESTAMPTZ  NOT NULL DEFAULT now(),
  CONSTRAINT buyer_session_token_hash_chk CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  CONSTRAINT buyer_session_csrf_hash_chk CHECK (csrf_hash ~ '^[0-9a-f]{64}$'),
  CONSTRAINT buyer_session_ref_chk CHECK (buyer_ref ~ '^guest_[0-9A-HJKMNP-TV-Z]{26}$'),
  CONSTRAINT buyer_session_risk_chk CHECK (risk_state IN ('active', 'review', 'blocked'))
);

CREATE INDEX IF NOT EXISTS buyer_session_buyer_ref_idx
  ON public.buyer_session (buyer_ref);
CREATE INDEX IF NOT EXISTS buyer_session_app_user_idx
  ON public.buyer_session (app_user_id);

CREATE TABLE IF NOT EXISTS public.buyer_claim_rate (
  scope       TEXT        NOT NULL,
  scope_key   TEXT        NOT NULL,
  bucket_start TIMESTAMPTZ NOT NULL,
  count       INTEGER     NOT NULL DEFAULT 1,
  PRIMARY KEY (scope, scope_key, bucket_start),
  CONSTRAINT buyer_claim_rate_scope_chk CHECK (scope IN ('order', 'ip')),
  CONSTRAINT buyer_claim_rate_count_chk CHECK (count > 0 AND count <= 100)
);

CREATE TABLE IF NOT EXISTS public.buyer_audit_log (
  id              CHAR(26)     PRIMARY KEY,
  actor_buyer_ref TEXT         NULL,
  action_type     TEXT         NOT NULL,
  target_type     TEXT         NOT NULL,
  target_id       TEXT         NOT NULL,
  result          TEXT         NOT NULL,
  reason          TEXT         NULL,
  created_at      TIMESTAMPTZ  NOT NULL DEFAULT now(),
  CONSTRAINT buyer_audit_log_result_chk CHECK (result IN ('success', 'failed', 'conflict'))
);

REVOKE ALL ON public.buyer_session FROM PUBLIC;
REVOKE ALL ON public.buyer_claim_rate FROM PUBLIC;
REVOKE ALL ON public.buyer_audit_log FROM PUBLIC;

GRANT SELECT, INSERT ON public.buyer_session TO gcos_app;
GRANT UPDATE (
  last_seen_at, revoked_at, app_user_id, email, email_verified_at, risk_state, updated_at
) ON public.buyer_session TO gcos_app;

GRANT SELECT, INSERT, UPDATE (count) ON public.buyer_claim_rate TO gcos_app;
-- Append-only: gcos_app has no UPDATE or DELETE on buyer_audit_log.
GRANT SELECT, INSERT ON public.buyer_audit_log TO gcos_app;

COMMIT;
