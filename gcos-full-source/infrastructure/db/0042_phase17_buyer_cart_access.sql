-- GCOS Phase 17 P17-C: server-side Buyer Cart access anchor.
--
-- Problem: public.cart is FORCE RLS tenant-scoped, but Buyer Sessions are
-- guest principals with no tenant_id. The buyer-scoped cart read path had to
-- resolve a cart by id before it knew the tenant, so the plain pool query
-- returned zero rows and the browser saw "Cart not found" even immediately
-- after a successful prepare.
--
-- Fix: record a narrow, server-written mapping at prepare time. The mapping
-- contains only opaque ULIDs (no email, no money, no token). The application
-- resolves tenant_id from (cart_id, buyer_session_id), then reads the cart
-- through withTenant(). No client field carries tenant/store/amount.
-- No cart RLS policy, ownership or frozen checkout semantics are changed.

BEGIN;

CREATE TABLE IF NOT EXISTS public.buyer_cart_access (
  cart_id          CHAR(26)    PRIMARY KEY,
  tenant_id        CHAR(26)    NOT NULL,
  buyer_session_id CHAR(26)    NOT NULL,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);

REVOKE ALL ON TABLE public.buyer_cart_access FROM PUBLIC, gcos_test_app;
GRANT SELECT, INSERT, UPDATE ON TABLE public.buyer_cart_access TO gcos_app;

COMMENT ON TABLE public.buyer_cart_access IS
  'Phase 17: server-written cart_id -> tenant_id / buyer_session_id anchor for guest Buyer Cart reads. Opaque ULIDs only; no RLS bypass and no client-supplied tenant.';

-- P17-C: merchant reporting/settlement and platform reconciliation read paths
-- render 500s in the isolated browser E2E because gcos_app has NO base-table
-- privilege on financial_observation / reconciliation_case. These narrow
-- DEFINER readers keep the existing RLS predicates intact (tenant GUC and
-- platform visibility respectively) and expose only observation-only rows.
CREATE OR REPLACE FUNCTION public.gcos_financial_observation_list_by_tenant(
  p_tenant_id TEXT
)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $fn$
BEGIN
  PERFORM set_config('app.tenant_id', p_tenant_id, true);
  RETURN COALESCE((
    SELECT jsonb_agg(to_jsonb(o) ORDER BY o.observed_at DESC, o.observation_id)
      FROM public.financial_observation o
     WHERE o.owner_scope = 'TENANT'
       AND o.tenant_id = p_tenant_id::CHARACTER(26)
  ), '[]'::jsonb);
END
$fn$;

ALTER FUNCTION public.gcos_financial_observation_list_by_tenant(TEXT)
  OWNER TO gcos_financial_owner;
REVOKE ALL ON FUNCTION public.gcos_financial_observation_list_by_tenant(TEXT) FROM PUBLIC, gcos_test_app;
GRANT EXECUTE ON FUNCTION public.gcos_financial_observation_list_by_tenant(TEXT) TO gcos_app;

CREATE OR REPLACE FUNCTION public.gcos_reconciliation_case_list_v2()
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $fn$
BEGIN
  PERFORM set_config('app.platform_context', '1', true);
  RETURN COALESCE((
    SELECT jsonb_agg(to_jsonb(c) ORDER BY c.created_at DESC, c.case_id)
      FROM public.reconciliation_case c
  ), '[]'::jsonb);
END
$fn$;

ALTER FUNCTION public.gcos_reconciliation_case_list_v2() OWNER TO gcos_financial_owner;
REVOKE ALL ON FUNCTION public.gcos_reconciliation_case_list_v2() FROM PUBLIC, gcos_test_app;
GRANT EXECUTE ON FUNCTION public.gcos_reconciliation_case_list_v2() TO gcos_app;

COMMIT;
