-- GCOS Phase33 / F组 — 0053 UP — subscription lifecycle 8-state / 13-event
-- persistence widening + durable renewal idempotency metadata.
--
-- FILE CREATION ONLY — NOT EXECUTED — NO PRODUCTION CONNECTION.
--
-- Why: 0044_subscription_usage_and_incident.sql CHECKs pin state to the legacy
-- five states and event/from_state/to_state to five states + CREATE. D组 expanded
-- the domain state machine to 8 states (+RENEWING/PAST_DUE/GRACE_PERIOD) and 13
-- domain events (+8 renewal/plan-change events); PG mode would reject them. This
-- additive migration widens those CHECKs, preserving every legacy value as legal.
--
-- Scope discipline:
--   * Additive to 0001-0052. Does NOT modify 0044 or any frozen migration file.
--   * The domain is INTERNAL_SIMULATION: NO charge, NO provider call, NO second
--     payment state machine. NO money column and NO currency are introduced, so
--     exact-amount / explicit-currency rules are vacuously preserved.
--   * Both tables keep tenant_id + ENABLE + FORCE ROW LEVEL SECURITY with the
--     0044 app.tenant_id fail-closed predicate. This migration does NOT add a
--     PLATFORM scope branch (the subscription aggregate is tenant-only); the
--     dual-GUC PLATFORM fail-closed invariant is owned/verified on 0052 fee_snapshot.
--   * gcos_app must NOT have BYPASSRLS (fail-closed guard below).
--   * Append-only audit table (merchant_subscription_event) keeps SELECT+INSERT
--     only; no UPDATE/DELETE grant is added.
--   * Event-level idempotency: (tenant_id, event_key) UNIQUE. event_key is
--     nullable so legacy rows (no key) remain valid; PostgreSQL UNIQUE treats
--     NULLs as distinct, so multiple keyless legacy rows are allowed.
--
-- Dependencies: 0001 (tenant), 0044 (subscription tables).
-- Down: 0053_phase33_subscription_lifecycle.down.sql (strict reverse).
-- Execution policy: isolated PG16 Up/Down/Re-Up + RLS verification by F group
--   only; never on production or the authoritative ledger (V2 Phase B BLOCKED_AUTH).

BEGIN;

-- Fail closed if the application role could bypass the tenant boundary.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'gcos_app' AND rolbypassrls) THEN
    RAISE EXCEPTION 'PHASE33_0053_BYPASSRLS_FORBIDDEN: gcos_app must not have BYPASSRLS';
  END IF;
END $$;

-- Fail closed if 0044 prerequisites are absent or RLS was weakened.
DO $$
BEGIN
  IF to_regclass('public.merchant_subscription') IS NULL
     OR to_regclass('public.merchant_subscription_event') IS NULL THEN
    RAISE EXCEPTION 'PHASE33_0053_PRECONDITION_FAILED: 0044 subscription tables missing';
  END IF;
  IF NOT (SELECT relforcerowsecurity FROM pg_class
          WHERE oid = to_regclass('public.merchant_subscription'))
     OR NOT (SELECT relforcerowsecurity FROM pg_class
          WHERE oid = to_regclass('public.merchant_subscription_event')) THEN
    RAISE EXCEPTION 'PHASE33_0053_PRECONDITION_FAILED: 0044 FORCE RLS must be enabled';
  END IF;
END $$;

-- 1. Widen the four legacy CHECK constraints (drop by exact 0044 name) --------
ALTER TABLE public.merchant_subscription
  DROP CONSTRAINT IF EXISTS merchant_subscription_state_check;
ALTER TABLE public.merchant_subscription_event
  DROP CONSTRAINT IF EXISTS merchant_subscription_event_event_check;
ALTER TABLE public.merchant_subscription_event
  DROP CONSTRAINT IF EXISTS merchant_subscription_event_from_state_check;
ALTER TABLE public.merchant_subscription_event
  DROP CONSTRAINT IF EXISTS merchant_subscription_event_to_state_check;

-- 8 states: 5 legacy + RENEWING / PAST_DUE / GRACE_PERIOD.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint
                 WHERE conrelid = to_regclass('public.merchant_subscription')
                   AND conname = 'merchant_subscription_state_phase33_chk') THEN
    ALTER TABLE public.merchant_subscription ADD CONSTRAINT
      merchant_subscription_state_phase33_chk CHECK (state IN (
        'TRIALING','ACTIVE','PAUSED','EXPIRED','CANCELED',
        'RENEWING','PAST_DUE','GRACE_PERIOD'));
  END IF;
END $$;

