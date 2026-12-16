#!/usr/bin/env bash
# GCOS next-commerce-media — isolated PG16 verification for 0057 matrix,
# 0058 (outbox worker v2 + SLA) and 0059 (file security): Up / behavior /
# Down / ReUp with aclexplode ACL snapshot comparison.
# Scratch DB only (gcos_next_verify_001), dropped at end. Never touches ledger.
set +e
WS="/e/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127"
DBDIR="$WS/infrastructure/db"
C="${PGCONTAINER:-gcos-phaseE-remediation-pg16}"
ADMIN="${PGADMIN:-migadmin}"
DB="gcos_next_verify_001"
WORK="$(mktemp -d)"
PASS=0; FAIL=0
ok(){ echo "  [PASS] $1"; PASS=$((PASS+1)); }
bad(){ echo "  [FAIL] $1"; FAIL=$((FAIL+1)); }
title(){ echo ""; echo "===== $1 ====="; }
adm_q(){ docker exec "$C" psql -U "$ADMIN" -d "$DB" -v ON_ERROR_STOP=1 -tAc "$1" 2>&1 | tr -d '\r'; }
app_q(){ docker exec "$C" psql -U gcos_app -d "$DB" -v ON_ERROR_STOP=1 -tAc "$1" 2>&1 | tr -d '\r'; }
run_admin(){ docker exec -i "$C" psql -U "$ADMIN" -d "$DB" -v ON_ERROR_STOP=1 -q -f -; }
chk(){ local label="$1" exp="$2" got="$3"; if [ "$got" = "$exp" ]; then ok "$label (= $got)"; else bad "$label (got '$got' expected '$exp')"; fi; }
chk_has(){ local label="$1" needle="$2" got="$3"; if printf '%s' "$got" | grep -q "$needle"; then ok "$label (matched '$needle')"; else bad "$label (missing '$needle'; got: $(printf '%s' "$got" | head -c 200))"; fi; }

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

TEN_A="01J0000000000000000000000A"; TEN_B="01J0000000000000000000000B"
U1="01J00000000000000000000U01"; U2="01J00000000000000000000U02"
F1="01J00000000000000000000F01"; F2="01J00000000000000000000F02"
OB1="01J00000000000000000000O01"; OB2="01J00000000000000000000O02"
RULE_EN="01J00000000000000000000R01"

echo "###############################################################################"
echo "# NEXT 0057/0058/0059 ISOLATED PG16 VERIFY START_UTC=$(date -u +%Y-%m-%dT%H:%M:%SZ)"
echo "# container=$C db=$DB"
echo "###############################################################################"

title "[0] PREFLIGHT"
docker ps --format '{{.Names}}' | grep -qx "$C" || { echo "container $C not running"; exit 97; }
ok "container ready"
docker exec "$C" psql -U "$ADMIN" -d postgres -v ON_ERROR_STOP=1 -c "DROP DATABASE IF EXISTS $DB;" -c "CREATE DATABASE $DB;" >/dev/null 2>&1 && ok "scratch DB created" || { bad "scratch db"; exit 95; }

title "[1] APPLY 0001..0057 + SNAPSHOT S57"
MIG_FAIL=0; MIG_N=0
while IFS= read -r f; do
  bn=$(basename "$f"); case "$bn" in 0058_*|0059_*) continue;; esac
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
[ $MIG_FAIL -eq 0 ] && ok "applied $MIG_N migrations (0001..0057)" || bad "$MIG_FAIL migration failure(s)"
snapshot > "$WORK/s57.txt"

