-- GCOS G12 - PostgreSQL Security Acceptance Suite
--
-- FILE CREATION ONLY. NOT EXECUTED. NO DATABASE CONNECTION.
--
-- This suite asserts the 26E final Owner/ACL/RLS/column-privilege matrix.
-- Every assertion raises EXCEPTION 'FAIL: ...' with SQLSTATE 55000 on mismatch.
-- Run only after 0015 Up has been authorized and executed. Catalog queries
-- must be executed as migration administrator/superuser: information_schema
-- and ACL visibility are role-filtered.
--
-- Not included in the 27 SECURITY DEFINER count:
--   public.gcos_platform_role_permissions(platform_role_name) -- invoker rights.

BEGIN;

-- ---------------------------------------------------------------------------
-- G12-1: exact 27-function set and owner mapping.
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
    RAISE EXCEPTION 'FAIL: one or more expected 26E function signatures cannot be resolved'
      USING ERRCODE = '55000';
  END IF;

  SELECT count(*) INTO v_count
    FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
   WHERE n.nspname='public' AND p.prosecdef;
  IF v_count <> 27 THEN
    RAISE EXCEPTION 'FAIL: SECURITY DEFINER function count is %, expected 27', v_count
      USING ERRCODE = '55000';
  END IF;

  IF EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid=ANY(v_expected_oids) AND NOT p.prosecdef) THEN
    RAISE EXCEPTION 'FAIL: an expected function is not SECURITY DEFINER'
      USING ERRCODE = '55000';
  END IF;
  IF EXISTS (
    SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
     WHERE n.nspname='public' AND p.prosecdef AND NOT (p.oid=ANY(v_expected_oids))
  ) THEN
    RAISE EXCEPTION 'FAIL: unexpected SECURITY DEFINER function present'
      USING ERRCODE = '55000';
  END IF;

  IF to_regprocedure('public.gcos_platform_role_permissions(platform_role_name)') IS NULL
     OR (SELECT p.prosecdef FROM pg_proc p
          WHERE p.oid=to_regprocedure('public.gcos_platform_role_permissions(platform_role_name)')) THEN
    RAISE EXCEPTION 'FAIL: support function must be invoker-rights and not counted in 27'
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
      SELECT 1 FROM pg_proc p JOIN pg_roles o ON o.oid=p.proowner
       WHERE p.oid=to_regprocedure(r.sig)
         AND o.rolname=r.owner_name
         AND NOT o.rolsuper
    ) THEN
      RAISE EXCEPTION 'FAIL: owner mismatch or superuser owner for %', r.sig
        USING ERRCODE = '55000';
    END IF;
  END LOOP;
END
$$;

-- ---------------------------------------------------------------------------
-- G12-2: ACL explicit + effective, proconfig, nested grants.
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  v_count INTEGER;
  r RECORD;
BEGIN
  IF EXISTS (
    WITH fn AS (
      SELECT p.oid, COALESCE(p.proacl, acldefault('f'::"char", p.proowner)) AS effective_acl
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
    SELECT 1 FROM acl WHERE public_exec OR test_exec
  ) THEN
    RAISE EXCEPTION 'FAIL: PUBLIC/gcos_test_app explicit EXECUTE still present'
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
    RAISE EXCEPTION 'FAIL: gcos_app effective EXECUTE count is %, expected 21', v_count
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
      RAISE EXCEPTION 'FAIL: approved gcos_app EXECUTE missing for %', r.sig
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
      RAISE EXCEPTION 'FAIL: gcos_app EXECUTE must be false for %', r.sig
        USING ERRCODE = '55000';
    END IF;
  END LOOP;

  SELECT count(*) INTO v_count
    FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
   WHERE n.nspname='public' AND p.prosecdef
     AND has_function_privilege('gcos_test_app', p.oid, 'EXECUTE');
  IF v_count <> 0 THEN
    RAISE EXCEPTION 'FAIL: gcos_test_app effective EXECUTE count is %, expected 0', v_count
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
      SELECT 1 FROM pg_proc p WHERE p.oid=to_regprocedure(r.sig) AND p.proconfig=r.expected_config
    ) THEN
      RAISE EXCEPTION 'FAIL: search_path mismatch for %', r.sig
        USING ERRCODE = '55000';
    END IF;
  END LOOP;

  IF NOT has_function_privilege('gcos_platform_definer_rls',
       'public.gcos_platform_require(TEXT,TEXT)', 'EXECUTE') THEN
    RAISE EXCEPTION 'FAIL: nested grant require -> rls owner missing'
      USING ERRCODE = '55000';
  END IF;
  IF NOT has_function_privilege('gcos_platform_definer',
       'public.gcos_platform_role_permissions(platform_role_name)', 'EXECUTE') THEN
    RAISE EXCEPTION 'FAIL: nested grant role_permissions -> definer owner missing'
      USING ERRCODE = '55000';
  END IF;
  -- gcos_app intentionally has EXECUTE on gcos_platform_require under the
  -- 21-function matrix; the nested grant is validated only for the two Owner
  -- grantees above. PUBLIC/gcos_test_app are already rejected globally.
