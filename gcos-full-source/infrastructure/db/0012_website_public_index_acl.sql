-- GCOS Website Builder W1-A — HARDENING-01 (P2-1).
--
-- Goal: revoke gcos_app's DIRECT write access to public_website_index. The
-- table must be writable ONLY through the SECURITY DEFINER trigger function
-- gcos_sync_public_website_index() (owner = gcos, SECURITY DEFINER, fixed
-- search_path = public). SELECT is retained for the existing read path.
--
-- WHY SAFE: the trigger function runs as its owner (gcos), NOT as gcos_app,
-- so it does not depend on gcos_app's table grants. Revoking INSERT/UPDATE/
-- DELETE from gcos_app therefore cannot break publish/unpublish/rollback
-- index synchronization. No function, trigger, RLS or owner is changed.
--
-- Scope: PRECISELY the privilege change described in P2-1. No data, no schema,
-- no other table, no other role, no PUBLIC grant is altered here except the
-- defensive confirmation that PUBLIC holds no write grant (it never did).
--
-- Idempotent and forward-only. Does NOT modify 0011_website_builder.sql.

BEGIN;

-- 1. Confirm PUBLIC has no write grant on the index. PUBLIC never received one;
--    REVOKE is a no-op guard so no residual grant can survive unnoticed.
REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER
  ON public_website_index FROM PUBLIC;

-- 2. Revoke every direct write / DDL-adjacent privilege from gcos_app.
--    (TRUNCATE/REFERENCES/TRIGGER were already absent per 0011; revoked here
--    defensively so the intended least-privilege end state is explicit.)
REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER
  ON public_website_index FROM gcos_app;

-- 3. Retain the minimum required read privilege for the existing public read
--    path. No expansion: SELECT was already granted in 0011.
GRANT SELECT ON public_website_index TO gcos_app;

COMMIT;
