-- =============================================================================
-- DECISION REQUEST — NOT APPROVED / NOT EXECUTED / DO NOT APPLY
-- target: isolated PG16 only (scratch DB, e.g. gcos_test @ 127.0.0.1:55435)
-- DR id: DR-MIG-01  (see ../../../../MIGRATION_DECISION_REQUESTS.md)
-- Depends on: DR-MIG-04 (authoritative migration number + ledger Phase B
--             authorization). Number below is a PLACEHOLDER — do NOT infer
--             "0056 = available" from filenames; V2 ledger seed is 0001..0022
--             and Phase B is NOT AUTHORIZED.
-- Purpose: ENABLE+FORCE RLS on public.order_access; tenant branch via dual GUC;
--          add a SECURITY DEFINER resolver so unauthenticated buyer token_hash
--          lookup keeps working; revoke broad UPDATE/DELETE from gcos_app.
-- NOT applied: this file lives under docs/.../evidence/db/PROPOSED_NOT_APPLIED/.
--              It is audit-only. Do NOT copy into infrastructure/db/.
--              Do NOT run in ANY database (including isolated) without explicit
--              written approval and a real migration number from DR-MIG-04.
-- Evidence: probe_00_catalog.out / probe_01_tenant_isolation.out (LEAK: 2 rows,
--           cross-tenant UPDATE 1) — see DATABASE_AND_RLS_TEST_REPORT.md.
-- =============================================================================
-- Migration id (PLACEHOLDER — to be assigned by authoritative ledger flow):
--   <DR-MIG-04-ASSIGNED-ID>_order_access_tenant_isolation
-- Idempotent: yes (IF NOT EXISTS / DROP POLICY IF EXISTS guards).
-- Frozen boundary: 0001..0053 unchanged; no existing function signature altered.
-- Compatibility: callers order.service.ts:586, buyer-order.service.ts:161,
--   mock-payment-bridge.service.ts:95 must be switched to
--   public.gcos_order_access_resolve_* in a SEPARATE authorized code change;
--   until then, applying this migration in isolation WILL BREAK buyer token
--   lookup (no GUC -> FORCE RLS -> 0 rows). This is why it is NOT applied.

-- -----------------------------------------------------------------------------
-- UP ( proposed )
-- -----------------------------------------------------------------------------
BEGIN;

-- 0. Precondition guards (audit intent; no-op if absent)
--    gcos_app must be NOBYPASSRLS (verified L1: rolbypassrls=false).
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='gcos_app' AND rolbypassrls) THEN
    RAISE EXCEPTION 'PRECONDITION_FAILED: gcos_app has BYPASSRLS';
  END IF;
END $$;

-- 1. Enable + FORCE RLS
ALTER TABLE public.order_access ENABLE  ROW LEVEL SECURITY;
ALTER TABLE public.order_access FORCE   ROW LEVEL SECURITY;

-- 2. Tenant isolation policy (dual GUC: tenant + user; platform fail-closed)
--    Note: order_access.tenant_id is CHAR(26); gcos_tenant_id() returns CHAR(26).
DROP POLICY IF EXISTS order_access_tenant_isolation ON public.order_access;
CREATE POLICY order_access_tenant_isolation ON public.order_access
  USING (
    (tenant_id = public.gcos_tenant_id()
     AND NULLIF(current_setting('app.user_id', true), '') IS NOT NULL)
    OR
    (current_setting('app.platform_ops_scope', true) = '1'
     AND NULLIF(current_setting('app.platform_actor_id', true), '') IS NOT NULL)
  )
  WITH CHECK (
    (tenant_id = public.gcos_tenant_id()
     AND NULLIF(current_setting('app.user_id', true), '') IS NOT NULL)
    OR
    (current_setting('app.platform_ops_scope', true) = '1'
     AND NULLIF(current_setting('app.platform_actor_id', true), '') IS NOT NULL)
  );

-- 3. SECURITY DEFINER resolver for unauthenticated buyer token redemption.
--    Owner must be a NOLOGIN/NOSUPERUSER/NOBYPASSRLS owner role (pattern: 0013
--    gcos_s1_owner). Returns ONLY (tenant_id, order_id) — never token_hash or
--    full row; no UPDATE/DELETE surface. Fixed search_path; fail-closed.
CREATE OR REPLACE FUNCTION public.gcos_order_access_resolve_research(
  p_order_no  TEXT,
  p_token_hash CHAR(64)
) RETURNS TABLE(tenant_id_out CHAR(26), order_id_out CHAR(26))
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
BEGIN
  IF p_order_no IS NULL OR length(p_order_no) = 0
     OR p_token_hash IS NULL OR length(p_token_hash) <> 64 THEN
    RETURN;
  END IF;
  RETURN QUERY
    SELECT oa.tenant_id, oa.order_id
      FROM public.order_access oa
     WHERE oa.order_no = p_order_no AND oa.token_hash = p_token_hash
     LIMIT 1;
END $$;

REVOKE ALL ON FUNCTION public.gcos_order_access_resolve_research(TEXT, CHAR(64)) FROM PUBLIC;
GRANT  EXECUTE ON FUNCTION public.gcos_order_access_resolve_research(TEXT, CHAR(64)) TO gcos_app;

-- 4. Least privilege: remove the cross-tenant write amplifier (NEG-01b).
REVOKE UPDATE, DELETE ON public.order_access FROM gcos_app;
-- SELECT/INSERT remain (both constrained by FORCE RLS policy above).

COMMIT;

-- -----------------------------------------------------------------------------
-- DOWN ( proposed — isolated scratch DB ONLY; never for production cutover )
-- -----------------------------------------------------------------------------
-- BEGIN;
-- REVOKE EXECUTE ON FUNCTION public.gcos_order_access_resolve_research(TEXT, CHAR(64)) FROM gcos_app;
-- DROP FUNCTION IF EXISTS public.gcos_order_access_resolve_research(TEXT, CHAR(64));
-- GRANT UPDATE, DELETE ON public.order_access TO gcos_app;   -- restore legacy grant
-- DROP POLICY IF EXISTS order_access_tenant_isolation ON public.order_access;
-- ALTER TABLE public.order_access NO FORCE ROW LEVEL SECURITY;
-- ALTER TABLE public.order_access DISABLE ROW LEVEL SECURITY;
-- COMMIT;

-- -----------------------------------------------------------------------------
-- Post-apply verification plan (isolated PG16, gcos_app role, NOT executed here)
-- 1) NEG-01  : tenant A context SELECT tenant B order_access rows -> 0 (was 2)
-- 2) NEG-01b : tenant A context UPDATE tenant B row -> 0 affected (was 1)
-- 3) RESOLVE : gcos_order_access_resolve_research(own order_no, own token_hash)
--              returns exactly 1 row (tenant_id, order_id); wrong token -> 0.
-- 4) NO-GUC  : plain SELECT without app.tenant_id -> 0 rows (fail-closed)
-- 5) REVOKE  : gcos_app UPDATE/DELETE on order_access denied.
-- 6) Up/Down/ReUp on isolated scratch DB; capture raw logs.
