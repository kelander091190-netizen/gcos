-- GCOS DEF-30security acceptance delta — post 0020 Trust Anchor
--
-- FILE CREATION ONLY. NOT EXECUTED. NO DATABASE CONNECTION.
--
-- NEW baseline target: DEF-30 / EXEC-24 / TEST-0 / PUBLIC-0.
-- This is a SEPARATE acceptance script. It does NOT modify 0015 or the
-- existing postgres_security_acceptance.sql (27/21 baseline), which must still
-- pass when run at its original step (17) BEFORE 0020 is applied.
--
-- Additive to the 27/21 suite: after 0020 Up, the public schema must contain
-- 30 SECURITY DEFINER functions (27 original + 3 trust-anchor functions),
-- gcos_app must hold effective EXECUTE on 24 (21 original + 3), and the
-- immutable trigger guard must be SECURITY INVOKER (prosecdef=false) so it is
-- NOT counted among the 30.
--
-- Every assertion raises EXCEPTION 'DEF30_FAIL: ...' with SQLSTATE 55000.
-- Catalog queries must run as migration administrator (ACL visibility is
-- role-filtered). Run only after 0020 Up is separately authorized+executed.

BEGIN;

-- G30-1: the three new functions resolve and are SECURITY DEFINER.
DO $$
DECLARE
  v_create oid := to_regprocedure(
    'public.gcos_guest_order_trust_anchor_create(CHAR(26),TEXT,CHAR(26),TEXT,CHAR(26),CHAR(64),BOOLEAN,TEXT,CHAR(26),CHAR(26))');
  v_lookup oid := to_regprocedure(
    'public.gcos_guest_order_trust_anchor_lookup(TEXT,TEXT)');
  v_revoke oid := to_regprocedure(
    'public.gcos_guest_order_trust_anchor_revoke(TEXT,TEXT,TEXT)');
BEGIN
  IF v_create IS NULL OR v_lookup IS NULL OR v_revoke IS NULL THEN
    RAISE EXCEPTION 'DEF30_FAIL: a trust-anchor DEFINER function signature is missing'
      USING ERRCODE = '55000';
  END IF;
  IF EXISTS (
    SELECT 1 FROM pg_proc p
     WHERE p.oid IN (v_create, v_lookup, v_revoke) AND NOT p.prosecdef
  ) THEN
    RAISE EXCEPTION 'DEF30_FAIL: a trust-anchor function is not SECURITY DEFINER'
      USING ERRCODE = '55000';
  END IF;
END
$$;

-- G30-2: total SECURITY DEFINER function count in public schema = 30.
DO $$
DECLARE
  v_count int;
BEGIN
  SELECT count(*) INTO v_count
    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
   WHERE n.nspname = 'public' AND p.prosecdef;
  IF v_count <> 30 THEN
    RAISE EXCEPTION 'DEF30_FAIL: SECURITY DEFINER count %, expected 30', v_count
      USING ERRCODE = '55000';
  END IF;
END
$$;

-- G30-3: gcos_app effective EXECUTE on DEFINER functions = 24.
DO $$
DECLARE
  v_count int;
BEGIN
  SELECT count(*) INTO v_count
    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
   WHERE n.nspname = 'public' AND p.prosecdef
     AND has_function_privilege('gcos_app', p.oid, 'EXECUTE');
  IF v_count <> 24 THEN
    RAISE EXCEPTION 'DEF30_FAIL: gcos_app DEFINER EXECUTE count %, expected 24', v_count
      USING ERRCODE = '55000';
  END IF;
END
$$;

-- G30-4: gcos_test_app and PUBLIC hold NO explicit EXECUTE on DEFINER functions.
DO $$
BEGIN
  IF EXISTS (
    WITH fn AS (
      SELECT p.oid, COALESCE(p.proacl, acldefault('f'::"char", p.proowner)) AS effective_acl
        FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
       WHERE n.nspname = 'public' AND p.prosecdef
    ), acl AS (
      SELECT f.oid,
        COALESCE(bool_or(a.grantee=0 AND a.privilege_type='EXECUTE'),false) AS public_exec,
        COALESCE(bool_or(a.grantee=(SELECT oid FROM pg_roles WHERE rolname='gcos_test_app')
                         AND a.privilege_type='EXECUTE'),false) AS test_exec
        FROM fn f LEFT JOIN LATERAL aclexplode(f.effective_acl) a ON TRUE
       GROUP BY f.oid
    )
    SELECT 1 FROM acl WHERE public_exec OR test_exec
  ) THEN
    RAISE EXCEPTION 'DEF30_FAIL: PUBLIC/gcos_test_app holds explicit EXECUTE on a DEFINER function'
      USING ERRCODE = '55000';
  END IF;
END
$$;

-- G30-5: new functions owner = gcos_s1_owner (non-superuser), search_path exact.
DO $$
DECLARE
  v_owner oid := (SELECT oid FROM pg_roles WHERE rolname = 'gcos_s1_owner');
  r record;
BEGIN
  IF v_owner IS NULL OR EXISTS (SELECT 1 FROM pg_roles WHERE oid = v_owner AND rolsuper) THEN
    RAISE EXCEPTION 'DEF30_FAIL: gcos_s1_owner missing or superuser'
      USING ERRCODE = '55000';
  END IF;
  FOR r IN
    SELECT unnest(ARRAY[
      'public.gcos_guest_order_trust_anchor_create(CHAR(26),TEXT,CHAR(26),TEXT,CHAR(26),CHAR(64),BOOLEAN,TEXT,CHAR(26),CHAR(26))',
      'public.gcos_guest_order_trust_anchor_lookup(TEXT,TEXT)',
      'public.gcos_guest_order_trust_anchor_revoke(TEXT,TEXT,TEXT)'
    ]::TEXT[]) AS sig
  LOOP
    IF NOT EXISTS (
      SELECT 1 FROM pg_proc p
       WHERE p.oid = to_regprocedure(r.sig)
         AND p.proowner = v_owner
         AND p.proconfig = ARRAY['search_path=pg_catalog, public, pg_temp']
    ) THEN
      RAISE EXCEPTION 'DEF30_FAIL: owner/search_path mismatch for %', r.sig
        USING ERRCODE = '55000';
    END IF;
  END LOOP;
END
$$;

-- G30-6: immutable guard trigger function is SECURITY INVOKER (not counted).
DO $$
DECLARE
  v_guard oid := to_regprocedure('public.gcos_guest_order_trust_anchor_immutable_guard()');
BEGIN
  IF v_guard IS NULL THEN
    RAISE EXCEPTION 'DEF30_FAIL: immutable guard function missing'
      USING ERRCODE = '55000';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = v_guard AND p.prosecdef) THEN
    RAISE EXCEPTION 'DEF30_FAIL: immutable guard must be SECURITY INVOKER (prosecdef=false)'
      USING ERRCODE = '55000';
  END IF;
END
$$;

-- G30-7: no direct table DML to gcos_app on the anchor table.
DO $$
DECLARE
  v_rel oid := 'public.guest_order_trust_anchor'::regclass;
BEGIN
  IF has_table_privilege('gcos_app', v_rel, 'SELECT')
     OR has_table_privilege('gcos_app', v_rel, 'INSERT')
     OR has_table_privilege('gcos_app', v_rel, 'UPDATE')
     OR has_table_privilege('gcos_app', v_rel, 'DELETE') THEN
    RAISE EXCEPTION 'DEF30_FAIL: gcos_app holds direct DML on guest_order_trust_anchor'
      USING ERRCODE = '55000';
  END IF;
END
$$;

COMMIT;
