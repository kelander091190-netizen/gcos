-- Rollback for 0029_buyer_order_list.sql. FILE CREATION ONLY -- NOT EXECUTED.
-- Drops only the isolated order-list function. No frozen migration object or
-- business data is touched.

BEGIN;

REVOKE EXECUTE ON FUNCTION public.gcos_buyer_order_list(TEXT, TEXT) FROM gcos_app;
REVOKE ALL ON FUNCTION public.gcos_buyer_order_list(TEXT, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.gcos_buyer_order_list(TEXT, TEXT) FROM gcos_test_app;
DROP FUNCTION IF EXISTS public.gcos_buyer_order_list(TEXT, TEXT);

COMMIT;
