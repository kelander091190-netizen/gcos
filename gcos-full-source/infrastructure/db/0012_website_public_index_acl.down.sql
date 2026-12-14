-- Rollback for 0012_website_public_index_acl.sql (HARDENING-01 / P2-1).
--
-- Restores ONLY the privileges that 0012 revoked from gcos_app, returning the
-- table ACL to the exact pre-0012 state: gcos_app = SELECT, INSERT, UPDATE,
-- DELETE (arwd). It does NOT grant TRUNCATE / REFERENCES / TRIGGER (never held),
-- does NOT touch PUBLIC (never held a grant), and does NOT modify any other
-- role, table, function, trigger or RLS policy.

BEGIN;

-- Restore the four privileges gcos_app held before 0012 (0011 granted arwd:
-- SELECT/INSERT/UPDATE/DELETE). SELECT was never revoked; re-granting it is a
-- harmless no-op that makes the restored end state explicit.
GRANT SELECT, INSERT, UPDATE, DELETE ON public_website_index TO gcos_app;

COMMIT;
