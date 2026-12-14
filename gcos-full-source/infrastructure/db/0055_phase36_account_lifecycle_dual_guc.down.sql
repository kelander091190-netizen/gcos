-- GCOS Phase36 / A组 — 0055 DOWN — strict reverse of
-- 0055_phase36_account_lifecycle_dual_guc.sql.
--
-- Restores the exact 0032 account_lifecycle + account_lifecycle_audit RLS
-- policies (single app.tenant_id branch OR app.platform_context='1'). Only for
-- isolated scratch databases; never run on production. After this DOWN the
-- two policies are byte-equivalent to their 0032 baseline.

BEGIN;

DROP POLICY IF EXISTS account_lifecycle_tenant_isolation ON public.account_lifecycle;
CREATE POLICY account_lifecycle_tenant_isolation ON public.account_lifecycle
  USING (
    tenant_id = current_setting('app.tenant_id', true)
    OR current_setting('app.platform_context', true) = '1'
  )
  WITH CHECK (
    tenant_id = current_setting('app.tenant_id', true)
    OR current_setting('app.platform_context', true) = '1'
  );

DROP POLICY IF EXISTS account_lifecycle_audit_tenant_isolation ON public.account_lifecycle_audit;
CREATE POLICY account_lifecycle_audit_tenant_isolation ON public.account_lifecycle_audit
  USING (
    tenant_id = current_setting('app.tenant_id', true)
    OR current_setting('app.platform_context', true) = '1'
  )
  WITH CHECK (
    tenant_id = current_setting('app.tenant_id', true)
    OR current_setting('app.platform_context', true) = '1'
  );

ALTER TABLE public.account_lifecycle ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.account_lifecycle FORCE  ROW LEVEL SECURITY;
ALTER TABLE public.account_lifecycle_audit ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.account_lifecycle_audit FORCE  ROW LEVEL SECURITY;

COMMIT;
