-- GCOS internal-closure - 0070 reconciliation definer EXECUTE revoke (Down).
-- Strict reverse: restores the exact 0042 grant (gcos_app EXECUTE, platform none).
-- Isolated PG16 scratch databases only.

BEGIN;

REVOKE EXECUTE ON FUNCTION public.gcos_reconciliation_case_list_v2() FROM gcos_platform_app;
GRANT EXECUTE ON FUNCTION public.gcos_reconciliation_case_list_v2() TO gcos_app;
COMMENT ON FUNCTION public.gcos_reconciliation_case_list_v2() IS NULL;

COMMIT;
