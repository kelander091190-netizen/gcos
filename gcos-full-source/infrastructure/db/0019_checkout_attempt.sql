-- GCOS MVP-05 S4 · 0019 checkout_attempt — business idempotency (D-4 APPROVED — A)
--
-- SQL FILE CREATION + STATIC REVIEW ONLY.
-- NOT EXECUTED. NO DATABASE CONNECTION. NO DATA MIGRATION.
--
-- Basis: FOUNDER_DECISIONS_FINAL.md D-4 (APPROVED — A, with explicit params);
--        CHECKOUT_IDEMPOTENCY_AND_RECOVERY §3/§4/§5 (frozen design doc);
--        GCOS-MVP05-BUYER-CHECKOUT-CONTINUOUS-IMPLEMENTATION-001 freeze §4.
--
-- D-4 PENDING TIMEOUT IS NOT FROZEN:
--   * This file stores expires_at but deliberately does NOT define a default
--     window, trigger, or scheduled reaper that picks a minute value.
--   * Auto-resume of a pending attempt is fail-closed in application code until
--     a frozen timeout is supplied (CHECKOUT_PENDING_TIMEOUT_UNFROZEN).
--   * Candidate values + risks are in the S4 decision request document, not here.
--
-- Frozen boundaries preserved:
--   * No change to 0013 finalize signature / intent whitelist, no DEFINER
--     function (0015 27-function assertion stays valid), no payment/ledger.
--   * No hard delete of a transaction record (D-13). No ON DELETE CASCADE.
--   * scope = (buyer_ref, idempotency_key); fingerprint is a digest, never a token.

BEGIN;

CREATE TABLE IF NOT EXISTS public.checkout_attempt (
  id               CHAR(26)      PRIMARY KEY,
  tenant_id        CHAR(26)      NOT NULL REFERENCES public.tenant(id),
  buyer_ref        TEXT          NOT NULL,
  idempotency_key  TEXT          NOT NULL,
  fingerprint      CHAR(64)      NOT NULL,
  quote_id         CHAR(26)      NOT NULL,
  cart_id          CHAR(26)      NOT NULL,
  cart_version     BIGINT        NOT NULL,
  status           TEXT          NOT NULL DEFAULT 'pending'
                   CHECK (status IN ('pending','succeeded','failed','conflict','abandoned')),
  order_id         CHAR(26),
  order_no         TEXT,
  result_digest    CHAR(64),
  error_code       TEXT,
  expires_at       TIMESTAMPTZ,
  created_at       TIMESTAMPTZ   NOT NULL DEFAULT now(),
  updated_at       TIMESTAMPTZ   NOT NULL DEFAULT now(),
  CONSTRAINT checkout_attempt_id_tenant_uq UNIQUE (id, tenant_id),
  CONSTRAINT checkout_attempt_scope_uq UNIQUE (tenant_id, buyer_ref, idempotency_key),
  CONSTRAINT checkout_attempt_fingerprint_chk CHECK (fingerprint ~ '^[0-9a-f]{64}$'),
  CONSTRAINT checkout_attempt_cart_version_chk
    CHECK (cart_version > 0 AND cart_version <= 9007199254740991),
  CONSTRAINT checkout_attempt_order_pair_chk
    CHECK ((order_id IS NULL AND order_no IS NULL) OR (order_id IS NOT NULL AND order_no IS NOT NULL)),
  CONSTRAINT checkout_attempt_succeeded_chk
    CHECK (status <> 'succeeded' OR (order_id IS NOT NULL AND result_digest IS NOT NULL)),
  CONSTRAINT checkout_attempt_quote_tenant_fk FOREIGN KEY (quote_id, tenant_id)
    REFERENCES public.quote(id, tenant_id),
  CONSTRAINT checkout_attempt_order_tenant_fk FOREIGN KEY (order_id, tenant_id)
    REFERENCES public.customer_order(id, tenant_id)
);

CREATE INDEX IF NOT EXISTS checkout_attempt_buyer_idx
  ON public.checkout_attempt (tenant_id, buyer_ref, idempotency_key);

-- One successful attempt per Quote (with quote_consumed_order_uq this is the
-- second line of defence for "one Quote -> one Order"). NULL quote_id is not
-- used; succeeded rows are unique on quote.
CREATE UNIQUE INDEX IF NOT EXISTS checkout_attempt_quote_success_uq
  ON public.checkout_attempt (tenant_id, quote_id)
  WHERE status = 'succeeded';

ALTER TABLE public.checkout_attempt ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.checkout_attempt FORCE  ROW LEVEL SECURITY;
DROP POLICY IF EXISTS checkout_attempt_isolation ON public.checkout_attempt;
CREATE POLICY checkout_attempt_isolation ON public.checkout_attempt
  USING (tenant_id = public.gcos_tenant_id())
  WITH CHECK (tenant_id = public.gcos_tenant_id());

-- Least privilege: the runtime creates and updates attempts in the SAME
-- transaction as finalize (D-7). No DELETE grant (D-13: no hard delete of a
-- transaction record). Status transitions are enforced by the application
-- state machine (checkout-attempt.ts) plus the CHECK constraints above.
GRANT SELECT, INSERT, UPDATE ON public.checkout_attempt TO gcos_app;
REVOKE DELETE ON public.checkout_attempt FROM gcos_app;

COMMENT ON TABLE public.checkout_attempt IS
  'MVP-05 S4 D-4: business idempotency scope (buyer_ref,idempotency_key)+fingerprint. No default pending timeout. No hard delete.';
COMMENT ON COLUMN public.checkout_attempt.expires_at IS
  'D-4 pending recovery window. No default value; auto-resume is fail-closed until a frozen timeout is configured.';

COMMIT;
