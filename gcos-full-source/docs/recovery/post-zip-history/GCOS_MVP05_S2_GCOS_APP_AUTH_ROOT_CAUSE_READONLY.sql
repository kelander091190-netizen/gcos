-- GCOS-MVP05-S2-GCOS-APP-AUTH-ROOT-CAUSE-READONLY-001
-- 只读诊断：U-1 口令设置状态 / U-2 pg_hba 规则
-- 边界：仅 SELECT / SHOW，全程 BEGIN READ ONLY ... ROLLBACK。
-- 禁止：ALTER ROLE / GRANT / REVOKE / DML / DDL / SET / SET LOCAL / RESET。
-- 禁止：输出验证器内容、前缀、长度、哈希。U-1 仅输出 NULL / NOT NULL / ROLE NOT FOUND。

\pset pager off
\pset format unaligned
\pset fieldsep '|'
\pset null '<NULL>'

BEGIN READ ONLY;

\echo ===T0_TRANSACTION===
SHOW transaction_read_only;

\echo ===S1_IDENTITY===
SELECT current_user AS current_user,
       session_user AS session_user,
       current_database() AS current_database,
       current_setting('server_version') AS server_version,
       current_setting('server_version_num') AS server_version_num,
       pg_is_in_recovery() AS pg_is_in_recovery,
       coalesce(inet_server_addr()::text,'<unix-socket>') AS server_addr,
       coalesce(inet_server_port()::text,'<none>') AS server_port,
       now() AS query_time;

\echo ===S2_PRE_STATE===
SELECT datname, numbackends, xact_commit, xact_rollback,
       tup_returned, tup_fetched, tup_inserted, tup_updated, tup_deleted,
       blks_read, blks_hit, deadlocks, temp_files
  FROM pg_stat_database
 WHERE datname = current_database();

\echo ===U1_ROLPASSWORD_NULL_CHECK===
SELECT CASE
         WHEN NOT EXISTS (SELECT 1 FROM pg_authid WHERE rolname = 'gcos_app') THEN 'ROLE NOT FOUND'
         WHEN (SELECT a.rolpassword IS NULL FROM pg_authid a WHERE a.rolname = 'gcos_app') THEN 'NULL'
         ELSE 'NOT NULL'
       END AS u1_result;

\echo ===U1B_ROLE_PRESENCE_AND_ATTRIBUTES===
SELECT rolname, rolsuper, rolcanlogin, rolreplication, rolbypassrls, rolconnlimit
  FROM pg_roles
 WHERE rolname = 'gcos_app';

\echo ===U2_HBA_FILE_PATH===
SHOW hba_file;

\echo ===U2_RELEVANT_SETTINGS===
SELECT name, setting, source
  FROM pg_settings
 WHERE name IN ('hba_file','password_encryption','ssl','listen_addresses')
 ORDER BY name;

\echo ===U2_HBA_RULE_ERROR_COUNT===
SELECT count(*) AS total_rules,
       count(*) FILTER (WHERE error IS NOT NULL) AS rules_with_error
  FROM pg_hba_file_rules;

\echo ===U2_HBA_RULES===
SELECT rule_number,
       line_number,
       type,
       coalesce(array_to_string(database, ','), '<NULL>') AS databases,
       coalesce(array_to_string(user_name, ','), '<NULL>') AS users,
       coalesce(address, '<NULL>') AS addr,
       coalesce(netmask, '<NULL>') AS mask,
       coalesce(auth_method, '<NULL>') AS auth_method,
       coalesce(array_to_string(options, ';'), '<none>') AS options,
       coalesce(error, '<none>') AS error
  FROM pg_hba_file_rules
 ORDER BY rule_number;

\echo ===U2_HBA_ERRORS===
SELECT rule_number, line_number, coalesce(error,'<none>') AS error
  FROM pg_hba_file_rules
 WHERE error IS NOT NULL
 ORDER BY rule_number;

\echo ===S3_END===
SELECT 'READONLY_DIAGNOSTIC_COMPLETE' AS marker;

ROLLBACK;
