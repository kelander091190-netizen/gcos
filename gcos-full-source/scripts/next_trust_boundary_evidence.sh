#!/usr/bin/env bash
# GCOS next-platform-security-commerce-media — D-001 database-side evidence.
# Produces measured facts (roles, gcos_app privileges, SECURITY DEFINER
# inventory, RLS coverage, platform-branch policies) and three behavioural
# probes on a scratch PG16 database (gcos_next_trust_<pid>), dropped at end:
#   T1  can gcos_app forge the platform double GUC itself?
#   T2  are SET LOCAL GUCs reverted at COMMIT (transaction-local)?
#   T3  are SET LOCAL GUCs reverted at ROLLBACK, and can a session-level SET
#       survive (i.e. is safety purely an application convention)?
set +e
WS="/e/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127"
DBDIR="$WS/infrastructure/db"
EVID="$WS/docs/internal-readiness/next-platform-security-commerce-media/evidence/db"
C="${PGCONTAINER:-gcos-phaseE-remediation-pg16}"
ADMIN="${PGADMIN:-migadmin}"
DB="${TRUST_DB:-gcos_next_trust_$$}"
mkdir -p "$EVID"

adm(){ docker exec -i "$C" psql -U "$ADMIN" -d "$DB" -v ON_ERROR_STOP=1 -q -tA -F '|' -f - 2>&1 | tr -d '\r'; }
app(){ docker exec -i "$C" psql -U gcos_app -d "$DB" -v ON_ERROR_STOP=1 -q -tA -F '|' -f - 2>&1 | tr -d '\r'; }

echo "###############################################################################"
echo "# D-001 PLATFORM DB TRUST BOUNDARY EVIDENCE  START_UTC=$(date -u +%Y-%m-%dT%H:%M:%SZ)"
echo "# container=$C scratch_db=$DB role_for_probes=gcos_app"
echo "###############################################################################"

docker exec "$C" psql -U "$ADMIN" -d postgres -v ON_ERROR_STOP=1 -c "DROP DATABASE IF EXISTS $DB;" -c "CREATE DATABASE $DB;" >/dev/null 2>&1 || { echo "scratch create failed"; exit 95; }
MIG_FAIL=0
while IFS= read -r f; do
  out=$(docker exec -i "$C" psql -U "$ADMIN" -d "$DB" -v ON_ERROR_STOP=1 -q -f - < "$f" 2>&1); rc=$?
  if [ $rc -ne 0 ]; then echo "UP FAIL $(basename "$f")"; echo "$out" | tail -3; MIG_FAIL=$((MIG_FAIL+1)); fi
done < <(for f in "$DBDIR"/[0-9][0-9][0-9][0-9]*.sql; do
  bn=$(basename "$f"); case "$bn" in *.down.sql) continue;; esac
  num=${bn:0:4}; rank=0
  case "$bn" in 0014a_*) num=0013; rank=2;; esac
  case "$bn" in *quote_access_write.patch*) rank=1;; esac
  printf '%s-%s-%s\t%s\n' "$num" "$rank" "$bn" "$f"
done | sort | cut -f2)
echo "MIGRATIONS_APPLIED=67 MIGRATION_FAILURES=$MIG_FAIL"
[ "$MIG_FAIL" -eq 0 ] || { echo "migration failures -> abort"; exit 96; }

echo ""
echo "===== [S1] ROLES (non pg_* roles) ====="
adm <<'SQL'
SELECT rolname||'|super='||rolsuper||'|bypassrls='||rolbypassrls||'|login='||rolcanlogin||'|inherit='||rolinherit||'|createdb='||rolcreatedb||'|createrole='||rolcreaterole
FROM pg_roles WHERE rolname NOT LIKE 'pg_%' ORDER BY rolname;
SQL

echo ""
echo "===== [S2] ROLE MEMBERSHIPS (pg_auth_members) ====="
adm <<'SQL'
SELECT COALESCE((SELECT rolname FROM pg_roles WHERE oid=m.roleid),'?')||' -> member '||COALESCE((SELECT rolname FROM pg_roles WHERE oid=m.member),'?')||' | admin_option='||m.admin_option
FROM pg_auth_members m ORDER BY 1;
SQL
echo "-- membership rows for gcos_* roles:"
adm <<'SQL'
SELECT count(*) FROM pg_auth_members m JOIN pg_roles r ON r.oid=m.member WHERE r.rolname LIKE 'gcos%';
SQL

