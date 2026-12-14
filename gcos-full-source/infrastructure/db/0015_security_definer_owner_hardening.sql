-- GCOS MVP-05 S2 - 0015 SECURITY DEFINER owner/ACL hardening (Up)
--
-- FILE CREATION ONLY. NOT EXECUTED. NO DATABASE CONNECTION.
--
-- Depends on: 0001-0013+patch, 0014a, 0014. Runs BEFORE any application
-- connection and before T1-T12. Never modify frozen 0001-0014 files.
--
-- Founder decision 26E (方案 A):
--   * 27 SECURITY DEFINER functions total.
--   * gcos_sync_public_website_index() joins the matrix, sharing
--     gcos_public_index_definer with gcos_sync_public_store_index().
--   * gcos_public_index_definer receives column-level SELECT only on
--     website(id,slug,tenant_id,deleted_at) and
--     website_publish(website_id,current_release_id,status).
--   * public_store_index: SELECT, INSERT, UPDATE, DELETE.
--   * public_website_index: SELECT, INSERT, DELETE (no UPDATE).
--   * No BYPASSRLS except gcos_platform_definer_rls.
--   * No temporary Owner memberships.
--   * No automatic Superuser Owner restoration.
--
-- Fail-closed: any missing object, wrong role attribute, wrong signature,
-- wrong owner, wrong ACL, wrong proconfig, wrong table/column grant, wrong
-- RLS state or wrong membership raises an exception with SQLSTATE 55000.

BEGIN;

-- ---------------------------------------------------------------------------
-- 0. Role preconditions.
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  r RECORD;
BEGIN
  FOR r IN
    SELECT *
      FROM (VALUES
        ('gcos_platform_definer_rls', TRUE),
        ('gcos_platform_definer', FALSE),
        ('gcos_ops_definer', FALSE),
        ('gcos_public_index_definer', FALSE),
        ('gcos_s1_owner', FALSE)
      ) AS v(rolname, expect_bypassrls)
  LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r.rolname) THEN
      IF r.rolname = 'gcos_s1_owner' THEN
        RAISE EXCEPTION 'MIGRATION_PRECONDITION_FAILED: role gcos_s1_owner must be created by 0013'
          USING ERRCODE = '55000';
      ELSIF r.rolname = 'gcos_platform_definer_rls' THEN
        CREATE ROLE gcos_platform_definer_rls NOLOGIN NOSUPERUSER BYPASSRLS
          NOCREATEDB NOCREATEROLE NOREPLICATION NOINHERIT;
      ELSE
        EXECUTE format(
          'CREATE ROLE %I NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOREPLICATION NOINHERIT',
          r.rolname);
      END IF;
    END IF;
  END LOOP;

  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'gcos_app') THEN
    RAISE EXCEPTION 'MIGRATION_PRECONDITION_FAILED: role gcos_app missing'
      USING ERRCODE = '55000';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'gcos_test_app') THEN
    RAISE EXCEPTION 'MIGRATION_PRECONDITION_FAILED: role gcos_test_app missing'
      USING ERRCODE = '55000';
  END IF;
END
$$;

DO $$
DECLARE
  r RECORD;
  v_role pg_roles%ROWTYPE;
BEGIN
  FOR r IN
    SELECT *
      FROM (VALUES
        ('gcos_platform_definer_rls', TRUE),
        ('gcos_platform_definer', FALSE),
        ('gcos_ops_definer', FALSE),
        ('gcos_public_index_definer', FALSE),
        ('gcos_s1_owner', FALSE)
      ) AS v(rolname, expect_bypassrls)
  LOOP
    SELECT * INTO v_role FROM pg_roles WHERE rolname = r.rolname;
    IF v_role.rolsuper OR v_role.rolcanlogin OR v_role.rolcreatedb
       OR v_role.rolcreaterole OR v_role.rolreplication OR v_role.rolinherit
       OR v_role.rolbypassrls IS DISTINCT FROM r.expect_bypassrls THEN
      RAISE EXCEPTION 'MIGRATION_PRECONDITION_FAILED: role % has unexpected attributes', r.rolname
        USING ERRCODE = '55000';
    END IF;
  END LOOP;
END
$$;

-- ---------------------------------------------------------------------------
-- 1. Object preconditions: 27 target functions and required tables.
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  v_sig TEXT;
  v_oid OID;
  v_table TEXT;
BEGIN
  FOR v_sig IN
    SELECT unnest(ARRAY[
      'public.gcos_sync_public_store_index()',
      'public.gcos_sync_public_website_index()',
      'public.gcos_platform_resolve_session(TEXT)',
      'public.gcos_platform_require(TEXT,TEXT)',
      'public.gcos_platform_dashboard(TEXT)',
      'public.gcos_platform_merchants(TEXT,TEXT)',
      'public.gcos_platform_merchant_detail(TEXT,CHAR(26))',
      'public.gcos_platform_stores(TEXT)',
      'public.gcos_platform_products(TEXT)',
      'public.gcos_platform_orders(TEXT,TEXT)',
      'public.gcos_platform_set_tenant_status(TEXT,CHAR(26),TEXT,TEXT)',
      'public.gcos_platform_audit_list(TEXT,INT)',
      'public.gcos_tenant_is_active(CHAR(26))',
      'public.gcos_platform_role_for_user(CHAR(26))',
      'public.gcos_platform_create_session(CHAR(26),CHAR(26),CHAR(64),TIMESTAMPTZ)',
      'public.gcos_platform_revoke_session(CHAR(64))',
      'public.gcos_platform_owner_bootstrap(CHAR(26),TEXT,TEXT,TEXT,TEXT)',
      'public.gcos_platform_owner_revoke(CHAR(26),TEXT,TEXT)',
      'public.gcos_fee_policy_require(TEXT,TEXT)',
      'public.gcos_quote_access_lookup(CHAR(64),CHAR(26),TEXT)',
      'public.gcos_quote_order_bind(CHAR(26),CHAR(26),CHAR(26))',
      'public.gcos_quote_consume(CHAR(26),CHAR(26),CHAR(26))',
      'public.gcos_quote_cancel(CHAR(26),CHAR(26))',
      'public.gcos_quote_order_finalize(CHAR(26),CHAR(26),CHAR(26),TEXT,TEXT,BIGINT,TEXT,TEXT,CHAR(64),CHAR(64))',
      'public.gcos_fee_line_build(CHAR(26),CHAR(26),TIMESTAMPTZ,CHAR(2),VARCHAR(3),CHAR(26)[])',
      'public.gcos_quote_access_create(CHAR(64),CHAR(26),CHAR(26),TIMESTAMPTZ)',
      'public.gcos_quote_access_revoke(CHAR(64),CHAR(26),CHAR(26))'
    ])
  LOOP
    v_oid := to_regprocedure(v_sig);
    IF v_oid IS NULL THEN
      RAISE EXCEPTION 'MIGRATION_PRECONDITION_FAILED: function % not found', v_sig
        USING ERRCODE = '55000';
    END IF;
  END LOOP;

  FOR v_table IN
    SELECT unnest(ARRAY[
      'public_store_index','public_website_index','website','website_publish',
      'tenant','store','product','customer_order','merchant_profile','membership',
      'app_user','delivery_entitlement','platform_role','platform_session',
      'platform_audit_log','approved_currency','quote','quote_order_binding',
      'fee_line','quote_access','fee_policy_global','fee_policy_region',
      'cart','cart_item'
    ])
  LOOP
    IF to_regclass(v_table) IS NULL THEN
      RAISE EXCEPTION 'MIGRATION_PRECONDITION_FAILED: table % missing', v_table
        USING ERRCODE = '55000';
    END IF;
  END LOOP;

  IF NOT EXISTS (
    SELECT 1 FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
   WHERE n.nspname='public' AND c.relname IN ('website','website_publish')
     AND c.relrowsecurity AND c.relforcerowsecurity
  ) THEN
    RAISE EXCEPTION 'MIGRATION_PRECONDITION_FAILED: website/website_publish RLS not ENABLED+FORCED'
      USING ERRCODE = '55000';
  END IF;
