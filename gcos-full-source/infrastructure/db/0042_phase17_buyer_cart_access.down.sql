-- GCOS Phase 17 P17-C: remove the server-side Buyer Cart access anchor and
-- the narrow financial read helpers added for browser E2E.
BEGIN;

REVOKE ALL ON FUNCTION public.gcos_financial_observation_list_by_tenant(TEXT) FROM gcos_app;
REVOKE ALL ON FUNCTION public.gcos_reconciliation_case_list_v2() FROM gcos_app;
DROP FUNCTION IF EXISTS public.gcos_financial_observation_list_by_tenant(TEXT);
DROP FUNCTION IF EXISTS public.gcos_reconciliation_case_list_v2();
DROP TABLE IF EXISTS public.buyer_cart_access;

COMMIT;
