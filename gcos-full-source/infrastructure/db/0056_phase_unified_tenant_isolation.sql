-- GCOS unified package — 0056 tenant isolation for order_access / ops_dispute /
-- ops_dispute_evidence (Up).
--
-- Context: GCOS-NEXT-UNIFIED-AFTERSALES-SECURITY-AND-MEDIA-NATIVE-INTEGRATION-001.
-- Derived from DR-MIG-01/02/03 proposals under
-- docs/internal-readiness/aftersales-operations-tenant-security/evidence/db/PROPOSED_NOT_APPLIED/.
-- Numbering: next sequential file after 0055. Migration-ledger V2 registration
-- remains gated by its own Phase B approval (see DECISION_REQUEST_MIG_LEDGER_0056_0057.md);
-- this file is executed only in isolated PG16 scratch databases (Up/Down/ReUp).
--
-- Scope (no existing 0001..0055 file is modified, no existing function
-- signature is altered):
--   1. public.order_access      -> ENABLE + FORCE RLS, tenant / platform-dual-GUC
--      policy; SECURITY DEFINER resolver (owner gcos_platform_definer_rls,
--      BYPASSRLS, fixed search_path) so the unauthenticated buyer token lookup
--      keeps working; REVOKE UPDATE, DELETE from gcos_app.
--   2. public.ops_dispute       -> ENABLE + FORCE RLS, three server-context
--      branches: merchant-tenant, buyer-own (app.user_id == buyer_ref, tenant
--      branch not active), platform dual GUC (full adjudication visibility).
--   3. public.ops_dispute_evidence -> ENABLE + FORCE RLS, visibility follows
--      the parent dispute under the same branches; author scope is constrained
--      on INSERT (tenant/buyer may only write BUYER/MERCHANT evidence,
--      platform context may write PLATFORM/SYSTEM evidence).
--
-- Fail-closed: with no GUC the predicates evaluate to NULL/FALSE -> 0 rows.
-- Idempotent: DROP POLICY IF EXISTS / CREATE OR REPLACE / IF NOT EXISTS guards.

BEGIN;

-- ---------------------------------------------------------------------------
-- 0. Preconditions (raise, never silently continue).
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'gcos_app') THEN
    RAISE EXCEPTION 'UNIFIED_0056_PRECONDITION_FAILED: role gcos_app missing'
      USING ERRCODE = '55000';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'gcos_app' AND (rolsuper OR rolbypassrls)) THEN
    RAISE EXCEPTION 'UNIFIED_0056_PRECONDITION_FAILED: gcos_app must be NOSUPERUSER NOBYPASSRLS'
      USING ERRCODE = '55000';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'gcos_platform_definer_rls' AND rolbypassrls) THEN
    RAISE EXCEPTION 'UNIFIED_0056_PRECONDITION_FAILED: definer owner gcos_platform_definer_rls (BYPASSRLS) missing'
      USING ERRCODE = '55000';
  END IF;
  IF to_regclass('public.order_access') IS NULL
     OR to_regclass('public.ops_dispute') IS NULL
     OR to_regclass('public.ops_dispute_evidence') IS NULL THEN
    RAISE EXCEPTION 'UNIFIED_0056_PRECONDITION_FAILED: target tables missing'
      USING ERRCODE = '55000';
  END IF;
  IF to_regprocedure('public.gcos_tenant_id()') IS NULL THEN
    RAISE EXCEPTION 'UNIFIED_0056_PRECONDITION_FAILED: public.gcos_tenant_id() missing'
      USING ERRCODE = '55000';
  END IF;
END
$$;

-- ---------------------------------------------------------------------------
-- 1. public.order_access
-- ---------------------------------------------------------------------------
ALTER TABLE public.order_access ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.order_access FORCE  ROW LEVEL SECURITY;

DROP POLICY IF EXISTS order_access_tenant_isolation ON public.order_access;
CREATE POLICY order_access_tenant_isolation ON public.order_access
  USING (
    (tenant_id = public.gcos_tenant_id())
    OR
    (current_setting('app.platform_ops_scope', true) = '1'
     AND NULLIF(current_setting('app.platform_actor_id', true), '') IS NOT NULL)
  )
  WITH CHECK (
    (tenant_id = public.gcos_tenant_id())
    OR
    (current_setting('app.platform_ops_scope', true) = '1'
     AND NULLIF(current_setting('app.platform_actor_id', true), '') IS NOT NULL)
  );

-- SECURITY DEFINER resolver for buyer token redemption. Only (tenant_id,
-- order_id) is returned; never token_hash, order_no or the full row.
-- Owner gcos_platform_definer_rls has BYPASSRLS (FORCE RLS does not apply to
-- BYPASSRLS roles); fixed search_path; strict input validation.
CREATE OR REPLACE FUNCTION public.gcos_order_access_resolve(
  p_order_no   TEXT,
  p_token_hash CHAR(64)
) RETURNS TABLE(tenant_id_out CHAR(26), order_id_out CHAR(26))
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
BEGIN
  IF p_order_no IS NULL OR length(p_order_no) = 0 OR length(p_order_no) > 128 THEN
    RETURN;
  END IF;
  IF p_token_hash IS NULL OR p_token_hash !~ '^[0-9a-f]{64}$' THEN
    RETURN;
  END IF;
  RETURN QUERY
    SELECT oa.tenant_id, oa.order_id
      FROM public.order_access oa
     WHERE oa.order_no = p_order_no
       AND oa.token_hash = p_token_hash
     LIMIT 1;