END
$$;

-- ---------------------------------------------------------------------------
-- 2. Schema usage for the five Owners.
-- ---------------------------------------------------------------------------
GRANT USAGE ON SCHEMA public TO
  gcos_platform_definer_rls, gcos_platform_definer, gcos_ops_definer,
  gcos_public_index_definer, gcos_s1_owner;

-- ---------------------------------------------------------------------------
-- 3. Owner table/column privileges. REVOKE first makes the end state explicit.
-- ---------------------------------------------------------------------------
REVOKE ALL ON public.tenant, public.store, public.product, public.customer_order,
  public.merchant_profile, public.membership, public.app_user,
  public.delivery_entitlement, public.platform_role, public.platform_audit_log
  FROM gcos_platform_definer_rls;
GRANT SELECT ON public.tenant, public.store, public.product, public.customer_order,
  public.merchant_profile, public.membership, public.app_user,
  public.delivery_entitlement, public.platform_role
  TO gcos_platform_definer_rls;
GRANT INSERT ON public.platform_audit_log TO gcos_platform_definer_rls;
GRANT UPDATE ON public.tenant TO gcos_platform_definer_rls;

REVOKE ALL ON public.platform_session, public.platform_role, public.app_user,
  public.platform_audit_log FROM gcos_platform_definer;
GRANT SELECT ON public.platform_session, public.platform_role, public.app_user,
  public.platform_audit_log TO gcos_platform_definer;
GRANT INSERT, UPDATE ON public.platform_session TO gcos_platform_definer;

REVOKE ALL ON public.app_user, public.platform_role, public.platform_audit_log,
  public.platform_session FROM gcos_ops_definer;
GRANT SELECT ON public.app_user, public.platform_role TO gcos_ops_definer;
GRANT INSERT ON public.app_user, public.platform_role, public.platform_audit_log
  TO gcos_ops_definer;
GRANT UPDATE ON public.platform_role, public.platform_session TO gcos_ops_definer;

REVOKE ALL ON public.public_store_index, public.public_website_index,
  public.website, public.website_publish FROM gcos_public_index_definer;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.public_store_index
  TO gcos_public_index_definer;
GRANT SELECT, INSERT, DELETE ON public.public_website_index
  TO gcos_public_index_definer;
GRANT SELECT (id, slug, tenant_id, deleted_at) ON public.website
  TO gcos_public_index_definer;
GRANT SELECT (website_id, current_release_id, status) ON public.website_publish
  TO gcos_public_index_definer;

REVOKE ALL ON public.customer_order, public.product, public.platform_session,
  public.platform_role, public.app_user FROM gcos_s1_owner;
GRANT SELECT, INSERT ON public.customer_order TO gcos_s1_owner;
GRANT SELECT ON public.product, public.platform_session, public.platform_role,
  public.app_user TO gcos_s1_owner;

