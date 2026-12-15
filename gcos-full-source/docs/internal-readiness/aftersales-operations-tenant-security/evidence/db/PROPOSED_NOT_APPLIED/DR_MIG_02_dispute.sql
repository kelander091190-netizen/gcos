-- =============================================================================
-- DECISION REQUEST — NOT APPROVED / NOT EXECUTED / DO NOT APPLY
-- target: isolated PG16 only (scratch DB, e.g. gcos_test @ 127.0.0.1:55435)
-- DR id: DR-MIG-02  (see ../../../../MIGRATION_DECISION_REQUESTS.md)
-- Depends on: DR-MIG-04 (authoritative migration number + ledger Phase B
--             authorization); business confirmation of dispute ownership:
--             0032:182 COMMENT "buyer rows have NULL tenant_id, merchant rows
--             carry tenant_id" -> merchant rows = tenant data, buyer/platform
--             rows = platform-managed data.
-- Number below is a PLACEHOLDER — V2 ledger seed 0001..0022; Phase B not
-- authorized; 0054/0055 exist as files but unregistered. Do NOT infer 0056+.
-- Purpose: ENABLE+FORCE RLS on public.ops_dispute and
--          public.ops_dispute_evidence; 3-branch tenant / platform / fail-closed
--          policies. Evidence table has no tenant_id: use parent-dispute EXISTS
--          strategy (Option C-1 conservative) so no column addition is required.
-- NOT applied: audit-only under docs/.../PROPOSED_NOT_APPLIED/. Do NOT copy to
--              infrastructure/db/, do NOT run in ANY DB without approval.
-- Evidence: probe_01_tenant_isolation.out (ops_dispute B rows visible=1;
--           ops_dispute_evidence B rows visible=1) — LEAK CONFIRMED.
-- =============================================================================
-- Migration id (PLACEHOLDER — DR-MIG-04 assigns):
--   <DR-MIG-04-ASSIGNED-ID>_ops_dispute_tenant_isolation

BEGIN;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='gcos_app' AND rolbypassrls) THEN
    RAISE EXCEPTION 'PRECONDITION_FAILED: gcos_app has BYPASSRLS';
  END IF;
END $$;

-- -----------------------------------------------------------------------------
-- 1. ops_dispute — three branches
--    a) merchant tenant row : tenant_id IS NOT NULL AND = gcos_tenant_id()+user
--    b) platform/buyer row  : tenant_id IS NULL AND platform dual-GUC
--    c) otherwise           : deny (no GUC -> 0 rows, fail-closed)
-- -----------------------------------------------------------------------------
ALTER TABLE public.ops_dispute ENABLE  ROW LEVEL SECURITY;
ALTER TABLE public.ops_dispute FORCE   ROW LEVEL SECURITY;
DROP POLICY IF EXISTS ops_dispute_tenant_platform_isolation ON public.ops_dispute;
CREATE POLICY ops_dispute_tenant_platform_isolation ON public.ops_dispute
  USING (
    (tenant_id IS NOT NULL
     AND tenant_id = public.gcos_tenant_id()
     AND NULLIF(current_setting('app.user_id', true), '') IS NOT NULL)
    OR
    (tenant_id IS NULL
     AND current_setting('app.platform_ops_scope', true) = '1'
     AND NULLIF(current_setting('app.platform_actor_id', true), '') IS NOT NULL)
  )
  WITH CHECK (
    (tenant_id IS NOT NULL
     AND tenant_id = public.gcos_tenant_id()
     AND NULLIF(current_setting('app.user_id', true), '') IS NOT NULL)
    OR
    (tenant_id IS NULL
     AND current_setting('app.platform_ops_scope', true) = '1'
     AND NULLIF(current_setting('app.platform_actor_id', true), '') IS NOT NULL)
  );
-- gcos_app SELECT/INSERT/UPDATE retained; RLS constrains all. No DELETE (already none).