END
$$;

-- ---------------------------------------------------------------------------
-- G12-3: Owner attributes and memberships.
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  r RECORD;
  v_role pg_roles%ROWTYPE;

  v_owner_spec JSONB := jsonb_build_array(
    jsonb_build_object('name','gcos_platform_definer_rls','expect_bypassrls',true),
    jsonb_build_object('name','gcos_platform_definer','expect_bypassrls',false),
    jsonb_build_object('name','gcos_ops_definer','expect_bypassrls',false),
    jsonb_build_object('name','gcos_public_index_definer','expect_bypassrls',false),
    jsonb_build_object('name','gcos_s1_owner','expect_bypassrls',false)
  );
  v_runtime_roles TEXT[] := ARRAY['gcos_app','gcos_test_app'];
  v_check_roles   TEXT[] := ARRAY['gcos_app','gcos_test_app','gcos_test_admin'];
  v_max_depth     INTEGER := 64;
  v_start_oid     OID;
  v_audit         JSONB;
  v_runtime_super BOOLEAN;
  v_runtime_bypass BOOLEAN;
BEGIN
  -- A. Validate the single authoritative Owner spec.
  IF jsonb_array_length(v_owner_spec) <> 5 THEN
    RAISE EXCEPTION 'FAIL: Owner spec must contain exactly 5 entries'
      USING ERRCODE = '55000';
  END IF;

  IF EXISTS (
    SELECT 1
      FROM jsonb_array_elements(v_owner_spec) AS os(elem)
     WHERE os.elem->>'name' IS NULL
        OR os.elem->>'name' = ''
        OR os.elem->'expect_bypassrls' IS NULL
        OR jsonb_typeof(os.elem->'expect_bypassrls') <> 'boolean'
  ) THEN
    RAISE EXCEPTION 'FAIL: Owner spec has invalid name or expect_bypassrls'
      USING ERRCODE = '55000';
  END IF;

  IF (
    SELECT count(DISTINCT os.elem->>'name')
      FROM jsonb_array_elements(v_owner_spec) AS os(elem)
  ) <> 5 THEN
    RAISE EXCEPTION 'FAIL: Owner spec names are not unique'
      USING ERRCODE = '55000';
  END IF;

  IF (
    SELECT count(*)
      FROM jsonb_array_elements(v_owner_spec) AS os(elem)
      JOIN pg_roles rr ON rr.rolname::text = os.elem->>'name'
  ) <> 5 THEN
    RAISE EXCEPTION 'FAIL: one or more Owner roles from the authoritative spec are missing'
      USING ERRCODE = '55000';
  END IF;

  -- B. Owner attribute matrix, driven by the same authoritative spec.
  FOR r IN
    SELECT os.elem->>'name' AS rolname,
           (os.elem->>'expect_bypassrls')::boolean AS expect_bypassrls
      FROM jsonb_array_elements(v_owner_spec) AS os(elem)
  LOOP
    SELECT * INTO v_role FROM pg_roles WHERE rolname = r.rolname;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'FAIL: Owner role % missing', r.rolname USING ERRCODE='55000';
    END IF;
    IF v_role.rolsuper OR v_role.rolcanlogin OR v_role.rolcreatedb
       OR v_role.rolcreaterole OR v_role.rolreplication OR v_role.rolinherit
       OR v_role.rolbypassrls IS DISTINCT FROM r.expect_bypassrls THEN
      RAISE EXCEPTION 'FAIL: Owner role % attributes mismatch', r.rolname USING ERRCODE='55000';
    END IF;
  END LOOP;

  -- C. Applied admin SUPERUSER assertion: unchanged.
  IF NOT EXISTS (
    SELECT 1
      FROM pg_roles pr
     WHERE pr.rolname::text = 'gcos_test_admin'
       AND pr.rolsuper IS TRUE
  ) THEN
    RAISE EXCEPTION
      'FAIL: migration admin gcos_test_admin must exist and be SUPERUSER (rolsuper=true)'
      USING ERRCODE = '55000';
  END IF;

  -- D. Runtime security attributes, separate from membership checks.
  FOR r IN SELECT unnest(v_runtime_roles) AS role_name LOOP
    SELECT rolsuper, rolbypassrls
      INTO v_runtime_super, v_runtime_bypass
      FROM pg_roles
     WHERE rolname = r.role_name;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'FAIL: runtime role % missing', r.role_name
        USING ERRCODE = '55000';
    END IF;

    IF v_runtime_super IS DISTINCT FROM false
       OR v_runtime_bypass IS DISTINCT FROM false THEN
      RAISE EXCEPTION
        'FAIL: runtime role % must be NOSUPERUSER and NOBYPASSRLS (rolsuper=false rolbypassrls=false)',
        r.role_name
        USING ERRCODE = '55000';
    END IF;
  END LOOP;

  -- E. Recursive explicit membership path audit for all three identities.
  --    No pg_has_role is used here; SUPERUSER implicit privilege cannot leak in.
  FOR r IN SELECT unnest(v_check_roles) AS role_name LOOP
    BEGIN
      SELECT oid INTO v_start_oid
        FROM pg_roles
       WHERE rolname = r.role_name;

      IF v_start_oid IS NULL THEN
        RAISE EXCEPTION 'FAIL: identity role % missing', r.role_name
          USING ERRCODE = '55000';
      END IF;

      WITH RECURSIVE walk (
        start_oid,
        current_oid,
        depth,
        oid_path,
        role_path,
        edge_evidence,
        cycle,
        owner_hit,
        depth_truncated
      ) AS (
        SELECT s.oid,
               s.oid,
               0,
               ARRAY[s.oid]::oid[],
               ARRAY[s.rolname]::text[],
               ARRAY[]::jsonb[],
               false,
               EXISTS (
                 SELECT 1
                   FROM jsonb_array_elements(v_owner_spec) AS os(elem)
                   JOIN pg_roles rr ON rr.rolname::text = os.elem->>'name'
                  WHERE rr.oid = s.oid
               ),
               (v_max_depth = 0
                AND EXISTS (SELECT 1 FROM pg_auth_members m WHERE m.member = s.oid))
          FROM pg_roles s
         WHERE s.oid = v_start_oid

        UNION ALL

        SELECT w.start_oid,
               m.roleid,
               w.depth + 1,
               w.oid_path || m.roleid,
               w.role_path || pg_get_userbyid(m.roleid),
               w.edge_evidence || jsonb_build_object(
                 'from_role',      pg_get_userbyid(m.member),
                 'to_role',        pg_get_userbyid(m.roleid),
                 'grantor',        pg_get_userbyid(m.grantor),
                 'admin_option',   m.admin_option,
                 'inherit_option', m.inherit_option,
                 'set_option',     m.set_option
               ),
               (m.roleid = ANY(w.oid_path)),
               EXISTS (
                 SELECT 1
                   FROM jsonb_array_elements(v_owner_spec) AS os(elem)
                   JOIN pg_roles rr ON rr.rolname::text = os.elem->>'name'
                  WHERE rr.oid = m.roleid
               ),
               (w.depth + 1 = v_max_depth
                AND EXISTS (
                  SELECT 1 FROM pg_auth_members m2
                   WHERE m2.member = m.roleid
                ))
          FROM walk w
          JOIN pg_auth_members m
            ON m.member = w.current_oid
         WHERE NOT w.cycle
           AND w.depth < v_max_depth
      ),
      agg AS (
        SELECT bool_or(owner_hit) AS owner_hit,
               bool_or(cycle) AS cycle_detected,
               bool_or(depth_truncated) AS depth_truncated,
               count(*) AS path_count,
               max(depth) AS max_depth,
               jsonb_agg(
                 jsonb_build_object(
                   'depth', depth,
                   'cycle', cycle,
                   'owner_hit', owner_hit,
                   'depth_truncated', depth_truncated,
                   'role_path', role_path,
                   'role_path_oids', oid_path,
                   'edges', to_jsonb(edge_evidence)
                 )
                 ORDER BY depth, role_path
               ) AS path_evidence
          FROM walk
      )
      SELECT jsonb_build_object(
        'identity', r.role_name,
        'owner_hit', owner_hit,
        'cycle_detected', cycle_detected,
        'depth_limit_truncated', depth_truncated,
        'traversal_complete',
          (path_count > 0 AND NOT cycle_detected AND NOT depth_truncated),
        'max_depth', max_depth,
        'path_evidence', path_evidence
      )
      INTO v_audit
      FROM agg;

      IF v_audit IS NULL THEN
        RAISE EXCEPTION 'FAIL: recursive audit result is NULL for %', r.role_name
          USING ERRCODE = '55000';
      END IF;

      IF (v_audit -> 'cycle_detected') IS DISTINCT FROM 'false'::jsonb THEN
        RAISE EXCEPTION 'FAIL: membership cycle detected for %: %',
          r.role_name, v_audit::text USING ERRCODE = '55000';
      END IF;

      IF (v_audit -> 'depth_limit_truncated') IS DISTINCT FROM 'false'::jsonb THEN
        RAISE EXCEPTION 'FAIL: membership depth limit truncated for %: %',
          r.role_name, v_audit::text USING ERRCODE = '55000';
      END IF;

      IF (v_audit -> 'traversal_complete') IS DISTINCT FROM 'true'::jsonb THEN
        RAISE EXCEPTION 'FAIL: membership traversal incomplete for %: %',
          r.role_name, v_audit::text USING ERRCODE = '55000';
      END IF;

      IF (v_audit -> 'owner_hit') IS DISTINCT FROM 'false'::jsonb THEN
        RAISE EXCEPTION 'FAIL: % has explicit membership path to a high-privilege Owner: %',
          r.role_name, v_audit::text USING ERRCODE = '55000';
      END IF;

    EXCEPTION
      WHEN OTHERS THEN
        IF SQLSTATE = '55000' AND SQLERRM LIKE 'FAIL:%' THEN
          RAISE;
        END IF;
        RAISE EXCEPTION
          'FAIL: recursive membership audit aborted for %: % (SQLSTATE %)',
          r.role_name, SQLERRM, SQLSTATE
          USING ERRCODE = '55000';
    END;
  END LOOP;

  -- F. Runtime-only effective privilege assertion; uses the same Owner spec.
  FOR r IN SELECT unnest(v_runtime_roles) AS role_name LOOP
    IF EXISTS (
      SELECT 1
        FROM jsonb_array_elements(v_owner_spec) AS os(elem)
        JOIN pg_roles rr ON rr.rolname::text = os.elem->>'name'
       WHERE pg_has_role(r.role_name, rr.rolname, 'MEMBER')
    ) OR EXISTS (
      SELECT 1
        FROM jsonb_array_elements(v_owner_spec) AS os(elem)
        JOIN pg_roles rr ON rr.rolname::text = os.elem->>'name'
       WHERE pg_has_role(r.role_name, rr.rolname, 'USAGE')
    ) THEN
      RAISE EXCEPTION
        'FAIL: % has MEMBER/USAGE on a high-privilege Owner', r.role_name
        USING ERRCODE = '55000';
    END IF;
  END LOOP;