-- ---------------------------------------------------------------------------
-- 4. Function Owner assignment (27).
-- ---------------------------------------------------------------------------
ALTER FUNCTION public.gcos_sync_public_store_index() OWNER TO gcos_public_index_definer;
ALTER FUNCTION public.gcos_sync_public_website_index() OWNER TO gcos_public_index_definer;
ALTER FUNCTION public.gcos_platform_resolve_session(TEXT) OWNER TO gcos_platform_definer;
ALTER FUNCTION public.gcos_platform_require(TEXT,TEXT) OWNER TO gcos_platform_definer;
ALTER FUNCTION public.gcos_platform_dashboard(TEXT) OWNER TO gcos_platform_definer_rls;
ALTER FUNCTION public.gcos_platform_merchants(TEXT,TEXT) OWNER TO gcos_platform_definer_rls;
ALTER FUNCTION public.gcos_platform_merchant_detail(TEXT,CHAR(26)) OWNER TO gcos_platform_definer_rls;
ALTER FUNCTION public.gcos_platform_stores(TEXT) OWNER TO gcos_platform_definer_rls;
ALTER FUNCTION public.gcos_platform_products(TEXT) OWNER TO gcos_platform_definer_rls;
ALTER FUNCTION public.gcos_platform_orders(TEXT,TEXT) OWNER TO gcos_platform_definer_rls;
ALTER FUNCTION public.gcos_platform_set_tenant_status(TEXT,CHAR(26),TEXT,TEXT) OWNER TO gcos_platform_definer_rls;
ALTER FUNCTION public.gcos_platform_audit_list(TEXT,INT) OWNER TO gcos_platform_definer;
ALTER FUNCTION public.gcos_tenant_is_active(CHAR(26)) OWNER TO gcos_platform_definer_rls;
ALTER FUNCTION public.gcos_platform_role_for_user(CHAR(26)) OWNER TO gcos_platform_definer;
ALTER FUNCTION public.gcos_platform_create_session(CHAR(26),CHAR(26),CHAR(64),TIMESTAMPTZ) OWNER TO gcos_platform_definer;
ALTER FUNCTION public.gcos_platform_revoke_session(CHAR(64)) OWNER TO gcos_platform_definer;
ALTER FUNCTION public.gcos_platform_owner_bootstrap(CHAR(26),TEXT,TEXT,TEXT,TEXT) OWNER TO gcos_ops_definer;
ALTER FUNCTION public.gcos_platform_owner_revoke(CHAR(26),TEXT,TEXT) OWNER TO gcos_ops_definer;
ALTER FUNCTION public.gcos_fee_policy_require(TEXT,TEXT) OWNER TO gcos_s1_owner;
ALTER FUNCTION public.gcos_quote_access_lookup(CHAR(64),CHAR(26),TEXT) OWNER TO gcos_s1_owner;
ALTER FUNCTION public.gcos_quote_order_bind(CHAR(26),CHAR(26),CHAR(26)) OWNER TO gcos_s1_owner;
ALTER FUNCTION public.gcos_quote_consume(CHAR(26),CHAR(26),CHAR(26)) OWNER TO gcos_s1_owner;
ALTER FUNCTION public.gcos_quote_cancel(CHAR(26),CHAR(26)) OWNER TO gcos_s1_owner;
ALTER FUNCTION public.gcos_quote_order_finalize(CHAR(26),CHAR(26),CHAR(26),TEXT,TEXT,BIGINT,TEXT,TEXT,CHAR(64),CHAR(64)) OWNER TO gcos_s1_owner;
ALTER FUNCTION public.gcos_fee_line_build(CHAR(26),CHAR(26),TIMESTAMPTZ,CHAR(2),VARCHAR(3),CHAR(26)[]) OWNER TO gcos_s1_owner;
ALTER FUNCTION public.gcos_quote_access_create(CHAR(64),CHAR(26),CHAR(26),TIMESTAMPTZ) OWNER TO gcos_s1_owner;
ALTER FUNCTION public.gcos_quote_access_revoke(CHAR(64),CHAR(26),CHAR(26)) OWNER TO gcos_s1_owner;

-- ---------------------------------------------------------------------------
-- 5. search_path proconfig.
-- ---------------------------------------------------------------------------
ALTER FUNCTION public.gcos_sync_public_store_index() SET search_path = public;
ALTER FUNCTION public.gcos_sync_public_website_index() SET search_path = public;
ALTER FUNCTION public.gcos_platform_resolve_session(TEXT) SET search_path = public;
ALTER FUNCTION public.gcos_platform_require(TEXT,TEXT) SET search_path = public;
ALTER FUNCTION public.gcos_platform_dashboard(TEXT) SET search_path = public;
ALTER FUNCTION public.gcos_platform_merchants(TEXT,TEXT) SET search_path = public;
ALTER FUNCTION public.gcos_platform_merchant_detail(TEXT,CHAR(26)) SET search_path = public;
ALTER FUNCTION public.gcos_platform_stores(TEXT) SET search_path = public;
ALTER FUNCTION public.gcos_platform_products(TEXT) SET search_path = public;
ALTER FUNCTION public.gcos_platform_orders(TEXT,TEXT) SET search_path = public;
ALTER FUNCTION public.gcos_platform_set_tenant_status(TEXT,CHAR(26),TEXT,TEXT) SET search_path = public;
ALTER FUNCTION public.gcos_platform_audit_list(TEXT,INT) SET search_path = public;
ALTER FUNCTION public.gcos_tenant_is_active(CHAR(26)) SET search_path = public;
ALTER FUNCTION public.gcos_platform_role_for_user(CHAR(26)) SET search_path = public;
ALTER FUNCTION public.gcos_platform_create_session(CHAR(26),CHAR(26),CHAR(64),TIMESTAMPTZ) SET search_path = public;
ALTER FUNCTION public.gcos_platform_revoke_session(CHAR(64)) SET search_path = public;
ALTER FUNCTION public.gcos_platform_owner_bootstrap(CHAR(26),TEXT,TEXT,TEXT,TEXT) SET search_path = public;
ALTER FUNCTION public.gcos_platform_owner_revoke(CHAR(26),TEXT,TEXT) SET search_path = public;
ALTER FUNCTION public.gcos_fee_policy_require(TEXT,TEXT) SET search_path = pg_catalog, public, pg_temp;
ALTER FUNCTION public.gcos_quote_access_lookup(CHAR(64),CHAR(26),TEXT) SET search_path = pg_catalog, public, pg_temp;
ALTER FUNCTION public.gcos_quote_order_bind(CHAR(26),CHAR(26),CHAR(26)) SET search_path = pg_catalog, public, pg_temp;
ALTER FUNCTION public.gcos_quote_consume(CHAR(26),CHAR(26),CHAR(26)) SET search_path = pg_catalog, public, pg_temp;
ALTER FUNCTION public.gcos_quote_cancel(CHAR(26),CHAR(26)) SET search_path = pg_catalog, public, pg_temp;
ALTER FUNCTION public.gcos_quote_order_finalize(CHAR(26),CHAR(26),CHAR(26),TEXT,TEXT,BIGINT,TEXT,TEXT,CHAR(64),CHAR(64)) SET search_path = pg_catalog, public, pg_temp;
ALTER FUNCTION public.gcos_fee_line_build(CHAR(26),CHAR(26),TIMESTAMPTZ,CHAR(2),VARCHAR(3),CHAR(26)[]) SET search_path = pg_catalog, public, pg_temp;
ALTER FUNCTION public.gcos_quote_access_create(CHAR(64),CHAR(26),CHAR(26),TIMESTAMPTZ) SET search_path = pg_catalog, public, pg_temp;
ALTER FUNCTION public.gcos_quote_access_revoke(CHAR(64),CHAR(26),CHAR(26)) SET search_path = pg_catalog, public, pg_temp;

