-- GCOS Phase38 R1.3.1 - merchant-side quota confirm/release least privilege (Up).
--
-- Does not modify frozen 0072 or delivered 0073. R1.3 removed direct UPDATE on
-- public.quota_reservation from gcos_app, but 0072's gcos_quota_confirm and
-- gcos_quota_release remained SECURITY INVOKER and therefore attempted the
-- UPDATE with the caller's privileges. Merchant confirm/release paths were
-- broken unless a superuser connection was used.
--
-- R1.3.1 rule:
--   * merchant callers act ONLY through authorized database functions;
--   * no table-level UPDATE is granted to gcos_app;
--   * tenant identity is taken from the trusted app.tenant_id GUC and must
--     equal p_tenant_id; missing or mismatched context is rejected;
--   * platform identity is taken from session_user, never from a GUC;
--   * both functions are SECURITY DEFINER with a fixed search_path and are
--     owned by the dedicated NOLOGIN NOBYPASSRLS definer owner;
--   * PUBLIC receives no EXECUTE; gcos_app receives only these two functions;
--   * global expiry remains platform-only and is not granted to gcos_app.
--
-- Scope: isolated PG16 scratch databases only. NOT registered in the frozen
-- migration ledger. Idempotent and paired with a down file.

BEGIN;

-- ---------------------------------------------------------------------------
-- 0. Preconditions.
-- ---------------------------------------------------------------------------
DO $pre$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'gcos_quota_definer_owner') THEN
    RAISE EXCEPTION 'R1_3_1_0074_PRECONDITION_FAILED: definer owner missing; apply 0073 first'
      USING ERRCODE = '55000';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'gcos_app')
     OR NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'gcos_platform_app') THEN
    RAISE EXCEPTION 'R1_3_1_0074_PRECONDITION_FAILED: application roles missing'
      USING ERRCODE = '55000';
  END IF;
  IF EXISTS (
    SELECT 1 FROM pg_roles
    WHERE rolname IN ('gcos_app', 'gcos_platform_app') AND (rolsuper OR rolbypassrls)
  ) THEN
    RAISE EXCEPTION 'R1_3_1_0074_PRECONDITION_FAILED: app roles must be NOSUPERUSER NOBYPASSRLS'
      USING ERRCODE = '55000';
  END IF;
  IF to_regprocedure('public.gcos_quota_confirm(character,character)') IS NULL
     OR to_regprocedure('public.gcos_quota_release(character,character)') IS NULL THEN
    RAISE EXCEPTION 'R1_3_1_0074_PRECONDITION_FAILED: 0072 confirm/release functions missing'
      USING ERRCODE = '55000';
  END IF;
END
$pre$;

