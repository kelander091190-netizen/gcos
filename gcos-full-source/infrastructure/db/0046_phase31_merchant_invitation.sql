-- GCOS Phase31 0046 UP — merchant invitation + append-only invitation events.
-- FILE CREATION ONLY — NOT EXECUTED — NO PRODUCTION CONNECTION.
--
-- Scope discipline:
--   * Additive to 0001-0045. No frozen migration (0006/0013/0014/0014a/0015/
--     0023/0028/0030/0042/0043/0044/0045) is modified.
--   * No payment status machine, payment.ts/webhook.ts/amount.ts, intent
--     whitelist or refund semantics is touched. No money amount is stored.
--   * IDENTITY_ENTITY_ALIGNMENT_POLICY_001: identity belongs to the Identity
--     domain. This migration DOES NOT create identity_account / identity_entity
--     or any other identity table in the merchant/ops domain. inviter_id and
--     invitee_identity_ref reference the existing identity primary key
--     public.app_user(id) (0001) only. Tenant boundary stays tenant_id.
--   * membership.role (0001 membership_role enum) is the frozen authority.
--     Invitation target role is stored as TEXT whose CHECK maps 1:1 to the
--     existing MERCHANT_STAFF / MERCHANT_FINANCE values; no enum is created,
--     altered or redefined here.
--
-- Tables / RLS:
--   * merchant_invitation       — mutable lifecycle state; tenant_id NOT NULL,
--                                 ENABLE + FORCE RLS, SELECT/INSERT/UPDATE.
--   * merchant_invitation_event — append-only history; tenant_id NOT NULL,
--                                 ENABLE + FORCE RLS, SELECT/INSERT only,
--                                 guarded by public.gcos_phase1_append_only_guard()
--                                 from 0030 (BEFORE UPDATE OR DELETE).
--   Token plaintext is NEVER persisted: only a unique SHA-256 token_hash.
--
-- Dependencies: 0001 (tenant, app_user, gcos_tenant_id),
--               0030 (gcos_phase1_append_only_guard trigger function).
-- Down: 0046_phase31_merchant_invitation.down.sql (strict reverse).
-- Execution policy: file creation only; NOT applied to any isolated database.
--   data-integrity-impl performs isolated PG16 Up/Down + RLS verification.

BEGIN;

-- ---------------------------------------------------------------------------
-- 1. merchant_invitation (current state; status machine PENDING -> ACCEPTED /
--    REVOKED / EXPIRED / CANCELLED; terminal states are final)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.merchant_invitation (
  id                   CHAR(26) PRIMARY KEY,
  tenant_id            CHAR(26) NOT NULL REFERENCES public.tenant(id),
  email                TEXT NOT NULL CHECK (length(email) BETWEEN 3 AND 254),
  role                 TEXT NOT NULL
                       CHECK (role IN ('MERCHANT_STAFF','MERCHANT_FINANCE')),
  inviter_id           CHAR(26) NOT NULL REFERENCES public.app_user(id),
  invitee_identity_ref CHAR(26) REFERENCES public.app_user(id),
  token_hash           CHAR(64) NOT NULL
                       CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  status               TEXT NOT NULL DEFAULT 'PENDING'
                       CHECK (status IN ('PENDING','ACCEPTED','REVOKED','EXPIRED','CANCELLED')),
  expires_at           TIMESTAMPTZ NOT NULL,
  responded_at         TIMESTAMPTZ,
  created_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT merchant_invitation_id_tenant_uq UNIQUE (tenant_id, id),
  CONSTRAINT merchant_invitation_token_uq UNIQUE (token_hash),
  CONSTRAINT merchant_invitation_expiry_chk CHECK (expires_at > created_at)
);

