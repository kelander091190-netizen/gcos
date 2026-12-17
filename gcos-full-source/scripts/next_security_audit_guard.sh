#!/usr/bin/env bash
# GCOS-NEXT-SECURITY-BOUNDARY-AND-COMMERCE-FINAL-CLOSURE-001
# security-lead 独立 DB 角色 / RLS / 授权盘点（不依赖 db-lead 的脚本与结论）
# 在隔离 PG16 容器 scratch 库中应用 infrastructure/db/0001.. 最新（非 .down）后查询。
# 只读：不修改仓库任何文件；scratch 库在结束时 DROP。
set +e
WS="/e/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127"
DBDIR="$WS/infrastructure/db"
C="${PGCONTAINER:-gcos-phaseE-remediation-pg16}"
ADMIN="${PGADMIN:-migadmin}"
DB="${VERIFY_DB:-gcos_sec_audit_$$}"

echo "###############################################################################"
echo "# SECURITY-LEAD INDEPENDENT DB ROLE/RLS AUDIT  START_UTC=$(date -u +%Y-%m-%dT%H:%M:%SZ)"
echo "# container=$C scratch_db=$DB"
echo "###############################################################################"

docker ps --format '{{.Names}}' | grep -qx "$C" || { echo "container $C not running"; exit 97; }
docker exec "$C" psql -U "$ADMIN" -d postgres -v ON_ERROR_STOP=1 -q -c "DROP DATABASE IF EXISTS $DB;" -c "CREATE DATABASE $DB;" >/dev/null 2>&1 || { echo "cannot create scratch db"; exit 95; }

echo ""
echo "===== [1] APPLY MIGRATIONS (0001..latest, non-down) ====="
N=0; FAIL=0; LAST=""
# ordering: same rule as db-lead scripts (0013 base -> 0013 quote_access_write.patch -> 0014 -> 0014a -> 0015 ...)
while IFS= read -r f; do
  bn=$(basename "$f"); case "$bn" in *.down.sql) continue;; esac
  out=$(docker exec -i "$C" psql -U "$ADMIN" -d "$DB" -v ON_ERROR_STOP=1 -q -f - < "$f" 2>&1); rc=$?
  N=$((N+1)); LAST="$bn"
  if [ $rc -ne 0 ]; then FAIL=$((FAIL+1)); echo "  UP FAIL $bn :: $(echo "$out" | tail -2 | tr '\n' ' ')"; fi
done < <(for f in "$DBDIR"/[0-9][0-9][0-9][0-9]*.sql; do
  bn=$(basename "$f"); case "$bn" in *.down.sql) continue;; esac
  num="${bn%%_*}"; rank=0
  case "$bn" in 0014a_*) num=0013; rank=2;; esac
  case "$bn" in *quote_access_write.patch*) rank=1;; esac
  printf '%s\t%s\t%s\n' "$num" "$rank" "$f"
done | sort | cut -f3)
echo "MIGRATIONS_APPLIED=$N FAIL=$FAIL LAST=$LAST"
if [ "$FAIL" -ne 0 ]; then echo "MIGRATION FAILURES -> abort"; docker exec "$C" psql -U "$ADMIN" -d postgres -qc "DROP DATABASE IF EXISTS $DB;" >/dev/null 2>&1; exit 96; fi

q(){ docker exec "$C" psql -U "$ADMIN" -d "$DB" -v ON_ERROR_STOP=1 -q -tA -F $'\t' -c "$1" 2>&1 | tr -d '\r'; }

echo ""
echo "===== [2] ROLES (pg_roles) ====="
q "SELECT rolname, rolsuper, rolbypassrls, rolcanlogin, rolinherit, rolcreaterole, rolcreatedb, rolinherit FROM pg_roles WHERE rolname IN ('gcos_app','gcos_platform_app','migadmin','gcos_platform_definer_rls','gcos_commercial_v1_definer') OR rolname LIKE 'gcos_%platform%' ORDER BY rolname;"

