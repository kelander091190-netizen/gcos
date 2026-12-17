#!/usr/bin/env bash
# GCOS next-security-boundary — isolated PG16 verification for 0066
# (platform database security boundary: role gcos_platform_app, role-based RLS
# platform branch, EXECUTE convergence, ops_audit_entry write boundary).
#
# Scenario numbering follows taskbook §2.4 (DB-testable part):
#   S1  gcos_app direct read of platform tables        -> 0 rows
#   S2  gcos_app forges app.platform_ops_scope='1'     -> still 0 rows
#   S3  gcos_app also forges app.platform_actor_id     -> still 0 rows
#   S4  gcos_app SET ROLE gcos_platform_app            -> 42501
#   S5  gcos_app calls platform SECURITY DEFINER fns   -> 42501
#   S6  gcos_platform_app within its scope             -> succeeds
#   S7  gcos_platform_app outside its scope            -> denied
#   S10 two concurrent connections                     -> no identity bleed
#   S11 rollback / connection reuse                    -> no residue (role-based)
#   S12 platform audit traceable to real actor         -> actor_id/request_id
#   +   ops_audit_entry boundary (gcos_app cannot forge PLATFORM audit rows)
#   +   Down 0066 -> ACL diff=0 + policy snapshot diff=0; ReUp idempotent
#   +   0056 Down still works with 0066 present (no regression of 0056 semantics)
#
# Scratch DB only (gcos_next66_verify_<pid>), dropped at the end.
set +e
WS="/e/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127"
DBDIR="$WS/infrastructure/db"
EVID="$WS/docs/internal-readiness/next-security-boundary-commerce-final/evidence/db"
C="${PGCONTAINER:-gcos-phaseE-remediation-pg16}"
ADMIN="${PGADMIN:-migadmin}"
DB="${VERIFY66_DB:-gcos_next66_verify_$$}"
WORK="$(mktemp -d)"
PASS=0; FAIL=0
ok(){ echo "  [PASS] $1"; PASS=$((PASS+1)); }
bad(){ echo "  [FAIL] $1"; FAIL=$((FAIL+1)); }
title(){ echo ""; echo "===== $1 ====="; }
adm_q(){ docker exec "$C" psql -U "$ADMIN" -d "$DB" -v ON_ERROR_STOP=1 -tAc "$1" 2>&1 | tr -d '\r'; }
app_q(){ docker exec "$C" psql -U gcos_app -d "$DB" -v ON_ERROR_STOP=1 -tAc "$1" 2>&1 | tr -d '\r'; }
plat_q(){ docker exec "$C" psql -U gcos_platform_app -d "$DB" -v ON_ERROR_STOP=1 -tAc "$1" 2>&1 | tr -d '\r'; }
app_tx(){ docker exec -i "$C" psql -U gcos_app -d "$DB" -v ON_ERROR_STOP=1 -q -tA -f - 2>&1 | tr -d '\r'; }
plat_tx(){ docker exec -i "$C" psql -U gcos_platform_app -d "$DB" -v ON_ERROR_STOP=1 -q -tA -f - 2>&1 | tr -d '\r'; }
run_admin(){ docker exec -i "$C" psql -U "$ADMIN" -d "$DB" -v ON_ERROR_STOP=1 -q -tA -f - 2>&1 | tr -d '\r'; }
chk(){ local label="$1" exp="$2" got="$3"; if [ "$got" = "$exp" ]; then ok "$label (= $got)"; else bad "$label (got '$got' expected '$exp')"; fi; }
chk_has(){ local label="$1" needle="$2" got="$3"; if printf '%s' "$got" | grep -q "$needle"; then ok "$label (matched '$needle')"; else bad "$label (missing '$needle'; got: $(printf '%s' "$got" | head -c 260))"; fi; }

snapshot() {
  docker exec -i "$C" psql -U "$ADMIN" -d "$DB" -v ON_ERROR_STOP=1 -q -tA -f - <<'SQL' | tr -d '\r'
WITH rel AS (
  SELECT c.relname AS obj, a.grantor::regrole::text AS grantor,
         CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE a.grantee::regrole::text END AS grantee,
         a.privilege_type AS priv, a.is_grantable AS gopt
  FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
  CROSS JOIN LATERAL aclexplode(COALESCE(c.relacl, acldefault(
    CASE c.relkind WHEN 'S' THEN 's'::"char" WHEN 'f' THEN 'f'::"char" ELSE 'r'::"char" END, c.relowner))) a
  WHERE n.nspname = 'public'
), fn AS (
  SELECT p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')' AS obj,
         a.grantor::regrole::text AS grantor,
         CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE a.grantee::regrole::text END AS grantee,
         a.privilege_type AS priv, a.is_grantable AS gopt
  FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
  CROSS JOIN LATERAL aclexplode(COALESCE(p.proacl, acldefault('f'::"char", p.proowner))) a
  WHERE n.nspname = 'public'
), sch AS (
  SELECT n.nspname AS obj, a.grantor::regrole::text AS grantor,
         CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE a.grantee::regrole::text END AS grantee,
         a.privilege_type AS priv, a.is_grantable AS gopt
  FROM pg_namespace n
  CROSS JOIN LATERAL aclexplode(COALESCE(n.nspacl, acldefault('n'::"char", n.nspowner))) a
  WHERE n.nspname = 'public'
)
SELECT 'ACL|REL|' || obj || '|' || grantor || '|' || grantee || '|' || priv || '|' || gopt FROM rel
UNION ALL SELECT 'ACL|FN|' || obj || '|' || grantor || '|' || grantee || '|' || priv || '|' || gopt FROM fn
UNION ALL SELECT 'ACL|SCH|' || obj || '|' || grantor || '|' || grantee || '|' || priv || '|' || gopt FROM sch
UNION ALL
SELECT 'ROLE|' || rolname || '|SUPER=' || rolsuper || '|BYPASSRLS=' || rolbypassrls || '|LOGIN=' || rolcanlogin
  FROM pg_roles WHERE rolname LIKE 'gcos%'
ORDER BY 1;
SQL
}
polsnap(){ docker exec "$C" psql -U "$ADMIN" -d "$DB" -v ON_ERROR_STOP=1 -tAc "SELECT tablename||'|'||policyname||'|'||COALESCE(qual,'<N>')||'|'||COALESCE(with_check,'<N>') FROM pg_policies WHERE schemaname='public' ORDER BY 1;" 2>&1 | tr -d '\r'; }