-- ---------------------------------------------------------------------------
-- 6. ACL reset and 21 approved gcos_app grants.
-- ---------------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.gcos_sync_public_store_index() FROM PUBLIC, gcos_app, gcos_test_app;
REVOKE ALL ON FUNCTION public.gcos_sync_public_website_index() FROM PUBLIC, gcos_app, gcos_test_app;
REVOKE ALL ON FUNCTION public.gcos_platform_resolve_session(TEXT) FROM PUBLIC, gcos_app, gcos_test_app;
REVOKE ALL ON FUNCTION public.gcos_platform_require(TEXT,TEXT) FROM PUBLIC, gcos_app, gcos_test_app;
REVOKE ALL ON FUNCTION public.gcos_platform_dashboard(TEXT) FROM PUBLIC, gcos_app, gcos_test_app;
REVOKE ALL ON FUNCTION public.gcos_platform_merchants(TEXT,TEXT) FROM PUBLIC, gcos_app, gcos_test_app;
REVOKE ALL ON FUNCTION public.gcos_platform_merchant_detail(TEXT,CHAR(26)) FROM PUBLIC, gcos_app, gcos_test_app;
REVOKE ALL ON FUNCTION public.gcos_platform_stores(TEXT) FROM PUBLIC, gcos_app, gcos_test_app;
REVOKE ALL ON FUNCTION public.gcos_platform_products(TEXT) FROM PUBLIC, gcos_app, gcos_test_app;
REVOKE ALL ON FUNCTION public.gcos_platform_orders(TEXT,TEXT) FROM PUBLIC, gcos_app, gcos_test_app;
REVOKE ALL ON FUNCTION public.gcos_platform_set_tenant_status(TEXT,CHAR(26),TEXT,TEXT) FROM PUBLIC, gcos_app, gcos_test_app;
REVOKE ALL ON FUNCTION public.gcos_platform_audit_list(TEXT,INT) FROM PUBLIC, gcos_app, gcos_test_app;
REVOKE ALL ON FUNCTION public.gcos_tenant_is_active(CHAR(26)) FROM PUBLIC, gcos_app, gcos_test_app;
REVOKE ALL ON FUNCTION public.gcos_platform_role_for_user(CHAR(26)) FROM PUBLIC, gcos_app, gcos_test_app;
REVOKE ALL ON FUNCTION public.gcos_platform_create_session(CHAR(26),CHAR(26),CHAR(64),TIMESTAMPTZ) FROM PUBLIC, gcos_app, gcos_test_app;
REVOKE ALL ON FUNCTION public.gcos_platform_revoke_session(CHAR(64)) FROM PUBLIC, gcos_app, gcos_test_app;
REVOKE ALL ON FUNCTION public.gcos_platform_owner_bootstrap(CHAR(26),TEXT,TEXT,TEXT,TEXT) FROM PUBLIC, gcos_app, gcos_test_app;
REVOKE ALL ON FUNCTION public.gcos_platform_owner_revoke(CHAR(26),TEXT,TEXT) FROM PUBLIC, gcos_app, gcos_test_app;
REVOKE ALL ON FUNCTION public.gcos_fee_policy_require(TEXT,TEXT) FROM PUBLIC, gcos_app, gcos_test_app;
REVOKE ALL ON FUNCTION public.gcos_quote_access_lookup(CHAR(64),CHAR(26),TEXT) FROM PUBLIC, gcos_app, gcos_test_app;
REVOKE ALL ON FUNCTION public.gcos_quote_order_bind(CHAR(26),CHAR(26),CHAR(26)) FROM PUBLIC, gcos_app, gcos_test_app;
REVOKE ALL ON FUNCTION public.gcos_quote_consume(CHAR(26),CHAR(26),CHAR(26)) FROM PUBLIC, gcos_app, gcos_test_app;
REVOKE ALL ON FUNCTION public.gcos_quote_cancel(CHAR(26),CHAR(26)) FROM PUBLIC, gcos_app, gcos_test_app;
REVOKE ALL ON FUNCTION public.gcos_quote_order_finalize(CHAR(26),CHAR(26),CHAR(26),TEXT,TEXT,BIGINT,TEXT,TEXT,CHAR(64),CHAR(64)) FROM PUBLIC, gcos_app, gcos_test_app;
REVOKE ALL ON FUNCTION public.gcos_fee_line_build(CHAR(26),CHAR(26),TIMESTAMPTZ,CHAR(2),VARCHAR(3),CHAR(26)[]) FROM PUBLIC, gcos_app, gcos_test_app;
REVOKE ALL ON FUNCTION public.gcos_quote_access_create(CHAR(64),CHAR(26),CHAR(26),TIMESTAMPTZ) FROM PUBLIC, gcos_app, gcos_test_app;
REVOKE ALL ON FUNCTION public.gcos_quote_access_revoke(CHAR(64),CHAR(26),CHAR(26)) FROM PUBLIC, gcos_app, gcos_test_app;

GRANT EXECUTE ON FUNCTION public.gcos_platform_resolve_session(TEXT) TO gcos_app;
GRANT EXECUTE ON FUNCTION public.gcos_platform_require(TEXT,TEXT) TO gcos_app;
GRANT EXECUTE ON FUNCTION public.gcos_platform_dashboard(TEXT) TO gcos_app;
GRANT EXECUTE ON FUNCTION public.gcos_platform_merchants(TEXT,TEXT) TO gcos_app;
GRANT EXECUTE ON FUNCTION public.gcos_platform_merchant_detail(TEXT,CHAR(26)) TO gcos_app;
GRANT EXECUTE ON FUNCTION public.gcos_platform_stores(TEXT) TO gcos_app;
GRANT EXECUTE ON FUNCTION public.gcos_platform_products(TEXT) TO gcos_app;
GRANT EXECUTE ON FUNCTION public.gcos_platform_orders(TEXT,TEXT) TO gcos_app;
GRANT EXECUTE ON FUNCTION public.gcos_platform_set_tenant_status(TEXT,CHAR(26),TEXT,TEXT) TO gcos_app;
GRANT EXECUTE ON FUNCTION public.gcos_platform_audit_list(TEXT,INT) TO gcos_app;
GRANT EXECUTE ON FUNCTION public.gcos_tenant_is_active(CHAR(26)) TO gcos_app;
GRANT EXECUTE ON FUNCTION public.gcos_platform_role_for_user(CHAR(26)) TO gcos_app;
GRANT EXECUTE ON FUNCTION public.gcos_platform_create_session(CHAR(26),CHAR(26),CHAR(64),TIMESTAMPTZ) TO gcos_app;
GRANT EXECUTE ON FUNCTION public.gcos_platform_revoke_session(CHAR(64)) TO gcos_app;
GRANT EXECUTE ON FUNCTION public.gcos_fee_policy_require(TEXT,TEXT) TO gcos_app;
GRANT EXECUTE ON FUNCTION public.gcos_quote_access_lookup(CHAR(64),CHAR(26),TEXT) TO gcos_app;
GRANT EXECUTE ON FUNCTION public.gcos_quote_cancel(CHAR(26),CHAR(26)) TO gcos_app;
GRANT EXECUTE ON FUNCTION public.gcos_quote_order_finalize(CHAR(26),CHAR(26),CHAR(26),TEXT,TEXT,BIGINT,TEXT,TEXT,CHAR(64),CHAR(64)) TO gcos_app;
GRANT EXECUTE ON FUNCTION public.gcos_fee_line_build(CHAR(26),CHAR(26),TIMESTAMPTZ,CHAR(2),VARCHAR(3),CHAR(26)[]) TO gcos_app;
GRANT EXECUTE ON FUNCTION public.gcos_quote_access_create(CHAR(64),CHAR(26),CHAR(26),TIMESTAMPTZ) TO gcos_app;
GRANT EXECUTE ON FUNCTION public.gcos_quote_access_revoke(CHAR(64),CHAR(26),CHAR(26)) TO gcos_app;