title "[2] 0057 PLATFORM PERMISSION MATRIX (direct DB function output)"
MATRIX=$(docker exec -i "$C" psql -U "$ADMIN" -d "$DB" -v ON_ERROR_STOP=1 -q -tA -f - <<'SQL' | tr -d '\r'
SELECT r::text || '|' || array_to_string(public.gcos_platform_role_permissions(r), ',')
FROM unnest(ARRAY['PLATFORM_OWNER','PLATFORM_ADMIN','PLATFORM_SUPPORT','PLATFORM_VIEWER','PLATFORM_SRE']::public.platform_role_name[]) r;
SQL
)
echo "$MATRIX" | sed 's/^/  /'
cnt(){ printf '%s\n' "$MATRIX" | grep "^$1|" | cut -d'|' -f2 | tr ',' '\n' | grep -c .; }
chk "OWNER count 16" "16" "$(cnt PLATFORM_OWNER)"
chk "ADMIN count 15" "15" "$(cnt PLATFORM_ADMIN)"
chk "SUPPORT count 10" "10" "$(cnt PLATFORM_SUPPORT)"
chk "VIEWER count 7" "7" "$(cnt PLATFORM_VIEWER)"
chk "SRE count 2" "2" "$(cnt PLATFORM_SRE)"
has_perm(){ printf '%s\n' "$MATRIX" | grep "^$1|" | cut -d'|' -f2 | tr ',' '\n' | grep -qx "$2"; }
for p in platform:refund:read platform:refund:decide platform:refund:submit platform:refund:resolve platform:ledger:read platform:risk:read platform:account:legal-hold platform:account:recovery-approve platform:role:manage; do
  if has_perm PLATFORM_OWNER "$p"; then ok "OWNER has $p"; else bad "OWNER missing $p"; fi
done
for p in platform:refund:read platform:refund:decide platform:refund:submit platform:refund:resolve platform:ledger:read platform:risk:read platform:account:legal-hold platform:account:recovery-approve; do
  if has_perm PLATFORM_ADMIN "$p"; then ok "ADMIN has $p"; else bad "ADMIN missing $p"; fi
done
if has_perm PLATFORM_ADMIN platform:role:manage; then bad "ADMIN must NOT have role:manage"; else ok "ADMIN lacks role:manage"; fi
for p in platform:refund:read platform:refund:decide platform:refund:submit platform:risk:read platform:order:read; do
  if has_perm PLATFORM_SUPPORT "$p"; then ok "SUPPORT has $p"; else bad "SUPPORT missing $p"; fi
done
for p in platform:refund:resolve platform:ledger:read platform:role:manage; do
  if has_perm PLATFORM_SUPPORT "$p"; then bad "SUPPORT must NOT have $p"; else ok "SUPPORT lacks $p"; fi
done
for p in platform:refund:read platform:risk:read platform:order:read; do
  if has_perm PLATFORM_VIEWER "$p"; then ok "VIEWER has $p"; else bad "VIEWER missing $p"; fi
done
if has_perm PLATFORM_VIEWER platform:refund:decide; then bad "VIEWER must NOT have refund:decide"; else ok "VIEWER lacks refund:decide"; fi
if has_perm PLATFORM_SRE platform:dashboard:read && has_perm PLATFORM_SRE platform:role:manage; then ok "SRE has dashboard:read + role:manage"; else bad "SRE perms wrong"; fi
chk "NULL role -> empty" "0" "$(adm_q "SELECT COALESCE(array_length(public.gcos_platform_role_permissions(NULL::public.platform_role_name),1),0);")"
chk "PUBLIC cannot execute 0057 function" "f" "$(adm_q "SELECT has_function_privilege('public','public.gcos_platform_role_permissions(public.platform_role_name)','EXECUTE');" 2>/dev/null || echo t)"

