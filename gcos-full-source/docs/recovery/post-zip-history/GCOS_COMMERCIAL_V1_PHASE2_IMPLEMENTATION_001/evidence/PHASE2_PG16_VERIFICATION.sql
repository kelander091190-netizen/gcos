\set ON_ERROR_STOP on

\echo ===DB_IDENTITY===
SELECT current_database() AS database_name, version() AS server_version, session_user AS session_user;

\echo ===REGISTRY_0026===
SELECT migration_key, file_rel, expected_sha256
  FROM public.gcos_migration_registry_v2
 WHERE migration_id = '0026_commercial_v1_operations'
 ORDER BY migration_key;

\echo ===LEDGER_0026===
SELECT 'CURRENT' AS scope, migration_id, direction, generation, file_rel, file_sha256
  FROM public.gcos_migration_current_v2
 WHERE migration_id = '0026_commercial_v1_operations'
UNION ALL
SELECT 'APPLIED', migration_id, direction, generation, file_rel, file_sha256
  FROM public.gcos_migration_applied_v2
 WHERE migration_id = '0026_commercial_v1_operations'
 ORDER BY scope, generation;

\echo ===OBJECTS===
SELECT 'enum' AS object_type, count(*)::text AS detail
  FROM pg_type t JOIN pg_namespace n ON n.oid=t.typnamespace
 WHERE n.nspname='public' AND t.typname='merchant_review_state'
UNION ALL
SELECT 'merchant_review_columns', string_agg(column_name, ',' ORDER BY ordinal_position)
  FROM information_schema.columns
 WHERE table_schema='public' AND table_name='merchant_review';

SELECT relname, relrowsecurity AS rls_enabled, relforcerowsecurity AS force_rls,
       pg_get_userbyid(relowner) AS owner
  FROM pg_class
 WHERE oid = 'public.merchant_review'::regclass;

\echo ===DEFINER_ROLE===
SELECT rolname, rolcanlogin, rolbypassrls, rolsuper, rolcreatedb,
       rolcreaterole, rolinherit
  FROM pg_roles
 WHERE rolname='gcos_commercial_v1_definer';

\echo ===PHASE2_ROLES===
SELECT rolname, rolcanlogin, rolbypassrls
  FROM pg_roles
 WHERE rolname LIKE 'gcos_commercial_v1%' OR rolname LIKE '%reader%'
 ORDER BY rolname;

\echo ===FUNCTION_OWNERS===
SELECT p.proname, pg_get_userbyid(p.proowner) AS owner, p.prosecdef AS security_definer
  FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
 WHERE n.nspname='public'
   AND p.proname IN (
     'gcos_commercial_v1_write_audit',
     'gcos_platform_merchant_review_list',
     'gcos_platform_merchant_review_decide',
     'gcos_financial_platform_list_events',
     'gcos_financial_platform_list_journals',
     'gcos_refund_platform_get_v2',
     'gcos_refund_platform_list_v2'
   )
 ORDER BY p.proname;

\echo ===APP_DIRECT_SELECT_GRANTS===
SELECT count(*) AS direct_select_tables
  FROM information_schema.table_privileges
 WHERE grantee='gcos_app'
   AND privilege_type='SELECT'
   AND table_schema='public'
   AND (table_name LIKE 'financial%' OR table_name LIKE 'refund%'
        OR table_name IN ('journal','journal_line'));

\echo ===PERMISSION_MATRIX===
SELECT r::text AS role,
       array_to_string(public.gcos_platform_role_permissions(r), ',') AS permissions
  FROM unnest(enum_range(NULL::platform_role_name)) AS r
 ORDER BY r::text;

\echo ===TOKEN_GATE_NEGATIVE===
DO $gate$
DECLARE v_sqlstate TEXT;
BEGIN
  BEGIN
    PERFORM public.gcos_financial_platform_list_events('0', NULL, 1);
    RAISE EXCEPTION 'TOKEN_GATE_BYPASS';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE;
    IF v_sqlstate = '42501' THEN
      RAISE NOTICE 'TOKEN_GATE_NEGATIVE_PASS';
    ELSE
      RAISE;
    END IF;
  END;
END
$gate$;

\echo ===SUPPORT_DENY_LEDGER===
DO $gate$
DECLARE v_sqlstate TEXT;
BEGIN
  BEGIN
    PERFORM public.gcos_financial_platform_list_events(
      'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb', NULL, 1);
    RAISE EXCEPTION 'SUPPORT_LEDGER_BYPASS';
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE;
    IF v_sqlstate = '42501' THEN
      RAISE NOTICE 'SUPPORT_DENY_LEDGER_PASS';
    ELSE
      RAISE;
    END IF;
  END;
END
$gate$;

\echo ===OWNER_PROJECTION===
SELECT jsonb_array_length(public.gcos_financial_platform_list_events(
  'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', NULL, 5)) AS event_count,
       jsonb_array_length(public.gcos_financial_platform_list_journals(
  'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', NULL, 5)) AS journal_count,
       jsonb_array_length(public.gcos_refund_platform_list_v2(
  'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', NULL, 5)) AS refund_count,
       jsonb_array_length(public.gcos_platform_merchant_review_list(
  'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', 5)) AS review_count;

\echo ===REVIEW_STATE===
SELECT state, count(*) AS rows FROM public.merchant_review GROUP BY state ORDER BY state;