-- ---------------------------------------------------------------------------
-- 7. Nested EXECUTE GRANTs and support function ACL.
-- ---------------------------------------------------------------------------
GRANT EXECUTE ON FUNCTION public.gcos_platform_require(TEXT,TEXT)
  TO gcos_platform_definer_rls;
GRANT EXECUTE ON FUNCTION public.gcos_platform_role_permissions(platform_role_name)
  TO gcos_platform_definer;
REVOKE ALL ON FUNCTION public.gcos_platform_role_permissions(platform_role_name)
  FROM PUBLIC, gcos_test_app;
GRANT EXECUTE ON FUNCTION public.gcos_platform_role_permissions(platform_role_name)
  TO gcos_app;

-- ---------------------------------------------------------------------------
-- 8. Fail-closed final assertions.
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  v_expected_oids OID[] := ARRAY[
    to_regprocedure('public.gcos_sync_public_store_index()')::oid,
    to_regprocedure('public.gcos_sync_public_website_index()')::oid,
    to_regprocedure('public.gcos_platform_resolve_session(TEXT)')::oid,
    to_regprocedure('public.gcos_platform_require(TEXT,TEXT)')::oid,
    to_regprocedure('public.gcos_platform_dashboard(TEXT)')::oid,
    to_regprocedure('public.gcos_platform_merchants(TEXT,TEXT)')::oid,
    to_regprocedure('public.gcos_platform_merchant_detail(TEXT,CHAR(26))')::oid,
    to_regprocedure('public.gcos_platform_stores(TEXT)')::oid,
    to_regprocedure('public.gcos_platform_products(TEXT)')::oid,
    to_regprocedure('public.gcos_platform_orders(TEXT,TEXT)')::oid,
    to_regprocedure('public.gcos_platform_set_tenant_status(TEXT,CHAR(26),TEXT,TEXT)')::oid,
    to_regprocedure('public.gcos_platform_audit_list(TEXT,INT)')::oid,
    to_regprocedure('public.gcos_tenant_is_active(CHAR(26))')::oid,
    to_regprocedure('public.gcos_platform_role_for_user(CHAR(26))')::oid,
    to_regprocedure('public.gcos_platform_create_session(CHAR(26),CHAR(26),CHAR(64),TIMESTAMPTZ)')::oid,
    to_regprocedure('public.gcos_platform_revoke_session(CHAR(64))')::oid,
    to_regprocedure('public.gcos_platform_owner_bootstrap(CHAR(26),TEXT,TEXT,TEXT,TEXT)')::oid,
    to_regprocedure('public.gcos_platform_owner_revoke(CHAR(26),TEXT,TEXT)')::oid,
    to_regprocedure('public.gcos_fee_policy_require(TEXT,TEXT)')::oid,
    to_regprocedure('public.gcos_quote_access_lookup(CHAR(64),CHAR(26),TEXT)')::oid,
    to_regprocedure('public.gcos_quote_order_bind(CHAR(26),CHAR(26),CHAR(26))')::oid,
    to_regprocedure('public.gcos_quote_consume(CHAR(26),CHAR(26),CHAR(26))')::oid,
    to_regprocedure('public.gcos_quote_cancel(CHAR(26),CHAR(26))')::oid,
    to_regprocedure('public.gcos_quote_order_finalize(CHAR(26),CHAR(26),CHAR(26),TEXT,TEXT,BIGINT,TEXT,TEXT,CHAR(64),CHAR(64))')::oid,
    to_regprocedure('public.gcos_fee_line_build(CHAR(26),CHAR(26),TIMESTAMPTZ,CHAR(2),VARCHAR(3),CHAR(26)[])')::oid,
    to_regprocedure('public.gcos_quote_access_create(CHAR(64),CHAR(26),CHAR(26),TIMESTAMPTZ)')::oid,
    to_regprocedure('public.gcos_quote_access_revoke(CHAR(64),CHAR(26),CHAR(26))')::oid
  ];
  v_count INTEGER;
  r RECORD;