-- 14 ledger events: CREATE marker + 13 domain events (all legacy values kept).
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint
                 WHERE conrelid = to_regclass('public.merchant_subscription_event')
                   AND conname = 'merchant_subscription_event_event_phase33_chk') THEN
    ALTER TABLE public.merchant_subscription_event ADD CONSTRAINT
      merchant_subscription_event_event_phase33_chk CHECK (event IN (
        'CREATE','ACTIVATE','PAUSE','RESUME','CANCEL','EXPIRE',
        'RENEW_START','RENEW_SUCCEEDED','RENEW_FAILED','ENTER_GRACE',
        'SUSPEND','RESUME_FROM_GRACE','UPGRADE','DOWNGRADE'));
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint
                 WHERE conrelid = to_regclass('public.merchant_subscription_event')
                   AND conname = 'merchant_subscription_event_from_state_phase33_chk') THEN
    ALTER TABLE public.merchant_subscription_event ADD CONSTRAINT
      merchant_subscription_event_from_state_phase33_chk CHECK (
        from_state IS NULL OR from_state IN (
          'TRIALING','ACTIVE','PAUSED','EXPIRED','CANCELED',
          'RENEWING','PAST_DUE','GRACE_PERIOD'));
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint
                 WHERE conrelid = to_regclass('public.merchant_subscription_event')
                   AND conname = 'merchant_subscription_event_to_state_phase33_chk') THEN
    ALTER TABLE public.merchant_subscription_event ADD CONSTRAINT
      merchant_subscription_event_to_state_phase33_chk CHECK (to_state IN (
        'TRIALING','ACTIVE','PAUSED','EXPIRED','CANCELED',
        'RENEWING','PAST_DUE','GRACE_PERIOD'));
  END IF;
END $$;

-- 2. Durable renewal idempotency metadata on the aggregate --------------------
ALTER TABLE public.merchant_subscription
  ADD COLUMN IF NOT EXISTS billing_period_key TEXT;
ALTER TABLE public.merchant_subscription
  ADD COLUMN IF NOT EXISTS applied_renewal_keys JSONB NOT NULL DEFAULT '[]'::JSONB;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint
                 WHERE conrelid = to_regclass('public.merchant_subscription')
                   AND conname = 'merchant_subscription_billing_period_key_chk') THEN
    ALTER TABLE public.merchant_subscription ADD CONSTRAINT
      merchant_subscription_billing_period_key_chk CHECK (
        billing_period_key IS NULL OR length(billing_period_key) BETWEEN 1 AND 64);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint
                 WHERE conrelid = to_regclass('public.merchant_subscription')
                   AND conname = 'merchant_subscription_applied_renewal_keys_chk') THEN
    ALTER TABLE public.merchant_subscription ADD CONSTRAINT
      merchant_subscription_applied_renewal_keys_chk CHECK (
        jsonb_typeof(applied_renewal_keys) = 'array');
  END IF;
END $$;

-- 3. Event-level idempotency key on the append-only audit table ----------------
ALTER TABLE public.merchant_subscription_event
  ADD COLUMN IF NOT EXISTS event_key TEXT;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint
                 WHERE conrelid = to_regclass('public.merchant_subscription_event')
                   AND conname = 'merchant_subscription_event_event_key_chk') THEN
    ALTER TABLE public.merchant_subscription_event ADD CONSTRAINT
      merchant_subscription_event_event_key_chk CHECK (
        event_key IS NULL OR length(event_key) BETWEEN 1 AND 120);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint
                 WHERE conrelid = to_regclass('public.merchant_subscription_event')
                   AND conname = 'merchant_subscription_event_tenant_event_key_uq') THEN
    ALTER TABLE public.merchant_subscription_event ADD CONSTRAINT
      merchant_subscription_event_tenant_event_key_uq UNIQUE (tenant_id, event_key);
  END IF;
END $$;

COMMENT ON COLUMN public.merchant_subscription.billing_period_key IS
  'Phase33 INTERNAL_SIMULATION: last billing period whose entitlement grant was applied (YYYY-MM). Not a charge.';
COMMENT ON COLUMN public.merchant_subscription.applied_renewal_keys IS
  'Phase33 INTERNAL_SIMULATION: event idempotency keys already consumed; replay is a no-op.';
COMMENT ON COLUMN public.merchant_subscription_event.event_key IS
  'Phase33 renewal event idempotency key; UNIQUE(tenant_id,event_key), NULL for legacy rows.';

-- 4. Re-assert (do not widen) 0044 RLS + least privilege -----------------------
ALTER TABLE public.merchant_subscription ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.merchant_subscription FORCE  ROW LEVEL SECURITY;
ALTER TABLE public.merchant_subscription_event ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.merchant_subscription_event FORCE  ROW LEVEL SECURITY;

DROP POLICY IF EXISTS merchant_subscription_isolation ON public.merchant_subscription;
CREATE POLICY merchant_subscription_isolation ON public.merchant_subscription
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::CHARACTER(26))
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::CHARACTER(26));

DROP POLICY IF EXISTS merchant_subscription_event_isolation ON public.merchant_subscription_event;
CREATE POLICY merchant_subscription_event_isolation ON public.merchant_subscription_event
  USING (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::CHARACTER(26))
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::CHARACTER(26));

REVOKE ALL ON public.merchant_subscription,
              public.merchant_subscription_event FROM PUBLIC, gcos_test_app;
REVOKE ALL ON public.merchant_subscription_event FROM gcos_app;
GRANT SELECT, INSERT, UPDATE ON public.merchant_subscription TO gcos_app;
GRANT SELECT, INSERT ON public.merchant_subscription_event TO gcos_app;

COMMIT;
