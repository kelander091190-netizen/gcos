-- GCOS S1 Guest Principal claim and identity linkage
-- FILE CREATION ONLY — NOT EXECUTED — NO DATABASE CONNECTION
-- Authorised by GCOS-MVP05-S1-BUYER-GUEST-SESSION-IMPLEMENTATION-AUTHORIZED-001.
-- Frozen migrations and the migration ledger are intentionally untouched.
--
-- Exact-key trust domain. No transaction table is modified and no hard delete
-- grant is introduced. One buyer_ref may bind to at most one app_user_id;
-- one app_user_id may link multiple independently verified Guest Principals (D-8).

BEGIN;

CREATE TABLE IF NOT EXISTS public.buyer_identity_link (
  id                  CHAR(26)     PRIMARY KEY,
  app_user_id         CHAR(26)     NOT NULL REFERENCES public.app_user(id),
  buyer_ref           TEXT         NOT NULL UNIQUE,
  verified_at         TIMESTAMPTZ  NOT NULL,
  verification_method TEXT         NOT NULL,
  created_at          TIMESTAMPTZ  NOT NULL DEFAULT now(),
  CONSTRAINT buyer_identity_link_ref_chk
    CHECK (buyer_ref ~ '^guest_[0-9A-HJKMNP-TV-Z]{26}$'),
  CONSTRAINT buyer_identity_link_method_chk
    CHECK (verification_method IN ('EMAIL_CODE', 'CLAIM_TOKEN'))
);

CREATE INDEX IF NOT EXISTS buyer_identity_link_user_idx
  ON public.buyer_identity_link (app_user_id);

CREATE TABLE IF NOT EXISTS public.claim_token (
  id              CHAR(26)     PRIMARY KEY,
  token_hash      CHAR(64)     NOT NULL UNIQUE,
  code_hash       CHAR(64)     NOT NULL,
  buyer_ref       TEXT         NOT NULL,
  order_no        TEXT         NOT NULL,
  attempt_count   INTEGER      NOT NULL DEFAULT 0,
  expires_at      TIMESTAMPTZ  NOT NULL,
  code_expires_at TIMESTAMPTZ  NOT NULL,
  used_at         TIMESTAMPTZ  NULL,
  revoked_at      TIMESTAMPTZ  NULL,
  created_at      TIMESTAMPTZ  NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ  NOT NULL DEFAULT now(),
  CONSTRAINT claim_token_hash_chk CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  CONSTRAINT claim_token_code_hash_chk CHECK (code_hash ~ '^[0-9a-f]{64}$'),
  CONSTRAINT claim_token_ref_chk CHECK (buyer_ref ~ '^guest_[0-9A-HJKMNP-TV-Z]{26}$'),
  CONSTRAINT claim_token_order_chk CHECK (length(order_no) BETWEEN 1 AND 128),
  CONSTRAINT claim_token_attempt_chk CHECK (attempt_count >= 0 AND attempt_count <= 5),
  CONSTRAINT claim_token_ttl_chk
    CHECK (code_expires_at > created_at AND code_expires_at <= expires_at AND expires_at > created_at)
);

CREATE INDEX IF NOT EXISTS claim_token_order_idx ON public.claim_token (order_no);
CREATE INDEX IF NOT EXISTS claim_token_buyer_idx ON public.claim_token (buyer_ref);

REVOKE ALL ON public.buyer_identity_link FROM PUBLIC;
REVOKE ALL ON public.claim_token FROM PUBLIC;

-- No UPDATE/DELETE on identity links: binding is immutable and never hard-deleted.
GRANT SELECT, INSERT ON public.buyer_identity_link TO gcos_app;
GRANT SELECT, INSERT, UPDATE (attempt_count, used_at, revoked_at, updated_at)
  ON public.claim_token TO gcos_app;

COMMIT;
