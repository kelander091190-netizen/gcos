-- GCOS unified package — 0056 tenant isolation (Down).
-- Restores the exact pre-0056 state: no RLS on the three tables, legacy
-- order_access grants, no resolver function. Isolated scratch DB only.

BEGIN;

DO $$
BEGIN
  IF to_regclass('public.order_access') IS NULL
     OR to_regclass('public.ops_dispute') IS NULL
     OR to_regclass('public.ops_dispute_evidence') IS NULL THEN
    RAISE EXCEPTION 'UNIFIED_0056_DOWN_PRECONDITION_FAILED: target tables missing'
      USING ERRCODE = '55000';
  END IF;
END
$$;

-- 3. ops_dispute_evidence
DROP POLICY IF EXISTS ops_dispute_evidence_parent_isolation ON public.ops_dispute_evidence;
ALTER TABLE public.ops_dispute_evidence NO FORCE ROW LEVEL SECURITY;
ALTER TABLE public.ops_dispute_evidence DISABLE ROW LEVEL SECURITY;
COMMENT ON TABLE public.ops_dispute_evidence IS
  'Phase 7 internal ops dispute evidence (append-only).';

-- 2. ops_dispute
DROP POLICY IF EXISTS ops_dispute_tenant_platform_isolation ON public.ops_dispute;
ALTER TABLE public.ops_dispute NO FORCE ROW LEVEL SECURITY;
ALTER TABLE public.ops_dispute DISABLE ROW LEVEL SECURITY;

-- 1. order_access
REVOKE EXECUTE ON FUNCTION public.gcos_order_access_resolve(TEXT, CHAR(64)) FROM gcos_app;
REVOKE SELECT ON public.order_access FROM gcos_platform_definer_rls;
DROP FUNCTION IF EXISTS public.gcos_order_access_resolve(TEXT, CHAR(64));
GRANT UPDATE, DELETE ON public.order_access TO gcos_app;
DROP POLICY IF EXISTS order_access_tenant_isolation ON public.order_access;
ALTER TABLE public.order_access NO FORCE ROW LEVEL SECURITY;
ALTER TABLE public.order_access DISABLE ROW LEVEL SECURITY;

COMMIT;
