-- GCOS Phase 14 rollback for 0041.

BEGIN;

DROP FUNCTION IF EXISTS public.gcos_user_primary_tenant_id(CHAR(26));
DROP POLICY IF EXISTS mfa_recovery_request_tenant_isolation ON public.mfa_recovery_request;
ALTER TABLE public.mfa_recovery_request NO FORCE ROW LEVEL SECURITY;
ALTER TABLE public.mfa_recovery_request DISABLE ROW LEVEL SECURITY;
DROP INDEX IF EXISTS public.mfa_recovery_request_tenant_idx;
ALTER TABLE public.mfa_recovery_request
  DROP CONSTRAINT IF EXISTS mfa_recovery_request_tenant_fk;
ALTER TABLE public.mfa_recovery_request
  DROP COLUMN IF EXISTS tenant_id;

COMMIT;
