-- GCOS 0045 UP — platform owner revoke: restore the SELECT the function actually needs.
--
-- Defect (DEF-OWNER-REVOKE-GRANT), reproduced on an isolated PG16 clone:
--   gcos_platform_owner_revoke() runs as SECURITY DEFINER owned by gcos_ops_definer.
--   Its body executes
--       UPDATE platform_session SET revoked_at = now()
--        WHERE user_id = p_user_id AND revoked_at IS NULL;
--   PostgreSQL requires SELECT privilege on every column referenced outside the
--   SET target, i.e. on platform_session(user_id) and platform_session(revoked_at).
--   0015 granted gcos_ops_definer only table-level UPDATE on platform_session, so the
--   statement failed with: permission denied for table platform_session.
--   Effect: revoking a PLATFORM_OWNER never succeeded. It only *looked* healthy when
--   the caller passed a non-owner user id, because the function raises
--   PLATFORM_OWNER_NOT_FOUND before reaching the platform_session UPDATE.
--
-- Fix shape: column-level SELECT on exactly the two columns the predicate reads.
--   No table-wide SELECT, no INSERT, no DELETE, no widening of any other role.
--   This mirrors the column-scoped convention already used in 0015 for
--   gcos_public_index_definer (GRANT SELECT (id, slug, tenant_id, deleted_at) ON website).
--
-- Scope discipline:
--   * No frozen migration (0006/0013/0014/0014a/0015/0028/0042/0043) is modified.
--   * No table structure, no RLS policy, no function body, no search_path change.
--   * No payment, refund, ledger, settlement or provider object is touched.
--
-- Execution policy: applied to ISOLATED PG16 databases only. Not registered in the
--   V2 ledger control file (which still governs 0001-0026 and is untouched here);
--   the unregistered state is disclosed, not fabricated.

BEGIN;

GRANT SELECT (user_id, revoked_at) ON public.platform_session TO gcos_ops_definer;

-- Fail closed if the grant did not take effect: the migration must not "succeed"
-- while leaving the defect in place.
DO $$
BEGIN
  IF NOT has_column_privilege('gcos_ops_definer', 'public.platform_session', 'user_id', 'SELECT')
     OR NOT has_column_privilege('gcos_ops_definer', 'public.platform_session', 'revoked_at', 'SELECT') THEN
    RAISE EXCEPTION '0045 NOT_APPLIED: gcos_ops_definer still lacks column SELECT on platform_session';
  END IF;
  IF has_table_privilege('gcos_ops_definer', 'public.platform_session', 'INSERT')
     OR has_table_privilege('gcos_ops_definer', 'public.platform_session', 'DELETE') THEN
    RAISE EXCEPTION '0045 OVER_GRANTED: gcos_ops_definer must not gain INSERT/DELETE on platform_session';
  END IF;
END $$;

COMMIT;