TEN_A="01J0000000000000000000000A"; TEN_B="01J0000000000000000000000B"
U1="01J00000000000000000000U01"; U2="01J00000000000000000000U02"
SI_A="01J0000000000000000000SI1A"; SI_B="01J0000000000000000000SI1B"
OB1="01J00000000000000000000OB1"; OB2="01J00000000000000000000OB2"; OB3="01J00000000000000000000OB3"
RULE="01J000000000000000000SLA01"

mkdir -p "$EVID"
echo "###############################################################################"
echo "# NEXT 0066 ISOLATED PG16 VERIFY START_UTC=$(date -u +%Y-%m-%dT%H:%M:%SZ)"
echo "# container=$C db=$DB role_for_app=gcos_app role_for_platform=gcos_platform_app"
echo "###############################################################################"

title "[0] PREFLIGHT"
docker ps --format '{{.Names}}' | grep -qx "$C" || { echo "container $C not running"; exit 97; }
ok "container ready"
docker exec "$C" psql -U "$ADMIN" -d postgres -v ON_ERROR_STOP=1 -c "DROP DATABASE IF EXISTS $DB;" -c "CREATE DATABASE $DB;" >/dev/null 2>&1 && ok "scratch DB created" || { bad "scratch db"; exit 95; }
ROLE_PRE="$(adm_q "SELECT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='gcos_platform_app')::text;")"
echo "  NOTE: gcos_platform_app exists in this cluster before 0066 Up = $ROLE_PRE (roles are cluster-wide; the shared scratch container may already carry it from another database)"
chk "gcos_app NOSUPERUSER NOBYPASSRLS" "false|false" "$(adm_q "SELECT rolsuper||'|'||rolbypassrls FROM pg_roles WHERE rolname='gcos_app';")"

title "[1] APPLY 0001..0065 + SNAPSHOTS (ACL + POLICIES)"
MIG_FAIL=0; MIG_N=0
while IFS= read -r f; do
  bn=$(basename "$f"); case "$bn" in *.down.sql|006[6-9]_*) continue;; esac
  MIG_N=$((MIG_N+1))
  out=$(docker exec -i "$C" psql -U "$ADMIN" -d "$DB" -v ON_ERROR_STOP=1 -q -f - < "$f" 2>&1); rc=$?
  if [ $rc -ne 0 ]; then echo "  UP FAIL $bn"; echo "$out" | tail -4; MIG_FAIL=$((MIG_FAIL+1)); fi
done < <(for f in "$DBDIR"/[0-9][0-9][0-9][0-9]*.sql; do
  bn=$(basename "$f"); case "$bn" in *.down.sql) continue;; esac
  num=${bn:0:4}; rank=0
  case "$bn" in 0014a_*) num=0013; rank=2;; esac
  case "$bn" in *quote_access_write.patch*) rank=1;; esac
  printf '%s-%s-%s\t%s\n' "$num" "$rank" "$bn" "$f"
done | sort | cut -f2)
chk "0001..0065 applied without failure" "0" "$MIG_FAIL"
echo "  migration files applied: $MIG_N"
chk "pre-0066: 35 policies on platform_ops_scope" "35" "$(adm_q "SELECT count(*) FROM pg_policies WHERE schemaname='public' AND (COALESCE(qual,'') LIKE '%platform_ops_scope%' OR COALESCE(with_check,'') LIKE '%platform_ops_scope%');")"
chk "pre-0066: 2 policies on platform_context" "2" "$(adm_q "SELECT count(*) FROM pg_policies WHERE schemaname='public' AND (COALESCE(qual,'') LIKE '%platform_context%' OR COALESCE(with_check,'') LIKE '%platform_context%');")"
chk "pre-0066: 0 policies on database role" "0" "$(adm_q "SELECT count(*) FROM pg_policies WHERE schemaname='public' AND (COALESCE(qual,'') ILIKE '%gcos_platform_app%' OR COALESCE(with_check,'') ILIKE '%gcos_platform_app%');")"
snapshot > "$WORK/s65.txt"
polsnap > "$WORK/p65.txt"

