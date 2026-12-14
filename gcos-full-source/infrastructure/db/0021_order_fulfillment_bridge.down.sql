-- GCOS MVP-05 S5/S7 · 0021 order_fulfillment_bridge — Down migration
--
-- Schema rollback artifact only. D-13: no transaction hard delete is granted
-- or performed by the application. Verify zero live rows before any rollback.

BEGIN;

DROP POLICY IF EXISTS order_fulfillment_bridge_isolation ON public.order_fulfillment_bridge;
DROP TABLE IF EXISTS public.order_fulfillment_bridge;

COMMIT;