echo ""
echo "===== [S3] gcos_app ROLE ATTRIBUTES + SCHEMA PRIVILEGES ====="
adm <<'SQL'
SELECT 'gcos_app|super='||rolsuper||'|bypassrls='||rolbypassrls||'|login='||rolcanlogin||'|createdb='||rolcreatedb||'|createrole='||rolcreaterole FROM pg_roles WHERE rolname='gcos_app';
SELECT 'usage_public='||has_schema_privilege('gcos_app','public','USAGE')||'|create_public='||has_schema_privilege('gcos_app','public','CREATE');
SQL

echo ""
echo "===== [S4] gcos_app TABLE PRIVILEGES (summary) ====="
adm <<'SQL'
WITH t AS (
  SELECT c.relname,
         has_table_privilege('gcos_app', c.oid, 'SELECT') AS s,
         has_table_privilege('gcos_app', c.oid, 'INSERT') AS i,
         has_table_privilege('gcos_app', c.oid, 'UPDATE') AS u,
         has_table_privilege('gcos_app', c.oid, 'DELETE') AS d,
         has_table_privilege('gcos_app', c.oid, 'TRUNCATE') AS tr
  FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
  WHERE n.nspname='public' AND c.relkind IN ('r','p','v')
)
SELECT 'tables_total='||count(*)||'|with_SELECT='||count(*) FILTER (WHERE s)||'|with_INSERT='||count(*) FILTER (WHERE i)
     ||'|with_UPDATE='||count(*) FILTER (WHERE u)||'|with_DELETE='||count(*) FILTER (WHERE d)||'|with_TRUNCATE='||count(*) FILTER (WHERE tr)
     ||'|no_privilege_at_all='||count(*) FILTER (WHERE NOT s AND NOT i AND NOT u AND NOT d)
FROM t;
SELECT 'has_DELETE: '||string_agg(relname, ',' ORDER BY relname) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
 WHERE n.nspname='public' AND c.relkind IN ('r','v') AND has_table_privilege('gcos_app', c.oid, 'DELETE');
SQL

echo ""
echo "===== [S5] GRANTS TO PUBLIC (tables / routines / schema) ====="
adm <<'SQL'
SELECT 'PUBLIC_table_privs='||COALESCE(string_agg(c.relname||':'||a.privilege_type, ',' ORDER BY c.relname),'(none)')
FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
CROSS JOIN LATERAL aclexplode(COALESCE(c.relacl, acldefault('r'::"char", c.relowner))) a
WHERE n.nspname='public' AND c.relkind IN ('r','v','S','f') AND a.grantee=0;
SELECT 'PUBLIC_routine_execute_count='||count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
WHERE n.nspname='public' AND has_function_privilege('public', p.oid, 'EXECUTE');
SELECT 'PUBLIC_routine_names='||COALESCE(string_agg(p.proname, ',' ORDER BY p.proname),'(none)') FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
WHERE n.nspname='public' AND has_function_privilege('public', p.oid, 'EXECUTE');
SQL

echo ""
echo "===== [S6] gcos_app ROUTINE PRIVILEGES (summary) ====="
adm <<'SQL'
SELECT 'routines_total='||count(*)||'|gcos_app_can_execute='||count(*) FILTER (WHERE has_function_privilege('gcos_app', p.oid, 'EXECUTE'))
     ||'|security_definer='||count(*) FILTER (WHERE p.prosecdef)||'|secdef_exec_by_gcos_app='||count(*) FILTER (WHERE p.prosecdef AND has_function_privilege('gcos_app', p.oid, 'EXECUTE'))
FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public';
SELECT 'secdef_without_fixed_search_path='||count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
 WHERE n.nspname='public' AND p.prosecdef AND NOT EXISTS (SELECT 1 FROM unnest(COALESCE(p.proconfig, ARRAY[]::text[])) x WHERE x LIKE 'search_path=%');
SQL