title "[2] APPLY 0066 Up + CATALOG"
if run_admin < "$DBDIR/0066_phase_platform_security_boundary.sql" > "$WORK/up66.log" 2>&1; then ok "0066 Up rc=0"; else bad "0066 Up failed"; tail -8 "$WORK/up66.log"; fi
grep "NEXT_0066 policy rewrite" "$WORK/up66.log" | sed 's/^/  /'
grep "NEXT_0066 platform tables granted" "$WORK/up66.log" | sed 's/^/  /'
chk "role gcos_platform_app: LOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE" "true|false|false|false|false|false" "$(adm_q "SELECT rolcanlogin||'|'||rolsuper||'|'||rolbypassrls||'|'||rolcreatedb||'|'||rolcreaterole||'|'||rolreplication FROM pg_roles WHERE rolname='gcos_platform_app';")"
chk "no membership between gcos_app and gcos_platform_app" "0" "$(adm_q "SELECT count(*) FROM pg_auth_members m JOIN pg_roles r ON r.oid=m.roleid JOIN pg_roles b ON b.oid=m.member WHERE (r.rolname='gcos_platform_app' AND b.rolname='gcos_app') OR (r.rolname='gcos_app' AND b.rolname='gcos_platform_app');")"
chk "gcos_app is not a member of gcos_platform_app (pg_has_role)" "false" "$(adm_q "SELECT pg_has_role('gcos_app','gcos_platform_app','MEMBER')::text;")"
chk "gcos_platform_app is not a member of gcos_app" "false" "$(adm_q "SELECT pg_has_role('gcos_platform_app','gcos_app','MEMBER')::text;")"
chk "AFTER 0066: 0 policies reference a platform GUC" "0" "$(adm_q "SELECT count(*) FROM pg_policies WHERE schemaname='public' AND (COALESCE(qual,'') ~ 'platform_ops_scope|platform_actor_id|platform_context' OR COALESCE(with_check,'') ~ 'platform_ops_scope|platform_actor_id|platform_context');")"
chk "AFTER 0066: 39 policies use gcos_platform_app (37 rewritten + 2 ops_audit_entry)" "39" "$(adm_q "SELECT count(*) FROM pg_policies WHERE schemaname='public' AND (COALESCE(qual,'') ILIKE '%gcos_platform_app%' OR COALESCE(with_check,'') ILIKE '%gcos_platform_app%');")"
chk "identity helper now role-based" "true" "$(adm_q "SELECT (pg_get_functiondef('public.gcos_identity_platform_review_visible()'::regprocedure) ~ 'current_user = ''gcos_platform_app''::name')::text;")"
chk "replay_v3 authorizes on session_user + actor GUC kept for audit" "true|true" "$(adm_q "SELECT (pg_get_functiondef('public.gcos_ops_outbox_replay_v3(character,text)'::regprocedure) ~ 'session_user <> ''gcos_platform_app''::name')::text||'|'||(pg_get_functiondef('public.gcos_ops_outbox_replay_v3(character,text)'::regprocedure) ~ 'app.platform_actor_id')::text;")"
chk "ops_audit_entry ENABLE + FORCE RLS" "true|true" "$(adm_q "SELECT relrowsecurity||'|'||relforcerowsecurity FROM pg_class WHERE oid='public.ops_audit_entry'::regclass;")"
chk "ops_audit_entry boundary policies (2 scope + 2 append-only)" "4" "$(adm_q "SELECT count(*) FROM pg_policies WHERE schemaname='public' AND tablename='ops_audit_entry';")"
for pair in "public.gcos_ops_outbox_claim(text,integer,bigint,bigint)|claim(v1)" \
            "public.gcos_ops_outbox_mark(character,text,text,integer,text)|mark" \
            "public.gcos_ops_outbox_claim_v2(text,integer,bigint,bigint)|claim_v2" \
            "public.gcos_ops_outbox_claim_v3(text,integer,bigint,bigint)|claim_v3" \
            "public.gcos_ops_outbox_renew_v3(character,text,bigint,bigint,bigint)|renew_v3" \
            "public.gcos_ops_outbox_complete_v3(character,text,bigint,bigint)|complete_v3" \
            "public.gcos_ops_outbox_fail_v3(character,text,bigint,text,bigint,integer,bigint)|fail_v3" \
            "public.gcos_ops_outbox_dead_letter_v3(character,text,bigint,text,bigint)|dead_letter_v3" \
            "public.gcos_ops_outbox_replay_v3(character,text)|replay_v3" \
            "public.gcos_file_scan_claim(text,integer)|file_scan_claim" \
            "public.gcos_platform_report_aggregates(text,timestamp with time zone,timestamp with time zone,text)|platform_report_aggregates"; do
  sig="${pair%%|*}"; nm="${pair##*|}"; res="$(adm_q "SELECT 'app='||has_function_privilege('gcos_app','$sig','EXECUTE')::text||'|platform='||has_function_privilege('gcos_platform_app','$sig','EXECUTE')::text;")"
  chk "EXECUTE converged: $nm (gcos_app=false, gcos_platform_app=true)" "app=false|platform=true" "$res"
done
chk "kept for PlatformGuard on app pool: gcos_platform_resolve_session (app=true; not granted to platform role)" "app=true|platform=false" "$(adm_q "SELECT 'app='||has_function_privilege('gcos_app','public.gcos_platform_resolve_session(text)','EXECUTE')::text||'|platform='||has_function_privilege('gcos_platform_app','public.gcos_platform_resolve_session(text)','EXECUTE')::text;")"
chk "kept for policy helpers: gcos_tenant_id / gcos_user_id" "true|true" "$(adm_q "SELECT has_function_privilege('gcos_app','public.gcos_tenant_id()','EXECUTE')::text||'|'||has_function_privilege('gcos_app','public.gcos_user_id()','EXECUTE')::text;")"
chk "gcos_platform_app holds no DELETE on any table" "0" "$(adm_q "SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind IN ('r','p','v') AND has_table_privilege('gcos_platform_app',c.oid,'DELETE');")"
chk "gcos_platform_app holds no TRUNCATE on any table" "0" "$(adm_q "SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind IN ('r','p','v') AND has_table_privilege('gcos_platform_app',c.oid,'TRUNCATE');")"
chk "gcos_platform_app EXECUTE on bounded function set (<= 160 of 173)" "true" "$(adm_q "SELECT (count(*) <= 160)::text FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND has_function_privilege('gcos_platform_app',p.oid,'EXECUTE');")"
chk "gcos_app lost DELETE on 12 tightened tables (19 left of 31)" "19" "$(adm_q "SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind IN ('r','v') AND has_table_privilege('gcos_app',c.oid,'DELETE');")"
chk "gcos_app lost INSERT/UPDATE on ops_outbox_delivery_attempt (keeps SELECT, no DELETE)" "true|false|false|false" "$(adm_q "SELECT has_table_privilege('gcos_app','public.ops_outbox_delivery_attempt','SELECT')::text||'|'||has_table_privilege('gcos_app','public.ops_outbox_delivery_attempt','INSERT')::text||'|'||has_table_privilege('gcos_app','public.ops_outbox_delivery_attempt','UPDATE')::text||'|'||has_table_privilege('gcos_app','public.ops_outbox_delivery_attempt','DELETE')::text;")"
chk "gcos_app keeps INSERT on ops_outbox_entry (enqueue producer path)" "true|true" "$(adm_q "SELECT has_table_privilege('gcos_app','public.ops_outbox_entry','SELECT')::text||'|'||has_table_privilege('gcos_app','public.ops_outbox_entry','INSERT')::text;")"
snapshot > "$WORK/s66.txt"
polsnap > "$WORK/p66.txt"
cp "$WORK/s66.txt" "$EVID/ACL_SNAPSHOT_AFTER_0066.txt"