END
$$;

ALTER FUNCTION public.gcos_order_access_resolve(TEXT, CHAR(64))
  OWNER TO gcos_platform_definer_rls;
REVOKE ALL ON FUNCTION public.gcos_order_access_resolve(TEXT, CHAR(64)) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.gcos_order_access_resolve(TEXT, CHAR(64)) TO gcos_app;
-- The definer owner bypasses RLS (BYPASSRLS) but still needs a table GRANT.
GRANT SELECT ON public.order_access TO gcos_platform_definer_rls;

COMMENT ON FUNCTION public.gcos_order_access_resolve(TEXT, CHAR(64)) IS
  'Buyer order-access token resolver (definer, BYPASSRLS owner). Returns tenant_id + order_id only; fail-closed.';

-- Least privilege: order_access is insert-once / resolve-only. The cross-tenant
-- UPDATE/DELETE amplifier is removed.
REVOKE UPDATE, DELETE ON public.order_access FROM gcos_app;
GRANT SELECT, INSERT ON public.order_access TO gcos_app;

-- ---------------------------------------------------------------------------
-- 2. public.ops_dispute
-- ---------------------------------------------------------------------------
ALTER TABLE public.ops_dispute ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ops_dispute FORCE  ROW LEVEL SECURITY;

DROP POLICY IF EXISTS ops_dispute_tenant_platform_isolation ON public.ops_dispute;
CREATE POLICY ops_dispute_tenant_platform_isolation ON public.ops_dispute
  USING (
    (tenant_id IS NOT NULL AND tenant_id = public.gcos_tenant_id())
    OR
    (tenant_id IS NULL
     AND NULLIF(current_setting('app.tenant_id', true), '') IS NULL
     AND NULLIF(current_setting('app.user_id', true), '') IS NOT NULL
     AND buyer_ref = current_setting('app.user_id', true))
    OR
    (current_setting('app.platform_ops_scope', true) = '1'
     AND NULLIF(current_setting('app.platform_actor_id', true), '') IS NOT NULL)
  )
  WITH CHECK (
    (tenant_id IS NOT NULL AND tenant_id = public.gcos_tenant_id())
    OR
    (tenant_id IS NULL
     AND NULLIF(current_setting('app.tenant_id', true), '') IS NULL
     AND NULLIF(current_setting('app.user_id', true), '') IS NOT NULL
     AND buyer_ref = current_setting('app.user_id', true))
    OR
    (current_setting('app.platform_ops_scope', true) = '1'
     AND NULLIF(current_setting('app.platform_actor_id', true), '') IS NOT NULL)
  );

-- ---------------------------------------------------------------------------
-- 3. public.ops_dispute_evidence
--    READ: visible when the parent dispute is visible under the same branches.
--    WRITE: BUYER/MERCHANT evidence requires a tenant or buyer-own parent;
--           PLATFORM/SYSTEM evidence requires the platform dual GUC.
-- ---------------------------------------------------------------------------
ALTER TABLE public.ops_dispute_evidence ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ops_dispute_evidence FORCE  ROW LEVEL SECURITY;

DROP POLICY IF EXISTS ops_dispute_evidence_parent_isolation ON public.ops_dispute_evidence;
CREATE POLICY ops_dispute_evidence_parent_isolation ON public.ops_dispute_evidence
  USING (
    EXISTS (
      SELECT 1 FROM public.ops_dispute d
       WHERE d.id = ops_dispute_evidence.dispute_id
         AND (
           (d.tenant_id IS NOT NULL AND d.tenant_id = public.gcos_tenant_id())
           OR
           (d.tenant_id IS NULL
            AND NULLIF(current_setting('app.tenant_id', true), '') IS NULL
            AND NULLIF(current_setting('app.user_id', true), '') IS NOT NULL
            AND d.buyer_ref = current_setting('app.user_id', true))
           OR
           (current_setting('app.platform_ops_scope', true) = '1'
            AND NULLIF(current_setting('app.platform_actor_id', true), '') IS NOT NULL)
         )
    )
  )
  WITH CHECK (
    (
      author_scope IN ('BUYER', 'MERCHANT')
      AND EXISTS (
        SELECT 1 FROM public.ops_dispute d
         WHERE d.id = ops_dispute_evidence.dispute_id
           AND (
             (d.tenant_id IS NOT NULL AND d.tenant_id = public.gcos_tenant_id())
             OR
             (d.tenant_id IS NULL
              AND NULLIF(current_setting('app.tenant_id', true), '') IS NULL
              AND NULLIF(current_setting('app.user_id', true), '') IS NOT NULL
              AND d.buyer_ref = current_setting('app.user_id', true))
           )
      )
    )
    OR
    (
      author_scope IN ('PLATFORM', 'SYSTEM')
      AND current_setting('app.platform_ops_scope', true) = '1'
      AND NULLIF(current_setting('app.platform_actor_id', true), '') IS NOT NULL
    )
  );

COMMENT ON TABLE public.ops_dispute_evidence IS
  'Append-only ops dispute evidence. 0056: FORCE RLS via parent-dispute visibility.';

COMMIT;
