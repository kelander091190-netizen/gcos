#!/usr/bin/env bash
set +e
D="/e/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127/infrastructure/db"; C=gcos-phaseE-remediation-pg16; DB=gcos_qa_audit
Q(){ docker exec -i $C psql -U migadmin -d $DB -X -v ON_ERROR_STOP=1 -q -tA -f - 2>&1 | tr -d '\r'; }
docker exec $C psql -U migadmin -d postgres -X -v ON_ERROR_STOP=1 -c "DROP DATABASE IF EXISTS $DB;" -c "CREATE DATABASE $DB;" >/dev/null 2>&1; echo "CREATE_DB_RC=$?"
n=0; f=0
for file in "$D"/[0-9][0-9][0-9][0-9]*.sql; do b=$(basename "$file"); case "$b" in *.down.sql) continue;; esac; n=$((n+1)); docker exec -i $C psql -U migadmin -d $DB -X -v ON_ERROR_STOP=1 -q -f - < "$file" >/dev/null 2>&1 || { echo "UP_FAIL $b"; f=$((f+1)); }; done
echo "UP_TOTAL=$n UP_FAIL=$f"
echo "== RLS/FORCE/POLICIES (0056-0060 objects) =="
Q <<'SQL'
SELECT c.relname, c.relrowsecurity, c.relforcerowsecurity, coalesce((SELECT string_agg(policyname,',' ORDER BY policyname) FROM pg_policies p WHERE p.schemaname='public' AND p.tablename=c.relname),'-')
FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
WHERE n.nspname='public' AND c.relkind='r' AND c.relname IN ('order_access','ops_dispute','ops_dispute_evidence','ops_sla_rule','ops_sla_instance','ops_sla_event','file_security_event','media_channel_provider','media_channel_account','media_asset','media_asset_version','media_campaign','media_lead','media_distribution','media_distribution_attempt','media_tracking_link','media_lead_retention_policy')
ORDER BY 1;
SQL
echo "== SECURITY DEFINER functions (0056-0060 related) =="
Q <<'SQL'
SELECT p.proname, pg_get_function_identity_arguments(p.oid) AS args, p.prosecdef, pg_get_userbyid(p.proowner) AS owner, coalesce(array_to_string(p.proconfig,','),'-') AS config, has_function_privilege('public',p.oid,'EXECUTE') AS public_exec, has_function_privilege('gcos_app',p.oid,'EXECUTE') AS app_exec
FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
WHERE n.nspname='public' AND p.prosecdef AND (p.proname LIKE 'gcos_ops_%' OR p.proname LIKE 'gcos_file_%' OR p.proname LIKE 'gcos_media_%' OR p.proname LIKE 'gcos_order_access_%')
ORDER BY 1,2;
SQL
echo "== PUBLIC EXECUTE check all gcos_* SECURITY DEFINER =="
Q <<'SQL'
SELECT count(*) AS definer_total, count(*) FILTER (WHERE has_function_privilege('public',p.oid,'EXECUTE')) AS public_executable FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.prosecdef AND p.proname LIKE 'gcos_%';
SQL
echo "== retention policy defaults/rows =="
Q <<'SQL'
SELECT column_name, column_default FROM information_schema.columns WHERE table_schema='public' AND table_name='media_lead_retention_policy' AND column_name IN ('enabled','decision_status','purge_mode') ORDER BY 1;
SELECT count(*) AS rows_now FROM public.media_lead_retention_policy;
SQL
echo "== file_security_event triggers =="
Q <<'SQL'
SELECT tgname, pg_get_triggerdef(oid) FROM pg_trigger WHERE tgrelid='public.file_security_event'::regclass AND NOT tgisinternal ORDER BY 1;
SELECT column_name, column_default FROM information_schema.columns WHERE table_schema='public' AND table_name='media_distribution_attempt' AND column_name='status';
SQL
echo "== GUC transaction-local lifetime test (as gcos_app) =="
docker exec -i $C psql -U gcos_app -d $DB -X -v ON_ERROR_STOP=1 -q -tA <<'SQL'
BEGIN;
SELECT set_config('app.platform_ops_scope','1',true);
SELECT current_setting('app.platform_ops_scope',true) AS in_tx;
COMMIT;
SELECT coalesce(current_setting('app.platform_ops_scope',true),'<empty>') AS after_commit;
BEGIN;
SELECT set_config('app.platform_ops_scope','1',true);
ROLLBACK;
SELECT coalesce(current_setting('app.platform_ops_scope',true),'<empty>') AS after_rollback;
SQL
docker exec $C psql -U migadmin -d postgres -X -c "DROP DATABASE IF EXISTS $DB;" >/dev/null 2>&1
