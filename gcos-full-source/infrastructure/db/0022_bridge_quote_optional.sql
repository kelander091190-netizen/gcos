-- GCOS MVP-05 S7 · 0022 bridge quote_id optional
--
-- NEW ALTER artifact only. Does not modify any frozen migration.
-- 0021 created order_fulfillment_bridge with a NOT NULL quote_id to serve the
-- D-7 Quote Checkout path. The already-delivered public buyer order path
-- (POST /buyer/orders) writes the same bridge without a Quote; D-13 forbids a
-- fabricated Quote id. This migration makes quote_id nullable while retaining
-- the Quote-specific composite FK when a value is present.

BEGIN;

ALTER TABLE public.order_fulfillment_bridge
  ALTER COLUMN quote_id DROP NOT NULL;

COMMIT;