CREATE INDEX IF NOT EXISTS merchant_invitation_tenant_status_idx
  ON public.merchant_invitation (tenant_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS merchant_invitation_tenant_email_idx
  ON public.merchant_invitation (tenant_id, email);

COMMENT ON TABLE public.merchant_invitation IS
  'Phase31 merchant team invitation state. Identity refs point to public.app_user; no merchant-domain identity table exists. membership.role is unchanged.';
COMMENT ON COLUMN public.merchant_invitation.token_hash IS
  'SHA-256 of the one-time invitation token; plaintext is never stored.';
COMMENT ON COLUMN public.merchant_invitation.invitee_identity_ref IS
  'Existing app_user identity, populated on acceptance; pending email-only invitations may leave it NULL.';

-- ---------------------------------------------------------------------------
-- 2. merchant_invitation_event (append-only history)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.merchant_invitation_event (
  id             CHAR(26) PRIMARY KEY,
  tenant_id      CHAR(26) NOT NULL REFERENCES public.tenant(id),
  invitation_id  CHAR(26) NOT NULL,
  event          TEXT NOT NULL
                 CHECK (event IN ('CREATE','RESEND','ACCEPT','REVOKE','EXPIRE','CANCEL')),
  from_status    TEXT CHECK (from_status IS NULL OR from_status IN
                 ('PENDING','ACCEPTED','REVOKED','EXPIRED','CANCELLED')),
  to_status      TEXT NOT NULL
                 CHECK (to_status IN ('PENDING','ACCEPTED','REVOKED','EXPIRED','CANCELLED')),
  actor_ref      CHAR(26) NOT NULL REFERENCES public.app_user(id),
  reason         TEXT,
  occurred_at    TIMESTAMPTZ NOT NULL,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT merchant_invitation_event_id_tenant_uq UNIQUE (tenant_id, id),
  CONSTRAINT merchant_invitation_event_invitation_fk FOREIGN KEY (tenant_id, invitation_id)
    REFERENCES public.merchant_invitation (tenant_id, id)
);

CREATE INDEX IF NOT EXISTS merchant_invitation_event_tenant_idx
  ON public.merchant_invitation_event (tenant_id, occurred_at DESC);
CREATE INDEX IF NOT EXISTS merchant_invitation_event_invitation_idx
  ON public.merchant_invitation_event (tenant_id, invitation_id, occurred_at);

CREATE TRIGGER merchant_invitation_event_append_only
  BEFORE UPDATE OR DELETE ON public.merchant_invitation_event
  FOR EACH ROW EXECUTE FUNCTION public.gcos_phase1_append_only_guard();

COMMENT ON TABLE public.merchant_invitation_event IS
  'Append-only invitation lifecycle events. gcos_app has SELECT/INSERT only; UPDATE/DELETE rejected by guard trigger.';

-- ---------------------------------------------------------------------------
-- 3. RLS — ENABLE + FORCE on both tenant-owned tables
-- ---------------------------------------------------------------------------
ALTER TABLE public.merchant_invitation ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.merchant_invitation FORCE  ROW LEVEL SECURITY;
DROP POLICY IF EXISTS merchant_invitation_tenant_isolation ON public.merchant_invitation;
CREATE POLICY merchant_invitation_tenant_isolation ON public.merchant_invitation
  USING (tenant_id = public.gcos_tenant_id())
  WITH CHECK (tenant_id = public.gcos_tenant_id());

ALTER TABLE public.merchant_invitation_event ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.merchant_invitation_event FORCE  ROW LEVEL SECURITY;
DROP POLICY IF EXISTS merchant_invitation_event_tenant_isolation ON public.merchant_invitation_event;
CREATE POLICY merchant_invitation_event_tenant_isolation ON public.merchant_invitation_event
  USING (tenant_id = public.gcos_tenant_id())
  WITH CHECK (tenant_id = public.gcos_tenant_id());

-- ---------------------------------------------------------------------------
-- 4. Least-privilege grants — no DELETE and no UPDATE on the event table
-- ---------------------------------------------------------------------------
REVOKE ALL ON public.merchant_invitation FROM PUBLIC, gcos_test_app;
REVOKE ALL ON public.merchant_invitation_event FROM PUBLIC, gcos_test_app;
REVOKE ALL ON public.merchant_invitation FROM gcos_app;
REVOKE ALL ON public.merchant_invitation_event FROM gcos_app;

GRANT SELECT, INSERT, UPDATE ON public.merchant_invitation TO gcos_app;
GRANT SELECT, INSERT ON public.merchant_invitation_event TO gcos_app;

COMMIT;
