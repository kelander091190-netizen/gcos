-- GCOS 0045 DOWN — reverse of 0045_platform_owner_revoke_session_privilege.sql.
--
-- Removes exactly the column-level SELECT added by UP. After this runs,
-- gcos_platform_owner_revoke() is broken again for real owners — this is the
-- intended, honest reverse of a defect fix, not a safe runtime state.

BEGIN;

REVOKE SELECT (user_id, revoked_at) ON public.platform_session FROM gcos_ops_definer;

COMMIT;
