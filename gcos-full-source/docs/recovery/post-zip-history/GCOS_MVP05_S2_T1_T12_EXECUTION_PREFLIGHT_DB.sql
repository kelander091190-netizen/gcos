\set ON_ERROR_STOP on
\echo '=== SECTION 1: DB IDENTITY (read-only) ==='
BEGIN READ ONLY;
SELECT current_database() AS database,
       current_user AS current_user,
       session_user AS session_user,
       version() AS version,
       pg_is_in_recovery() AS in_recovery,
       current_setting('transaction_read_only') AS txn_read_only;

\echo '=== SECTION 2: ROLE ATTRIBUTES ==='
SELECT rolname, rolsuper, rolbypassrls, rolcanlogin
FROM pg_roles
WHERE rolname IN ('gcos_app','gcos_test_app','gcos_test_admin')
ORDER BY rolname;

\echo '=== SECTION 3: CONCURRENT ACTIVITY (excluding self) ==='
SELECT pid, usename, application_name, state, left(query, 60) AS query_head
FROM pg_stat_activity
WHERE datname = current_database() AND pid <> pg_backend_pid()
ORDER BY pid;

\echo '=== SECTION 4: LEFTOVER HARNESS-LIKE FIXTURE COUNTS ==='
SELECT 'app_user' AS tbl, count(*)::text AS n FROM app_user WHERE email LIKE 'buyer-%@example.com'
UNION ALL SELECT 'tenant', count(*)::text FROM tenant WHERE name LIKE 'tenant-a-%' OR name LIKE 'tenant-b-%'
UNION ALL SELECT 'quote', count(*)::text FROM quote WHERE idempotency_key LIKE 'idem-%'
UNION ALL SELECT 'cart', count(*)::text FROM cart WHERE buyer_ref LIKE 'buyer-%@example.com'
UNION ALL SELECT 'store', count(*)::text FROM store WHERE slug LIKE 'store-%';

\echo '=== SECTION 5: BASELINE OBJECT COUNTS ==='
SELECT (SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind='r') AS tables,
       (SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public') AS functions,
       (SELECT count(*) FROM pg_trigger t WHERE NOT t.tgisinternal) AS triggers;

COMMIT;
