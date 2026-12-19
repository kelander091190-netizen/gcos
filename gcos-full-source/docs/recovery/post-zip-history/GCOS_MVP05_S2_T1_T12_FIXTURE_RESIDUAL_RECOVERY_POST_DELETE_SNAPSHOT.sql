\set ON_ERROR_STOP on
\pset pager off
\pset format unaligned
\pset fieldsep '|'
\pset null '<NULL>'
BEGIN READ ONLY;
\echo '===IDENTITY==='
SELECT current_database() AS current_database,
       current_user AS current_user,
       session_user AS session_user,
       version() AS version,
       pg_is_in_recovery() AS pg_is_in_recovery;
\echo '===READ_ONLY_TRANSACTION==='
SELECT current_setting('transaction_read_only') AS transaction_read_only;
\echo '===COUNTS==='
SELECT
  (SELECT count(*)::int FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind='r') AS tables,
  (SELECT count(*)::int FROM pg_index i JOIN pg_class c ON c.oid=i.indexrelid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public') AS indexes,
  (SELECT count(*)::int FROM pg_constraint k JOIN pg_namespace n ON n.oid=k.connamespace WHERE n.nspname='public') AS constraints,
  (SELECT count(*)::int FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public') AS functions,
  (SELECT count(*)::int FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND NOT t.tgisinternal) AS triggers,
  (SELECT count(*)::int FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind='r' AND c.relrowsecurity) AS rls_enabled,
  (SELECT count(*)::int FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind='r' AND c.relforcerowsecurity) AS force_rls,
  (SELECT count(*)::int FROM pg_policies WHERE schemaname='public') AS policies,
  (SELECT count(*)::int FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind='r' AND c.relname IN ('schema_migrations','migration_ledger','db_ledger')) AS db_ledger_tables;
\echo '===TABLES==='
SELECT c.relname AS table_name,
       pg_get_userbyid(c.relowner) AS owner,
       c.relrowsecurity AS rls,
       c.relforcerowsecurity AS force_rls
FROM pg_class c
JOIN pg_namespace n ON n.oid=c.relnamespace
WHERE n.nspname='public' AND c.relkind='r'
ORDER BY c.relname;
\echo '===INDEXES==='
SELECT ic.relname AS index_name,
       tc.relname AS table_name,
       pg_get_userbyid(ic.relowner) AS owner,
       pg_get_indexdef(i.indexrelid) AS definition
FROM pg_index i
JOIN pg_class ic ON ic.oid=i.indexrelid
JOIN pg_class tc ON tc.oid=i.indrelid
JOIN pg_namespace n ON n.oid=ic.relnamespace
WHERE n.nspname='public'
ORDER BY ic.relname;
\echo '===CONSTRAINTS==='
SELECT k.conname AS constraint_name,
       c.relname AS table_name,
       k.contype,
       pg_get_constraintdef(k.oid) AS definition,
       pg_get_userbyid(c.relowner) AS owner
FROM pg_constraint k
JOIN pg_class c ON c.oid=k.conrelid
JOIN pg_namespace n ON n.oid=c.relnamespace
WHERE n.nspname='public'
ORDER BY c.relname, k.conname;
\echo '===FUNCTIONS==='
SELECT p.oid::regprocedure::text AS signature,
       pg_get_userbyid(p.proowner) AS owner,
       p.prosecdef AS secdef,
       p.proconfig AS proconfig
FROM pg_proc p
JOIN pg_namespace n ON n.oid=p.pronamespace
WHERE n.nspname='public'
ORDER BY signature;
\echo '===TRIGGERS==='
SELECT t.tgname AS trigger_name,
       c.relname AS table_name,
       pg_get_userbyid(c.relowner) AS owner,
       pg_get_triggerdef(t.oid) AS definition
FROM pg_trigger t
JOIN pg_class c ON c.oid=t.tgrelid
JOIN pg_namespace n ON n.oid=c.relnamespace
WHERE n.nspname='public' AND NOT t.tgisinternal
ORDER BY t.tgname;
\echo '===RLS_TABLES==='
SELECT c.relname AS table_name,
       c.relrowsecurity AS rls_enabled,
       c.relforcerowsecurity AS force_rls
FROM pg_class c
JOIN pg_namespace n ON n.oid=c.relnamespace
WHERE n.nspname='public' AND c.relkind='r' AND c.relrowsecurity
ORDER BY c.relname;
\echo '===POLICIES==='
SELECT tablename, policyname, roles, cmd, qual, with_check
FROM pg_policies
WHERE schemaname='public'
ORDER BY tablename, policyname;
\echo '===OWNER_ROLE_ATTRIBUTES==='
SELECT rolname, rolsuper, rolbypassrls, rolinherit, rolcanlogin, rolcreatedb, rolcreaterole, rolreplication
FROM pg_roles
WHERE rolname IN ('gcos_app','gcos_ops_definer','gcos_platform_definer','gcos_platform_definer_rls','gcos_public_index_definer','gcos_s1_owner','gcos_test_admin','gcos_test_app')
ORDER BY rolname;
\echo '===SECDEF_OWNER_DISTRIBUTION==='
SELECT pg_get_userbyid(p.proowner) AS owner,
       count(*)::int AS function_count
FROM pg_proc p
JOIN pg_namespace n ON n.oid=p.pronamespace
WHERE n.nspname='public'
  AND p.prosecdef
  AND pg_get_userbyid(p.proowner) IN ('gcos_ops_definer','gcos_platform_definer','gcos_platform_definer_rls','gcos_public_index_definer','gcos_s1_owner')
GROUP BY pg_get_userbyid(p.proowner)
ORDER BY owner;
\echo '===ROLE_MEMBERSHIPS==='
SELECT mr.rolname AS member,
       rr.rolname AS granted_role,
       m.admin_option,
       m.inherit_option,
       m.set_option
FROM pg_auth_members m
JOIN pg_roles mr ON mr.oid=m.member
JOIN pg_roles rr ON rr.oid=m.roleid
ORDER BY member, granted_role;
\echo '===EXECUTE_ACL==='
SELECT p.oid::regprocedure::text AS signature,
       has_function_privilege('public',p.oid,'EXECUTE') AS public_exec,
       has_function_privilege('gcos_app',p.oid,'EXECUTE') AS app_exec,
       has_function_privilege('gcos_test_app',p.oid,'EXECUTE') AS test_exec
FROM pg_proc p
JOIN pg_namespace n ON n.oid=p.pronamespace
WHERE n.nspname='public' AND p.prosecdef
ORDER BY signature;
\echo '===COLUMN_SELECT_PRIVILEGES==='
SELECT table_name, column_name
FROM information_schema.column_privileges
WHERE table_schema='public'
  AND grantee='gcos_public_index_definer'
  AND privilege_type='SELECT'
  AND table_name IN ('website','website_publish')
ORDER BY table_name, column_name;
COMMIT;
