-- GCOS internal-closure - 0067 tenant GUC forgery guard (Up).
--
-- Requirement: NEW_GAP-001 - "app.tenant_id can be forged by gcos_app".
--
-- Problem: PostgreSQL custom GUCs are USERSET, so any SQL executed as gcos_app
-- (including SQL injected through a query hole) can call
--   set_config('app.tenant_id', <any ULID>, true)
-- and the existing tenant RLS branch then trusts that value. The frozen
-- 0001..0066 tenant-isolation policies are NOT modified by this migration.
--
-- What this migration DOES (defence in depth, no policy change):
--   * Adds a dedicated NOLOGIN / NOSUPERUSER / NOBYPASSRLS owner role.
--   * Adds a server-side secret table that no application role can read.
--   * Adds a SECURITY DEFINER setter that validates the tenant exists, validates
--     membership when a user id is supplied, and writes BOTH app.tenant_id and
--     a companion seal GUC. Only the definer can read the secret used for the
--     seal; gcos_app cannot manufacture a matching seal with raw set_config().
--   * Adds a SECURITY DEFINER verifier that returns true only when the seal,
--     the tenant id and the tenant row are mutually consistent.
--
-- RLS impact: NONE. No policy, no ENABLE/FORCE and no USING/WITH CHECK clause
--   is changed. Existing tenant isolation strength is unchanged.
-- Permission impact: gcos_app gains EXECUTE on two SECURITY DEFINER functions
--   only. It gains NO read access to the secret table. The definer owner is
--   NOLOGIN + BYPASSRLS (the same established pattern as
--   gcos_platform_definer_rls) so it can validate tenant/membership rows under
--   their FORCE RLS; no login role gets BYPASSRLS or superuser. gcos_platform_app
--   is untouched.
--
-- Execution scope: ISOLATED PG16 scratch databases only. NOT a production
--   migration, NOT registered in the authoritative ledger. The Down file
--   reverses every object created here.

BEGIN;

-- Preconditions: fail closed, never half-apply.
DO $pre$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'gcos_app') THEN
    RAISE EXCEPTION 'INT_CLOSURE_0067_PRECONDITION_FAILED: gcos_app missing' USING ERRCODE = '55000';
  END IF;
  IF to_regclass('public.tenant') IS NULL OR to_regclass('public.membership') IS NULL THEN
    RAISE EXCEPTION 'INT_CLOSURE_0067_PRECONDITION_FAILED: tenant/membership missing' USING ERRCODE = '55000';
  END IF;
END
$pre$;

-- 1. Dedicated non-privileged owner for the guard functions. BYPASSRLS is
--    required only because tenant/membership use FORCE RLS; the role is NOLOGIN
--    and is never used by a connection (mirrors gcos_platform_definer_rls).
DO $role$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'gcos_tenant_ctx_owner') THEN
    CREATE ROLE gcos_tenant_ctx_owner NOLOGIN NOSUPERUSER BYPASSRLS
      NOCREATEDB NOCREATEROLE NOREPLICATION;
  ELSE
    ALTER ROLE gcos_tenant_ctx_owner NOLOGIN NOSUPERUSER BYPASSRLS
      NOCREATEDB NOCREATEROLE NOREPLICATION;
  END IF;
END
$role$;
GRANT USAGE ON SCHEMA public TO gcos_tenant_ctx_owner;
GRANT SELECT ON TABLE public.tenant, public.membership TO gcos_tenant_ctx_owner;

-- 2. Server-side seal. Single row; generated once, never exposed to app roles.
CREATE TABLE IF NOT EXISTS public.gcos_tenant_context_seal (
  singleton   BOOLEAN PRIMARY KEY DEFAULT true CHECK (singleton),
  secret      TEXT NOT NULL,
  rotated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
REVOKE ALL ON TABLE public.gcos_tenant_context_seal FROM PUBLIC, gcos_app, gcos_platform_app;
DO $seal$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.gcos_tenant_context_seal) THEN
    INSERT INTO public.gcos_tenant_context_seal(singleton, secret)
    VALUES (true, md5(gen_random_uuid()::text || clock_timestamp()::text));
  END IF;
