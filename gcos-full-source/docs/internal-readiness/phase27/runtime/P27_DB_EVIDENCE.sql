-- Phase27 read-only database/RLS evidence collection for chat-audit export.
-- Target: isolated PG16 gcos_full_mig_verify_008. READ ONLY. No DDL/DML.
\echo '=== DB_IDENTITY ==='
SELECT current_database() AS db, current_user AS cur_user, version() AS pg_version;

\echo '=== TABLE_COUNTS ==='
SELECT count(*) AS total_tables FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE';

\echo '=== RLS_FORCE_SUMMARY ==='
SELECT
  count(*) FILTER (WHERE relrowsecurity) AS rls_enabled,
  count(*) FILTER (WHERE relforcerowsecurity) AS force_rls,
  count(*) AS total
FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
WHERE n.nspname='public' AND c.relkind='r';

\echo '=== APP_ROLE_ATTRIBUTES ==='
SELECT rolname, rolsuper, rolbypassrls, rolcanlogin FROM pg_roles WHERE rolname IN ('gcos_app','migadmin');

\echo '=== WEBSITE_TABLES ==='
SELECT table_name FROM information_schema.tables
WHERE table_schema='public' AND table_name LIKE 'website%' ORDER BY table_name;

\echo '=== WEBSITE_COLUMNS ==='
SELECT table_name, column_name, data_type FROM information_schema.columns
WHERE table_schema='public' AND table_name IN ('website','website_page','website_version','website_release','product_category_policy')
ORDER BY table_name, ordinal_position;

\echo '=== RLS_POLICIES_WEBSITE ==='
SELECT schemaname, tablename, policyname, permissive, roles, cmd, qual, with_check
FROM pg_policies WHERE schemaname='public' AND tablename LIKE 'website%' ORDER BY tablename, policyname;

\echo '=== P27_FICTIONAL_DATA_COUNTS ==='
SELECT 'app_user' AS rel, count(*) FROM public.app_user
UNION ALL SELECT 'store', count(*) FROM public.store
UNION ALL SELECT 'website', count(*) FROM public.website
UNION ALL SELECT 'website_page', count(*) FROM public.website_page
UNION ALL SELECT 'product_category_policy', count(*) FROM public.product_category_policy;

\echo '=== CATEGORY_POLICY_SEED ==='
SELECT category_code, status, policy_version, reason, updated_at::text FROM public.product_category_policy ORDER BY category_code;
