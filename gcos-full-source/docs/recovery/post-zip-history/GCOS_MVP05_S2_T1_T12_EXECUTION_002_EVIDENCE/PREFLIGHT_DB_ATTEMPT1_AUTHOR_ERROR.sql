\set ON_ERROR_STOP on
BEGIN READ ONLY;
\echo '===IDENTITY==='
SELECT current_database() AS database,
       current_user AS current_user,
       session_user AS session_user,
       version() AS version,
       pg_is_in_recovery() AS in_recovery;

\echo '===ROLE_ATTRIBUTES==='
SELECT rolname, rolsuper, rolbypassrls, rolcanlogin
FROM pg_roles
WHERE rolname IN ('gcos_app','gcos_test_app','gcos_test_admin')
ORDER BY rolname;

\echo '===OTHER_SESSIONS==='
SELECT count(*)::int AS other_sessions
FROM pg_stat_activity
WHERE datname = current_database()
  AND pid <> pg_backend_pid();

\echo '===MIGRATION_LEDGER_DB_STATE==='
SELECT
  (SELECT count(*)::int FROM gcos_migration_applied WHERE direction='UP') AS applied_up,
  (SELECT count(*)::int FROM gcos_migration_applied WHERE direction='DOWN') AS applied_down,
  (SELECT count(*)::int FROM gcos_migration_sha_registry WHERE direction='UP' AND enabled) AS registry_up,
  (SELECT count(*)::int
     FROM gcos_migration_sha_registry r
    WHERE r.direction='UP' AND r.enabled
      AND NOT EXISTS (
        SELECT 1 FROM gcos_migration_applied a
         WHERE a.migration_id=r.migration_id AND a.direction='UP')) AS registry_up_not_applied,
  (SELECT count(*)::int
     FROM gcos_migration_applied a
     LEFT JOIN gcos_migration_sha_registry r
       ON r.migration_key = a.migration_id || ':' || a.direction
    WHERE r.migration_key IS NULL OR a.file_sha256 <> r.expected_sha256) AS applied_sha_mismatch,
  (SELECT count(*)::int FROM gcos_migration_attempt WHERE attempt_status='UNKNOWN') AS unknown_attempts,
  (SELECT count(*)::int FROM gcos_migration_attempt WHERE attempt_status='ATTEMPTING') AS open_attempts;

\echo '===APPLIED_MIGRATIONS==='
SELECT migration_id, direction, file_sha256
FROM gcos_migration_applied
ORDER BY migration_id;

\echo '===HISTORICAL_RESIDUAL_GLOBAL_COUNTS==='
SELECT
  (SELECT count(*)::int FROM app_user) AS app_user,
  (SELECT count(*)::int FROM tenant) AS tenant,
  (SELECT count(*)::int FROM store) AS store,
  (SELECT count(*)::int FROM product) AS product,
  (SELECT count(*)::int FROM quote) AS quote,
  (SELECT count(*)::int FROM quote_access) AS quote_access,
  (SELECT count(*)::int FROM quote_order_binding) AS quote_order_binding,
  (SELECT count(*)::int FROM fee_line) AS fee_line,
  (SELECT count(*)::int FROM cart) AS cart,
  (SELECT count(*)::int FROM cart_item) AS cart_item,
  (SELECT count(*)::int FROM customer_order) AS customer_order,
  (SELECT count(*)::int FROM approved_currency) AS approved_currency,
  (SELECT count(*)::int FROM public_store_index) AS public_store_index,
  (SELECT count(*)::int FROM public_website_index) AS public_website_index;

\echo '===TRANSACTION_READ_ONLY==='
SELECT current_setting('transaction_read_only') AS transaction_read_only;
COMMIT;
