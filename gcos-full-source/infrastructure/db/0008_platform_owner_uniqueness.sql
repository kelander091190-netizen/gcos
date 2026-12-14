-- GCOS MVP-04.1 security fix — enforce a single ACTIVE PLATFORM_OWNER at the
-- database layer (fixes the bootstrap TOCTOU / concurrent double-OWNER defect).
--
-- Invariant: at most one row may satisfy
--     role = 'PLATFORM_OWNER' AND revoked_at IS NULL
-- at any instant. This is enforced by a PostgreSQL partial UNIQUE index, so it
-- holds for EVERY write path (ops bootstrap script, admin/owner connection,
-- and any future protected function). The app-layer check in the bootstrap
-- script is ONLY a friendly pre-check, never the security boundary.
--
-- "Active" semantics are identical to the platform permission functions in
-- 0007: gcos_platform_resolve_session / gcos_platform_require /
-- gcos_platform_role_for_user all join with `revoked_at IS NULL`.
-- A revoked owner (revoked_at set) leaves the index and a new owner may be
-- created through the controlled bootstrap flow; historical rows are kept.
--
-- SAFETY: this migration REFUSES to run if more than one active owner already
-- exists. It never deletes, revokes, or merges rows. Operator must resolve
-- duplicates manually before re-running.
--
-- Idempotent: safe to re-run (CREATE UNIQUE INDEX IF NOT EXISTS).

BEGIN;

-- 1. Precondition: abort if the database already violates the invariant.
DO $$
DECLARE n INT;
BEGIN
  SELECT count(*) INTO n
    FROM platform_role
   WHERE role = 'PLATFORM_OWNER' AND revoked_at IS NULL;
  IF n > 1 THEN
    RAISE EXCEPTION
      'PLATFORM_OWNER_UNIQUENESS_PRECHECK_FAILED: found % active PLATFORM_OWNER rows; resolve manually before applying 0008',
      n
      USING ERRCODE = '23514';
  END IF;
  RAISE NOTICE '[0008] active PLATFORM_OWNER count before migration: %', n;
END $$;

-- 2. The database-level guarantee. The indexed expression is a constant for
--    the only role we constrain, so this is a partial unique index over the
--    single "active owner" slot. NULL revoked_at rows for other roles are not
--    indexed; revoked owner rows are not indexed (history preserved).
CREATE UNIQUE INDEX IF NOT EXISTS platform_role_single_active_owner_uq
  ON platform_role ((role))
  WHERE role = 'PLATFORM_OWNER' AND revoked_at IS NULL;

COMMENT ON INDEX platform_role_single_active_owner_uq IS
  'MVP-04.1: guarantees at most one active PLATFORM_OWNER. DB-enforced, not app-level.';

COMMIT;
