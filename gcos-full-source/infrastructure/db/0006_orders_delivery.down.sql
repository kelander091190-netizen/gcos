-- Rollback for 0006_orders_delivery.sql.
--
-- SECURITY REQUIREMENT: rollback MUST NOT grant any download capability.
--   * Buyer downloads depend on delivery_entitlement rows; dropping that table
--     removes the capability entirely (no entitlement => no buyer download).
--   * Merchant file safety (0003/0005) is NOT touched here.
--   * No data is "restored" to a downloadable state.

BEGIN;

DROP TRIGGER IF EXISTS trg_store_public_index ON store;
DROP FUNCTION IF EXISTS gcos_sync_public_store_index();
DROP TABLE IF EXISTS public_store_index;

DROP TABLE IF EXISTS order_access;
DROP TABLE IF EXISTS delivery_entitlement;
DROP TABLE IF EXISTS order_item;
DROP TABLE IF EXISTS customer_order;

COMMIT;