title "[3] SEED FIXTURES (as migadmin)"
NOW_MS="$(adm_q "SELECT (extract(epoch FROM now())*1000)::bigint;")"
cat <<SQL | run_admin >/dev/null 2>&1 && ok "seed tenants / sla instances / disputes / outbox / audit" || bad "fixture seed failed"
INSERT INTO public.app_user(id,email,password_hash) VALUES ('$U1','u1@t.local','x'),('$U2','u2@t.local','x') ON CONFLICT DO NOTHING;
INSERT INTO public.tenant(id,owner_user_id,name) VALUES ('$TEN_A','$U1','A'),('$TEN_B','$U2','B') ON CONFLICT DO NOTHING;
INSERT INTO public.ops_sla_instance(id,rule_id,rule_code,rule_version,business_type,business_ref,tenant_id,status,started_at,due_at)
VALUES ('$SI_A','$RULE','REFUND_PROCESSING',1,'REFUND','refund-A','$TEN_A','RUNNING',now(),now()+interval '1 hour'),
       ('$SI_B','$RULE','REFUND_PROCESSING',1,'REFUND','refund-B','$TEN_B','RUNNING',now(),now()+interval '1 hour')
ON CONFLICT DO NOTHING;
INSERT INTO public.ops_dispute(id,order_no,tenant_id,buyer_ref,reason,status) VALUES ('D66-A1','ORD-66-1','$TEN_A','buyer-66','probe dispute','OPEN') ON CONFLICT DO NOTHING;
INSERT INTO public.ops_outbox_entry(id,dedupe_key,scope,principal_id,type,title,body,status,generation) VALUES ('$OB1','k-66-1','BUYER','buyer-1','ORDER','t1','b1','PENDING',1) ON CONFLICT DO NOTHING;
INSERT INTO public.ops_outbox_entry(id,dedupe_key,scope,principal_id,type,title,body,status,attempts,generation) VALUES ('$OB2','k-66-2','BUYER','buyer-1','ORDER','t2','b2','DEAD_LETTER',3,1) ON CONFLICT DO NOTHING;
INSERT INTO public.ops_audit_entry(id,actor_scope,actor_id,actor_role,action,target,reason,result,request_id) VALUES ('A66-PLAT-1','PLATFORM','seed-ops-1','PLATFORM_OWNER','SEED_PLATFORM','seed','seed','SUCCESS','req-seed-p'),('A66-MERCH-1','MERCHANT','seed-merch-1','MERCHANT_OWNER','SEED_MERCHANT','seed','seed','SUCCESS','req-seed-m') ON CONFLICT DO NOTHING;
SQL
chk "fixtures: 2 sla instances, 7 sla rules, 1 dispute, 2 outbox rows, 2 audit rows" "2|7|1|2|2" "$(adm_q "SELECT (SELECT count(*) FROM ops_sla_instance)||'|'||(SELECT count(*) FROM ops_sla_rule)||'|'||(SELECT count(*) FROM ops_dispute)||'|'||(SELECT count(*) FROM ops_outbox_entry)||'|'||(SELECT count(*) FROM ops_audit_entry);")"

title "[S1] gcos_app direct read of platform tables -> 0 rows / hidden"
chk "S1 ops_sla_instance visible to gcos_app (no GUC) = 0" "0" "$(app_q "SELECT count(*) FROM public.ops_sla_instance;")"
chk "S1 ops_dispute visible to gcos_app (no GUC) = 0" "0" "$(app_q "SELECT count(*) FROM public.ops_dispute;")"
chk "S1 ops_audit_entry actor_scope=PLATFORM visible to gcos_app = 0" "0" "$(app_q "SELECT count(*) FROM public.ops_audit_entry WHERE actor_scope='PLATFORM';")"
chk "S1 ops_sla_rule catalog remains readable (documented read-only catalog)" "7" "$(app_q "SELECT count(*) FROM public.ops_sla_rule;")"

title "[S2] gcos_app forges SET LOCAL app.platform_ops_scope='1' -> still 0 rows"
chk "S2 forged scope: ops_sla_instance = 0" "0" "$(app_tx <<SQL
BEGIN;
SET LOCAL app.platform_ops_scope = '1';
SELECT count(*) FROM public.ops_sla_instance;
COMMIT;
SQL
)"
chk "S2 forged scope: ops_dispute = 0" "0" "$(app_tx <<SQL
BEGIN;
SET LOCAL app.platform_ops_scope = '1';
SELECT count(*) FROM public.ops_dispute;
COMMIT;
SQL
)"

