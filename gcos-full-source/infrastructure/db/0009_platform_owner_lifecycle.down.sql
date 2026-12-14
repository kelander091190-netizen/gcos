-- Rollback for 0009_platform_owner_lifecycle.sql
-- Drops ONLY the two lifecycle functions. No data (roles/audit) is modified.

BEGIN;

DROP FUNCTION IF EXISTS gcos_platform_owner_revoke(CHAR(26), TEXT);
DROP FUNCTION IF EXISTS gcos_platform_owner_bootstrap(CHAR(26), TEXT, TEXT, TEXT);

COMMIT;