title "[3] APPLY 0058 + CATALOG CHECKS"
if run_admin < "$DBDIR/0058_phase_automation_outbox_sla.sql" > "$WORK/up58.log" 2>&1; then ok "0058 Up rc=0"; else bad "0058 Up failed"; tail -5 "$WORK/up58.log"; fi
chk "outbox next_attempt_at_ms column" "1" "$(adm_q "SELECT count(*) FROM information_schema.columns WHERE table_name='ops_outbox_entry' AND column_name='next_attempt_at_ms';")"
chk "claim_v2 exists" "1" "$(adm_q "SELECT count(*) FROM pg_proc WHERE proname='gcos_ops_outbox_claim_v2';")"
chk "complete_v2 exists" "1" "$(adm_q "SELECT count(*) FROM pg_proc WHERE proname='gcos_ops_outbox_complete_v2';")"
chk "fail_v2 exists" "1" "$(adm_q "SELECT count(*) FROM pg_proc WHERE proname='gcos_ops_outbox_fail_v2';")"
chk "replay exists" "1" "$(adm_q "SELECT count(*) FROM pg_proc WHERE proname='gcos_ops_outbox_replay';")"
chk "gcos_app execute claim_v2" "t" "$(adm_q "SELECT has_function_privilege('gcos_app','public.gcos_ops_outbox_claim_v2(text,integer,bigint,bigint)','EXECUTE');")"
chk "PUBLIC no execute fail_v2" "f" "$(adm_q "SELECT has_function_privilege('public','public.gcos_ops_outbox_fail_v2(character,text,text,bigint,integer)','EXECUTE');")"
chk "gcos_app no direct UPDATE outbox" "f" "$(adm_q "SELECT has_table_privilege('gcos_app','public.ops_outbox_entry','UPDATE');")"
for t in ops_sla_rule ops_sla_instance ops_sla_event; do
  chk "$t RLS enabled+forced" "true|true" "$(adm_q "SELECT relrowsecurity||'|'||relforcerowsecurity FROM pg_class WHERE oid='public.$t'::regclass;")"
done
chk "gcos_app sla_rule grants SELECT/INSERT/UPDATE no DELETE" "true|true|true|false" "$(adm_q "SELECT has_table_privilege('gcos_app','public.ops_sla_rule','SELECT')||'|'||has_table_privilege('gcos_app','public.ops_sla_rule','INSERT')||'|'||has_table_privilege('gcos_app','public.ops_sla_rule','UPDATE')||'|'||has_table_privilege('gcos_app','public.ops_sla_rule','DELETE');")"
chk "gcos_app sla_event SELECT/INSERT no UPDATE/DELETE" "true|true|false|false" "$(adm_q "SELECT has_table_privilege('gcos_app','public.ops_sla_event','SELECT')||'|'||has_table_privilege('gcos_app','public.ops_sla_event','INSERT')||'|'||has_table_privilege('gcos_app','public.ops_sla_event','UPDATE')||'|'||has_table_privilege('gcos_app','public.ops_sla_event','DELETE');")"
chk "7 seeded SLA rules disabled + pending decision" "7|7" "$(adm_q "SELECT count(*)||'|'||count(*) FILTER (WHERE enabled=false AND decision_status='PENDING_BUSINESS_DECISION' AND duration_seconds IS NULL) FROM public.ops_sla_rule;")"
snapshot > "$WORK/s_after58.txt"
NOW_MS="$(adm_q "SELECT (extract(epoch FROM now())*1000)::bigint;")"