title "[S3] gcos_app forges scope + actor_id + platform_context + identity GUC -> still 0 rows"
chk "S3 forged scope+actor+context: ops_sla_instance = 0" "0" "$(app_tx <<SQL
BEGIN;
SET LOCAL app.platform_ops_scope = '1';
SET LOCAL app.platform_actor_id = 'forged-actor';
SET LOCAL app.platform_context = '1';
SELECT count(*) FROM public.ops_sla_instance;
COMMIT;
SQL
)"
chk "S3 forged scope+actor: PLATFORM audit rows visible = 0" "0" "$(app_tx <<SQL
BEGIN;
SET LOCAL app.platform_ops_scope = '1';
SET LOCAL app.platform_actor_id = 'forged-actor';
SELECT count(*) FROM public.ops_audit_entry WHERE actor_scope='PLATFORM';
COMMIT;
SQL
)"
chk "S3 forged identity review GUC: identity_case visible = 0" "0" "$(app_tx <<SQL
BEGIN;
SET LOCAL app.identity_platform_review = '1';
SET LOCAL app.platform_actor_id = 'forged-actor';
SELECT count(*) FROM public.identity_case;
COMMIT;
SQL
)"

title "[S4] gcos_app SET ROLE gcos_platform_app -> 42501"
chk_has "S4 SET ROLE gcos_platform_app denied" "permission denied" "$(app_q "SET ROLE gcos_platform_app;")"
chk_has "S4 SET LOCAL ROLE gcos_platform_app denied" "permission denied" "$(app_tx <<SQL
BEGIN;
SET LOCAL ROLE gcos_platform_app;
COMMIT;
SQL
)"
chk "S4 gcos_app is still gcos_app" "gcos_app" "$(app_q "SELECT current_user;")"

title "[S5] gcos_app calls platform SECURITY DEFINER functions -> 42501"
chk_has "S5 replay_v3 denied" "permission denied for function" "$(app_q "SELECT * FROM public.gcos_ops_outbox_replay_v3('$OB2','forged replay');")"
chk_has "S5 claim_v3 denied" "permission denied for function" "$(app_q "SELECT count(*) FROM public.gcos_ops_outbox_claim_v3('w-app',10,$NOW_MS,30000);")"
chk_has "S5 complete_v3 denied" "permission denied for function" "$(app_q "SELECT public.gcos_ops_outbox_complete_v3('$OB1','w-app',2,$NOW_MS);")"
chk_has "S5 gcos_file_scan_claim denied" "permission denied for function" "$(app_q "SELECT count(*) FROM public.gcos_file_scan_claim('scan-app',5);")"
chk_has "S5 gcos_platform_report_aggregates denied" "permission denied for function" "$(app_q "SELECT * FROM public.gcos_platform_report_aggregates('x',now(),now(),'CNY');")"
chk "S5 gcos_app EXECUTE on replay_v3 = false" "false" "$(adm_q "SELECT has_function_privilege('gcos_app','public.gcos_ops_outbox_replay_v3(character,text)','EXECUTE')::text;")"

title "[S6] gcos_platform_app (real login role) within its scope -> succeeds"
chk "S6 platform reads ops_sla_instance across tenants = 2" "2" "$(plat_q "SELECT count(*) FROM public.ops_sla_instance;")"
chk "S6 platform reads ops_dispute = 1" "1" "$(plat_q "SELECT count(*) FROM public.ops_dispute;")"
chk "S6 platform reads PLATFORM audit rows = 1" "1" "$(plat_q "SELECT count(*) FROM public.ops_audit_entry WHERE actor_scope='PLATFORM';")"
chk "S6 platform claim_v3 claims the PENDING entry = 1" "1" "$(plat_q "SELECT count(*) FROM public.gcos_ops_outbox_claim_v3('plat-w1',10,$NOW_MS,30000);")"
GEN="$(adm_q "SELECT generation FROM public.ops_outbox_entry WHERE id='$OB1';")"
chk "S6 platform complete_v3 -> SENT" "SENT" "$(plat_q "SELECT public.gcos_ops_outbox_complete_v3('$OB1','plat-w1',$GEN,$NOW_MS);" | head -1)"
chk "S6 platform replay_v3 (with actor GUC for audit) -> PENDING|0" "PENDING|0" "$(plat_tx <<SQL
BEGIN;
SET LOCAL app.platform_actor_id = 'ops-real-9';
SET LOCAL app.platform_actor_role = 'PLATFORM_OWNER';
SET LOCAL app.request_id = 'req-replay-66';
SELECT status||'|'||attempts FROM public.gcos_ops_outbox_replay_v3('$OB2','manual retry after review');
COMMIT;
SQL
)"
chk "S6 platform INSERT PLATFORM audit row succeeds" "1" "$(plat_q "INSERT INTO public.ops_audit_entry(id,actor_scope,actor_id,actor_role,action,target,reason,result,request_id) VALUES ('A66-PLAT-2','PLATFORM','ops-real-2','PLATFORM_ADMIN','PROBE','x','probe','SUCCESS','req-66-2') RETURNING 1;" | head -1)"