echo ""
echo "===== [3] ROLE MEMBERSHIPS (pg_auth_members, gcos_*) ====="
q "SELECT r.rolname AS member, g.rolname AS granted_role, m.admin_option, m.inherit_option
     FROM pg_auth_members m JOIN pg_roles r ON r.oid=m.member JOIN pg_roles g ON g.oid=m.roleid
    WHERE r.rolname LIKE 'gcos%' OR g.rolname LIKE 'gcos%' ORDER BY 1,2;"
echo "--- gcos_app is member of gcos_platform_app? ---"
q "SELECT 'pg_has_role(gcos_app -> gcos_platform_app)=' || CASE WHEN NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='gcos_platform_app') THEN 'ROLE_ABSENT' ELSE pg_has_role('gcos_app','gcos_platform_app','MEMBER')::text END;"

echo ""
echo "===== [4] RLS / FORCE COVERAGE (public tables/partitions) ====="
q "SELECT count(*) FILTER (WHERE relrowsecurity AND relforcerowsecurity) AS rls_enable_and_force,
          count(*) FILTER (WHERE relrowsecurity AND NOT relforcerowsecurity) AS rls_enable_without_force,
          count(*) FILTER (WHERE NOT relrowsecurity) AS no_rls,
          count(*) AS total
     FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname='public' AND c.relkind IN ('r','p');"

echo ""
echo "===== [5] POLICIES BY PLATFORM JUDGEMENT KIND ====="
q "WITH p AS (
     SELECT policyname, tablename, COALESCE(qual,'')||' '||COALESCE(with_check,'') AS expr
       FROM pg_policies WHERE schemaname='public'
   )
   SELECT
     count(*) AS total_policies,
     count(*) FILTER (WHERE expr ~ 'platform_ops_scope') AS policies_with_platform_ops_scope_guc,
     count(*) FILTER (WHERE expr ~ 'platform_actor_id') AS policies_with_platform_actor_id_guc,
     count(*) FILTER (WHERE expr ~ 'platform_context') AS policies_with_platform_context_old_guc,
     count(*) FILTER (WHERE expr ~ 'gcos_is_platform_db_role|platform_app') AS policies_with_db_role_judgement,
     count(*) FILTER (WHERE expr ~ 'app\\.tenant_id|gcos_tenant_id') AS policies_with_tenant_branch
   FROM p;"
echo "--- tables whose policies still reference any platform GUC (DISTINCT tablename) ---"
q "SELECT DISTINCT tablename FROM pg_policies WHERE schemaname='public' AND (COALESCE(qual,'')||' '||COALESCE(with_check,'')) ~ 'platform_ops_scope|platform_actor_id|platform_context' ORDER BY 1;"
echo "--- tables whose policies reference gcos_is_platform_db_role / gcos_platform_app (DISTINCT tablename) ---"
q "SELECT DISTINCT tablename FROM pg_policies WHERE schemaname='public' AND (COALESCE(qual,'')||' '||COALESCE(with_check,'')) ~ 'gcos_is_platform_db_role|gcos_platform_app' ORDER BY 1;"

echo ""
echo "===== [6] SECURITY DEFINER FUNCTIONS ====="
q "SELECT count(*) AS security_definer_total,
          count(*) FILTER (WHERE NOT EXISTS (SELECT 1 FROM unnest(COALESCE(proconfig,ARRAY[]::text[])) c WHERE c ILIKE 'search_path=%')) AS missing_search_path,
          count(*) FILTER (WHERE has_function_privilege('gcos_app', oid, 'EXECUTE')) AS exec_by_gcos_app,
          count(*) FILTER (WHERE has_function_privilege('public', oid, 'EXECUTE')) AS exec_by_public
     FROM pg_proc WHERE prosecdef AND pronamespace='public'::regnamespace;"
echo "--- by owner ---"
q "SELECT pg_get_userbyid(proowner) AS owner, count(*) FROM pg_proc WHERE prosecdef AND pronamespace='public'::regnamespace GROUP BY 1 ORDER BY 2 DESC, 1;"
echo "--- gcos_app-executable SECURITY DEFINER whose body reads platform GUC (prosrc) ---"
q "SELECT count(*) FILTER (WHERE has_function_privilege('gcos_app',oid,'EXECUTE')) AS gcos_app_exec_and_reads_platform_guc
     FROM pg_proc WHERE prosecdef AND pronamespace='public'::regnamespace AND prosrc ~ 'platform_ops_scope|platform_actor_id|platform_context';"
