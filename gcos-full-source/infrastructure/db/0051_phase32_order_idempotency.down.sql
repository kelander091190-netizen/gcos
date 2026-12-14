-- Down migration for 0051_phase32_order_idempotency.sql
-- Restores customer_order to its 0006 shape. Frozen files are untouched.

DROP INDEX IF EXISTS public.customer_order_idempotency_uq;
ALTER TABLE customer_order DROP COLUMN IF EXISTS idempotency_key;