BEGIN
  IF array_position(v_expected_oids, NULL::oid) IS NOT NULL THEN
    RAISE EXCEPTION 'MIGRATION_ASSERTION_FAILED: one or more target function signatures missing'
      USING ERRCODE = '55000';
  END IF;

  SELECT count(*) INTO v_count
    FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
   WHERE n.nspname='public' AND p.prosecdef;
  IF v_count <> 27 THEN
    RAISE EXCEPTION 'MIGRATION_ASSERTION_FAILED: SECURITY DEFINER function count %, expected 27', v_count
      USING ERRCODE = '55000';
  END IF;

  SELECT count(*) INTO v_count
    FROM pg_proc p
   WHERE p.oid = ANY(v_expected_oids) AND NOT p.prosecdef;
  IF v_count <> 0 THEN
    RAISE EXCEPTION 'MIGRATION_ASSERTION_FAILED: expected function is not SECURITY DEFINER'
      USING ERRCODE = '55000';
  END IF;

  SELECT count(*) INTO v_count
    FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
   WHERE n.nspname='public' AND p.prosecdef AND NOT (p.oid = ANY(v_expected_oids));
  IF v_count <> 0 THEN
    RAISE EXCEPTION 'MIGRATION_ASSERTION_FAILED: unexpected SECURITY DEFINER function present'
      USING ERRCODE = '55000';
  END IF;

  FOR r IN
    SELECT *
      FROM (VALUES
        ('public.gcos_sync_public_store_index()','gcos_public_index_definer'),
        ('public.gcos_sync_public_website_index()','gcos_public_index_definer'),
        ('public.gcos_platform_resolve_session(TEXT)','gcos_platform_definer'),
        ('public.gcos_platform_require(TEXT,TEXT)','gcos_platform_definer'),
        ('public.gcos_platform_dashboard(TEXT)','gcos_platform_definer_rls'),
        ('public.gcos_platform_merchants(TEXT,TEXT)','gcos_platform_definer_rls'),
        ('public.gcos_platform_merchant_detail(TEXT,CHAR(26))','gcos_platform_definer_rls'),
        ('public.gcos_platform_stores(TEXT)','gcos_platform_definer_rls'),
        ('public.gcos_platform_products(TEXT)','gcos_platform_definer_rls'),
        ('public.gcos_platform_orders(TEXT,TEXT)','gcos_platform_definer_rls'),
        ('public.gcos_platform_set_tenant_status(TEXT,CHAR(26),TEXT,TEXT)','gcos_platform_definer_rls'),
        ('public.gcos_platform_audit_list(TEXT,INT)','gcos_platform_definer'),
        ('public.gcos_tenant_is_active(CHAR(26))','gcos_platform_definer_rls'),
        ('public.gcos_platform_role_for_user(CHAR(26))','gcos_platform_definer'),
        ('public.gcos_platform_create_session(CHAR(26),CHAR(26),CHAR(64),TIMESTAMPTZ)','gcos_platform_definer'),
        ('public.gcos_platform_revoke_session(CHAR(64))','gcos_platform_definer'),
        ('public.gcos_platform_owner_bootstrap(CHAR(26),TEXT,TEXT,TEXT,TEXT)','gcos_ops_definer'),
        ('public.gcos_platform_owner_revoke(CHAR(26),TEXT,TEXT)','gcos_ops_definer'),
        ('public.gcos_fee_policy_require(TEXT,TEXT)','gcos_s1_owner'),
        ('public.gcos_quote_access_lookup(CHAR(64),CHAR(26),TEXT)','gcos_s1_owner'),
        ('public.gcos_quote_order_bind(CHAR(26),CHAR(26),CHAR(26))','gcos_s1_owner'),
        ('public.gcos_quote_consume(CHAR(26),CHAR(26),CHAR(26))','gcos_s1_owner'),
        ('public.gcos_quote_cancel(CHAR(26),CHAR(26))','gcos_s1_owner'),
        ('public.gcos_quote_order_finalize(CHAR(26),CHAR(26),CHAR(26),TEXT,TEXT,BIGINT,TEXT,TEXT,CHAR(64),CHAR(64))','gcos_s1_owner'),
        ('public.gcos_fee_line_build(CHAR(26),CHAR(26),TIMESTAMPTZ,CHAR(2),VARCHAR(3),CHAR(26)[])','gcos_s1_owner'),
        ('public.gcos_quote_access_create(CHAR(64),CHAR(26),CHAR(26),TIMESTAMPTZ)','gcos_s1_owner'),
        ('public.gcos_quote_access_revoke(CHAR(64),CHAR(26),CHAR(26))','gcos_s1_owner')
      ) AS v(sig, owner_name)
  LOOP
    IF NOT EXISTS (
      SELECT 1
        FROM pg_proc p
        JOIN pg_roles o ON o.oid=p.proowner
       WHERE p.oid = to_regprocedure(r.sig)
         AND o.rolname = r.owner_name
         AND NOT o.rolsuper
    ) THEN
      RAISE EXCEPTION 'MIGRATION_ASSERTION_FAILED: owner mismatch or superuser owner for %', r.sig
        USING ERRCODE = '55000';
    END IF;
  END LOOP;

  IF EXISTS (
    WITH fn AS (
      SELECT p.oid,
             COALESCE(p.proacl, acldefault('f'::"char", p.proowner)) AS effective_acl
        FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
       WHERE n.nspname='public' AND p.prosecdef
    ), acl AS (
      SELECT f.oid,
             COALESCE(bool_or(a.grantee=0 AND a.privilege_type='EXECUTE'),false) AS public_exec,
             COALESCE(bool_or(a.grantee=(SELECT oid FROM pg_roles WHERE rolname='gcos_app')
                              AND a.privilege_type='EXECUTE'),false) AS app_exec,
             COALESCE(bool_or(a.grantee=(SELECT oid FROM pg_roles WHERE rolname='gcos_test_app')
                              AND a.privilege_type='EXECUTE'),false) AS test_exec
        FROM fn f LEFT JOIN LATERAL aclexplode(f.effective_acl) a ON TRUE
       GROUP BY f.oid
    )
    SELECT 1 FROM acl
     WHERE public_exec OR test_exec
  ) THEN
    RAISE EXCEPTION 'MIGRATION_ASSERTION_FAILED: PUBLIC/gcos_test_app explicit EXECUTE not fully revoked'
      USING ERRCODE = '55000';
  END IF;

  -- app_exec above is diagnostic only. The 21 approved functions intentionally
  -- carry an explicit gcos_app EXECUTE grant; per-function effective privileges
  -- are asserted below instead of treating that grant as a failure.

  SELECT count(*) INTO v_count
    FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
   WHERE n.nspname='public' AND p.prosecdef
     AND has_function_privilege('gcos_app', p.oid, 'EXECUTE');
  IF v_count <> 21 THEN
    RAISE EXCEPTION 'MIGRATION_ASSERTION_FAILED: gcos_app effective EXECUTE count %, expected 21', v_count
      USING ERRCODE = '55000';
  END IF;

  -- Positive per-function ACL proof: each of the 21 approved functions must
  -- expose effective EXECUTE to gcos_app. The total count alone is insufficient.
  FOR r IN
    SELECT unnest(ARRAY[
      'public.gcos_platform_resolve_session(TEXT)',
      'public.gcos_platform_require(TEXT,TEXT)',
      'public.gcos_platform_dashboard(TEXT)',
      'public.gcos_platform_merchants(TEXT,TEXT)',
      'public.gcos_platform_merchant_detail(TEXT,CHAR(26))',
      'public.gcos_platform_stores(TEXT)',
      'public.gcos_platform_products(TEXT)',
      'public.gcos_platform_orders(TEXT,TEXT)',
      'public.gcos_platform_set_tenant_status(TEXT,CHAR(26),TEXT,TEXT)',
      'public.gcos_platform_audit_list(TEXT,INT)',
      'public.gcos_tenant_is_active(CHAR(26))',
      'public.gcos_platform_role_for_user(CHAR(26))',
      'public.gcos_platform_create_session(CHAR(26),CHAR(26),CHAR(64),TIMESTAMPTZ)',
      'public.gcos_platform_revoke_session(CHAR(64))',
      'public.gcos_fee_policy_require(TEXT,TEXT)',
      'public.gcos_quote_access_lookup(CHAR(64),CHAR(26),TEXT)',
      'public.gcos_quote_cancel(CHAR(26),CHAR(26))',
      'public.gcos_quote_order_finalize(CHAR(26),CHAR(26),CHAR(26),TEXT,TEXT,BIGINT,TEXT,TEXT,CHAR(64),CHAR(64))',
      'public.gcos_fee_line_build(CHAR(26),CHAR(26),TIMESTAMPTZ,CHAR(2),VARCHAR(3),CHAR(26)[])',
      'public.gcos_quote_access_create(CHAR(64),CHAR(26),CHAR(26),TIMESTAMPTZ)',
      'public.gcos_quote_access_revoke(CHAR(64),CHAR(26),CHAR(26))'
    ]::TEXT[]) AS sig
  LOOP
    IF NOT has_function_privilege('gcos_app', r.sig, 'EXECUTE') THEN
      RAISE EXCEPTION 'MIGRATION_ASSERTION_FAILED: approved gcos_app EXECUTE missing for %', r.sig
        USING ERRCODE = '55000';
    END IF;
  END LOOP;

  -- Negative per-function ACL proof: each of the 6 explicitly excluded
  -- functions must NOT expose effective EXECUTE to gcos_app.
  FOR r IN
    SELECT unnest(ARRAY[
      'public.gcos_sync_public_store_index()',
      'public.gcos_sync_public_website_index()',
      'public.gcos_platform_owner_bootstrap(CHAR(26),TEXT,TEXT,TEXT,TEXT)',
      'public.gcos_platform_owner_revoke(CHAR(26),TEXT,TEXT)',
      'public.gcos_quote_order_bind(CHAR(26),CHAR(26),CHAR(26))',
      'public.gcos_quote_consume(CHAR(26),CHAR(26),CHAR(26))'
    ]::TEXT[]) AS sig
  LOOP
    IF has_function_privilege('gcos_app', r.sig, 'EXECUTE') THEN
      RAISE EXCEPTION 'MIGRATION_ASSERTION_FAILED: gcos_app EXECUTE must be false for %', r.sig
        USING ERRCODE = '55000';
    END IF;
  END LOOP;

  SELECT count(*) INTO v_count
    FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
   WHERE n.nspname='public' AND p.prosecdef
     AND has_function_privilege('gcos_test_app', p.oid, 'EXECUTE');
  IF v_count <> 0 THEN
    RAISE EXCEPTION 'MIGRATION_ASSERTION_FAILED: gcos_test_app still has EXECUTE on SECURITY DEFINER functions'
      USING ERRCODE = '55000';
  END IF;

  FOR r IN
    SELECT *
      FROM (VALUES
        ('public.gcos_sync_public_store_index()', ARRAY['search_path=public']::TEXT[]),
        ('public.gcos_sync_public_website_index()', ARRAY['search_path=public']::TEXT[]),
        ('public.gcos_platform_resolve_session(TEXT)', ARRAY['search_path=public']::TEXT[]),
        ('public.gcos_platform_require(TEXT,TEXT)', ARRAY['search_path=public']::TEXT[]),
        ('public.gcos_platform_dashboard(TEXT)', ARRAY['search_path=public']::TEXT[]),
        ('public.gcos_platform_merchants(TEXT,TEXT)', ARRAY['search_path=public']::TEXT[]),
        ('public.gcos_platform_merchant_detail(TEXT,CHAR(26))', ARRAY['search_path=public']::TEXT[]),
        ('public.gcos_platform_stores(TEXT)', ARRAY['search_path=public']::TEXT[]),
        ('public.gcos_platform_products(TEXT)', ARRAY['search_path=public']::TEXT[]),
        ('public.gcos_platform_orders(TEXT,TEXT)', ARRAY['search_path=public']::TEXT[]),
        ('public.gcos_platform_set_tenant_status(TEXT,CHAR(26),TEXT,TEXT)', ARRAY['search_path=public']::TEXT[]),
        ('public.gcos_platform_audit_list(TEXT,INT)', ARRAY['search_path=public']::TEXT[]),
        ('public.gcos_tenant_is_active(CHAR(26))', ARRAY['search_path=public']::TEXT[]),
        ('public.gcos_platform_role_for_user(CHAR(26))', ARRAY['search_path=public']::TEXT[]),
        ('public.gcos_platform_create_session(CHAR(26),CHAR(26),CHAR(64),TIMESTAMPTZ)', ARRAY['search_path=public']::TEXT[]),
        ('public.gcos_platform_revoke_session(CHAR(64))', ARRAY['search_path=public']::TEXT[]),
        ('public.gcos_platform_owner_bootstrap(CHAR(26),TEXT,TEXT,TEXT,TEXT)', ARRAY['search_path=public']::TEXT[]),
        ('public.gcos_platform_owner_revoke(CHAR(26),TEXT,TEXT)', ARRAY['search_path=public']::TEXT[]),
        ('public.gcos_fee_policy_require(TEXT,TEXT)', ARRAY['search_path=pg_catalog, public, pg_temp']::TEXT[]),
        ('public.gcos_quote_access_lookup(CHAR(64),CHAR(26),TEXT)', ARRAY['search_path=pg_catalog, public, pg_temp']::TEXT[]),
        ('public.gcos_quote_order_bind(CHAR(26),CHAR(26),CHAR(26))', ARRAY['search_path=pg_catalog, public, pg_temp']::TEXT[]),
        ('public.gcos_quote_consume(CHAR(26),CHAR(26),CHAR(26))', ARRAY['search_path=pg_catalog, public, pg_temp']::TEXT[]),
        ('public.gcos_quote_cancel(CHAR(26),CHAR(26))', ARRAY['search_path=pg_catalog, public, pg_temp']::TEXT[]),
        ('public.gcos_quote_order_finalize(CHAR(26),CHAR(26),CHAR(26),TEXT,TEXT,BIGINT,TEXT,TEXT,CHAR(64),CHAR(64))', ARRAY['search_path=pg_catalog, public, pg_temp']::TEXT[]),
        ('public.gcos_fee_line_build(CHAR(26),CHAR(26),TIMESTAMPTZ,CHAR(2),VARCHAR(3),CHAR(26)[])', ARRAY['search_path=pg_catalog, public, pg_temp']::TEXT[]),
        ('public.gcos_quote_access_create(CHAR(64),CHAR(26),CHAR(26),TIMESTAMPTZ)', ARRAY['search_path=pg_catalog, public, pg_temp']::TEXT[]),
        ('public.gcos_quote_access_revoke(CHAR(64),CHAR(26),CHAR(26))', ARRAY['search_path=pg_catalog, public, pg_temp']::TEXT[])
      ) AS v(sig, expected_config)
  LOOP
    IF NOT EXISTS (
      SELECT 1 FROM pg_proc p
       WHERE p.oid = to_regprocedure(r.sig)
         AND p.proconfig = r.expected_config
    ) THEN
      RAISE EXCEPTION 'MIGRATION_ASSERTION_FAILED: search_path mismatch for %', r.sig
        USING ERRCODE = '55000';
    END IF;
  END LOOP;

  IF NOT has_function_privilege('gcos_platform_definer_rls',
       'public.gcos_platform_require(TEXT,TEXT)', 'EXECUTE') THEN
    RAISE EXCEPTION 'MIGRATION_ASSERTION_FAILED: nested require grant missing'
      USING ERRCODE = '55000';
  END IF;
  IF NOT has_function_privilege('gcos_platform_definer',
       'public.gcos_platform_role_permissions(platform_role_name)', 'EXECUTE') THEN
    RAISE EXCEPTION 'MIGRATION_ASSERTION_FAILED: nested role_permissions grant missing'
      USING ERRCODE = '55000';
  END IF;

  IF EXISTS (
    SELECT 1
      FROM pg_auth_members m
      JOIN pg_roles member_role ON member_role.oid=m.member
      JOIN pg_roles granted_role ON granted_role.oid=m.roleid
     WHERE member_role.rolname IN ('gcos_app','gcos_test_app','gcos_test_admin')
       AND granted_role.rolname IN ('gcos_platform_definer_rls','gcos_platform_definer',
                                   'gcos_ops_definer','gcos_public_index_definer','gcos_s1_owner')
  ) THEN
    RAISE EXCEPTION 'MIGRATION_ASSERTION_FAILED: app/test/admin has Owner membership'
      USING ERRCODE = '55000';
  END IF;

  IF NOT has_table_privilege('gcos_public_index_definer','public.public_store_index','SELECT')
     OR NOT has_table_privilege('gcos_public_index_definer','public.public_store_index','INSERT')
     OR NOT has_table_privilege('gcos_public_index_definer','public.public_store_index','UPDATE')
     OR NOT has_table_privilege('gcos_public_index_definer','public.public_store_index','DELETE') THEN
    RAISE EXCEPTION 'MIGRATION_ASSERTION_FAILED: public_store_index privilege matrix mismatch'
      USING ERRCODE = '55000';
  END IF;
  IF NOT has_table_privilege('gcos_public_index_definer','public.public_website_index','SELECT')
     OR NOT has_table_privilege('gcos_public_index_definer','public.public_website_index','INSERT')
     OR NOT has_table_privilege('gcos_public_index_definer','public.public_website_index','DELETE')
     OR has_table_privilege('gcos_public_index_definer','public.public_website_index','UPDATE') THEN
    RAISE EXCEPTION 'MIGRATION_ASSERTION_FAILED: public_website_index privilege matrix mismatch'
      USING ERRCODE = '55000';
  END IF;

  IF has_table_privilege('gcos_public_index_definer','public.website','SELECT')
     OR has_table_privilege('gcos_public_index_definer','public.website_publish','SELECT') THEN
    RAISE EXCEPTION 'MIGRATION_ASSERTION_FAILED: whole-table SELECT granted on source table'
      USING ERRCODE = '55000';
  END IF;
  FOR r IN
    SELECT * FROM (VALUES
      ('public.website','id'),('public.website','slug'),
      ('public.website','tenant_id'),('public.website','deleted_at'),
      ('public.website_publish','website_id'),('public.website_publish','current_release_id'),
      ('public.website_publish','status')
    ) AS v(table_name, column_name)
  LOOP
    IF NOT has_column_privilege('gcos_public_index_definer', r.table_name, r.column_name, 'SELECT') THEN
      RAISE EXCEPTION 'MIGRATION_ASSERTION_FAILED: column SELECT missing on %.%',
        r.table_name, r.column_name
        USING ERRCODE = '55000';
    END IF;
  END LOOP;

  IF EXISTS (
    SELECT 1
      FROM information_schema.columns c
     WHERE c.table_schema='public'
       AND ((c.table_name='website' AND c.column_name NOT IN ('id','slug','tenant_id','deleted_at'))
         OR (c.table_name='website_publish' AND c.column_name NOT IN ('website_id','current_release_id','status')))
       AND has_column_privilege('gcos_public_index_definer',
             'public.'||c.table_name, c.column_name, 'SELECT')
  ) THEN
    RAISE EXCEPTION 'MIGRATION_ASSERTION_FAILED: unapproved column SELECT granted'
      USING ERRCODE = '55000';
  END IF;

  IF EXISTS (
    SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
     WHERE n.nspname='public' AND c.relname IN ('website','website_publish')
       AND NOT (c.relrowsecurity AND c.relforcerowsecurity)
  ) THEN
    RAISE EXCEPTION 'MIGRATION_ASSERTION_FAILED: source table RLS not ENABLED+FORCED'
      USING ERRCODE = '55000';
  END IF;

  IF NOT has_schema_privilege('gcos_public_index_definer','public','USAGE')
     OR has_schema_privilege('gcos_public_index_definer','public','CREATE') THEN
    RAISE EXCEPTION 'MIGRATION_ASSERTION_FAILED: schema privilege mismatch'
      USING ERRCODE = '55000';
  END IF;
END
$$;

COMMIT;
