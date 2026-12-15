-- =============================================================================
-- DECISION REQUEST — NOT APPROVED / NOT EXECUTED / DO NOT APPLY
-- target: isolated PG16 only (scratch DB, e.g. gcos_test @ 127.0.0.1:55435)
-- DR id: DR-MIG-03  (see ../../../../MIGRATION_DECISION_REQUESTS.md)
-- Depends on: DR-MIG-01 (definer resolver present BEFORE revoke, otherwise
--             buyer token redemption breaks);
--             DR-MIG-04 (authoritative migration number + ledger Phase B).
-- Purpose: consolidate gcos_app privilege narrowing (order_access UPDATE/DELETE
--          removal; audit of remaining direct grants on the three target
--          tables). This file is CUMULATIVE-AUDIT: DR_MIG_01 already contains
--          the order_access REVOKE; this file restates it so reviewers see the
--          end-state grant matrix in one place. Do NOT apply both blindly —
--          REVOKE is idempotent, but confirm with DR-MIG-04 which file is the
--          single authoritative migration.
-- NOT applied: audit-only under docs/.../PROPOSED_NOT_APPLIED/. Do NOT copy to
--              infrastructure/db/, do NOT run in ANY DB without approval.
-- Evidence: probe_00_catalog.out — order_access gcos_app S/I/U/D=t/t/t/t
--           (cross-tenant UPDATE 1 row in probe_01); ops_dispute=t/t/t/f;
--           ops_dispute_evidence=t/t/f/f.
-- =============================================================================

BEGIN;

-- -----------------------------------------------------------------------------
-- 1. End-state privilege audit (read-only; expected values after DR-MIG-01/02)
-- -----------------------------------------------------------------------------
-- Expected (isolated scratch, post-apply):
--   order_access         : SELECT=t INSERT=t UPDATE=f DELETE=f  (was t/t/t/t)
--   ops_dispute          : SELECT=t INSERT=t UPDATE=t DELETE=f  (unchanged)
--   ops_dispute_evidence : SELECT=t INSERT=t UPDATE=f DELETE=f  (unchanged)
-- Run as migadmin (postgres superuser of scratch) to inspect grants:
--   SELECT relname,
--          has_table_privilege('gcos_app',oid,'SELECT') sel,
--          has_table_privilege('gcos_app',oid,'INSERT') ins,
--          has_table_privilege('gcos_app',oid,'UPDATE') upd,
--          has_table_privilege('gcos_app',oid,'DELETE') del
--     FROM pg_class WHERE relname IN ('order_access','ops_dispute',
--                                      'ops_dispute_evidence');

-- -----------------------------------------------------------------------------
-- 2. Privilege narrowing statements (idempotent)
--    IMPORTANT: REVOKE UPDATE/DELETE on order_access is only SAFE after
--    public.gcos_order_access_resolve_research(TEXT,CHAR(64)) from DR_MIG_01
--    exists and callers are switched (separate authorized code change).
-- -----------------------------------------------------------------------------
REVOKE UPDATE ON public.order_access FROM gcos_app;
REVOKE DELETE ON public.order_access FROM gcos_app;

-- Definer resolver execute stays granted to gcos_app (from DR_MIG_01):
--   GRANT EXECUTE ON FUNCTION
--     public.gcos_order_access_resolve_research(TEXT,CHAR(64)) TO gcos_app;
-- No direct table UPDATE/DELETE is needed by buyer flows after the switch.

-- Confirm no BYPASSRLS was granted as part of consolidation (guard):
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='gcos_app' AND (rolsuper OR rolbypassrls)) THEN
    RAISE EXCEPTION 'PRECONDITION_FAILED: gcos_app superuser/bypassrls must never be set';
  END IF;
END $$;

COMMIT;

-- -----------------------------------------------------------------------------
-- DOWN ( proposed — isolated scratch DB ONLY )
-- -----------------------------------------------------------------------------
-- BEGIN;
-- GRANT UPDATE, DELETE ON public.order_access TO gcos_app;  -- legacy restore
-- COMMIT;
-- (Down of the definer function and RLS policies is in DR_MIG_01/02 Down.)

-- -----------------------------------------------------------------------------
-- Verification plan (NOT executed here)
-- 1) Re-run probe_00_catalog.sql as gcos_app after applying DR-MIG-01/02/03 in
--    isolated scratch -> order_access S/I/U/D = t/t/f/f.
-- 2) Re-run probe_01_tenant_isolation.sql -> NEG-01/01b = 0 rows / 0 affected.
-- 3) Definer resolver: own token -> 1 row; cross-tenant token -> 0 (no leak);
--    gcos_app direct UPDATE/DELETE -> permission denied.
-- 4) ops_dispute / evidence grants unchanged; RLS from DR_MIG_02 constrains them.