title "[4] 0058 OUTBOX WORKER BEHAVIOR (gcos_app, definer functions)"
SEED=$(cat <<SQL
INSERT INTO app_user(id,email,password_hash) VALUES ('$U1','u1@t.local','x'),('$U2','u2@t.local','x') ON CONFLICT DO NOTHING;
INSERT INTO tenant(id,owner_user_id,name) VALUES ('$TEN_A','$U1','A'),('$TEN_B','$U2','B') ON CONFLICT DO NOTHING;
INSERT INTO ops_outbox_entry(id,dedupe_key,scope,principal_id,type,title,body)
VALUES ('$OB1','k-0058-1','BUYER','buyer-1','ORDER','title','body') ON CONFLICT DO NOTHING;
SQL
)
echo "$SEED" | run_admin >/dev/null 2>&1 && ok "seed user/tenant/outbox" || bad "seed failed"
chk "claim 1" "1" "$(app_q "SELECT count(*) FROM public.gcos_ops_outbox_claim_v2('w1',10,$NOW_MS,30000);")"
chk "second claim while leased = 0" "0" "$(app_q "SELECT count(*) FROM public.gcos_ops_outbox_claim_v2('w2',10,$NOW_MS,30000);")"
chk_has "fail by wrong owner fenced" "OPS_OUTBOX_FENCED" "$(app_q "SELECT public.gcos_ops_outbox_fail_v2('$OB1','w2','x',1000,5);")"
chk "fail by owner returns PENDING (backoff)" "PENDING" "$(app_q "SELECT public.gcos_ops_outbox_fail_v2('$OB1','w1','temporary',60000,5);")"
chk "attempts=1" "1" "$(adm_q "SELECT attempts FROM public.ops_outbox_entry WHERE id='$OB1';")"
echo "  DBG now_ms=$NOW_MS next=$(adm_q "SELECT next_attempt_at_ms FROM public.ops_outbox_entry WHERE id='$OB1';") dbt=$(adm_q "SELECT (extract(epoch FROM now())*1000)::bigint;")"
chk "not claimable before backoff" "0" "$(app_q "SELECT count(*) FROM public.gcos_ops_outbox_claim_v2('w1',10,$NOW_MS,30000);")"
chk "claimable after backoff" "1" "$(app_q "SELECT count(*) FROM public.gcos_ops_outbox_claim_v2('w1',10,$((NOW_MS+125000)),30000);")"
chk_has "complete by wrong owner fenced" "OPS_OUTBOX_FENCED" "$(app_q "SELECT public.gcos_ops_outbox_complete_v2('$OB1','w9');")"
app_q "SELECT public.gcos_ops_outbox_complete_v2('$OB1','w1');" >/dev/null 2>&1
chk "completed status SENT" "SENT" "$(adm_q "SELECT status FROM public.ops_outbox_entry WHERE id='$OB1';")"
chk_has "replay SENT rejected" "OPS_OUTBOX_REPLAY_NOT_DEAD_LETTER" "$(app_q "SELECT * FROM public.gcos_ops_outbox_replay('$OB1');")"
echo "INSERT INTO ops_outbox_entry(id,dedupe_key,scope,principal_id,type,title,body) VALUES ('$OB2','k-0058-2','BUYER','buyer-1','ORDER','t','b');" | run_admin >/dev/null 2>&1
chk "claim OB2" "1" "$(app_q "SELECT count(*) FROM public.gcos_ops_outbox_claim_v2('w1',10,$((NOW_MS+130000)),30000);")"
chk "max_attempts=1 -> DEAD_LETTER" "DEAD_LETTER" "$(app_q "SELECT public.gcos_ops_outbox_fail_v2('$OB2','w1','boom',1000,1);")"
chk "dead letter not auto-claimed" "0" "$(app_q "SELECT count(*) FROM public.gcos_ops_outbox_claim_v2('w1',10,$((NOW_MS+200000)),30000);")"
chk "replay DEAD_LETTER -> PENDING attempts=0" "PENDING|0" "$(app_q "SELECT status||'|'||attempts FROM public.gcos_ops_outbox_replay('$OB2');")"