-- -----------------------------------------------------------------------------
-- 2. ops_dispute_evidence — parent-dispute correlation (no new column)
--    Visible if the parent dispute is visible under the same three-branch rule.
--    PLATFORM/SYSTEM evidence additionally requires platform dual-GUC.
-- -----------------------------------------------------------------------------
ALTER TABLE public.ops_dispute_evidence ENABLE  ROW LEVEL SECURITY;
ALTER TABLE public.ops_dispute_evidence FORCE   ROW LEVEL SECURITY;
DROP POLICY IF EXISTS ops_dispute_evidence_parent_isolation ON public.ops_dispute_evidence;
CREATE POLICY ops_dispute_evidence_parent_isolation ON public.ops_dispute_evidence
  USING (
    (
      author_scope IN ('BUYER','MERCHANT')
      AND EXISTS (
        SELECT 1 FROM public.ops_dispute d
         WHERE d.id = ops_dispute_evidence.dispute_id
           AND d.tenant_id = public.gcos_tenant_id()
           AND NULLIF(current_setting('app.user_id', true), '') IS NOT NULL
      )
    )
    OR
    (
      author_scope IN ('PLATFORM','SYSTEM')
      AND current_setting('app.platform_ops_scope', true) = '1'
      AND NULLIF(current_setting('app.platform_actor_id', true), '') IS NOT NULL
    )
  )
  WITH CHECK (
    (
      author_scope IN ('BUYER','MERCHANT')
      AND EXISTS (
        SELECT 1 FROM public.ops_dispute d
         WHERE d.id = ops_dispute_evidence.dispute_id
           AND d.tenant_id = public.gcos_tenant_id()
           AND NULLIF(current_setting('app.user_id', true), '') IS NOT NULL
      )
    )
    OR
    (
      author_scope IN ('PLATFORM','SYSTEM')
      AND current_setting('app.platform_ops_scope', true) = '1'
      AND NULLIF(current_setting('app.platform_actor_id', true), '') IS NOT NULL
    )
  );
-- Note: RLS policy referencing parent table requires the invoking role to have
-- SELECT on ops_dispute (gcos_app does). Verify no infinite recursion in scratch.
-- gcos_app SELECT/INSERT retained; no UPDATE/DELETE (append-only evidence).

COMMIT;

-- -----------------------------------------------------------------------------
-- DOWN ( proposed — isolated scratch DB ONLY )
-- -----------------------------------------------------------------------------
-- BEGIN;
-- DROP POLICY IF EXISTS ops_dispute_evidence_parent_isolation ON public.ops_dispute_evidence;
-- ALTER TABLE public.ops_dispute_evidence NO FORCE ROW LEVEL SECURITY;
-- ALTER TABLE public.ops_dispute_evidence DISABLE ROW LEVEL SECURITY;
-- DROP POLICY IF EXISTS ops_dispute_tenant_platform_isolation ON public.ops_dispute;
-- ALTER TABLE public.ops_dispute NO FORCE ROW LEVEL SECURITY;
-- ALTER TABLE public.ops_dispute DISABLE ROW LEVEL SECURITY;
-- COMMIT;

-- -----------------------------------------------------------------------------
-- Post-apply verification plan (isolated PG16, gcos_app, NOT executed here)
-- 1) merchant tenant A context reads tenant B ops_dispute -> 0 (was 1)
-- 2) tenant A context reads tenant B ops_dispute_evidence -> 0 (was 1)
-- 3) platform dual-GUC reads tenant_id NULL buyer rows -> visible
-- 4) no GUC -> 0 rows on both tables (fail-closed)
-- 5) appendEvidence same-tx (postgres-ops-store.ts:437) WITH CHECK passes for
--    legitimate author_scope; rollback leaves no residual evidence row.
-- 6) platform snapshot (postgres-ops-read.store.ts:314) with platform GUC works;
--    without GUC -> 0 (acceptable fail-closed).
-- 7) Up/Down/ReUp on isolated scratch DB; capture raw logs.