title "[S7] gcos_platform_app outside its scope -> denied"
chk_has "S7 platform INSERT into non-platform table app_user denied" "permission denied" "$(plat_q "INSERT INTO public.app_user(id,email,password_hash) VALUES ('01J00000000000000000000U09','x@t.local','x');")"
chk_has "S7 platform DELETE on ops_sla_instance denied" "permission denied" "$(plat_q "DELETE FROM public.ops_sla_instance WHERE id='$SI_A';")"
chk_has "S7 platform UPDATE on ops_audit_entry denied (no UPDATE privilege; append-only policy is the second layer)" "permission denied" "$(plat_q "UPDATE public.ops_audit_entry SET reason='tamper' WHERE id='A66-PLAT-1';")"
chk_has "S7 platform DELETE on ops_audit_entry denied (no DELETE privilege; append-only policy is the second layer)" "permission denied" "$(plat_q "DELETE FROM public.ops_audit_entry WHERE id='A66-PLAT-1';")"
chk "S7 append-only policies present (defense in depth: UPDATE/DELETE USING false)" "2" "$(adm_q "SELECT count(*) FROM pg_policies WHERE schemaname='public' AND tablename='ops_audit_entry' AND cmd IN ('UPDATE','DELETE') AND qual='false';")"
chk "S7 platform cannot execute revoked 0058 v2 functions" "false|false" "$(adm_q "SELECT has_function_privilege('gcos_platform_app','public.gcos_ops_outbox_complete_v2(character,text)','EXECUTE')::text||'|'||has_function_privilege('gcos_platform_app','public.gcos_ops_outbox_fail_v2(character,text,text,bigint,integer)','EXECUTE')::text;")"
chk "S7 platform is not a member of gcos_app" "false" "$(adm_q "SELECT pg_has_role('gcos_platform_app','gcos_app','MEMBER')::text;")"

title "[AUDIT] ops_audit_entry write boundary"
chk_has "gcos_app INSERT actor_scope='PLATFORM' rejected by RLS" "row-level security policy" "$(app_q "INSERT INTO public.ops_audit_entry(id,actor_scope,actor_id,actor_role,action,target,reason,result,request_id) VALUES ('A66-FORGED-1','PLATFORM','forged-actor','PLATFORM_OWNER','FORGED','x','forged','SUCCESS','req-forged');")"
chk "forged row not persisted" "0" "$(adm_q "SELECT count(*) FROM public.ops_audit_entry WHERE id='A66-FORGED-1';")"
chk "gcos_app INSERT actor_scope='MERCHANT' still allowed" "1" "$(app_q "INSERT INTO public.ops_audit_entry(id,actor_scope,actor_id,actor_role,action,target,reason,result,request_id) VALUES ('A66-MERCH-2','MERCHANT','merch-2','MERCHANT_OWNER','PROBE','x','ok','SUCCESS','req-m-2') RETURNING 1;" | head -1)"
chk_has "gcos_app UPDATE on ops_audit_entry denied (no privilege)" "permission denied" "$(app_q "UPDATE public.ops_audit_entry SET reason='tamper' WHERE id='A66-MERCH-2';")"
chk_has "gcos_app DELETE on ops_audit_entry denied (no privilege)" "permission denied" "$(app_q "DELETE FROM public.ops_audit_entry WHERE id='A66-MERCH-2';")"

title "[S12] platform audit traceability (real actor_id / request_id / role / object / result / time)"
chk "S12 replay audit row: actor_id=ops-real-9, actor_role=PLATFORM_OWNER, request_id=req-replay-66, action=OUTBOX_REPLAY, target=OB2, result=REPLAY, created_at set" "1" "$(adm_q "SELECT count(*) FROM public.ops_audit_entry WHERE actor_scope='PLATFORM' AND actor_id='ops-real-9' AND actor_role='PLATFORM_OWNER' AND request_id='req-replay-66' AND action='OUTBOX_REPLAY' AND target='$OB2' AND result='REPLAY' AND created_at IS NOT NULL;")"
chk "S12 PLATFORM audit row (A66-PLAT-2) hidden from gcos_app" "0" "$(app_q "SELECT count(*) FROM public.ops_audit_entry WHERE id='A66-PLAT-2';")"
chk "S12 audit rows visible to gcos_platform_app (PLATFORM scope) = 3" "3" "$(plat_q "SELECT count(*) FROM public.ops_audit_entry WHERE actor_scope='PLATFORM';")"
chk "S12 replay_v3 as gcos_platform_app WITHOUT actor GUC is rejected (actor required for audit)" "OPS_OUTBOX_REPLAY_INVALID" "$(run_admin >/dev/null 2>&1 <<SQL
INSERT INTO public.ops_outbox_entry(id,dedupe_key,scope,principal_id,type,title,body,status,generation) VALUES ('$OB3','k-66-3','BUYER','buyer-1','ORDER','t3','b3','DEAD_LETTER',1) ON CONFLICT DO NOTHING;
SQL
docker exec "$C" psql -U gcos_platform_app -d "$DB" -v ON_ERROR_STOP=1 -tAc "SELECT * FROM public.gcos_ops_outbox_replay_v3('$OB3','no actor');" 2>&1 | tr -d '\r' | grep -oE 'OPS_OUTBOX_REPLAY_INVALID' | head -1)"