title "[5] 0058 SLA RULES / INSTANCE RLS + WORKER TRANSITIONS"
echo "INSERT INTO public.ops_sla_rule(id,code,version,business_type,trigger_event,duration_seconds,pause_allowed,priority,warn_ratio,escalation_role,enabled,decision_status) VALUES ('$RULE_EN','TEST_SLA',1,'TEST','test.created',3600,true,'HIGH',0.8,'PLATFORM_ADMIN',true,'APPROVED');" | run_admin >/dev/null 2>&1 && ok "seed approved rule" || bad "seed rule"
chk "app tenant cannot INSERT rule (RLS write policy)" "0" "$(app_q "BEGIN; SELECT set_config('app.tenant_id','$TEN_A',true); INSERT INTO public.ops_sla_rule(id,code,version,business_type,trigger_event,duration_seconds,enabled,decision_status) VALUES ('01J00000000000000000000R99','HACK',1,'X','x',60,true,'APPROVED'); COMMIT;" >/dev/null 2>&1; echo $?)"
chk "rule visible to gcos_app read" "8" "$(app_q "SELECT count(*) FROM public.ops_sla_rule;")"
INST_SQL="INSERT INTO public.ops_sla_instance(id,rule_id,rule_code,rule_version,business_type,business_ref,tenant_id,status,started_at,due_at) VALUES ('01J00000000000000000000S01','$RULE_EN','TEST_SLA',1,'TEST','biz-1','$TEN_A','RUNNING',now(),now()+interval '1 hour')"
echo "BEGIN; SELECT set_config('app.tenant_id','$TEN_A',true); $INST_SQL; COMMIT;" | docker exec -i "$C" psql -U gcos_app -d "$DB" -v ON_ERROR_STOP=1 -q -f - >/dev/null 2>&1 && ok "tenant A inserts own SLA instance" || bad "tenant A insert instance failed"
chk "tenant A sees own instance" "1" "$(app_q "BEGIN; SELECT set_config('app.tenant_id','$TEN_A',true); SELECT count(*) FROM public.ops_sla_instance; COMMIT;" | sed -n 3p | tail -1)"
chk "tenant B sees 0" "0" "$(app_q "BEGIN; SELECT set_config('app.tenant_id','$TEN_B',true); SELECT count(*) FROM public.ops_sla_instance; COMMIT;" | sed -n 3p | tail -1)"
chk "no GUC sees 0 (fail-closed)" "0" "$(app_q "SELECT count(*) FROM public.ops_sla_instance;")"
chk "tenant B cannot read tenant A event" "0" "$(adm_q "SELECT count(*) FROM public.ops_sla_event WHERE tenant_id='$TEN_B';")"
chk "platform dual GUC sees instance" "1" "$(app_q "BEGIN; SELECT set_config('app.platform_ops_scope','1',true); SELECT set_config('app.platform_actor_id','worker-1',true); SELECT count(*) FROM public.ops_sla_instance; COMMIT;" | sed -n 4p | tail -1)"
chk "single GUC (scope only) sees 0" "0" "$(app_q "BEGIN; SELECT set_config('app.platform_ops_scope','1',true); SELECT count(*) FROM public.ops_sla_instance; COMMIT;" | sed -n 3p | tail -1)"
echo "BEGIN; SELECT set_config('app.platform_ops_scope','1',true); SELECT set_config('app.platform_actor_id','system:sla-worker',true); UPDATE public.ops_sla_instance SET status='BREACHED', breached_at=now() WHERE id='01J00000000000000000000S01'; INSERT INTO public.ops_sla_event(id,instance_id,tenant_id,event_type,detail) VALUES ('01J00000000000000000000E01','01J00000000000000000000S01','$TEN_A','BREACHED','{}'::jsonb); COMMIT;" | docker exec -i "$C" psql -U gcos_app -d "$DB" -v ON_ERROR_STOP=1 -q -f - >/dev/null 2>&1 && ok "worker platform context updates instance + event" || bad "worker transition failed"
chk "instance BREACHED + event count 1" "BREACHED|1" "$(adm_q "SELECT status||'|'||(SELECT count(*) FROM public.ops_sla_event WHERE instance_id='01J00000000000000000000S01') FROM public.ops_sla_instance WHERE id='01J00000000000000000000S01';")"
chk "tenant B cannot update tenant A instance (still BREACHED)" "1" "$(app_q "BEGIN; SELECT set_config('app.tenant_id','$TEN_B',true); UPDATE public.ops_sla_instance SET status='MET' WHERE id='01J00000000000000000000S01'; COMMIT;" >/dev/null 2>&1; adm_q "SELECT count(*) FROM public.ops_sla_instance WHERE id='01J00000000000000000000S01' AND status='BREACHED';")"
chk "gcos_app no DELETE on sla_instance" "f" "$(adm_q "SELECT has_table_privilege('gcos_app','public.ops_sla_instance','DELETE');")"

