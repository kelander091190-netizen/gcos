-- GCOS Phase33 / F组 — 0053 DOWN — strict reverse of
-- 0053_phase33_subscription_lifecycle.sql.
--
-- Only for isolated scratch databases; never run on production or any database
-- holding live subscription data. Restores the 0044 five-state CHECKs and drops
-- the Phase33-added columns/constraints. No payment/refund/frozen object is
-- referenced. After this DOWN the subscription tables are byte-equivalent to
-- their 0044 definition (RLS + grants re-asserted to 0044 baseline).
--
-- NOTE: if any row currently holds a Phase33-only state/event
-- (RENEWING/PAST_DUE/GRACE_PERIOD or the 8 new events), restoring the 5-state
-- CHECK will fail closed by design. Clean such rows first. This is intentional:
-- a rollback must not silently discard lifecycle data.

BEGIN;

-- 1. Drop Phase33-added constraints on the event table -----------------------
ALTER TABLE public.merchant_subscription_event
  DROP CONSTRAINT IF EXISTS merchant_subscription_event_tenant_event_key_uq;
ALTER TABLE public.merchant_subscription_event
  DROP CONSTRAINT IF EXISTS merchant_subscription_event_event_key_chk;
ALTER TABLE public.merchant_subscription_event
  DROP CONSTRAINT IF EXISTS merchant_subscription_event_event_phase33_chk;
ALTER TABLE public.merchant_subscription_event
  DROP CONSTRAINT IF EXISTS merchant_subscription_event_from_state_phase33_chk;
ALTER TABLE public.merchant_subscription_event
  DROP CONSTRAINT IF EXISTS merchant_subscription_event_to_state_phase33_chk;

-- 2. Drop Phase33-added constraints + columns on the aggregate ----------------
ALTER TABLE public.merchant_subscription
  DROP CONSTRAINT IF EXISTS merchant_subscription_applied_renewal_keys_chk;
ALTER TABLE public.merchant_subscription
  DROP CONSTRAINT IF EXISTS merchant_subscription_billing_period_key_chk;
ALTER TABLE public.merchant_subscription
  DROP CONSTRAINT IF EXISTS merchant_subscription_state_phase33_chk;

ALTER TABLE public.merchant_subscription_event DROP COLUMN IF EXISTS event_key;
ALTER TABLE public.merchant_subscription DROP COLUMN IF EXISTS applied_renewal_keys;
ALTER TABLE public.merchant_subscription DROP COLUMN IF EXISTS billing_period_key;

-- 3. Restore the exact 0044 five-state CHECK constraints ---------------------
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint
                 WHERE conrelid = to_regclass('public.merchant_subscription')
                   AND conname = 'merchant_subscription_state_check') THEN
    ALTER TABLE public.merchant_subscription ADD CONSTRAINT
      merchant_subscription_state_check CHECK (state IN ('TRIALING','ACTIVE','PAUSED','EXPIRED','CANCELED'));
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint
                 WHERE conrelid = to_regclass('public.merchant_subscription_event')
                   AND conname = 'merchant_subscription_event_event_check') THEN
    ALTER TABLE public.merchant_subscription_event ADD CONSTRAINT
      merchant_subscription_event_event_check CHECK (event IN ('CREATE','ACTIVATE','PAUSE','RESUME','CANCEL','EXPIRE'));
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint
                 WHERE conrelid = to_regclass('public.merchant_subscription_event')
                   AND conname = 'merchant_subscription_event_from_state_check') THEN
    ALTER TABLE public.merchant_subscription_event ADD CONSTRAINT
      merchant_subscription_event_from_state_check CHECK (
        from_state IS NULL OR from_state IN ('TRIALING','ACTIVE','PAUSED','EXPIRED','CANCELED'));
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint
                 WHERE conrelid = to_regclass('public.merchant_subscription_event')
                   AND conname = 'merchant_subscription_event_to_state_check') THEN
    ALTER TABLE public.merchant_subscription_event ADD CONSTRAINT
      merchant_subscription_event_to_state_check CHECK (
        to_state IN ('TRIALING','ACTIVE','PAUSED','EXPIRED','CANCELED'));
  END IF;
END $$;

-- 4. Re-assert 0044 RLS + grants (unchanged baseline) ------------------------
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