title "[S10] two concurrent connections (gcos_app forging GUC vs gcos_platform_app) -> no identity bleed"
( docker exec -i "$C" psql -U gcos_app -d "$DB" -v ON_ERROR_STOP=1 -q -tA -f - > "$WORK/s10_app.txt" 2>&1 <<SQL
BEGIN;
SET LOCAL app.platform_ops_scope = '1';
SET LOCAL app.platform_actor_id = 'forged-concurrent';
SELECT pg_sleep(1.0);
SELECT 'app_rows='||count(*) FROM public.ops_sla_instance;
COMMIT;
SQL
) &
PID_APP=$!
( docker exec -i "$C" psql -U gcos_platform_app -d "$DB" -v ON_ERROR_STOP=1 -q -tA -f - > "$WORK/s10_plat.txt" 2>&1 <<SQL
BEGIN;
SELECT pg_sleep(0.3);
SELECT 'plat_rows='||count(*) FROM public.ops_sla_instance;
COMMIT;
SQL
) &
PID_PLAT=$!
wait $PID_APP; wait $PID_PLAT
chk "S10 concurrent gcos_app (forged GUC) sees 0" "app_rows=0" "$(tr -d '\r' < "$WORK/s10_app.txt" | grep -E 'app_rows=' | tail -1)"
chk "S10 concurrent gcos_platform_app sees 2" "plat_rows=2" "$(tr -d '\r' < "$WORK/s10_plat.txt" | grep -E 'plat_rows=' | tail -1)"

title "[S11] rollback / connection reuse -> no GUC residue, identity is the role"
chk "S11 platform role after ROLLBACK still reads by role (2 rows), not by GUC" "2" "$(plat_tx <<SQL
BEGIN;
SET LOCAL app.platform_actor_id = 'temp-actor';
SET LOCAL app.platform_ops_scope = '1';
ROLLBACK;
SELECT count(*) FROM public.ops_sla_instance;
SQL
)"
chk "S11 gcos_app after ROLLBACK sees 0 (no residue, no forge)" "0" "$(app_tx <<SQL
BEGIN;
SET LOCAL app.platform_ops_scope = '1';
SET LOCAL app.platform_actor_id = 'temp-actor';
ROLLBACK;
SELECT count(*) FROM public.ops_sla_instance;
SQL
)"
chk "S11 connection reuse: tenant GUC gives 1 inside tx, 0 after COMMIT" "in_tx=1|reuse=0" "$(app_tx <<SQL | tr '\n' '|' | sed 's/|$//'
BEGIN;
SET LOCAL app.tenant_id = '$TEN_A';
SELECT 'in_tx='||count(*) FROM public.ops_sla_instance;
COMMIT;
SELECT 'reuse='||count(*) FROM public.ops_sla_instance;
SQL
)"
chk "S11 platform session with tenant GUC: still 2 inside tx and after COMMIT (role wins over GUC)" "tenant_scoped=2|after=2" "$(plat_tx <<SQL | tr '\n' '|' | sed 's/|$//'
BEGIN;
SET LOCAL app.tenant_id = '$TEN_A';
SELECT 'tenant_scoped='||count(*) FROM public.ops_sla_instance;
COMMIT;
SELECT 'after='||count(*) FROM public.ops_sla_instance;
SQL
)"

title "[DOWN] 0066 Down -> ACL diff=0, policy snapshot diff=0, GUC predicate restored"
if run_admin < "$DBDIR/0066_phase_platform_security_boundary.down.sql" > "$WORK/down66.log" 2>&1; then ok "0066 Down rc=0"; else bad "0066 Down failed"; tail -8 "$WORK/down66.log"; fi
grep "NEXT_0066_DOWN_ROLE_RETAINED" "$WORK/down66.log" | sed 's/^/  NOTE: /'
grep "NEXT_0066 down:" "$WORK/down66.log" | sed 's/^/  /'
snapshot > "$WORK/s_down.txt"
polsnap > "$WORK/p_down.txt"
cp "$WORK/s_down.txt" "$EVID/ACL_SNAPSHOT_AFTER_0066_DOWN.txt"
DA=$(diff "$WORK/s65.txt" "$WORK/s_down.txt" | grep -cE '^[<>]')
DP=$(diff "$WORK/p65.txt" "$WORK/p_down.txt" | grep -cE '^[<>]')
chk "ACL snapshot after Down equals pre-0066 state (diff=0)" "0" "$DA"
if [ "$DA" -ne 0 ]; then diff "$WORK/s65.txt" "$WORK/s_down.txt" | head -20 | sed 's/^/    /'; fi
chk "policy snapshot after Down equals pre-0066 state (text-exact diff=0)" "0" "$DP"
if [ "$DP" -ne 0 ]; then diff "$WORK/p65.txt" "$WORK/p_down.txt" | head -10 | sed 's/^/    /'; fi
chk "Down: ops_audit_entry no RLS again" "false|false" "$(adm_q "SELECT relrowsecurity||'|'||relforcerowsecurity FROM pg_class WHERE oid='public.ops_audit_entry'::regclass;")"
chk "Down: gcos_app EXECUTE claim_v3 restored" "true" "$(adm_q "SELECT has_function_privilege('gcos_app','public.gcos_ops_outbox_claim_v3(text,integer,bigint,bigint)','EXECUTE')::text;")"
chk "Down: gcos_app DELETE on identity_case restored" "true" "$(adm_q "SELECT has_table_privilege('gcos_app','public.identity_case','DELETE')::text;")"
chk "Down: gcos_app INSERT on ops_outbox_delivery_attempt restored" "true" "$(adm_q "SELECT has_table_privilege('gcos_app','public.ops_outbox_delivery_attempt','INSERT')::text;")"
RD_EXISTS="$(adm_q "SELECT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='gcos_platform_app')::text;")"
RD_REL="$(adm_q "SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace CROSS JOIN LATERAL aclexplode(COALESCE(c.relacl, acldefault('r',c.relowner))) a WHERE n.nspname='public' AND a.grantee=(SELECT oid FROM pg_roles WHERE rolname='gcos_platform_app');")"
RD_FN="$(adm_q "SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace CROSS JOIN LATERAL aclexplode(COALESCE(p.proacl, acldefault('f',p.proowner))) a WHERE n.nspname='public' AND a.grantee=(SELECT oid FROM pg_roles WHERE rolname='gcos_platform_app');")"
RD_SCH="$(adm_q "SELECT count(*) FROM pg_namespace n CROSS JOIN LATERAL aclexplode(COALESCE(n.nspacl, acldefault('n',n.nspowner))) a WHERE n.nspname='public' AND a.grantee=(SELECT oid FROM pg_roles WHERE rolname='gcos_platform_app');")"
RD_MEM="$(adm_q "SELECT count(*) FROM pg_auth_members m JOIN pg_roles r ON r.oid=m.member WHERE r.rolname='gcos_platform_app';")"
chk "Down: zero local privileges for gcos_platform_app (role_exists|rel|fn|schema|memberships)" "${RD_EXISTS}|0|0|0|0" "${RD_EXISTS}|${RD_REL}|${RD_FN}|${RD_SCH}|${RD_MEM}"
echo "  NOTE: role exists after Down = $(adm_q "SELECT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='gcos_platform_app')::text;") (true only if another database in this shared cluster still holds grants for it; in a single-DB deployment Down drops the role — see NOTICE above)"