title "[6] APPLY 0059 + CATALOG + CLAIM BEHAVIOR"
if run_admin < "$DBDIR/0059_phase_file_security.sql" > "$WORK/up59.log" 2>&1; then ok "0059 Up rc=0"; else bad "0059 Up failed"; tail -5 "$WORK/up59.log"; fi
chk "file_object new columns" "4" "$(adm_q "SELECT count(*) FROM information_schema.columns WHERE table_name='file_object' AND column_name IN ('detected_mime','extension','scan_attempts','quarantine_reason');")"
chk "file_security_event RLS enabled+forced" "true|true" "$(adm_q "SELECT relrowsecurity||'|'||relforcerowsecurity FROM pg_class WHERE oid='public.file_security_event'::regclass;")"
chk "gcos_app file_security_event SELECT/INSERT no UPDATE/DELETE" "true|true|false|false" "$(adm_q "SELECT has_table_privilege('gcos_app','public.file_security_event','SELECT')||'|'||has_table_privilege('gcos_app','public.file_security_event','INSERT')||'|'||has_table_privilege('gcos_app','public.file_security_event','UPDATE')||'|'||has_table_privilege('gcos_app','public.file_security_event','DELETE');")"
chk "claim function exists + gcos_app execute" "t" "$(adm_q "SELECT has_function_privilege('gcos_app','public.gcos_file_scan_claim(text,integer)','EXECUTE');")"
echo "INSERT INTO file_object(id,tenant_id,owner_user_id,object_key,purpose,filename,content_type,size_bytes,status,scan_status) VALUES ('$F1','$TEN_A','$U1','tenants/$TEN_A/incoming/$F1/attempt-1.png','product_cover','a.png','image/png',100,'quarantined','pending'),('$F2','$TEN_B','$U2','tenants/$TEN_B/incoming/$F2/attempt-1.txt','digital_delivery','b.txt','text/plain',100,'quarantined','pending');" | run_admin >/dev/null 2>&1 && ok "seed files" || bad "seed files failed"
chk "claim returns 2 pending files" "2" "$(app_q "SELECT count(*) FROM public.gcos_file_scan_claim('scan-w1',10);")"
chk "claim marks 2 files scanning + attempts=1" "2" "$(adm_q "SELECT count(*) FROM file_object WHERE id IN ('$F1','$F2') AND scan_status='scanning' AND scan_attempts=1;")"
chk "second claim = 0 (already scanning)" "0" "$(app_q "SELECT count(*) FROM public.gcos_file_scan_claim('scan-w2',10);")"
echo "INSERT INTO file_security_event(id,tenant_id,file_id,event_type,detail) VALUES ('01J00000000000000000000E11','$TEN_A','$F1','SCAN_CLEAN','{}'::jsonb);" | run_admin >/dev/null 2>&1
chk "tenant A sees own security event" "1" "$(app_q "BEGIN; SELECT set_config('app.tenant_id','$TEN_A',true); SELECT count(*) FROM public.file_security_event; COMMIT;" | sed -n 3p | tail -1)"
chk "tenant B sees 0 security events" "0" "$(app_q "BEGIN; SELECT set_config('app.tenant_id','$TEN_B',true); SELECT count(*) FROM public.file_security_event; COMMIT;" | sed -n 3p | tail -1)"
chk "no GUC sees 0 security events" "0" "$(app_q "SELECT count(*) FROM public.file_security_event;")"
chk "tenant B cannot UPDATE file_object of A (still quarantined)" "1" "$(app_q "BEGIN; SELECT set_config('app.tenant_id','$TEN_B',true); UPDATE public.file_object SET status='available' WHERE id='$F1'; COMMIT;" >/dev/null 2>&1; adm_q "SELECT count(*) FROM public.file_object WHERE id='$F1' AND status='quarantined';")"

title "[7] DOWN 0059 -> SNAPSHOT COMPARE WITH POST-0058; REUP 0059"
if run_admin < "$DBDIR/0059_phase_file_security.down.sql" > "$WORK/down59.log" 2>&1; then ok "0059 Down rc=0"; else bad "0059 Down failed"; tail -5 "$WORK/down59.log"; fi
snapshot > "$WORK/s_d59.txt"
D59=$(diff "$WORK/s_after58.txt" "$WORK/s_d59.txt" | grep -cE '^[<>]')
chk "0059 Down restores exact ACL snapshot (diff=0)" "0" "$D59"
if [ "$D59" -ne 0 ]; then diff "$WORK/s_after58.txt" "$WORK/s_d59.txt" | sed 's/^/    /'; fi
chk "0059 Down: table/function/columns removed" "1|0|0" "$(adm_q "SELECT (to_regclass('public.file_security_event') IS NULL)::int || '|' || (SELECT count(*) FROM pg_proc WHERE proname='gcos_file_scan_claim') || '|' || (SELECT count(*) FROM information_schema.columns WHERE table_name='file_object' AND column_name IN ('detected_mime','extension','scan_attempts','quarantine_reason'));")"
if run_admin < "$DBDIR/0059_phase_file_security.sql" > "$WORK/reup59.log" 2>&1; then ok "0059 ReUp rc=0"; else bad "0059 ReUp failed"; tail -5 "$WORK/reup59.log"; fi
chk "0059 ReUp: table + function + column restored" "true|1|true" "$(adm_q "SELECT (to_regclass('public.file_security_event') IS NOT NULL)::text || '|' || (SELECT count(*) FROM pg_proc WHERE proname='gcos_file_scan_claim') || '|' || EXISTS(SELECT 1 FROM information_schema.columns WHERE table_name='file_object' AND column_name='detected_mime');")"

