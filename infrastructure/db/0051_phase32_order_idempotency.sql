-- Phase32 / WG32-01 — GAP-LEGACY-01: idempotent legacy `POST /public/orders`.
--
-- Additive migration ONLY. Does NOT modify 0006_orders_delivery.sql or any
-- frozen boundary (session.guard / platform.guard / payment-state-machine /
-- payment.ts / webhook.ts / amount.ts / finalize signature / intent whitelist).
--
-- Design:
--   * `idempotency_key` is OPTIONAL and client-supplied. The API validates its
--     format server-side (8..128 chars, [A-Za-z0-9._:-]); it is NEVER derived
--     from `x-request-id` (Phase31 decision: trace id is not an idempotency key).
--   * A PARTIAL unique index covers ONLY rows WITH a key. Legacy orders created
--     without a key (the overwhelming majority / all existing callers) are not
--     indexed and keep byte-for-byte identical behaviour.
--   * The uniqueness scope is (tenant, buyer, product, key): "same buyer, same
--     product, same key" replays one logical order instead of creating a
--     second one. Buyer email is already normalized to lowercase by the API.
--   * The application performs `INSERT ... ON CONFLICT ... DO NOTHING RETURNING`
--     in the SAME `withTenant` transaction; a no-row result means a concurrent
--     request won and the existing order is replayed (no duplicate token).
--   * A key permanently identifies one logical order. Clients MUST generate a
--     fresh key for each new purchase intent (per /buyer/checkout semantics).
--     This is STRONGER than the 30-minute Quote window and deliberately so:
--     no time-based expiry can re-open the duplicate-order window.
--
-- RLS: column/index addition on an existing ENABLE+FORCE RLS table; no new
-- policy and no new grant are needed. gcos_app keeps its existing INSERT/SELECT.

ALTER TABLE customer_order
  ADD COLUMN IF NOT EXISTS idempotency_key TEXT;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
      FROM pg_indexes
     WHERE schemaname = 'public'
       AND tablename = 'customer_order'
       AND indexname = 'customer_order_idempotency_uq'
  ) THEN
    CREATE UNIQUE INDEX customer_order_idempotency_uq
      ON customer_order (tenant_id, buyer_email, product_id, idempotency_key)
      WHERE idempotency_key IS NOT NULL;
  END IF;
END $$;

COMMENT ON COLUMN customer_order.idempotency_key IS
  'Phase32 optional legacy-order idempotency key; server-validated, never x-request-id; NULL = legacy no-key path';
