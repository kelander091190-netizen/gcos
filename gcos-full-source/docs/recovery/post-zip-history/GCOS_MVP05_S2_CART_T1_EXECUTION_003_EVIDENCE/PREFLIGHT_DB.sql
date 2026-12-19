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

\echo '===FROZEN_DB_BASELINE_COUNTS==='
SELECT
  (SELECT count(*)::int FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind='r') AS tables,
  (SELECT count(*)::int FROM pg_index i JOIN pg_class c ON c.oid=i.indexrelid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public') AS indexes,
  (SELECT count(*)::int FROM pg_constraint k JOIN pg_namespace n ON n.oid=k.connamespace WHERE n.nspname='public') AS constraints,
  (SELECT count(*)::int FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public') AS functions,
  (SELECT count(*)::int FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND NOT t.tgisinternal) AS triggers,
  (SELECT count(*)::int FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind='r' AND c.relrowsecurity) AS rls_enabled,
  (SELECT count(*)::int FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind='r' AND c.relforcerowsecurity) AS force_rls,
  (SELECT count(*)::int FROM pg_policies WHERE schemaname='public') AS policies;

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
