-- Rollback for 0008_platform_owner_uniqueness.sql
-- Removes ONLY the single-active-owner unique index. No data is modified and
-- no prior platform capability (0007) is affected.

BEGIN;

DROP INDEX IF EXISTS platform_role_single_active_owner_uq;

COMMIT;