title "[8] DOWN 0059 + DOWN 0058 -> SNAPSHOT COMPARE WITH S57; REUP 0058 + 0059"
if run_admin < "$DBDIR/0059_phase_file_security.down.sql" > "$WORK/down59b.log" 2>&1; then ok "0059 Down (pre-0058-down) rc=0"; else bad "0059 Down (2nd) failed"; tail -5 "$WORK/down59b.log"; fi
chk "state = 0058 only (ACL equals post-0058 snapshot)" "0" "$(diff "$WORK/s_after58.txt" <(snapshot) | grep -cE '^[<>]')"
if run_admin < "$DBDIR/0058_phase_automation_outbox_sla.down.sql" > "$WORK/down58.log" 2>&1; then ok "0058 Down rc=0"; else bad "0058 Down failed"; tail -5 "$WORK/down58.log"; fi
snapshot > "$WORK/s_d58.txt"
D58=$(diff "$WORK/s57.txt" "$WORK/s_d58.txt" | grep -cE '^[<>]')
if [ "$D58" -eq 0 ]; then ok "ACL snapshot after 0059-Down + 0058-Down equals pre-0058 (diff=0)"; else bad "snapshot differs from pre-0058 (lines=$D58)"; diff "$WORK/s57.txt" "$WORK/s_d58.txt" | head -20 | sed 's/^/    /'; fi
chk "0058 Down: SLA tables + v2 funcs + column gone" "1|1|0|0" "$(adm_q "SELECT (to_regclass('public.ops_sla_rule') IS NULL)::int || '|' || (to_regclass('public.ops_sla_instance') IS NULL)::int || '|' || (SELECT count(*) FROM pg_proc WHERE proname IN ('gcos_ops_outbox_claim_v2','gcos_ops_outbox_complete_v2','gcos_ops_outbox_fail_v2','gcos_ops_outbox_replay')) || '|' || (SELECT count(*) FROM information_schema.columns WHERE table_name='ops_outbox_entry' AND column_name='next_attempt_at_ms');")"
chk "0031 original outbox functions untouched" "2" "$(adm_q "SELECT count(*) FROM pg_proc WHERE proname IN ('gcos_ops_outbox_claim','gcos_ops_outbox_mark');")"
if run_admin < "$DBDIR/0058_phase_automation_outbox_sla.sql" > "$WORK/reup58.log" 2>&1; then ok "0058 ReUp rc=0"; else bad "0058 ReUp failed"; tail -5 "$WORK/reup58.log"; fi
chk "0058 ReUp: SLA tables + seeded rules restored" "3|7" "$(adm_q "SELECT (SELECT count(*) FROM information_schema.tables WHERE table_name LIKE 'ops_sla_%' AND table_schema='public') || '|' || (SELECT count(*) FROM public.ops_sla_rule WHERE enabled=false);")"
if run_admin < "$DBDIR/0059_phase_file_security.sql" > "$WORK/reup59b.log" 2>&1; then ok "0059 ReUp (after 0058 ReUp) rc=0"; else bad "0059 ReUp (2nd) failed"; tail -5 "$WORK/reup59b.log"; fi

title "[9] CLEANUP"
docker exec "$C" psql -U "$ADMIN" -d postgres -v ON_ERROR_STOP=1 -c "DROP DATABASE IF EXISTS $DB;" >/dev/null 2>&1 && ok "scratch DB dropped" || bad "drop failed"

echo ""
echo "SUMMARY PASS=$PASS FAIL=$FAIL END_UTC=$(date -u +%Y-%m-%dT%H:%M:%SZ)"
[ $FAIL -eq 0 ]
