-- GCOS internal-closure - 0070 reconciliation definer EXECUTE revoke (Up).
--
-- Requirement: NEW_GAP-004 - "gcos_reconciliation_case_list_v2 is still
-- EXECUTE-able by gcos_app and its body reads platform GUCs."
--
-- Problem: 0042 granted EXECUTE on this SECURITY DEFINER function (owner
-- gcos_financial_owner) to gcos_app. Its body reads platform GUCs, so a
-- merchant-connection caller can reach a platform-authority code path. 0066
-- moved 11 other definer entry points to gcos_platform_app but left this one.
--
-- What this migration DOES:
--   * REVOKE EXECUTE from gcos_app (and PUBLIC defensively).
--   * GRANT EXECUTE to gcos_platform_app, the dedicated platform login role
--     created by 0066, so the legitimate reconciliation read path stays alive.
--   * Leaves the function body and owner unchanged; this is a pure permission
--     boundary fix, no logic change.
--
-- RLS impact: NONE. No policy changed; the function still runs under its
--   original SECURITY DEFINER owner and fixed search_path.
-- Permission impact: gcos_app loses one EXECUTE (SECURITY DEFINER entry point);
--   gcos_platform_app gains exactly that EXECUTE. No table-level grant changes.
--
-- Execution scope: ISOLATED PG16 scratch databases only. NOT production.
--   The Down file restores the exact 0042 grant state.

BEGIN;

DO $pre$
BEGIN
  IF to_regprocedure('public.gcos_reconciliation_case_list_v2()') IS NULL THEN
    RAISE EXCEPTION 'INT_CLOSURE_0070_PRECONDITION_FAILED: reconciliation function missing' USING ERRCODE = '55000';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'gcos_platform_app') THEN
    RAISE EXCEPTION 'INT_CLOSURE_0070_PRECONDITION_FAILED: gcos_platform_app missing (0066)' USING ERRCODE = '55000';
  END IF;
END
$pre$;

REVOKE ALL ON FUNCTION public.gcos_reconciliation_case_list_v2() FROM PUBLIC, gcos_app, gcos_test_app;
GRANT EXECUTE ON FUNCTION public.gcos_reconciliation_case_list_v2() TO gcos_platform_app;

COMMENT ON FUNCTION public.gcos_reconciliation_case_list_v2() IS
  'Internal-closure 0070: platform-only SECURITY DEFINER reconciliation read; gcos_app EXECUTE revoked because the body reads platform GUCs.';

COMMIT;