echo "--- names: gcos_app-executable SECURITY DEFINER whose body reads platform GUC ---"
q "SELECT p.proname || ' | owner=' || pg_get_userbyid(p.proowner) FROM pg_proc p WHERE p.prosecdef AND p.pronamespace='public'::regnamespace AND p.prosrc ~ 'platform_ops_scope|platform_actor_id|platform_context' AND has_function_privilege('gcos_app', p.oid, 'EXECUTE') ORDER BY 1;"
echo "--- gcos_platform_app executable SECURITY DEFINER (0 if role absent) ---"
q "SELECT CASE WHEN EXISTS (SELECT 1 FROM pg_roles WHERE rolname='gcos_platform_app')
   THEN (SELECT count(*)::text FROM pg_proc WHERE prosecdef AND pronamespace='public'::regnamespace AND has_function_privilege('gcos_platform_app', oid, 'EXECUTE'))
   ELSE 'ROLE_ABSENT' END;"
echo "--- PUBLIC-executable routines in public schema (gcos_* names) ---"
q "SELECT p.proname FROM pg_proc p WHERE p.pronamespace='public'::regnamespace AND has_function_privilege('public', p.oid, 'EXECUTE') AND p.proname LIKE 'gcos%' ORDER BY 1;"

echo ""
echo "===== [7] TABLE PRIVILEGES OF gcos_app / gcos_platform_app ====="
q "SELECT count(*) FILTER (WHERE has_table_privilege('gcos_app', c.oid, 'SELECT')) AS gcos_app_select,
          count(*) FILTER (WHERE has_table_privilege('gcos_app', c.oid, 'INSERT')) AS gcos_app_insert,
          count(*) FILTER (WHERE has_table_privilege('gcos_app', c.oid, 'UPDATE')) AS gcos_app_update,
          count(*) FILTER (WHERE has_table_privilege('gcos_app', c.oid, 'DELETE')) AS gcos_app_delete,
          count(*) AS total_relations
     FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname='public' AND c.relkind IN ('r','p','v','m');"
echo "--- relations where gcos_app has DELETE ---"
q "SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname='public' AND c.relkind IN ('r','p') AND has_table_privilege('gcos_app', c.oid, 'DELETE') ORDER BY 1;" | tr '\n' ' '; echo
echo "--- gcos_platform_app privilege summary (or ROLE_ABSENT) ---"
q "SELECT CASE WHEN NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='gcos_platform_app') THEN 'ROLE_ABSENT' ELSE
    (SELECT count(*) FILTER (WHERE has_table_privilege('gcos_platform_app', c.oid, 'SELECT')) || '|' ||
            count(*) FILTER (WHERE has_table_privilege('gcos_platform_app', c.oid, 'INSERT')) || '|' ||
            count(*) FILTER (WHERE has_table_privilege('gcos_platform_app', c.oid, 'UPDATE')) || '|' ||
            count(*) FILTER (WHERE has_table_privilege('gcos_platform_app', c.oid, 'DELETE')) || '|' || count(*)
       FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind IN ('r','p','v','m')) END;"
echo "--- PUBLIC table privileges in public schema ---"
q "SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname='public' AND c.relkind IN ('r','p','v','m') AND (has_table_privilege('public', c.oid, 'SELECT') OR has_table_privilege('public', c.oid, 'INSERT') OR has_table_privilege('public', c.oid, 'UPDATE') OR has_table_privilege('public', c.oid, 'DELETE'));"

echo ""
echo "===== [8] TARGETED TABLE FACTS ====="
for t in ops_audit_entry ops_outbox_entry ops_outbox_delivery_attempt ops_sla_rule ops_sla_instance ops_sla_event file_security_event file_object media_asset_version platform_session platform_role platform_audit_log; do
  printf '%-32s ' "$t"
  q "SELECT CASE WHEN to_regclass('public.$t') IS NULL THEN 'ABSENT' ELSE
      (SELECT 'rls=' || c.relrowsecurity || ' force=' || c.relforcerowsecurity || ' gcos_app(S/I/U/D)=' ||
        has_table_privilege('gcos_app', c.oid, 'SELECT')::int || has_table_privilege('gcos_app', c.oid, 'INSERT')::int ||
        has_table_privilege('gcos_app', c.oid, 'UPDATE')::int || has_table_privilege('gcos_app', c.oid, 'DELETE')::int
       FROM pg_class c WHERE c.oid = to_regclass('public.$t')) END;"
