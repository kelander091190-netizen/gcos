#!/bin/bash
# R1.3.3.1 - Reproducible real PG16 RLS system-catalog inventory.
# All counts come from pg_class / pg_policy / pg_get_expr, NOT from SQL text search.
C="gcos-r1-3-1-pg16"
DB="gcos_r1_3_3_pg16_test"
PW="lead_admin_pw_2026"

psql_q() {
  docker exec -i -e PGPASSWORD="$PW" "$C" psql -X -h 127.0.0.1 -U migadmin -d "$DB" "$@"
}

echo "=== Q1 RLS-enabled tables (public) ==="
psql_q -c "SELECT count(*) AS rls_tables FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind='r' AND c.relrowsecurity;"
echo "=== Q2 FORCE RLS tables (public) ==="
psql_q -c "SELECT count(*) AS force_rls_tables FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind='r' AND c.relforcerowsecurity;"
echo "=== Q3 total RLS policies (public) ==="
psql_q -c "SELECT count(*) AS policies FROM pg_policy p JOIN pg_class c ON c.oid=p.polrelid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public';"
echo "=== Q4 trust-source breakdown ==="
psql_q -c "WITH pol AS (SELECT c.relname AS tbl, p.polname, coalesce(pg_get_expr(p.polqual,p.polrelid),'') AS q, coalesce(pg_get_expr(p.polwithcheck,p.polrelid),'') AS wc FROM pg_policy p JOIN pg_class c ON c.oid=p.polrelid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public') SELECT CASE WHEN q ILIKE '%current_setting%app.tenant_id%' OR wc ILIKE '%current_setting%app.tenant_id%' THEN 'RAW_GUC_tenant_id' WHEN q ILIKE '%gcos_tenant_id%' OR wc ILIKE '%gcos_tenant_id%' OR q ILIKE '%gcos_trusted%' OR wc ILIKE '%gcos_trusted%' THEN 'TRUSTED_HELPER' WHEN q ILIKE '%current_setting%app.user_id%' OR wc ILIKE '%current_setting%app.user_id%' THEN 'RAW_GUC_user_id' ELSE 'OTHER' END AS trust_source, count(*) FROM pol GROUP BY 1 ORDER BY 1;"
echo "=== Q5 remaining raw-GUC policies detail ==="
psql_q -c "SELECT c.relname AS tbl, p.polname, pg_get_expr(p.polqual,p.polrelid) AS using_expr, pg_get_expr(p.polwithcheck,p.polrelid) AS check_expr FROM pg_policy p JOIN pg_class c ON c.oid=p.polrelid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND (pg_get_expr(p.polqual,p.polrelid) ILIKE '%current_setting%app.%' OR pg_get_expr(p.polwithcheck,p.polrelid) ILIKE '%current_setting%app.%') ORDER BY 1,2;"
echo "=== Q6 SECURITY DEFINER count by owner ==="
psql_q -c "SELECT r.rolname AS owner, count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace JOIN pg_roles r ON r.oid=p.proowner WHERE n.nspname='public' AND p.prosecdef GROUP BY 1 ORDER BY 2 DESC;"
echo "=== Q7 role attributes ==="
psql_q -c "SELECT rolname, rolsuper, rolbypassrls, rolcanlogin FROM pg_roles WHERE rolname IN ('gcos_app','gcos_platform_app','migadmin','gcos_quota_definer_owner','gcos_tenant_assert_owner','gcos_tenant_ctx_owner') ORDER BY 1;"
echo "=== Q8 trusted helper EXECUTE grant to gcos_app ==="
psql_q -c "SELECT p.proname, has_function_privilege('gcos_app', p.oid, 'EXECUTE') AS app_exec FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname IN ('gcos_trusted_tenant_id','gcos_trusted_user_id','gcos_r1_3_3_membership_ok','gcos_tenant_assert_valid','gcos_tenant_id') ORDER BY proname;"
echo "=== Q9 OTHER/special policies detail ==="
psql_q -c "WITH pol AS (SELECT c.relname AS tbl, p.polname, coalesce(pg_get_expr(p.polqual,p.polrelid),'') AS q, coalesce(pg_get_expr(p.polwithcheck,p.polrelid),'') AS wc FROM pg_policy p JOIN pg_class c ON c.oid=p.polrelid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public') SELECT tbl, polname, left(q,120) AS using_expr FROM pol WHERE q NOT ILIKE '%current_setting%app.%' AND q NOT ILIKE '%gcos_tenant_id%' AND q NOT ILIKE '%gcos_trusted%' ORDER BY 1,2;"