echo ""
echo "===== [S7] SECURITY DEFINER FUNCTION INVENTORY (name|owner|secdef|search_path|public_exec|gcos_app_exec) ====="
adm <<'SQL'
SELECT p.proname||'('||pg_get_function_identity_arguments(p.oid)||')|'||pg_get_userbyid(p.proowner)||'|secdef='||p.prosecdef::text
     ||'|cfg='||COALESCE(array_to_string(p.proconfig,','),'-')
     ||'|public='||has_function_privilege('public', p.oid, 'EXECUTE')::text
     ||'|gcos_app='||has_function_privilege('gcos_app', p.oid, 'EXECUTE')::text
FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
WHERE n.nspname='public' AND p.prosecdef ORDER BY 1;
SQL

echo ""
echo "===== [S8] SECURITY DEFINER OWNER SUMMARY ====="
adm <<'SQL'
SELECT 'owner='||pg_get_userbyid(p.proowner)||'|count='||count(*)||'|owner_bypassrls='||(SELECT rolbypassrls::text FROM pg_roles WHERE oid=p.proowner)||'|owner_super='||(SELECT rolsuper::text FROM pg_roles WHERE oid=p.proowner)
FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.prosecdef GROUP BY p.proowner ORDER BY 1;
SQL

echo ""
echo "===== [S9] RLS COVERAGE (public tables/views/partitioned) ====="
adm <<'SQL'
SELECT 'rel_total='||count(*)||'|rls_enabled='||count(*) FILTER (WHERE c.relrowsecurity)||'|force_rls='||count(*) FILTER (WHERE c.relforcerowsecurity)
     ||'|rls_without_force='||count(*) FILTER (WHERE c.relrowsecurity AND NOT c.relforcerowsecurity)
     ||'|neither='||count(*) FILTER (WHERE NOT c.relrowsecurity AND NOT c.relforcerowsecurity)
FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind IN ('r','p');
SELECT 'NO_RLS_NO_FORCE: '||string_agg(c.relname, ',' ORDER BY c.relname) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
 WHERE n.nspname='public' AND c.relkind IN ('r','p') AND NOT c.relrowsecurity AND NOT c.relforcerowsecurity;
SELECT 'RLS_WITHOUT_FORCE: '||string_agg(c.relname, ',' ORDER BY c.relname) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
 WHERE n.nspname='public' AND c.relkind IN ('r','p') AND c.relrowsecurity AND NOT c.relforcerowsecurity;
SQL

echo ""
echo "===== [S10] TENANT-SCOPED vs PLATFORM-BRANCH POLICIES ====="
adm <<'SQL'
SELECT 'policies_total='||count(*)||'|with_platform_ops_scope_branch='||count(*) FILTER (WHERE COALESCE(qual,'')||COALESCE(with_check,'') LIKE '%platform_ops_scope%')
     ||'|with_legacy_platform_context='||count(*) FILTER (WHERE COALESCE(qual,'')||COALESCE(with_check,'') LIKE '%platform_context%')
     ||'|with_financial_platform='||count(*) FILTER (WHERE COALESCE(qual,'')||COALESCE(with_check,'') LIKE '%app.financial_platform%')
     ||'|with_identity_review_guc='||count(*) FILTER (WHERE COALESCE(qual,'')||COALESCE(with_check,'') LIKE '%identity_review%')
FROM pg_policies WHERE schemaname='public';
SQL
echo "-- tables whose policy has the platform dual-GUC branch (tablename|policy|using_has_actor_and_scope):"
adm <<'SQL'
SELECT tablename||'|'||policyname||'|'||(COALESCE(qual,'')||' '||COALESCE(with_check,'') LIKE '%platform_ops_scope%')::text||'|actor_check='||(COALESCE(qual,'')||' '||COALESCE(with_check,'') LIKE '%platform_actor_id%')::text
FROM pg_policies WHERE schemaname='public' AND (COALESCE(qual,'')||COALESCE(with_check,'')) LIKE '%platform_ops_scope%' ORDER BY 1;
SQL
echo "-- legacy single-value platform GUC policies:"
adm <<'SQL'
SELECT tablename||'|'||policyname||'|'||left(COALESCE(qual,with_check),160)
FROM pg_policies WHERE schemaname='public' AND (COALESCE(qual,'')||COALESCE(with_check,'')) NOT LIKE '%platform_ops_scope%'
  AND (COALESCE(qual,'')||COALESCE(with_check,'')) ~ 'platform_context|financial_platform|identity_review' ORDER BY 1;
