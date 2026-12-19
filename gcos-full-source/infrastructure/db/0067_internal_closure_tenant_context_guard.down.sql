-- GCOS internal-closure - 0067 tenant GUC forgery guard (Down).
-- Strict reverse of 0067 Up. Isolated PG16 scratch databases only.

BEGIN;

REVOKE EXECUTE ON FUNCTION public.gcos_internal_tenant_context_valid() FROM gcos_app;
REVOKE EXECUTE ON FUNCTION public.gcos_internal_set_tenant_context(TEXT, TEXT) FROM gcos_app;
DROP FUNCTION IF EXISTS public.gcos_internal_tenant_context_valid();
DROP FUNCTION IF EXISTS public.gcos_internal_set_tenant_context(TEXT, TEXT);

REVOKE ALL ON TABLE public.gcos_tenant_context_seal FROM PUBLIC, gcos_app, gcos_platform_app;
DROP TABLE IF EXISTS public.gcos_tenant_context_seal;

REVOKE SELECT ON TABLE public.tenant, public.membership FROM gcos_tenant_ctx_owner;
REVOKE USAGE ON SCHEMA public FROM gcos_tenant_ctx_owner;
-- Role is cluster-wide; only drop when no leftover dependency exists in this db.
DROP ROLE IF EXISTS gcos_tenant_ctx_owner;

COMMIT;
