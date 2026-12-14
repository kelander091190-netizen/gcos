-- GCOS Phase 13 0037 DOWN. Destructive: drops the two additive Phase 13 tables,
-- their RLS policies and append-only triggers. Only for isolated scratch
-- databases; never run on production or any database holding merchant data.
-- Frozen migrations 0001-0036 are untouched.

BEGIN;

DROP TRIGGER IF EXISTS settlement_application_append_only
  ON public.settlement_application;
DROP TRIGGER IF EXISTS merchant_permission_audit_append_only
  ON public.merchant_permission_audit;

DROP POLICY IF EXISTS settlement_application_tenant_isolation
  ON public.settlement_application;
DROP POLICY IF EXISTS merchant_permission_audit_tenant_isolation
  ON public.merchant_permission_audit;

REVOKE ALL ON public.settlement_application FROM gcos_app;
REVOKE ALL ON public.merchant_permission_audit FROM gcos_app;

DROP TABLE IF EXISTS public.settlement_application;
DROP TABLE IF EXISTS public.merchant_permission_audit;

COMMIT;