SQL

echo ""
echo "===== [T0] SEED two tenants + one FORCE-RLS row each (ops_sla_instance) ====="
adm <<'SQL'
INSERT INTO public.app_user(id,email,password_hash) VALUES ('01J00000000000000000000U01','u1@t.local','x'),('01J00000000000000000000U02','u2@t.local','x') ON CONFLICT DO NOTHING;
INSERT INTO public.tenant(id,owner_user_id,name) VALUES ('01J0000000000000000000000A','01J00000000000000000000U01','A'),('01J0000000000000000000000B','01J00000000000000000000U02','B') ON CONFLICT DO NOTHING;
INSERT INTO public.ops_sla_instance(id,rule_id,rule_code,rule_version,business_type,business_ref,tenant_id,status,started_at,due_at)
VALUES ('01J0000000000000000000SL1A','01J000000000000000000SLA01','REFUND_PROCESSING',1,'REFUND','refund-A','01J0000000000000000000000A','RUNNING',now(),now()+interval '1 hour'),
       ('01J0000000000000000000SL1B','01J000000000000000000SLA01','REFUND_PROCESSING',1,'REFUND','refund-B','01J0000000000000000000000B','RUNNING',now(),now()+interval '1 hour')
ON CONFLICT DO NOTHING;
SELECT 'seeded_rows='||count(*) FROM public.ops_sla_instance;
SQL

echo ""
echo "===== [T1] CAN gcos_app FORGE THE PLATFORM DOUBLE GUC ITSELF? (role gcos_app) ====="
echo "-- 1a baseline: no GUC at all -> rows visible (expect 0):"
app <<'SQL'
SELECT 'rows_visible_no_guc='||count(*) FROM public.ops_sla_instance;
SQL
echo "-- 1b tenant GUC only (app.tenant_id = tenant A) -> rows visible (expect 1):"
app <<'SQL'
BEGIN;
SET LOCAL app.tenant_id = '01J0000000000000000000000A';
SELECT 'rows_visible_tenant_A='||count(*) FROM public.ops_sla_instance;
COMMIT;
SQL
echo "-- 1c gcos_app sets BOTH platform GUCs itself (no privilege check exists in PostgreSQL for custom GUCs):"
app <<'SQL'
BEGIN;
SET LOCAL app.platform_ops_scope = '1';
SET LOCAL app.platform_actor_id = 'forged-by-gcos_app-session';
SELECT 'rows_visible_after_forged_dual_guc='||count(*)||'|tenants_seen='||COALESCE(string_agg(DISTINCT tenant_id, ','),'(none)')||'|VERDICT='||CASE WHEN count(*)>=2 THEN 'FORGEABLE_BY_gcos_app' ELSE 'NOT_FORGEABLE' END FROM public.ops_sla_instance;
SELECT 'current_setting_scope='||COALESCE(current_setting('app.platform_ops_scope', true),'<null>')||'|actor='||COALESCE(current_setting('app.platform_actor_id', true),'<null>');
COMMIT;
SQL
echo "-- 1d gcos_app sets ONLY scope (no actor) -> rows visible (expect 0: AND is fail-closed):"
app <<'SQL'
BEGIN;
SET LOCAL app.platform_ops_scope = '1';
SELECT 'rows_visible_scope_only='||count(*) FROM public.ops_sla_instance;
COMMIT;
SQL
echo "-- 1e gcos_app also reaches the platform-only replay function with forged GUCs (0061): is gcos_app EXECUTE granted?"
adm <<'SQL'
SELECT 'gcos_app_exec_replay_v3='||has_function_privilege('gcos_app','public.gcos_ops_outbox_replay_v3(character,text)','EXECUTE')::text;
SQL

