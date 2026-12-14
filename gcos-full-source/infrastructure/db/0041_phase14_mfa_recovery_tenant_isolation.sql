-- GCOS Phase 14 P1-D: data-layer tenant isolation for MFA recovery requests.
-- No identity documents, no real email/SMS, no permission widening.

BEGIN;

ALTER TABLE public.mfa_recovery_request
  ADD COLUMN IF NOT EXISTS tenant_id CHAR(26);

-- Tenant ownership is derived from membership (app_user has no tenant_id column).
-- One owner may hold multiple memberships; pick the earliest deterministically.
UPDATE public.mfa_recovery_request r
   SET tenant_id = m.tenant_id
  FROM (
    SELECT user_id, tenant_id,
           row_number() OVER (PARTITION BY user_id ORDER BY created_at, tenant_id) AS rn
      FROM public.membership
  ) m
 WHERE m.user_id = r.user_id AND m.rn = 1 AND r.tenant_id IS NULL;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.mfa_recovery_request WHERE tenant_id IS NULL) THEN
    RAISE EXCEPTION 'MFA_RECOVERY_TENANT_BACKFILL_INCOMPLETE';
  END IF;
END
$$;

ALTER TABLE public.mfa_recovery_request
  ALTER COLUMN tenant_id SET NOT NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'mfa_recovery_request_tenant_fk'
  ) THEN
    ALTER TABLE public.mfa_recovery_request
      ADD CONSTRAINT mfa_recovery_request_tenant_fk
      FOREIGN KEY (tenant_id) REFERENCES public.tenant(id);
  END IF;
END
$$;

CREATE INDEX IF NOT EXISTS mfa_recovery_request_tenant_idx
  ON public.mfa_recovery_request (tenant_id, status, created_at DESC);

ALTER TABLE public.mfa_recovery_request ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mfa_recovery_request FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS mfa_recovery_request_tenant_isolation ON public.mfa_recovery_request;
CREATE POLICY mfa_recovery_request_tenant_isolation
  ON public.mfa_recovery_request
  USING (
    tenant_id = gcos_tenant_id()
    OR current_setting('app.platform_context', true) = '1'
  )
  WITH CHECK (
    tenant_id = gcos_tenant_id()
    OR current_setting('app.platform_context', true) = '1'
  );

COMMENT ON TABLE public.mfa_recovery_request IS
  'Phase 14: tenant-scoped MFA recovery workflow; platform review uses server-side-only app.platform_context.';

-- MFA recovery runs outside an authenticated tenant session (device loss).
-- The application role cannot read membership under RLS without a tenant
-- context, so expose a narrow DEFINER helper returning ONLY the deterministic
-- primary tenant id for a user. No membership rows or other identities leak.
CREATE OR REPLACE FUNCTION public.gcos_user_primary_tenant_id(p_user_id CHAR(26))
RETURNS CHAR(26)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $fn$
DECLARE v_tenant CHAR(26);
BEGIN
  SELECT m.tenant_id INTO v_tenant
    FROM public.membership m
   WHERE m.user_id = p_user_id
   ORDER BY m.created_at, m.tenant_id
   LIMIT 1;
  RETURN v_tenant;
END
$fn$;

REVOKE ALL ON FUNCTION public.gcos_user_primary_tenant_id(CHAR(26)) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.gcos_user_primary_tenant_id(CHAR(26)) TO gcos_app;

COMMENT ON FUNCTION public.gcos_user_primary_tenant_id(CHAR(26)) IS
  'Phase 14: deterministic primary tenant for MFA recovery; DEFINER read of membership, returns tenant id only.';

COMMIT;
