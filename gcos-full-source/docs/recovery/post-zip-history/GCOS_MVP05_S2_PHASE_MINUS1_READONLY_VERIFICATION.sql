-- GCOS MVP-05 S2 — Phase -1 只读前置核验
-- 任务编号：GCOS-MVP05-S2-GCOS-APP-CREDENTIAL-SYNC-PHASE-MINUS1-READONLY-001
-- 边界：仅 SELECT / SHOW，全程在 BEGIN READ ONLY 事务内。
-- 禁止：INSERT/UPDATE/DELETE/DDL/ALTER ROLE/GRANT/REVOKE/SET/SET LOCAL/RESET。
-- 禁止：读取 pg_authid.rolpassword / pg_shadow / 任何验证器。
-- 本脚本不含任何口令、Token 或连接字符串。

\pset pager off
\pset format unaligned
\pset fieldsep '|'
\pset null '<NULL>'

BEGIN READ ONLY;

\echo ===T0_TRANSACTION===
SHOW transaction_read_only;

\echo ===S1_SERVER_IDENTITY===
SELECT version() AS version,
       current_database() AS current_database,
       current_user AS current_user,
       session_user AS session_user,
       pg_is_in_recovery() AS pg_is_in_recovery,
       coalesce(inet_server_addr()::text, '<unix-socket>') AS server_addr,
       coalesce(inet_server_port()::text, '<none>') AS server_port,
       current_setting('server_version') AS server_version,
       current_setting('server_version_num') AS server_version_num,
       pg_postmaster_start_time() AS postmaster_start,
       now() AS query_time;

\echo ===S2_DATABASE_OBJECT===
SELECT datname, datallowconn, datistemplate, pg_get_userbyid(datdba) AS datdba
  FROM pg_database
 WHERE datname = current_database();

\echo ===S3_TARGET_GUC===
SELECT name, setting, coalesce(unit,'') AS unit, context, vartype,
       source, coalesce(sourcefile,'') AS sourcefile, coalesce(sourceline::text,'') AS sourceline,
       boot_val, reset_val, pending_restart
  FROM pg_settings
 WHERE name IN ('track_activities',
                'track_activity_query_size',
                'log_statement',
                'log_min_error_statement',
                'log_min_duration_statement',
                'log_destination',
                'logging_collector',
                'log_directory',
                'log_rotation_age',
                'shared_preload_libraries')
 ORDER BY name;

\echo ===S4_PGSS_SETTINGS===
SELECT name, setting, context, vartype, source, boot_val, reset_val, pending_restart
  FROM pg_settings
 WHERE name LIKE 'pg\_stat\_statements%'
 ORDER BY name;

\echo ===S4B_PGSS_TRACK_UTILITY_EXISTS===
SELECT count(*) AS track_utility_defined_in_pg_settings
  FROM pg_settings
 WHERE name = 'pg_stat_statements.track_utility';

\echo ===S5_EXTENSIONS_INSTALLED===
SELECT e.extname, e.extversion, pg_get_userbyid(e.extowner) AS extowner, n.nspname
  FROM pg_extension e
  JOIN pg_namespace n ON n.oid = e.extnamespace
 ORDER BY e.extname;

\echo ===S5B_EXTENSIONS_AVAILABLE===
SELECT name, default_version, coalesce(installed_version,'<not-installed>') AS installed_version
  FROM pg_available_extensions
 WHERE name IN ('pg_stat_statements','pgaudit')
 ORDER BY name;

\echo ===S5C_PGSS_RELATION_PRESENT===
SELECT coalesce(to_regclass('pg_catalog.pg_stat_statements')::text,'<absent>') AS pgss_view,
       coalesce(to_regclass('pg_catalog.pg_stat_statements_info')::text,'<absent>') AS pgss_info_view;

\echo ===S6_PGAUDIT_SETTINGS===
SELECT count(*) AS pgaudit_setting_count FROM pg_settings WHERE name LIKE 'pgaudit%';

\echo ===S6B_PGAUDIT_SETTING_DETAIL===
SELECT name, setting, source, context
  FROM pg_settings
 WHERE name LIKE 'pgaudit%'
 ORDER BY name;

\echo ===S6C_PGAUDIT_INSTALLED===
SELECT count(*) AS pgaudit_installed FROM pg_extension WHERE extname = 'pgaudit';

\echo ===S7_CURRENT_ROLE_ATTRIBUTES===
SELECT rolname, rolsuper, rolinherit, rolcreaterole, rolcreatedb,
       rolcanlogin, rolreplication, rolbypassrls, rolconnlimit,
       (rolvaliduntil IS NOT NULL) AS has_validuntil
  FROM pg_roles
 WHERE rolname = current_user;

\echo ===S8_PARAMETER_SET_PRIVILEGE===
SELECT s.name AS parameter,
       has_parameter_privilege(current_user, s.name, 'SET') AS can_set,
       has_parameter_privilege(current_user, s.name, 'ALTER SYSTEM') AS can_alter_system
  FROM pg_settings s
 WHERE s.name IN ('pg_stat_statements.track_utility',
                  'track_activities',
                  'log_statement',
                  'log_min_error_statement',
                  'log_min_duration_statement')
 ORDER BY s.name;

\echo ===S9_GCOS_APP_ATTRIBUTES===
SELECT rolname, rolsuper, rolinherit, rolcreaterole, rolcreatedb,
       rolcanlogin, rolreplication, rolbypassrls, rolconnlimit,
       (rolvaliduntil IS NOT NULL) AS has_validuntil
  FROM pg_roles
 WHERE rolname = 'gcos_app';

\echo ===S10_GCOS_APP_ABSENT_GUARD===
SELECT count(*) AS gcos_app_row_count FROM pg_roles WHERE rolname = 'gcos_app';

\echo ===S11_ROLE_MEMBERSHIPS===
SELECT r.rolname AS member, g.rolname AS granted_role, m.admin_option, m.inherit_option
  FROM pg_auth_members m
  JOIN pg_roles r ON r.oid = m.member
  JOIN pg_roles g ON g.oid = m.roleid
 ORDER BY 1, 2;

\echo ===S12_PENDING_RESTART===
SELECT name, setting, pending_restart
  FROM pg_settings
 WHERE pending_restart IS TRUE
 ORDER BY name;

\echo ===S13_SESSION_FACTS===
SELECT backend_type, count(*) AS sessions
  FROM pg_stat_activity
 GROUP BY backend_type
 ORDER BY backend_type;

\echo ===S14_END===
SELECT 'PHASE_MINUS1_SELECT_ONLY_COMPLETE' AS marker;

COMMIT;