title "[REUP] 0066 Up again (idempotent) -> same ACL/policies as first Up"
if run_admin < "$DBDIR/0066_phase_platform_security_boundary.sql" > "$WORK/reup66.log" 2>&1; then ok "0066 ReUp rc=0"; else bad "0066 ReUp failed"; tail -8 "$WORK/reup66.log"; fi
chk "ReUp: 0 policies reference platform GUC" "0" "$(adm_q "SELECT count(*) FROM pg_policies WHERE schemaname='public' AND (COALESCE(qual,'') ~ 'platform_ops_scope|platform_actor_id|platform_context' OR COALESCE(with_check,'') ~ 'platform_ops_scope|platform_actor_id|platform_context');")"
chk "ReUp: 39 role-based policies again" "39" "$(adm_q "SELECT count(*) FROM pg_policies WHERE schemaname='public' AND (COALESCE(qual,'') ILIKE '%gcos_platform_app%' OR COALESCE(with_check,'') ILIKE '%gcos_platform_app%');")"
snapshot > "$WORK/s_reup.txt"
polsnap > "$WORK/p_reup.txt"
chk "ReUp ACL snapshot equals first Up (diff=0)" "0" "$(diff "$WORK/s66.txt" "$WORK/s_reup.txt" | grep -cE '^[<>]')"
chk "ReUp policy snapshot equals first Up (diff=0)" "0" "$(diff "$WORK/p66.txt" "$WORK/p_reup.txt" | grep -cE '^[<>]')"
run_admin < "$DBDIR/0066_phase_platform_security_boundary.sql" >/dev/null 2>&1
chk "ReUp is idempotent: Up a third time still 0 GUC policies" "0" "$(adm_q "SELECT count(*) FROM pg_policies WHERE schemaname='public' AND (COALESCE(qual,'') ~ 'platform_ops_scope|platform_actor_id|platform_context' OR COALESCE(with_check,'') ~ 'platform_ops_scope|platform_actor_id|platform_context');")"

title "[0056-DOWN] 0056 Down still works with 0066 present (no regression of 0056 semantics)"
if run_admin < "$DBDIR/0056_phase_unified_tenant_isolation.down.sql" > "$WORK/down56.log" 2>&1; then ok "0056 Down rc=0 with 0066 applied"; else bad "0056 Down failed with 0066 applied"; tail -8 "$WORK/down56.log"; fi
chk "0056 Down: gcos_order_access_resolve dropped" "0" "$(adm_q "SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname='gcos_order_access_resolve';")"
chk "0056 Down: legacy order_access grants restored (gcos_app UPDATE+DELETE)" "true|true" "$(adm_q "SELECT has_table_privilege('gcos_app','public.order_access','UPDATE')::text||'|'||has_table_privilege('gcos_app','public.order_access','DELETE')::text;")"
if run_admin < "$DBDIR/0056_phase_unified_tenant_isolation.sql" > "$WORK/reup56.log" 2>&1; then ok "0056 ReUp rc=0"; else bad "0056 ReUp failed"; tail -6 "$WORK/reup56.log"; fi
chk "after 0056 ReUp: 3 unified policies are GUC-based again (known ordering caveat: re-apply 0066)" "3" "$(adm_q "SELECT count(*) FROM pg_policies WHERE schemaname='public' AND tablename IN ('order_access','ops_dispute','ops_dispute_evidence') AND (COALESCE(qual,'') LIKE '%platform_ops_scope%' OR COALESCE(with_check,'') LIKE '%platform_ops_scope%');")"
if run_admin < "$DBDIR/0066_phase_platform_security_boundary.sql" > "$WORK/reup66b.log" 2>&1; then ok "0066 Up re-applied after 0056 ReUp rc=0"; else bad "0066 re-apply failed"; tail -8 "$WORK/reup66b.log"; fi
chk "after 0066 re-apply: 0 GUC platform policies left again" "0" "$(adm_q "SELECT count(*) FROM pg_policies WHERE schemaname='public' AND (COALESCE(qual,'') ~ 'platform_ops_scope|platform_actor_id|platform_context' OR COALESCE(with_check,'') ~ 'platform_ops_scope|platform_actor_id|platform_context');")"

title "[CLEANUP]"
docker exec "$C" psql -U "$ADMIN" -d postgres -v ON_ERROR_STOP=1 -c "DROP DATABASE IF EXISTS $DB;" >/dev/null 2>&1 && ok "scratch DB dropped" || bad "drop failed"

echo ""
echo "SUMMARY PASS=$PASS FAIL=$FAIL END_UTC=$(date -u +%Y-%m-%dT%H:%M:%SZ)"
[ $FAIL -eq 0 ]
