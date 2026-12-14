-- GCOS Phase31 0047 DOWN — reverse of 0047_phase31_merchant_rbac.sql.
--
-- Strict reverse order: policies, grants, junction table, then catalogues.
-- Only for isolated scratch databases; never run on production or any
-- database holding merchant data. membership.role (0001) is NOT touched.

BEGIN;

DROP POLICY IF EXISTS merchant_role_permission_tenant_isolation
  ON public.merchant_role_permission;
DROP POLICY IF EXISTS merchant_permission_tenant_isolation
  ON public.merchant_permission;
DROP POLICY IF EXISTS merchant_role_tenant_isolation
  ON public.merchant_role;

REVOKE ALL ON public.merchant_role_permission FROM gcos_app;
REVOKE ALL ON public.merchant_permission FROM gcos_app;
REVOKE ALL ON public.merchant_role FROM gcos_app;

DROP TABLE IF EXISTS public.merchant_role_permission;
DROP TABLE IF EXISTS public.merchant_permission;
DROP TABLE IF EXISTS public.merchant_role;

COMMIT;