END
$$;

-- ---------------------------------------------------------------------------
-- G12-4: table privileges, column privileges, schema privileges.
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  r RECORD;
BEGIN
  FOR r IN
    SELECT * FROM (VALUES
      ('gcos_platform_definer_rls','tenant','SELECT'),
      ('gcos_platform_definer_rls','store','SELECT'),
      ('gcos_platform_definer_rls','product','SELECT'),
      ('gcos_platform_definer_rls','customer_order','SELECT'),
      ('gcos_platform_definer_rls','merchant_profile','SELECT'),
      ('gcos_platform_definer_rls','membership','SELECT'),
      ('gcos_platform_definer_rls','app_user','SELECT'),
      ('gcos_platform_definer_rls','delivery_entitlement','SELECT'),
      ('gcos_platform_definer_rls','platform_role','SELECT'),
      ('gcos_platform_definer_rls','platform_audit_log','INSERT'),
      ('gcos_platform_definer_rls','tenant','UPDATE'),
      ('gcos_platform_definer','platform_session','SELECT'),
      ('gcos_platform_definer','platform_role','SELECT'),
      ('gcos_platform_definer','app_user','SELECT'),
      ('gcos_platform_definer','platform_audit_log','SELECT'),
      ('gcos_platform_definer','platform_session','INSERT'),
      ('gcos_platform_definer','platform_session','UPDATE'),
      ('gcos_ops_definer','app_user','SELECT'),
      ('gcos_ops_definer','platform_role','SELECT'),
      ('gcos_ops_definer','app_user','INSERT'),
      ('gcos_ops_definer','platform_role','INSERT'),
      ('gcos_ops_definer','platform_audit_log','INSERT'),
      ('gcos_ops_definer','platform_role','UPDATE'),
      ('gcos_ops_definer','platform_session','UPDATE'),
      ('gcos_public_index_definer','public_store_index','SELECT'),
      ('gcos_public_index_definer','public_store_index','INSERT'),
      ('gcos_public_index_definer','public_store_index','UPDATE'),
      ('gcos_public_index_definer','public_store_index','DELETE'),
      ('gcos_public_index_definer','public_website_index','SELECT'),
      ('gcos_public_index_definer','public_website_index','INSERT'),
      ('gcos_public_index_definer','public_website_index','DELETE'),
      ('gcos_s1_owner','customer_order','SELECT'),
      ('gcos_s1_owner','customer_order','INSERT'),
      ('gcos_s1_owner','product','SELECT'),
      ('gcos_s1_owner','platform_session','SELECT'),
      ('gcos_s1_owner','platform_role','SELECT'),
      ('gcos_s1_owner','app_user','SELECT')
    ) AS v(role_name, table_name, priv)
  LOOP
    IF NOT has_table_privilege(r.role_name, 'public.'||r.table_name, r.priv) THEN
      RAISE EXCEPTION 'FAIL: missing table privilege % on public.% for %',
        r.priv, r.table_name, r.role_name USING ERRCODE='55000';
    END IF;
  END LOOP;

  FOR r IN
    SELECT * FROM (VALUES
      ('gcos_app','platform_role','SELECT'),
      ('gcos_app','platform_session','SELECT'),
      ('gcos_app','platform_audit_log','SELECT'),
      ('gcos_app','public_website_index','INSERT'),
      ('gcos_app','public_website_index','UPDATE'),
      ('gcos_app','public_website_index','DELETE'),
      ('gcos_platform_definer_rls','platform_session','SELECT'),
      ('gcos_platform_definer_rls','platform_audit_log','SELECT'),
      ('gcos_ops_definer','tenant','SELECT'),
      ('gcos_public_index_definer','store','SELECT'),
      ('gcos_public_index_definer','public_website_index','UPDATE'),
      ('gcos_s1_owner','cart','SELECT'),
      ('gcos_s1_owner','cart_item','SELECT'),
      ('gcos_s1_owner','platform_session','INSERT'),
      ('gcos_s1_owner','platform_role','UPDATE'),
      ('gcos_s1_owner','app_user','UPDATE')
    ) AS v(role_name, table_name, priv)
  LOOP
    IF has_table_privilege(r.role_name, 'public.'||r.table_name, r.priv) THEN
      RAISE EXCEPTION 'FAIL: forbidden table privilege % on public.% for %',
        r.priv, r.table_name, r.role_name USING ERRCODE='55000';
    END IF;
  END LOOP;

  FOR r IN
    SELECT * FROM (VALUES
      ('gcos_platform_definer_rls'),('gcos_platform_definer'),('gcos_ops_definer'),
      ('gcos_public_index_definer'),('gcos_s1_owner')
    ) AS v(role_name)
  LOOP
    IF NOT has_schema_privilege(r.role_name,'public','USAGE')
       OR has_schema_privilege(r.role_name,'public','CREATE') THEN
      RAISE EXCEPTION 'FAIL: schema privilege mismatch for %', r.role_name USING ERRCODE='55000';
    END IF;
  END LOOP;

  IF has_table_privilege('gcos_public_index_definer','public.website','SELECT')
     OR has_table_privilege('gcos_public_index_definer','public.website_publish','SELECT') THEN
    RAISE EXCEPTION 'FAIL: whole-table SELECT on source table is not allowed'
      USING ERRCODE='55000';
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
      RAISE EXCEPTION 'FAIL: approved column SELECT missing on %.%', r.table_name, r.column_name
        USING ERRCODE='55000';
    END IF;
  END LOOP;

  IF EXISTS (
    SELECT 1
      FROM information_schema.columns c
     WHERE c.table_schema='public'
       AND ((c.table_name='website' AND c.column_name NOT IN ('id','slug','tenant_id','deleted_at'))
         OR (c.table_name='website_publish' AND c.column_name NOT IN ('website_id','current_release_id','status')))
       AND has_column_privilege('gcos_public_index_definer','public.'||c.table_name,c.column_name,'SELECT')
  ) THEN
    RAISE EXCEPTION 'FAIL: unapproved column SELECT detected' USING ERRCODE='55000';
  END IF;