done

echo ""
echo "===== [9] TRIGGERS (append-only / guard) on key tables ====="
q "SELECT tgrelid::regclass AS tbl, tgname, pg_get_triggerdef(t.oid) AS def
     FROM pg_trigger t WHERE NOT tgisinternal AND tgrelid::regclass::text IN
      ('ops_audit_entry','file_security_event','media_asset_version','media_distribution','ops_outbox_delivery_attempt','media_asset')
     ORDER BY 1,2;"

echo ""
echo "===== [10] PLATFORM PERMISSION MATRIX (gcos_platform_role_permissions) ====="
q "SELECT r::text || '|n=' || array_length(public.gcos_platform_role_permissions(r),1) || '|' || array_to_string(public.gcos_platform_role_permissions(r), ',')
     FROM unnest(ARRAY['PLATFORM_OWNER','PLATFORM_ADMIN','PLATFORM_SUPPORT','PLATFORM_VIEWER','PLATFORM_SRE']::public.platform_role_name[]) r ORDER BY 1;"

echo ""
echo "===== [11] PROBES: DIRECT LOGIN AS gcos_app (no SET ROLE via superuser) ====="
echo "--- identity of probe session ---"
docker exec "$C" psql -U gcos_app -d "$DB" -q -tA -c "SELECT 'probe_user='||current_user||' session_user='||session_user||' usesuper='||(SELECT rolsuper FROM pg_roles WHERE rolname=current_user)::text;" 2>&1 | tr -d '\r'
echo "--- P1: gcos_app DIRECT with scope only (no actor) ---"
docker exec -i "$C" psql -U gcos_app -d "$DB" -v ON_ERROR_STOP=0 -q -tA <<'SQL' 2>&1 | tr -d '\r'
BEGIN;
SET LOCAL app.platform_ops_scope = '1';
SELECT 'P1_scope_only|ops_sla_rule_rows=' || count(*) FROM public.ops_sla_rule;
SELECT 'P1_scope_only|ops_sla_instance_rows=' || count(*) FROM public.ops_sla_instance;
ROLLBACK;
BEGIN;
SET LOCAL app.platform_ops_scope = '1';
SET LOCAL app.platform_actor_id = 'forged-security-audit';
SELECT 'P2_scope_and_actor|ops_sla_rule_rows=' || count(*) FROM public.ops_sla_rule;
SELECT 'P2_scope_and_actor|ops_sla_instance_rows=' || count(*) FROM public.ops_sla_instance;
ROLLBACK;
SQL
echo "--- P3: gcos_app DIRECT: SET ROLE gcos_platform_app ---"
docker exec -i "$C" psql -U gcos_app -d "$DB" -v ON_ERROR_STOP=0 -q -tA <<'SQL' 2>&1 | tr -d '\r'
BEGIN;
SET LOCAL ROLE gcos_platform_app;
SELECT 'P3_set_role_gcos_platform_app|' || current_user;
ROLLBACK;
SQL

echo ""
echo "--- P4: EXECUTE privileges of core functions ---"
for fn in gcos_ops_outbox_claim_v3 gcos_ops_outbox_renew_v3 gcos_ops_outbox_complete_v3 gcos_ops_outbox_fail_v3 gcos_ops_outbox_dead_letter_v3 gcos_ops_outbox_replay_v3 gcos_file_scan_claim; do
  printf '  %-34s gcos_app_exec=' "$fn"
  q "SELECT CASE WHEN EXISTS (SELECT 1 FROM pg_proc p WHERE p.pronamespace='public'::regnamespace AND p.proname='$fn') THEN (SELECT bool_or(has_function_privilege('gcos_app', oid, 'EXECUTE'))::text FROM pg_proc WHERE pronamespace='public'::regnamespace AND proname='$fn') ELSE 'ABSENT' END;"
  printf '  %-34s gcos_platform_app_exec=' "$fn"
  q "SELECT (SELECT bool_or(has_function_privilege('gcos_platform_app', oid, 'EXECUTE'))::text FROM pg_proc WHERE pronamespace='public'::regnamespace AND proname='$fn');"
