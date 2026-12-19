\pset pager off
\pset format unaligned
\pset fieldsep '|'
\pset null '<NULL>'

BEGIN READ ONLY;

\echo ===IDENTITY===
SELECT current_database() AS current_database,
       current_user AS current_user,
       session_user AS session_user,
       version() AS version,
       pg_is_in_recovery() AS pg_is_in_recovery;

\echo ===READ_ONLY_TRANSACTION===
SHOW transaction_read_only;

\echo ===COUNTS===
SELECT
  (SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind='r') AS tables,
  (SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind='i') AS indexes,
  (SELECT count(*) FROM pg_constraint k JOIN pg_class c ON c.oid=k.conrelid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public') AS constraints,
  (SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public') AS functions,
  (SELECT count(*) FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND NOT t.tgisinternal) AS triggers,
  (SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind='r' AND c.relrowsecurity) AS rls_enabled,
  (SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind='r' AND c.relforcerowsecurity) AS force_rls,
  (SELECT count(*) FROM pg_policies WHERE schemaname='public') AS policies,
  (SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind='r' AND c.relname LIKE 'gcos_migration%') AS db_ledger_tables;

\echo ===TABLES===
SELECT c.relname AS table_name, pg_get_userbyid(c.relowner) AS owner, c.relrowsecurity AS rls, c.relforcerowsecurity AS force_rls
  FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
 WHERE n.nspname='public' AND c.relkind='r'
 ORDER BY c.relname;

\echo ===INDEXES===
SELECT c.relname AS index_name, t.relname AS table_name, pg_get_userbyid(c.relowner) AS owner, pg_get_indexdef(c.oid) AS definition
  FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
  LEFT JOIN pg_index i ON i.indexrelid=c.oid
  LEFT JOIN pg_class t ON t.oid=i.indrelid
 WHERE n.nspname='public' AND c.relkind='i'
 ORDER BY c.relname;

\echo ===CONSTRAINTS===
SELECT k.conname AS constraint_name, t.relname AS table_name, k.contype AS contype,
       pg_get_constraintdef(k.oid) AS definition, pg_get_userbyid(t.relowner) AS owner
  FROM pg_constraint k JOIN pg_class t ON t.oid=k.conrelid JOIN pg_namespace n ON n.oid=t.relnamespace
 WHERE n.nspname='public'
 ORDER BY t.relname, k.conname;

\echo ===FUNCTIONS===
SELECT p.oid::regprocedure AS signature, pg_get_userbyid(p.proowner) AS owner,
       p.prosecdef AS secdef, p.proconfig AS proconfig
  FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
 WHERE n.nspname='public'
 ORDER BY p.oid::regprocedure::text;

\echo ===TRIGGERS===
SELECT t.tgname AS trigger_name, c.relname AS table_name, pg_get_userbyid(c.relowner) AS owner,
       pg_get_triggerdef(t.oid) AS definition
  FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid JOIN pg_namespace n ON n.oid=c.relnamespace
 WHERE n.nspname='public' AND NOT t.tgisinternal
 ORDER BY c.relname, t.tgname;

\echo ===RLS_TABLES===
SELECT c.relname AS table_name, c.relrowsecurity AS rls_enabled, c.relforcerowsecurity AS force_rls
  FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
 WHERE n.nspname='public' AND c.relkind='r' AND c.relrowsecurity
 ORDER BY c.relname;

\echo ===POLICIES===
SELECT tablename, policyname, roles, cmd, qual, with_check
  FROM pg_policies WHERE schemaname='public'
 ORDER BY tablename, policyname;

\echo ===OWNER_ROLE_ATTRIBUTES===
SELECT rolname, rolsuper, rolbypassrls, rolinherit, rolcanlogin,
       rolcreatedb, rolcreaterole, rolreplication
  FROM pg_roles
 WHERE rolname IN ('gcos_platform_definer_rls','gcos_platform_definer','gcos_ops_definer',
                   'gcos_public_index_definer','gcos_s1_owner',
                   'gcos_app','gcos_test_app','gcos_test_admin')
 ORDER BY rolname;

\echo ===SECDEF_OWNER_DISTRIBUTION===
SELECT pg_get_userbyid(p.proowner) AS owner, count(*) AS function_count
  FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
 WHERE n.nspname='public' AND p.prosecdef
 GROUP BY pg_get_userbyid(p.proowner)
 ORDER BY owner;

\echo ===ROLE_MEMBERSHIPS===
SELECT pg_get_userbyid(m.member) AS member, pg_get_userbyid(m.roleid) AS granted_role,
       m.admin_option, m.inherit_option, m.set_option
  FROM pg_auth_members m
 ORDER BY member, granted_role;

\echo ===EXECUTE_ACL===
SELECT p.oid::regprocedure AS signature,
       COALESCE(bool_or(a.grantee=0 AND a.privilege_type='EXECUTE'),false) AS public_exec,
       COALESCE(bool_or(a.grantee=(SELECT oid FROM pg_roles WHERE rolname='gcos_app') AND a.privilege_type='EXECUTE'),false) AS app_exec,
       COALESCE(bool_or(a.grantee=(SELECT oid FROM pg_roles WHERE rolname='gcos_test_app') AND a.privilege_type='EXECUTE'),false) AS test_exec
  FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
  LEFT JOIN LATERAL aclexplode(COALESCE(p.proacl, acldefault('f'::"char", p.proowner))) a ON TRUE
 WHERE n.nspname='public' AND p.prosecdef
 GROUP BY p.oid, p.oid::regprocedure
 ORDER BY p.oid::regprocedure::text;

\echo ===COLUMN_SELECT_PRIVILEGES===
SELECT table_name, column_name
  FROM information_schema.column_privileges
 WHERE table_schema='public' AND grantee='gcos_public_index_definer'
   AND privilege_type='SELECT'
   AND table_name IN ('website','website_publish')
 ORDER BY table_name, column_name;

COMMIT;