END
$$;

-- ---------------------------------------------------------------------------
-- G12-5: RLS, policies, public index trigger boundary.
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  r RECORD;
BEGIN
  FOR r IN
    SELECT * FROM (VALUES
      ('tenant'),('store'),('product'),('customer_order'),('order_item'),
      ('delivery_entitlement'),('quote'),('quote_order_binding'),('fee_line'),
      ('cart'),('cart_item'),('website'),('website_publish')
    ) AS v(table_name)
  LOOP
    IF NOT EXISTS (
      SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
       WHERE n.nspname='public' AND c.relname=r.table_name
         AND c.relrowsecurity AND c.relforcerowsecurity
    ) THEN
      RAISE EXCEPTION 'FAIL: % is not ENABLE+FORCE RLS', r.table_name USING ERRCODE='55000';
    END IF;
  END LOOP;

  FOR r IN
    SELECT * FROM (VALUES
      ('tenant','tenant_isolation'),('store','store_isolation'),('product','product_isolation'),
      ('customer_order','customer_order_isolation'),('order_item','order_item_isolation'),
      ('delivery_entitlement','entitlement_isolation'),('quote','quote_isolation'),
      ('quote_order_binding','quote_order_binding_isolation'),('fee_line','fee_line_isolation'),
      ('cart','cart_isolation'),('cart_item','cart_item_isolation'),
      ('website','website_isolation'),('website_publish','website_publish_isolation')
    ) AS v(table_name, policy_name)
  LOOP
    IF NOT EXISTS (
      SELECT 1 FROM pg_policies WHERE schemaname='public'
        AND tablename=r.table_name AND policyname=r.policy_name
    ) THEN
      RAISE EXCEPTION 'FAIL: policy % on public.% missing', r.policy_name, r.table_name
        USING ERRCODE='55000';
    END IF;
  END LOOP;

  IF EXISTS (
    SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
     WHERE n.nspname='public' AND c.relname IN ('public_store_index','public_website_index')
       AND (c.relrowsecurity OR c.relforcerowsecurity)
  ) THEN
    RAISE EXCEPTION 'FAIL: public index table must not have RLS'
      USING ERRCODE='55000';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_proc p JOIN pg_roles o ON o.oid=p.proowner
     WHERE p.oid=to_regprocedure('public.gcos_sync_public_store_index()')
       AND o.rolname='gcos_public_index_definer'
       AND NOT has_function_privilege('gcos_app',p.oid,'EXECUTE')
       AND NOT has_function_privilege('gcos_test_app',p.oid,'EXECUTE')
       AND p.proconfig=ARRAY['search_path=public']::TEXT[]
  ) THEN
    RAISE EXCEPTION 'FAIL: public store index trigger boundary mismatch'
      USING ERRCODE='55000';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_proc p JOIN pg_roles o ON o.oid=p.proowner
     WHERE p.oid=to_regprocedure('public.gcos_sync_public_website_index()')
       AND o.rolname='gcos_public_index_definer'
       AND NOT has_function_privilege('gcos_app',p.oid,'EXECUTE')
       AND NOT has_function_privilege('gcos_test_app',p.oid,'EXECUTE')
       AND p.proconfig=ARRAY['search_path=public']::TEXT[]
  ) THEN
    RAISE EXCEPTION 'FAIL: public website index trigger boundary mismatch'
      USING ERRCODE='55000';
  END IF;
END
$$;

DO $$
BEGIN
  RAISE NOTICE 'G12 ACCEPTANCE: PASS — 27 DEFINER functions, 5 Owners, column-level SELECT and RLS boundaries verified';
END
$$;

COMMIT;