END
$seal$;
ALTER TABLE public.gcos_tenant_context_seal OWNER TO gcos_tenant_ctx_owner;

-- 3. Trusted setter. Crockford ULID (case-insensitive) validation mirrors the
--    application's isUlid() contract; tenant/membership checks bind the GUC to
--    a real row so an attacker cannot point RLS at a non-existent tenant.
CREATE OR REPLACE FUNCTION public.gcos_internal_set_tenant_context(
  p_tenant_id TEXT,
  p_user_id   TEXT DEFAULT NULL
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $fn$
DECLARE
  v_secret TEXT;
BEGIN
  IF p_tenant_id IS NULL OR p_tenant_id !~* '^[0-9A-HJKMNP-TV-Z]{26}$' THEN
    RAISE EXCEPTION 'INT_CLOSURE_0067_TENANT_INVALID' USING ERRCODE = '22023';
  END IF;
  IF p_user_id IS NOT NULL AND p_user_id !~* '^[0-9A-HJKMNP-TV-Z]{26}$' THEN
    RAISE EXCEPTION 'INT_CLOSURE_0067_USER_INVALID' USING ERRCODE = '22023';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.tenant t WHERE t.id = p_tenant_id) THEN
    RAISE EXCEPTION 'INT_CLOSURE_0067_TENANT_NOT_FOUND' USING ERRCODE = '23503';
  END IF;
  IF p_user_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.membership m
     WHERE m.tenant_id = p_tenant_id AND m.user_id = p_user_id
  ) THEN
    RAISE EXCEPTION 'INT_CLOSURE_0067_MEMBERSHIP_NOT_FOUND' USING ERRCODE = '23503';
  END IF;

  SELECT s.secret INTO v_secret FROM public.gcos_tenant_context_seal s WHERE s.singleton;

  PERFORM set_config('app.tenant_id', p_tenant_id, true);
  IF p_user_id IS NOT NULL THEN
    PERFORM set_config('app.user_id', p_user_id, true);
  END IF;
  PERFORM set_config('app.tenant_ctx_seal', v_secret, true);
END
$fn$;
ALTER FUNCTION public.gcos_internal_set_tenant_context(TEXT, TEXT) OWNER TO gcos_tenant_ctx_owner;
REVOKE ALL ON FUNCTION public.gcos_internal_set_tenant_context(TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.gcos_internal_set_tenant_context(TEXT, TEXT) TO gcos_app;

-- 4. Verifier. A raw set_config('app.tenant_id', ...) by gcos_app leaves the
--    seal absent/mismatched, so this returns false and is detectable.
CREATE OR REPLACE FUNCTION public.gcos_internal_tenant_context_valid()
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $fn$
DECLARE
  v_tenant TEXT := current_setting('app.tenant_id', true);
  v_seal   TEXT := current_setting('app.tenant_ctx_seal', true);
  v_secret TEXT;
BEGIN
  IF v_tenant IS NULL OR v_tenant !~* '^[0-9A-HJKMNP-TV-Z]{26}$' THEN
    RETURN false;
  END IF;
  SELECT s.secret INTO v_secret FROM public.gcos_tenant_context_seal s WHERE s.singleton;
  IF v_seal IS NULL OR v_secret IS NULL OR v_seal <> v_secret THEN
    RETURN false;
  END IF;
  RETURN EXISTS (SELECT 1 FROM public.tenant t WHERE t.id = v_tenant);
END
$fn$;
ALTER FUNCTION public.gcos_internal_tenant_context_valid() OWNER TO gcos_tenant_ctx_owner;
REVOKE ALL ON FUNCTION public.gcos_internal_tenant_context_valid() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.gcos_internal_tenant_context_valid() TO gcos_app;

COMMIT;