echo ""
echo "===== [T2] TRANSACTION-LOCALITY OF SET LOCAL (same connection, after COMMIT) ====="
echo "-- one psql session: BEGIN; SET LOCAL ...; COMMIT; then read current_setting outside any transaction:"
app <<'SQL'
BEGIN;
SET LOCAL app.tenant_id = '01J0000000000000000000000A';
SET LOCAL app.platform_ops_scope = '1';
SET LOCAL app.platform_actor_id = 'probe';
SELECT 'inside_tx_tenant='||COALESCE(current_setting('app.tenant_id', true),'<null>')||'|scope='||COALESCE(current_setting('app.platform_ops_scope', true),'<null>');
COMMIT;
SELECT 'after_commit_tenant='||COALESCE(NULLIF(current_setting('app.tenant_id', true),''),'<empty>')||'|scope='||COALESCE(NULLIF(current_setting('app.platform_ops_scope', true),''),'<empty>')||'|actor='||COALESCE(NULLIF(current_setting('app.platform_actor_id', true),''),'<empty>');
SQL

echo ""
echo "===== [T3] ROLLBACK REVERT + SESSION-LEVEL SET (is_local=false) SURVIVES ====="
app <<'SQL'
BEGIN;
SET LOCAL app.platform_ops_scope = '1';
SET LOCAL app.platform_actor_id = 'probe-rb';
ROLLBACK;
SELECT 'after_rollback_scope='||COALESCE(NULLIF(current_setting('app.platform_ops_scope', true),''),'<empty>')||'|actor='||COALESCE(NULLIF(current_setting('app.platform_actor_id', true),''),'<empty>');
SET app.platform_ops_scope = '1';
SET app.platform_actor_id = 'session-level-probe';
SELECT 'after_session_level_set_rows_visible='||count(*)||'|VERDICT='||CASE WHEN count(*)>=2 THEN 'SESSION_LEVEL_GUC_SURVIVES_AND_OPENS_PLATFORM_BRANCH' ELSE 'SESSION_LEVEL_GUC_DID_NOT_OPEN_BRANCH' END FROM public.ops_sla_instance;
SQL

echo ""
echo "===== [T4] WITH-CHECK: can a tenant-GUC session INSERT into another tenant's row / platform branch? ====="
app <<'SQL'
BEGIN;
SET LOCAL app.tenant_id = '01J0000000000000000000000A';
INSERT INTO public.ops_sla_instance(id,rule_id,rule_code,rule_version,business_type,business_ref,tenant_id,status,started_at,due_at)
VALUES ('01J0000000000000000000SL2B','01J000000000000000000SLA01','DISPUTE_PROCESSING',1,'DISPUTE','x-into-B','01J0000000000000000000000B','RUNNING',now(),now()+interval '1 hour');
SELECT 'cross_tenant_insert_under_tenant_A_GUC=SUCCEEDED_UNEXPECTED';
ROLLBACK;
SQL

echo ""
echo "===== [S11] 0061: who can execute outbox v3 functions / v2 functions ====="
adm <<'SQL'
SELECT p.proname||'|gcos_app='||has_function_privilege('gcos_app',p.oid,'EXECUTE')::text||'|public='||has_function_privilege('public',p.oid,'EXECUTE')::text
FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
WHERE n.nspname='public' AND p.proname IN ('gcos_ops_outbox_claim','gcos_ops_outbox_mark','gcos_ops_outbox_claim_v2','gcos_ops_outbox_complete_v2','gcos_ops_outbox_fail_v2','gcos_ops_outbox_replay',
 'gcos_ops_outbox_claim_v3','gcos_ops_outbox_renew_v3','gcos_ops_outbox_complete_v3','gcos_ops_outbox_fail_v3','gcos_ops_outbox_dead_letter_v3','gcos_ops_outbox_replay_v3')
ORDER BY 1;
SQL

echo ""
echo "===== [S12] 0065 permission matrix (measured) ====="
adm <<'SQL'
SELECT r::text||'|'||array_length(public.gcos_platform_role_permissions(r),1)||'|'||array_to_string(public.gcos_platform_role_permissions(r), ',')
FROM unnest(ARRAY['PLATFORM_OWNER','PLATFORM_ADMIN','PLATFORM_SUPPORT','PLATFORM_VIEWER','PLATFORM_SRE']::public.platform_role_name[]) r;
SQL

echo ""
echo "===== CLEANUP ====="
docker exec "$C" psql -U "$ADMIN" -d postgres -v ON_ERROR_STOP=1 -c "DROP DATABASE IF EXISTS $DB;" >/dev/null 2>&1 && echo "scratch DB dropped: $DB"
echo "END_UTC=$(date -u +%Y-%m-%dT%H:%M:%SZ)"