-- ---------------------------------------------------------------------------
-- 1. confirm: tenant-bound SECURITY DEFINER CAS transition.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.gcos_quota_confirm(
  p_tenant_id      CHAR(26),
  p_reservation_id CHAR(26)
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $fn$
DECLARE
  v_state   TEXT;
  v_updated INTEGER;
BEGIN
  IF session_user = 'gcos_app'::name THEN
    IF NULLIF(current_setting('app.tenant_id', true), '') IS DISTINCT FROM p_tenant_id::text THEN
      RAISE EXCEPTION 'QUOTA_TENANT_CONTEXT_MISMATCH' USING ERRCODE = '42501';
    END IF;
  ELSIF session_user NOT IN (
    'gcos_platform_app'::name, 'migadmin'::name, 'gcos_quota_definer_owner'::name
  ) THEN
    RAISE EXCEPTION 'QUOTA_CONFIRM_FORBIDDEN' USING ERRCODE = '42501';
  END IF;

  SELECT state INTO v_state
    FROM public.quota_reservation
   WHERE tenant_id = p_tenant_id AND id = p_reservation_id
   FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', FALSE, 'code', 'NOT_FOUND');
  END IF;
  IF v_state = 'CONFIRMED' THEN
    RETURN jsonb_build_object('ok', TRUE, 'code', 'ALREADY_CONFIRMED');
  END IF;
  IF v_state <> 'RESERVED' THEN
    RETURN jsonb_build_object('ok', FALSE, 'code', 'INVALID_STATE', 'state', v_state);
  END IF;

  UPDATE public.quota_reservation
     SET state = 'CONFIRMED', decided_at = now()
   WHERE tenant_id = p_tenant_id AND id = p_reservation_id AND state = 'RESERVED';
  GET DIAGNOSTICS v_updated = ROW_COUNT;
  IF v_updated <> 1 THEN
    RETURN jsonb_build_object('ok', FALSE, 'code', 'CONFIRM_RACE_LOST');
  END IF;
  RETURN jsonb_build_object('ok', TRUE, 'code', 'CONFIRMED');
END
$fn$;

-- ---------------------------------------------------------------------------
-- 2. release: tenant-bound SECURITY DEFINER CAS transition.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.gcos_quota_release(
  p_tenant_id      CHAR(26),
  p_reservation_id CHAR(26)
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $fn$
DECLARE
  v_state   TEXT;
  v_updated INTEGER;
BEGIN
  IF session_user = 'gcos_app'::name THEN
    IF NULLIF(current_setting('app.tenant_id', true), '') IS DISTINCT FROM p_tenant_id::text THEN
      RAISE EXCEPTION 'QUOTA_TENANT_CONTEXT_MISMATCH' USING ERRCODE = '42501';
    END IF;
  ELSIF session_user NOT IN (
    'gcos_platform_app'::name, 'migadmin'::name, 'gcos_quota_definer_owner'::name
  ) THEN
    RAISE EXCEPTION 'QUOTA_RELEASE_FORBIDDEN' USING ERRCODE = '42501';
  END IF;

  SELECT state INTO v_state
    FROM public.quota_reservation
   WHERE tenant_id = p_tenant_id AND id = p_reservation_id
   FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', FALSE, 'code', 'NOT_FOUND');
  END IF;
  IF v_state = 'RELEASED' THEN
    RETURN jsonb_build_object('ok', TRUE, 'code', 'ALREADY_RELEASED');
  END IF;
  IF v_state <> 'RESERVED' THEN
    RETURN jsonb_build_object('ok', FALSE, 'code', 'INVALID_STATE', 'state', v_state);
  END IF;

  UPDATE public.quota_reservation
     SET state = 'RELEASED', decided_at = now()
   WHERE tenant_id = p_tenant_id AND id = p_reservation_id AND state = 'RESERVED';
  GET DIAGNOSTICS v_updated = ROW_COUNT;
  IF v_updated <> 1 THEN
    RETURN jsonb_build_object('ok', FALSE, 'code', 'RELEASE_RACE_LOST');
  END IF;
  RETURN jsonb_build_object('ok', TRUE, 'code', 'RELEASED');
END
$fn$;

-- ---------------------------------------------------------------------------
-- 3. Ownership and EXECUTE convergence.
-- ---------------------------------------------------------------------------
ALTER FUNCTION public.gcos_quota_confirm(CHAR(26), CHAR(26))
  OWNER TO gcos_quota_definer_owner;
ALTER FUNCTION public.gcos_quota_release(CHAR(26), CHAR(26))
  OWNER TO gcos_quota_definer_owner;

REVOKE ALL ON FUNCTION public.gcos_quota_confirm(CHAR(26), CHAR(26)) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.gcos_quota_release(CHAR(26), CHAR(26)) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.gcos_quota_confirm(CHAR(26), CHAR(26))
  TO gcos_quota_definer_owner, gcos_app, gcos_platform_app;
GRANT EXECUTE ON FUNCTION public.gcos_quota_release(CHAR(26), CHAR(26))
  TO gcos_quota_definer_owner, gcos_app, gcos_platform_app;

-- ---------------------------------------------------------------------------
-- 4. Migration assertions.
-- ---------------------------------------------------------------------------
DO $assert$
DECLARE
  v_bad_owner      INTEGER;
  v_not_definer    INTEGER;
  v_bad_path       INTEGER;
  v_public_execute BOOLEAN;
  v_app_update     BOOLEAN;
  v_app_execute    BOOLEAN;
  v_owner_attrs    RECORD;
BEGIN
  SELECT count(*) INTO v_bad_owner
    FROM pg_proc p JOIN pg_roles r ON r.oid = p.proowner
   WHERE p.oid IN (
      'public.gcos_quota_confirm(character,character)'::regprocedure,
      'public.gcos_quota_release(character,character)'::regprocedure
   ) AND r.rolname <> 'gcos_quota_definer_owner';
  IF v_bad_owner <> 0 THEN
    RAISE EXCEPTION 'R1_3_1_0074_ASSERT_FAILED: % confirm/release function(s) not owned by definer owner', v_bad_owner
      USING ERRCODE = '55000';
  END IF;

  SELECT count(*) INTO v_not_definer
    FROM pg_proc
   WHERE oid IN (
      'public.gcos_quota_confirm(character,character)'::regprocedure,
      'public.gcos_quota_release(character,character)'::regprocedure
   ) AND NOT prosecdef;
  IF v_not_definer <> 0 THEN
    RAISE EXCEPTION 'R1_3_1_0074_ASSERT_FAILED: % function(s) are not SECURITY DEFINER', v_not_definer
      USING ERRCODE = '55000';
  END IF;

  SELECT count(*) INTO v_bad_path
    FROM pg_proc p
   WHERE p.oid IN (
      'public.gcos_quota_confirm(character,character)'::regprocedure,
      'public.gcos_quota_release(character,character)'::regprocedure
   ) AND NOT EXISTS (
      SELECT 1 FROM unnest(COALESCE(p.proconfig, ARRAY[]::text[])) AS c
       WHERE c LIKE 'search_path=%'
   );
  IF v_bad_path <> 0 THEN
    RAISE EXCEPTION 'R1_3_1_0074_ASSERT_FAILED: % function(s) lack fixed search_path', v_bad_path
      USING ERRCODE = '55000';
  END IF;

  v_public_execute :=
       has_function_privilege('public', 'public.gcos_quota_confirm(character,character)', 'EXECUTE')
    OR has_function_privilege('public', 'public.gcos_quota_release(character,character)', 'EXECUTE');
  IF v_public_execute THEN
    RAISE EXCEPTION 'R1_3_1_0074_ASSERT_FAILED: PUBLIC must not have confirm/release EXECUTE'
      USING ERRCODE = '55000';
  END IF;

  v_app_update := has_table_privilege('gcos_app', 'public.quota_reservation', 'UPDATE');
  IF v_app_update THEN
    RAISE EXCEPTION 'R1_3_1_0074_ASSERT_FAILED: gcos_app must not hold direct UPDATE on quota_reservation'
      USING ERRCODE = '55000';
  END IF;

  v_app_execute :=
       has_function_privilege('gcos_app', 'public.gcos_quota_confirm(character,character)', 'EXECUTE')
    AND has_function_privilege('gcos_app', 'public.gcos_quota_release(character,character)', 'EXECUTE');
  IF NOT v_app_execute THEN
    RAISE EXCEPTION 'R1_3_1_0074_ASSERT_FAILED: gcos_app must have function-only confirm/release EXECUTE'
      USING ERRCODE = '55000';
  END IF;

  IF has_function_privilege('gcos_app', 'public.gcos_quota_expire_stale(timestamptz)', 'EXECUTE') THEN
    RAISE EXCEPTION 'R1_3_1_0074_ASSERT_FAILED: gcos_app must not have global expire EXECUTE'
      USING ERRCODE = '55000';
  END IF;

  SELECT rolsuper, rolbypassrls, rolcanlogin INTO v_owner_attrs
    FROM pg_roles WHERE rolname = 'gcos_quota_definer_owner';
  IF v_owner_attrs.rolsuper OR v_owner_attrs.rolbypassrls OR v_owner_attrs.rolcanlogin THEN
    RAISE EXCEPTION 'R1_3_1_0074_ASSERT_FAILED: definer owner must be NOLOGIN NOSUPERUSER NOBYPASSRLS'
      USING ERRCODE = '55000';
  END IF;
END
$assert$;

COMMIT;