done

echo ""
echo "--- P5: gcos_app DIRECT INSERT ops_audit_entry(actor_scope='PLATFORM') ---"
docker exec -i "$C" psql -U gcos_app -d "$DB" -v ON_ERROR_STOP=0 -q -tA <<'SQL' 2>&1 | tr -d '\r'
BEGIN;
SAVEPOINT s1;
INSERT INTO public.ops_audit_entry (id, actor_scope, actor_id, actor_role, action, target, reason, result, request_id)
VALUES ('01AUDITSECURITYPROBE000001', 'PLATFORM', 'forged-actor', 'PLATFORM_OWNER', 'SECURITY_AUDIT_PROBE', 'probe', 'probe', 'REPLAY', 'req-probe');
SELECT 'P5_gcos_app_insert_platform_audit_ROWS=' || count(*) FROM public.ops_audit_entry WHERE id='01AUDITSECURITYPROBE000001';
ROLLBACK;
SQL
echo "--- P5b: gcos_app INSERT actor_scope='MERCHANT' (should succeed, non-platform audit) ---"
docker exec -i "$C" psql -U gcos_app -d "$DB" -v ON_ERROR_STOP=0 -q -tA <<'SQL' 2>&1 | tr -d '\r'
BEGIN;
INSERT INTO public.ops_audit_entry (id, actor_scope, actor_id, actor_role, action, target, reason, result, request_id)
VALUES ('01AUDITSECURITYPROBE000002', 'MERCHANT', 'merchant-actor', 'MERCHANT_OWNER', 'SECURITY_AUDIT_PROBE', 'probe', 'probe', 'SUCCESS', 'req-probe2');
SELECT 'P5b_gcos_app_insert_merchant_audit_ROWS=' || count(*) FROM public.ops_audit_entry WHERE id='01AUDITSECURITYPROBE000002';
ROLLBACK;
SQL
echo "--- P5c: gcos_app READ existing PLATFORM audit rows (should be 0) ---"
docker exec -i "$C" psql -U gcos_app -d "$DB" -v ON_ERROR_STOP=0 -q -tA -c "SELECT 'P5c_gcos_app_read_platform_audit_ROWS='||count(*) FROM public.ops_audit_entry WHERE actor_scope='PLATFORM';" 2>&1 | tr -d '\r'

echo ""
echo "--- P6: gcos_app direct write on ops_outbox_entry / ops_sla_rule ---"
q "SELECT 'ops_outbox_entry_ins=' || has_table_privilege('gcos_app','public.ops_outbox_entry','INSERT') || ' upd=' || has_table_privilege('gcos_app','public.ops_outbox_entry','UPDATE') || ' del=' || has_table_privilege('gcos_app','public.ops_outbox_entry','DELETE');"
q "SELECT 'ops_outbox_delivery_attempt_ins=' || has_table_privilege('gcos_app','public.ops_outbox_delivery_attempt','INSERT') || ' upd=' || has_table_privilege('gcos_app','public.ops_outbox_delivery_attempt','UPDATE');"
q "SELECT 'ops_sla_rule_ins=' || has_table_privilege('gcos_app','public.ops_sla_rule','INSERT') || ' upd=' || has_table_privilege('gcos_app','public.ops_sla_rule','UPDATE') || ' del=' || has_table_privilege('gcos_app','public.ops_sla_rule','DELETE');"


echo "##### AUDIT END_UTC=$(date -u +%Y-%m-%dT%H:%M:%SZ) #####"
if [ "${KEEP_DB:-0}" = "1" ]; then
  echo "scratch_db_kept=$DB (KEEP_DB=1)"
else
  docker exec "$C" psql -U "$ADMIN" -d postgres -qc "DROP DATABASE IF EXISTS $DB;" >/dev/null 2>&1
  echo "scratch_db_dropped=$DB"
fi
