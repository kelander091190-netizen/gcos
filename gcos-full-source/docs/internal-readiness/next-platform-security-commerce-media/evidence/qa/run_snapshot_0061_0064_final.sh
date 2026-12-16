#!/usr/bin/env bash
# GCOS next-platform-security-commerce-media — isolated PG16 verification for
# migrations 0061 (outbox fencing v3), 0062 (platform ops permissions),
# 0063 (media distribution reliability + lead retention + file guard) and
# 0064 (file download authorization audit).
#
# Scratch DB only (gcos_next_verify_002), dropped at the end. Never touches the
# migration ledger, never touches gcos_test / QA databases, no production.
set +e
WS="/e/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127"
DBDIR="$WS/infrastructure/db"
EVID="$WS/docs/internal-readiness/next-platform-security-commerce-media/evidence/db"
C="${PGCONTAINER:-gcos-phaseE-remediation-pg16}"
ADMIN="${PGADMIN:-migadmin}"
DB="${VERIFY_DB:-gcos_next_verify_002_$$}"
WORK="$(mktemp -d)"
PASS=0; FAIL=0
ok(){ echo "  [PASS] $1"; PASS=$((PASS+1)); }
bad(){ echo "  [FAIL] $1"; FAIL=$((FAIL+1)); }
title(){ echo ""; echo "===== $1 ====="; }
adm_q(){ docker exec "$C" psql -U "$ADMIN" -d "$DB" -v ON_ERROR_STOP=1 -tAc "$1" 2>&1 | tr -d '\r'; }
app_q(){ docker exec "$C" psql -U gcos_app -d "$DB" -v ON_ERROR_STOP=1 -tAc "$1" 2>&1 | tr -d '\r'; }
# multi-statement scripts as gcos_app: -q -tA prints result rows only (no BEGIN/COMMIT tags)
app_tx(){ docker exec -i "$C" psql -U gcos_app -d "$DB" -v ON_ERROR_STOP=1 -q -tA -f - 2>&1 | tr -d '\r'; }
run_admin(){ docker exec -i "$C" psql -U "$ADMIN" -d "$DB" -v ON_ERROR_STOP=1 -q -tA -f - 2>&1 | tr -d '\r'; }
chk(){ local label="$1" exp="$2" got="$3"; if [ "$got" = "$exp" ]; then ok "$label (= $got)"; else bad "$label (got '$got' expected '$exp')"; fi; }
chk_has(){ local label="$1" needle="$2" got="$3"; if printf '%s' "$got" | grep -q "$needle"; then ok "$label (matched '$needle')"; else bad "$label (missing '$needle'; got: $(printf '%s' "$got" | head -c 300))"; fi; }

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

colcnt(){ adm_q "SELECT count(*) FROM information_schema.columns WHERE table_schema='public' AND table_name='$1' AND column_name = ANY(string_to_array('$2',','));"; }
priv4(){ adm_q "SELECT has_table_privilege('gcos_app','public.$1','SELECT')||'|'||has_table_privilege('gcos_app','public.$1','INSERT')||'|'||has_table_privilege('gcos_app','public.$1','UPDATE')||'|'||has_table_privilege('gcos_app','public.$1','DELETE');"; }
fnpriv(){ adm_q "SELECT has_function_privilege('gcos_app','$1','EXECUTE');"; }
fnpriv_pub(){ adm_q "SELECT has_function_privilege('public','$1','EXECUTE');"; }
# number of quoted literals inside a CHECK constraint definition = number of allowed values
chkvals(){ adm_q "SELECT (length(pg_get_constraintdef(oid)) - length(replace(pg_get_constraintdef(oid), '''', ''))) / 2 FROM pg_constraint WHERE conrelid='public.$1'::regclass AND conname='$2';"; }

TEN_A="01J0000000000000000000000A"; TEN_B="01J0000000000000000000000B"
U1="01J00000000000000000000U01"; U2="01J00000000000000000000U02"
MER_A="01J00000000000000000000M01"; MER_B="01J00000000000000000000M02"
OB1="01J00000000000000000000O01"; OB2="01J00000000000000000000O02"; OB3="01J00000000000000000000O03"
AT1="01J00000000000000000000A01"; AT2="01J00000000000000000000A02"
F1="01J00000000000000000000F01"; F2="01J00000000000000000000F02"; F3="01J00000000000000000000F03"
AS1="01J00000000000000000000S01"; AV1="01J00000000000000000000V01"; AV2="01J00000000000000000000V02"
MD1="01J00000000000000000000D01"; MDA1="01J00000000000000000000T01"
RP1="01J00000000000000000000P01"; RP2="01J00000000000000000000P02"
SE1="01J00000000000000000000E01"

mkdir -p "$EVID"
echo "###############################################################################"
echo "# NEXT 0061-0064 ISOLATED PG16 VERIFY START_UTC=$(date -u +%Y-%m-%dT%H:%M:%SZ)"
echo "# container=$C db=$DB"
echo "###############################################################################"

title "[0] PREFLIGHT"
docker ps --format '{{.Names}}' | grep -qx "$C" || { echo "container $C not running"; exit 97; }
ok "container ready"
chk "server version" "16.6" "$(docker exec "$C" psql -U "$ADMIN" -d postgres -tAc 'SHOW server_version;' | tr -d '\r' | cut -d' ' -f1)"
docker exec "$C" psql -U "$ADMIN" -d postgres -v ON_ERROR_STOP=1 -c "DROP DATABASE IF EXISTS $DB;" -c "CREATE DATABASE $DB;" >/dev/null 2>&1 && ok "scratch DB created" || { bad "scratch db"; exit 95; }
chk "gcos_app NOSUPERUSER NOBYPASSRLS" "false|false" "$(adm_q "SELECT rolsuper||'|'||rolbypassrls FROM pg_roles WHERE rolname='gcos_app';")"

title "[1] APPLY 0001..0060 + SNAPSHOT S60"
MIG_FAIL=0; MIG_N=0
while IFS= read -r f; do
  bn=$(basename "$f"); case "$bn" in *.down.sql) continue;; 006[1-9]_*) continue;; esac
  MIG_N=$((MIG_N+1))
  out=$(docker exec -i "$C" psql -U "$ADMIN" -d "$DB" -v ON_ERROR_STOP=1 -q -f - < "$f" 2>&1); rc=$?
  if [ $rc -ne 0 ]; then echo "  UP FAIL $bn"; echo "$out" | tail -4; MIG_FAIL=$((MIG_FAIL+1)); fi
done < <(for f in "$DBDIR"/[0-9][0-9][0-9][0-9]*.sql; do
  bn=$(basename "$f"); case "$bn" in *.down.sql) continue;; 006[1-9]_*) continue;; esac
  num=${bn:0:4}; rank=0
  case "$bn" in 0014a_*) num=0013; rank=2;; esac
  case "$bn" in *quote_access_write.patch*) rank=1;; esac
  printf '%s-%s-%s\t%s\n' "$num" "$rank" "$bn" "$f"
done | sort | cut -f2)
chk "0001..0060 applied without failure" "0" "$MIG_FAIL"
echo "  migration files applied: $MIG_N"
snapshot > "$WORK/s60.txt"
cp "$WORK/s60.txt" "$EVID/ACL_SNAPSHOT_0060.txt"

title "[2] APPLY 0061..0064 (Up) + CATALOG"
for n in 0061_phase_outbox_fencing_v3 0062_phase_platform_ops_permissions 0063_phase_media_distribution_reliability 0064_phase_file_download_authorization; do
  if run_admin < "$DBDIR/$n.sql" > "$WORK/up_$n.log" 2>&1; then ok "$n Up rc=0"; else bad "$n Up failed"; tail -6 "$WORK/up_$n.log"; fi
done
snapshot > "$WORK/s_after.txt"
cp "$WORK/s_after.txt" "$EVID/ACL_SNAPSHOT_AFTER_0061_0064.txt"

chk "ops_outbox_delivery_attempt table" "1" "$(adm_q "SELECT count(*) FROM information_schema.tables WHERE table_schema='public' AND table_name='ops_outbox_delivery_attempt';")"
chk "delivery_attempt 14 spec columns" "14" "$(colcnt ops_outbox_delivery_attempt 'id,entry_id,attempt_no,generation,worker_owner,idempotency_key,sink_name,status,external_ref,error_code,error_message,started_at,finished_at,created_at')"
chk "delivery_attempt UNIQUE(entry_id,attempt_no)" "1" "$(adm_q "SELECT count(*) FROM pg_constraint WHERE conrelid='public.ops_outbox_delivery_attempt'::regclass AND contype='u' AND pg_get_constraintdef(oid) LIKE '%entry_id%attempt_no%';")"
chk "delivery_attempt FK -> ops_outbox_entry" "1" "$(adm_q "SELECT count(*) FROM pg_constraint WHERE conrelid='public.ops_outbox_delivery_attempt'::regclass AND contype='f' AND confrelid='public.ops_outbox_entry'::regclass;")"
chk "delivery_attempt gcos_app S/I/U no DELETE" "true|true|true|false" "$(priv4 ops_outbox_delivery_attempt)"
chk "delivery_attempt guard trigger present" "1" "$(adm_q "SELECT count(*) FROM pg_trigger WHERE tgrelid='public.ops_outbox_delivery_attempt'::regclass AND tgname='ops_outbox_delivery_attempt_guard_trg' AND NOT tgisinternal;")"
chk "delivery_attempt guard is SECURITY INVOKER" "f" "$(adm_q "SELECT prosecdef FROM pg_proc WHERE proname='gcos_ops_outbox_delivery_attempt_guard';")"
for sig in "public.gcos_ops_outbox_claim_v3(text,integer,bigint,bigint)" \
           "public.gcos_ops_outbox_renew_v3(character,text,bigint,bigint,bigint)" \
           "public.gcos_ops_outbox_complete_v3(character,text,bigint,bigint)" \
           "public.gcos_ops_outbox_fail_v3(character,text,bigint,text,bigint,integer,bigint)" \
           "public.gcos_ops_outbox_dead_letter_v3(character,text,bigint,text,bigint)" \
           "public.gcos_ops_outbox_replay_v3(character,text)"; do
  chk "v3 exists + SECURITY DEFINER: $sig" "1|true" "$(adm_q "SELECT count(*)||'|'||(SELECT prosecdef FROM pg_proc p WHERE p.oid='$sig'::regprocedure) FROM pg_proc WHERE oid='$sig'::regprocedure;")"
  chk "gcos_app EXECUTE: $sig" "t" "$(fnpriv "$sig")"
  chk "PUBLIC no EXECUTE: $sig" "f" "$(fnpriv_pub "$sig")"
done
chk "v3 functions fixed search_path" "6" "$(adm_q "SELECT count(*) FROM pg_proc WHERE proname LIKE 'gcos_ops_outbox_%_v3' AND array_to_string(proconfig,',') LIKE '%search_path=pg_catalog, public%';")"
chk "gcos_app lost EXECUTE on complete_v2" "f" "$(fnpriv "public.gcos_ops_outbox_complete_v2(character,text)")"
chk "gcos_app lost EXECUTE on fail_v2" "f" "$(fnpriv "public.gcos_ops_outbox_fail_v2(character,text,text,bigint,integer)")"
chk "gcos_app lost EXECUTE on replay(v1)" "f" "$(fnpriv "public.gcos_ops_outbox_replay(character)")"
chk "gcos_app keeps EXECUTE on claim_v2 (unchanged)" "t" "$(fnpriv "public.gcos_ops_outbox_claim_v2(text,integer,bigint,bigint)")"
chk "fencing/due indexes created" "2" "$(adm_q "SELECT count(*) FROM pg_indexes WHERE schemaname='public' AND indexname IN ('ops_outbox_pending_due_v3_idx','ops_outbox_fencing_v3_idx');")"

title "[3] OUTBOX v3 BEHAVIOR (role gcos_app)"
NOW_MS="$(adm_q "SELECT (extract(epoch FROM now())*1000)::bigint;")"
cat <<SQL | run_admin >/dev/null 2>&1 && ok "seed outbox entries" || bad "seed outbox failed"
INSERT INTO public.ops_outbox_entry(id,dedupe_key,scope,principal_id,type,title,body)
VALUES ('$OB1','k-0061-1','BUYER','buyer-1','ORDER','t1','b1'),
       ('$OB2','k-0061-2','BUYER','buyer-1','ORDER','t2','b2'),
       ('$OB3','k-0061-3','BUYER','buyer-1','ORDER','t3','b3')
ON CONFLICT DO NOTHING;
SQL
chk "claim_v3 returns 3" "3" "$(app_q "SELECT count(*) FROM public.gcos_ops_outbox_claim_v3('w1',10,$NOW_MS,30000);")"
GEN1="$(adm_q "SELECT generation FROM public.ops_outbox_entry WHERE id='$OB1';")"
chk "generation incremented by claim (>=2)" "true" "$(adm_q "SELECT (generation >= 2)::text FROM public.ops_outbox_entry WHERE id='$OB1';")"
chk "second claim while leased = 0" "0" "$(app_q "SELECT count(*) FROM public.gcos_ops_outbox_claim_v3('w2',10,$NOW_MS,30000);")"
chk "renew_v3 correct owner+generation = true" "t" "$(app_q "SELECT public.gcos_ops_outbox_renew_v3('$OB1','w1',$GEN1,$NOW_MS,30000);")"
chk "renew_v3 wrong generation = false" "f" "$(app_q "SELECT public.gcos_ops_outbox_renew_v3('$OB1','w1',$((GEN1-1)),$NOW_MS,30000);")"
chk "renew_v3 wrong owner = false" "f" "$(app_q "SELECT public.gcos_ops_outbox_renew_v3('$OB1','w9',$GEN1,$NOW_MS,30000);")"
chk_has "renew_v3 invalid lease raises 22023" "OPS_OUTBOX_RENEW_INVALID" "$(app_q "SELECT public.gcos_ops_outbox_renew_v3('$OB1','w1',$GEN1,$NOW_MS,10);")"
chk_has "complete_v3 stale generation -> 40001" "OPS_OUTBOX_FENCED" "$(app_q "SELECT public.gcos_ops_outbox_complete_v3('$OB1','w1',$((GEN1-1)),$NOW_MS);")"
chk_has "complete_v3 wrong owner -> 40001" "OPS_OUTBOX_FENCED" "$(app_q "SELECT public.gcos_ops_outbox_complete_v3('$OB1','w9',$GEN1,$NOW_MS);")"
chk_has "fail_v3 stale generation -> 40001" "OPS_OUTBOX_FENCED" "$(app_q "SELECT public.gcos_ops_outbox_fail_v3('$OB1','w1',$((GEN1-1)),'x',1000,5,$NOW_MS);")"
chk_has "complete_v3 expired lease -> 40001" "OPS_OUTBOX_FENCED" "$(app_q "SELECT public.gcos_ops_outbox_complete_v3('$OB1','w1',$GEN1,$((NOW_MS+40000)));")"
chk "complete_v3 valid -> SENT" "SENT" "$(app_q "SELECT public.gcos_ops_outbox_complete_v3('$OB1','w1',$GEN1,$NOW_MS);")"
chk "entry SENT + attempts=1 + lease cleared" "SENT|1|" "$(adm_q "SELECT status||'|'||attempts||'|'||coalesce(lease_owner,'') FROM public.ops_outbox_entry WHERE id='$OB1';")"

chk "re-claim after lease expiry (w2, limit 1)" "1" "$(app_q "SELECT count(*) FROM public.gcos_ops_outbox_claim_v3('w2',1,$((NOW_MS+40000)),30000);")"
GEN2="$(adm_q "SELECT generation FROM public.ops_outbox_entry WHERE id='$OB2';")"
chk_has "old worker (w1, old generation) complete -> 40001" "OPS_OUTBOX_FENCED" "$(app_q "SELECT public.gcos_ops_outbox_complete_v3('$OB2','w1',$((GEN2-1)),$((NOW_MS+40000)));")"
chk_has "old worker (w1, old generation) fail -> 40001" "OPS_OUTBOX_FENCED" "$(app_q "SELECT public.gcos_ops_outbox_fail_v3('$OB2','w1',$((GEN2-1)),'x',1000,5,$((NOW_MS+40000)));")"
chk "new owner (w2, new generation) fail -> PENDING" "PENDING" "$(app_q "SELECT public.gcos_ops_outbox_fail_v3('$OB2','w2',$GEN2,'temporary',60000,5,$((NOW_MS+40000)));")"
chk "fail_v3 backoff written" "true" "$(adm_q "SELECT (next_attempt_at_ms IS NOT NULL)::text FROM public.ops_outbox_entry WHERE id='$OB2';")"

GEN3="$(adm_q "SELECT generation FROM public.ops_outbox_entry WHERE id='$OB3';")"
chk "dead_letter_v3 (forced) -> DEAD_LETTER" "DEAD_LETTER" "$(app_q "SELECT public.gcos_ops_outbox_dead_letter_v3('$OB3','w1',$GEN3,'forced by verify',$NOW_MS);")"
chk "dead_letter_v3 keeps attempts at 0" "0" "$(adm_q "SELECT attempts FROM public.ops_outbox_entry WHERE id='$OB3';")"
chk_has "replay_v3 without GUC -> 42501" "OPS_OUTBOX_REPLAY_FORBIDDEN" "$(app_q "SELECT count(*) FROM public.gcos_ops_outbox_replay_v3('$OB3','ops fix');")"
chk_has "replay_v3 scope-only GUC -> 42501" "OPS_OUTBOX_REPLAY_FORBIDDEN" "$(app_tx <<SQL
BEGIN;
SET LOCAL app.platform_ops_scope = '1';
SELECT count(*) FROM public.gcos_ops_outbox_replay_v3('$OB3','ops fix');
COMMIT;
SQL
)"
chk_has "replay_v3 empty reason -> 22023" "OPS_OUTBOX_REPLAY_INVALID" "$(app_tx <<SQL
BEGIN;
SET LOCAL app.platform_ops_scope = '1';
SET LOCAL app.platform_actor_id = 'ops-1';
SELECT count(*) FROM public.gcos_ops_outbox_replay_v3('$OB3','   ');
COMMIT;
SQL
)"
REPLAY_OUT="$(app_tx <<SQL
BEGIN;
SET LOCAL app.platform_ops_scope = '1';
SET LOCAL app.platform_actor_id = 'ops-1';
SELECT status||'|'||attempts FROM public.gcos_ops_outbox_replay_v3('$OB3','manual retry after provider fix');
COMMIT;
SQL
)"
chk "replay_v3 with dual GUC -> PENDING|0" "PENDING|0" "$REPLAY_OUT"
chk "replay_v3 wrote exactly 1 platform audit row" "1|PLATFORM|OUTBOX_REPLAY|REPLAY|ops-1" "$(adm_q "SELECT count(*)||'|'||(SELECT actor_scope||'|'||action||'|'||result||'|'||actor_id FROM public.ops_audit_entry WHERE target='$OB3' ORDER BY created_at DESC LIMIT 1) FROM public.ops_audit_entry WHERE target='$OB3' AND action='OUTBOX_REPLAY';")"
chk_has "replay_v3 on non-dead-letter -> 22023" "OPS_OUTBOX_REPLAY_NOT_DEAD_LETTER" "$(app_tx <<SQL
BEGIN;
SET LOCAL app.platform_ops_scope = '1';
SET LOCAL app.platform_actor_id = 'ops-1';
SELECT count(*) FROM public.gcos_ops_outbox_replay_v3('$OB1','again');
COMMIT;
SQL
)"

cat <<SQL | app_tx >/dev/null 2>&1 && ok "gcos_app inserts IN_PROGRESS attempt" || bad "attempt insert failed"
INSERT INTO public.ops_outbox_delivery_attempt(id,entry_id,attempt_no,generation,worker_owner,idempotency_key,sink_name,status)
VALUES ('$AT1','$OB1',1,$GEN1,'w1','idem-1','noop','IN_PROGRESS');
SQL
chk "attempt IN_PROGRESS -> SUCCEEDED allowed" "SUCCEEDED" "$(app_q "UPDATE public.ops_outbox_delivery_attempt SET status='SUCCEEDED', finished_at=now(), external_ref='ext-1' WHERE id='$AT1' RETURNING status;" | head -1)"
chk_has "second update on final row forbidden" "OPS_OUTBOX_ATTEMPT_UPDATE_FORBIDDEN" "$(app_q "UPDATE public.ops_outbox_delivery_attempt SET error_code='x' WHERE id='$AT1';")"
cat <<SQL | app_tx >/dev/null 2>&1 && ok "insert second attempt (IN_PROGRESS)" || bad "second attempt insert failed"
INSERT INTO public.ops_outbox_delivery_attempt(id,entry_id,attempt_no,generation,worker_owner,idempotency_key,status)
VALUES ('$AT2','$OB1',2,$GEN1,'w1','idem-2','IN_PROGRESS');
SQL
chk_has "changing worker_owner forbidden" "OPS_OUTBOX_ATTEMPT_UPDATE_FORBIDDEN" "$(app_q "UPDATE public.ops_outbox_delivery_attempt SET worker_owner='w2', status='FAILED', finished_at=now() WHERE id='$AT2';")"
chk_has "terminal transition without finished_at forbidden" "OPS_OUTBOX_ATTEMPT_UPDATE_FORBIDDEN" "$(app_q "UPDATE public.ops_outbox_delivery_attempt SET status='FAILED' WHERE id='$AT2';")"
chk "IN_PROGRESS -> FENCED allowed" "FENCED" "$(app_q "UPDATE public.ops_outbox_delivery_attempt SET status='FENCED', finished_at=now(), error_code='OPS_OUTBOX_FENCED' WHERE id='$AT2' RETURNING status;" | head -1)"
chk_has "gcos_app DELETE denied (no privilege)" "permission denied" "$(app_q "DELETE FROM public.ops_outbox_delivery_attempt WHERE id='$AT1';")"
chk_has "superuser DELETE denied by trigger" "OPS_OUTBOX_ATTEMPT_DELETE_FORBIDDEN" "$(adm_q "DELETE FROM public.ops_outbox_delivery_attempt WHERE id='$AT1';")"
chk "two attempt rows for OB1" "2" "$(adm_q "SELECT count(*) FROM public.ops_outbox_delivery_attempt WHERE entry_id='$OB1';")"
chk_has "duplicate (entry_id,attempt_no) rejected" "ops_outbox_delivery_attempt_entry_attempt_uq" "$(adm_q "INSERT INTO public.ops_outbox_delivery_attempt(id,entry_id,attempt_no,generation,worker_owner,idempotency_key,status) VALUES ('01J00000000000000000000A09','$OB1',1,1,'w1','idem-9','IN_PROGRESS');")"

title "[4] 0062 PLATFORM PERMISSION MATRIX"
MATRIX="$(docker exec -i "$C" psql -U "$ADMIN" -d "$DB" -v ON_ERROR_STOP=1 -q -tA -f - <<'SQL' | tr -d '\r'
SELECT r::text || '|' || array_to_string(public.gcos_platform_role_permissions(r), ',')
FROM unnest(ARRAY['PLATFORM_OWNER','PLATFORM_ADMIN','PLATFORM_SUPPORT','PLATFORM_VIEWER','PLATFORM_SRE']::public.platform_role_name[]) r;
SQL
)"
echo "$MATRIX" | sed 's/^/  /'
cnt(){ printf '%s\n' "$MATRIX" | grep "^$1|" | cut -d'|' -f2 | tr ',' '\n' | grep -c .; }
has_perm(){ printf '%s\n' "$MATRIX" | grep "^$1|" | cut -d'|' -f2 | tr ',' '\n' | grep -qx "$2"; }
chk "OWNER 20" "20" "$(cnt PLATFORM_OWNER)"
chk "ADMIN 19" "19" "$(cnt PLATFORM_ADMIN)"
chk "SUPPORT 12" "12" "$(cnt PLATFORM_SUPPORT)"
chk "VIEWER 7" "7" "$(cnt PLATFORM_VIEWER)"
chk "SRE 6" "6" "$(cnt PLATFORM_SRE)"
for r in PLATFORM_OWNER PLATFORM_ADMIN PLATFORM_SRE; do
  for p in platform:ops:outbox:read platform:ops:outbox:manage platform:ops:sla:read platform:ops:sla:manage; do
    if has_perm "$r" "$p"; then ok "$r has $p"; else bad "$r missing $p"; fi
  done
done
for p in platform:ops:outbox:read platform:ops:sla:read; do
  if has_perm PLATFORM_SUPPORT "$p"; then ok "SUPPORT has $p"; else bad "SUPPORT missing $p"; fi
done
for p in platform:ops:outbox:manage platform:ops:sla:manage; do
  if has_perm PLATFORM_SUPPORT "$p"; then bad "SUPPORT must NOT have $p"; else ok "SUPPORT lacks $p"; fi
done
for p in platform:ops:outbox:read platform:ops:outbox:manage platform:ops:sla:read platform:ops:sla:manage; do
  if has_perm PLATFORM_VIEWER "$p"; then bad "VIEWER must NOT have $p"; else ok "VIEWER lacks $p"; fi
done
for p in platform:refund:resolve platform:ledger:read platform:account:legal-hold platform:account:recovery-approve platform:role:manage; do
  if has_perm PLATFORM_OWNER "$p"; then ok "OWNER keeps 0057 bit $p"; else bad "OWNER lost 0057 bit $p"; fi
done
chk "NULL role -> empty array" "0" "$(adm_q "SELECT COALESCE(array_length(public.gcos_platform_role_permissions(NULL::public.platform_role_name),1),0);")"
chk "function stays IMMUTABLE sql + search_path=public" "i|sql|search_path=public" "$(adm_q "SELECT p.provolatile::text||'|'||l.lanname||'|'||array_to_string(p.proconfig,',') FROM pg_proc p JOIN pg_language l ON l.oid=p.prolang WHERE p.proname='gcos_platform_role_permissions';")"

title "[5] 0063 MEDIA DISTRIBUTION RELIABILITY"
chk "media_distribution new columns (9)" "9" "$(colcnt media_distribution 'generation,publish_intent_at,provider_idempotency_key,external_request_id,external_status,reconciliation_required,reconciled_at,published_at,last_attempt_id')"
chk "media_distribution_attempt new columns (6)" "6" "$(colcnt media_distribution_attempt 'generation,idempotency_key,external_request_id,external_status,result_payload,adapter_name')"
chk "media_tracking_link new columns (4)" "4" "$(colcnt media_tracking_link 'expires_at,is_active,click_count,last_click_at')"
chk "media_lead new columns (3)" "3" "$(colcnt media_lead 'expired_at,anonymized_at,retention_policy_id')"
chk "media_distribution status CHECK allows 10 values" "10" "$(chkvals media_distribution media_distribution_status_check)"
chk "media_distribution_attempt status CHECK allows 6 values" "6" "$(chkvals media_distribution_attempt media_distribution_attempt_status_check)"
chk "reconcile partial index exists" "1" "$(adm_q "SELECT count(*) FROM pg_indexes WHERE indexname='media_distribution_reconcile_idx';")"
chk "media_lead_retention_policy table + FORCE RLS" "true|true" "$(adm_q "SELECT relrowsecurity||'|'||relforcerowsecurity FROM pg_class WHERE oid='public.media_lead_retention_policy'::regclass;")"
chk "retention policy gcos_app S/I/U no DELETE" "true|true|true|false" "$(priv4 media_lead_retention_policy)"
chk "missing-file view exists + security_invoker" "1|true" "$(adm_q "SELECT count(*)||'|'||(SELECT (reloptions::text LIKE '%security_invoker=true%')::text FROM pg_class WHERE relname='media_asset_version_missing_file_v') FROM pg_class WHERE relname='media_asset_version_missing_file_v';")"
chk "asset version guard trigger present" "1" "$(adm_q "SELECT count(*) FROM pg_trigger WHERE tgrelid='public.media_asset_version'::regclass AND tgname='media_asset_version_file_guard_trg' AND NOT tgisinternal;")"
chk "guard function SECURITY INVOKER" "f" "$(adm_q "SELECT prosecdef FROM pg_proc WHERE proname='gcos_media_asset_version_file_guard';")"

cat <<SQL | run_admin >/dev/null 2>&1 && ok "seed tenants/users/files/media fixtures" || bad "media fixture seed failed"
INSERT INTO public.app_user(id,email,password_hash) VALUES ('$U1','u1@t.local','x'),('$U2','u2@t.local','x') ON CONFLICT DO NOTHING;
INSERT INTO public.tenant(id,owner_user_id,name) VALUES ('$TEN_A','$U1','A'),('$TEN_B','$U2','B') ON CONFLICT DO NOTHING;
INSERT INTO public.file_object(id,tenant_id,owner_user_id,object_key,purpose,filename,content_type,size_bytes,status,scan_status)
VALUES ('$F1','$TEN_A','$U1','tenants/$TEN_A/incoming/$F1/a.png','product_cover','a.png','image/png',100,'available','clean'),
       ('$F2','$TEN_B','$U2','tenants/$TEN_B/incoming/$F2/b.png','product_cover','b.png','image/png',100,'available','clean')
ON CONFLICT DO NOTHING;
INSERT INTO public.media_asset(id,tenant_id,merchant_id,title,status,source_type)
VALUES ('$AS1','$TEN_A','$MER_A','asset A','DRAFT','IMPORT') ON CONFLICT DO NOTHING;
INSERT INTO public.media_distribution(id,tenant_id,merchant_id,idempotency_key,status)
VALUES ('$MD1','$TEN_A','$MER_A','dist-1','QUEUED') ON CONFLICT DO NOTHING;
INSERT INTO public.media_lead_retention_policy(id,tenant_id,merchant_id,retention_days,purge_mode,enabled,decision_status)
VALUES ('$RP1','$TEN_A','$MER_A',NULL,'MARK_EXPIRED',false,'PENDING_BUSINESS_DECISION'),
       ('$RP2','$TEN_B','$MER_B',90,'ANONYMIZE',true,'APPROVED')
ON CONFLICT DO NOTHING;
SQL
chk "new status PUBLISHING accepted" "PUBLISHING" "$(adm_q "UPDATE public.media_distribution SET status='PUBLISHING', publish_intent_at=now(), generation=generation+1, provider_idempotency_key='pik-1' WHERE id='$MD1' RETURNING status;" | head -1)"
chk "new status UNKNOWN_RESULT accepted" "UNKNOWN_RESULT" "$(adm_q "UPDATE public.media_distribution SET status='UNKNOWN_RESULT', reconciliation_required=true WHERE id='$MD1' RETURNING status;" | head -1)"
chk_has "unknown status still rejected" "media_distribution_status_check" "$(adm_q "UPDATE public.media_distribution SET status='BOGUS' WHERE id='$MD1';")"
chk "reconciliation_required row visible to the partial index" "1" "$(adm_q "SELECT count(*) FROM public.media_distribution WHERE reconciliation_required;")"
chk "attempt status UNKNOWN accepted" "UNKNOWN" "$(adm_q "INSERT INTO public.media_distribution_attempt(id,distribution_id,tenant_id,merchant_id,attempt_no,status,started_at,generation,idempotency_key,adapter_name) VALUES ('$MDA1','$MD1','$TEN_A','$MER_A',1,'UNKNOWN',now(),1,'idem-d1','mock') RETURNING status;" | head -1)"
chk_has "attempt status BOGUS rejected" "media_distribution_attempt_status_check" "$(adm_q "UPDATE public.media_distribution_attempt SET status='BOGUS' WHERE id='$MDA1';")"
chk_has "attempt status PUBLISHING rejected (6-value vocabulary)" "media_distribution_attempt_status_check" "$(adm_q "UPDATE public.media_distribution_attempt SET status='PUBLISHING' WHERE id='$MDA1';")"
chk_has "attempt status TIMEOUT accepted" "TIMEOUT" "$(adm_q "UPDATE public.media_distribution_attempt SET status='TIMEOUT' WHERE id='$MDA1' RETURNING status;" | head -1)"
chk_has "attempt status FENCED accepted" "FENCED" "$(adm_q "UPDATE public.media_distribution_attempt SET status='FENCED' WHERE id='$MDA1' RETURNING status;" | head -1)"
chk "0060 broken destination_path CHECK repaired (no {0,298} left)" "0" "$(adm_q "SELECT count(*) FROM pg_constraint WHERE conrelid='public.media_tracking_link'::regclass AND conname='media_tracking_link_destination_path_check' AND pg_get_constraintdef(oid) LIKE '%{0,298}%';")"
chk "destination_path CHECK is the valid replacement" "1" "$(adm_q "SELECT count(*) FROM pg_constraint WHERE conrelid='public.media_tracking_link'::regclass AND conname='media_tracking_link_destination_path_check' AND pg_get_constraintdef(oid) LIKE '%A-Za-z0-9._~/%+-%';")"
chk_has "destination_path '//evil' rejected" "media_tracking_link_destination_path_check" "$(adm_q "INSERT INTO public.media_tracking_link(id,tenant_id,merchant_id,slug,destination_path) VALUES ('01J00000000000000000000L02','$TEN_A','$MER_A','abcde12346','//evil.example');")"
chk_has "destination_path with '..' rejected" "media_tracking_link_destination_path_check" "$(adm_q "INSERT INTO public.media_tracking_link(id,tenant_id,merchant_id,slug,destination_path) VALUES ('01J00000000000000000000L03','$TEN_A','$MER_A','abcde12347','/a/../b');")"
chk_has "destination_path with scheme rejected" "media_tracking_link_destination_path_check" "$(adm_q "INSERT INTO public.media_tracking_link(id,tenant_id,merchant_id,slug,destination_path) VALUES ('01J00000000000000000000L04','$TEN_A','$MER_A','abcde12348','https://evil.example/x');")"
chk "tracking link defaults is_active/click_count" "true|0" "$(adm_q "INSERT INTO public.media_tracking_link(id,tenant_id,merchant_id,slug,destination_path) VALUES ('01J00000000000000000000L01','$TEN_A','$MER_A','abcde12345','/p/1') RETURNING is_active::text||'|'||click_count::text;" | head -1)"
chk "tracking link expiry/deactivation/counter writable" "1" "$(adm_q "UPDATE public.media_tracking_link SET expires_at=now()+interval '1 day', is_active=false, click_count=click_count+1, last_click_at=now() WHERE slug='abcde12345' RETURNING 1;" | head -1)"

chk "tenant A sees only own retention policy" "1" "$(app_tx <<SQL
BEGIN;
SET LOCAL app.tenant_id = '$TEN_A';
SELECT count(*) FROM public.media_lead_retention_policy;
COMMIT;
SQL
)"
chk "tenant B sees only own retention policy" "1" "$(app_tx <<SQL
BEGIN;
SET LOCAL app.tenant_id = '$TEN_B';
SELECT count(*) FROM public.media_lead_retention_policy;
COMMIT;
SQL
)"
chk "no GUC -> 0 retention policies (fail-closed)" "0" "$(app_q "SELECT count(*) FROM public.media_lead_retention_policy;")"
chk "single platform GUC -> 0 (fail-closed)" "0" "$(app_tx <<SQL
BEGIN;
SET LOCAL app.platform_ops_scope = '1';
SELECT count(*) FROM public.media_lead_retention_policy;
COMMIT;
SQL
)"
chk "platform dual GUC sees both policies" "2" "$(app_tx <<SQL
BEGIN;
SET LOCAL app.platform_ops_scope = '1';
SET LOCAL app.platform_actor_id = 'ops-1';
SELECT count(*) FROM public.media_lead_retention_policy;
COMMIT;
SQL
)"
chk "tenant B UPDATE on tenant A policy changes nothing (row still disabled)" "1" "$(app_tx <<SQL >/dev/null 2>&1
BEGIN;
SET LOCAL app.tenant_id = '$TEN_B';
UPDATE public.media_lead_retention_policy SET enabled=true WHERE id='$RP1';
COMMIT;
SQL
adm_q "SELECT count(*) FROM public.media_lead_retention_policy WHERE id='$RP1' AND enabled=false;")"
chk "retention_days CHECK present" "1" "$(adm_q "SELECT count(*) FROM pg_constraint WHERE conrelid='public.media_lead_retention_policy'::regclass AND pg_get_constraintdef(oid) LIKE '%retention_days%';")"
chk "purge_mode CHECK present" "1" "$(adm_q "SELECT count(*) FROM pg_constraint WHERE conrelid='public.media_lead_retention_policy'::regclass AND pg_get_constraintdef(oid) LIKE '%purge_mode%';")"

chk_has "asset version with unknown file_id rejected" "MEDIA_ASSET_VERSION_FILE_MISSING" "$(app_tx <<SQL
BEGIN;
SET LOCAL app.tenant_id = '$TEN_A';
INSERT INTO public.media_asset_version(id,asset_id,tenant_id,merchant_id,version_no,file_id,file_name,content_type,size_bytes)
VALUES ('$AV1','$AS1','$TEN_A','$MER_A',1,'$F3','x.png','image/png',10);
COMMIT;
SQL
)"
chk_has "asset version with cross-tenant file_id rejected" "MEDIA_ASSET_VERSION_FILE_MISSING" "$(app_tx <<SQL
BEGIN;
SET LOCAL app.tenant_id = '$TEN_A';
INSERT INTO public.media_asset_version(id,asset_id,tenant_id,merchant_id,version_no,file_id,file_name,content_type,size_bytes)
VALUES ('$AV1','$AS1','$TEN_A','$MER_A',1,'$F2','x.png','image/png',10);
COMMIT;
SQL
)"
chk "asset version with own file_object accepted" "1" "$(app_tx <<SQL >/dev/null 2>&1
BEGIN;
SET LOCAL app.tenant_id = '$TEN_A';
INSERT INTO public.media_asset_version(id,asset_id,tenant_id,merchant_id,version_no,file_id,file_name,content_type,size_bytes)
VALUES ('$AV1','$AS1','$TEN_A','$MER_A',1,'$F1','x.png','image/png',10);
COMMIT;
SQL
adm_q "SELECT count(*) FROM public.media_asset_version WHERE id='$AV1';")"
chk_has "update file_id to unknown rejected" "MEDIA_ASSET_VERSION_FILE_MISSING" "$(app_tx <<SQL
BEGIN;
SET LOCAL app.tenant_id = '$TEN_A';
UPDATE public.media_asset_version SET file_id='$F3' WHERE id='$AV1';
COMMIT;
SQL
)"
cat <<SQL | run_admin >/dev/null 2>&1 && ok "seed historical missing-file row (trigger disabled)" || bad "historical seed failed"
ALTER TABLE public.media_asset_version DISABLE TRIGGER media_asset_version_file_guard_trg;
INSERT INTO public.media_asset_version(id,asset_id,tenant_id,merchant_id,version_no,file_id,file_name,content_type,size_bytes)
VALUES ('$AV2','$AS1','$TEN_A','$MER_A',2,'$F3','legacy.png','image/png',10);
ALTER TABLE public.media_asset_version ENABLE TRIGGER media_asset_version_file_guard_trg;
SQL
chk "historical missing row still updatable (non-reference column)" "1" "$(app_tx <<SQL >/dev/null 2>&1
BEGIN;
SET LOCAL app.tenant_id = '$TEN_A';
UPDATE public.media_asset_version SET file_name='legacy2.png' WHERE id='$AV2';
COMMIT;
SQL
adm_q "SELECT count(*) FROM public.media_asset_version WHERE id='$AV2' AND file_name='legacy2.png';")"
chk "missing view lists the historical row for tenant A" "1" "$(app_tx <<SQL
BEGIN;
SET LOCAL app.tenant_id = '$TEN_A';
SELECT count(*) FROM public.media_asset_version_missing_file_v;
COMMIT;
SQL
)"
chk "missing view leaks nothing to tenant B" "0" "$(app_tx <<SQL
BEGIN;
SET LOCAL app.tenant_id = '$TEN_B';
SELECT count(*) FROM public.media_asset_version_missing_file_v;
COMMIT;
SQL
)"
chk "missing view fail-closed without GUC" "0" "$(app_q "SELECT count(*) FROM public.media_asset_version_missing_file_v;")"

title "[6] 0064 FILE DOWNLOAD AUTHORIZATION AUDIT"
chk "file_security_event denial columns (5)" "5" "$(colcnt file_security_event 'reason_code,actor_role,resource_type,resource_id,request_id')"
chk "file_security_event gcos_app S/I only" "true|true|false|false" "$(priv4 file_security_event)"
chk "append-only trigger present" "1" "$(adm_q "SELECT count(*) FROM pg_trigger WHERE tgrelid='public.file_security_event'::regclass AND tgname='file_security_event_append_only_trg' AND NOT tgisinternal;")"
chk "DOWNLOAD_DENIED indexes (2)" "2" "$(adm_q "SELECT count(*) FROM pg_indexes WHERE indexname IN ('file_security_event_download_denied_idx','file_security_event_download_denied_file_idx');")"
chk "tenant A writes DOWNLOAD_DENIED audit row" "1" "$(app_tx <<SQL >/dev/null 2>&1
BEGIN;
SET LOCAL app.tenant_id = '$TEN_A';
INSERT INTO public.file_security_event(id,tenant_id,file_id,event_type,detail,actor_id,reason_code,actor_role,resource_type,resource_id,request_id)
VALUES ('$SE1','$TEN_A','$F1','DOWNLOAD_DENIED','{}'::jsonb,'$U1','NOT_OWNER','MERCHANT','file_object','$F1','req-1');
COMMIT;
SQL
adm_q "SELECT count(*) FROM public.file_security_event WHERE id='$SE1' AND reason_code='NOT_OWNER';")"
chk "tenant B cannot see tenant A denial row" "0" "$(app_tx <<SQL
BEGIN;
SET LOCAL app.tenant_id = '$TEN_B';
SELECT count(*) FROM public.file_security_event WHERE id='$SE1';
COMMIT;
SQL
)"
chk_has "gcos_app UPDATE denied (no privilege)" "permission denied" "$(app_tx <<SQL
BEGIN;
SET LOCAL app.tenant_id = '$TEN_A';
UPDATE public.file_security_event SET reason_code='X' WHERE id='$SE1';
COMMIT;
SQL
)"
chk_has "superuser UPDATE denied by trigger" "FILE_SECURITY_EVENT_UPDATE_FORBIDDEN" "$(adm_q "UPDATE public.file_security_event SET reason_code='X' WHERE id='$SE1';")"
chk_has "superuser DELETE denied by trigger" "FILE_SECURITY_EVENT_DELETE_FORBIDDEN" "$(adm_q "DELETE FROM public.file_security_event WHERE id='$SE1';")"
chk "denial row intact after refused mutations" "NOT_OWNER" "$(adm_q "SELECT reason_code FROM public.file_security_event WHERE id='$SE1';")"

title "[6.5] RESTORE PRE-0063 STATUS VOCABULARY (required before Down)"
# 0063 Down re-adds the narrower 0060 CHECK constraints; any row left in a
# 0063-only state (PUBLISHING / UNKNOWN_RESULT / UNKNOWN / FENCED) would make
# ALTER TABLE ... ADD CONSTRAINT fail. This mirrors the real-world requirement
# that a Down must be preceded by a data migration.
cat <<SQL | run_admin >/dev/null 2>&1 && ok "fixture rows moved back to the 0060 vocabulary" || bad "pre-Down data migration failed"
UPDATE public.media_distribution SET status='QUEUED', reconciliation_required=false WHERE id='$MD1';
UPDATE public.media_distribution_attempt SET status='PROCESSING' WHERE id='$MDA1';
SQL

title "[7] DOWN 0064 -> 0061 + ACL DIFF VS 0060"
for n in 0064_phase_file_download_authorization 0063_phase_media_distribution_reliability 0062_phase_platform_ops_permissions 0061_phase_outbox_fencing_v3; do
  if run_admin < "$DBDIR/$n.down.sql" > "$WORK/down_$n.log" 2>&1; then ok "$n Down rc=0"; else bad "$n Down failed"; tail -6 "$WORK/down_$n.log"; fi
done
snapshot > "$WORK/s_down.txt"
cp "$WORK/s_down.txt" "$EVID/ACL_SNAPSHOT_AFTER_DOWN_0064_0061.txt"
D=$(diff "$WORK/s60.txt" "$WORK/s_down.txt" | grep -cE '^[<>]')
chk "ACL snapshot after Down equals 0060 state (diff=0)" "0" "$D"
if [ "$D" -ne 0 ]; then diff "$WORK/s60.txt" "$WORK/s_down.txt" | head -40 | sed 's/^/    /'; fi
chk "delivery_attempt table gone" "0" "$(adm_q "SELECT count(*) FROM information_schema.tables WHERE table_schema='public' AND table_name='ops_outbox_delivery_attempt';")"
chk "v3 functions gone" "0" "$(adm_q "SELECT count(*) FROM pg_proc WHERE proname LIKE 'gcos_ops_outbox_%_v3';")"
chk "0058 grants restored for gcos_app" "true|true|true" "$(adm_q "SELECT has_function_privilege('gcos_app','public.gcos_ops_outbox_complete_v2(character,text)','EXECUTE')||'|'||has_function_privilege('gcos_app','public.gcos_ops_outbox_fail_v2(character,text,text,bigint,integer)','EXECUTE')||'|'||has_function_privilege('gcos_app','public.gcos_ops_outbox_replay(character)','EXECUTE');")"
chk "0063 objects gone (table/view/trigger/cols)" "0|0|0|0" "$(adm_q "SELECT (SELECT count(*) FROM information_schema.tables WHERE table_name='media_lead_retention_policy')||'|'||(SELECT count(*) FROM pg_class WHERE relname='media_asset_version_missing_file_v')||'|'||(SELECT count(*) FROM pg_trigger WHERE tgname='media_asset_version_file_guard_trg')||'|'||(SELECT count(*) FROM information_schema.columns WHERE table_name='media_distribution' AND column_name IN ('generation','publish_intent_at','provider_idempotency_key','external_request_id','external_status','reconciliation_required','reconciled_at','published_at','last_attempt_id'));")"
chk "media_distribution status CHECK back to 8 values" "8" "$(chkvals media_distribution media_distribution_status_check)"
chk "media_distribution_attempt status CHECK back to 4 values" "4" "$(chkvals media_distribution_attempt media_distribution_attempt_status_check)"
chk "0062 matrix back to 16/15/10/7/2" "16|15|10|7|2" "$(adm_q "SELECT array_length(public.gcos_platform_role_permissions('PLATFORM_OWNER'::public.platform_role_name),1)||'|'||array_length(public.gcos_platform_role_permissions('PLATFORM_ADMIN'::public.platform_role_name),1)||'|'||array_length(public.gcos_platform_role_permissions('PLATFORM_SUPPORT'::public.platform_role_name),1)||'|'||array_length(public.gcos_platform_role_permissions('PLATFORM_VIEWER'::public.platform_role_name),1)||'|'||array_length(public.gcos_platform_role_permissions('PLATFORM_SRE'::public.platform_role_name),1);")"
chk "0064 columns/trigger gone" "0|0" "$(adm_q "SELECT (SELECT count(*) FROM information_schema.columns WHERE table_name='file_security_event' AND column_name IN ('reason_code','actor_role','resource_type','resource_id','request_id'))||'|'||(SELECT count(*) FROM pg_trigger WHERE tgname='file_security_event_append_only_trg');")"

title "[8] RE-UP 0061..0064 (idempotency: applied twice)"
for pass in 1 2; do
  for n in 0061_phase_outbox_fencing_v3 0062_phase_platform_ops_permissions 0063_phase_media_distribution_reliability 0064_phase_file_download_authorization; do
    if run_admin < "$DBDIR/$n.sql" > "$WORK/reup_${pass}_$n.log" 2>&1; then ok "ReUp pass$pass $n rc=0"; else bad "ReUp pass$pass $n failed"; tail -6 "$WORK/reup_${pass}_$n.log"; fi
  done
done
snapshot > "$WORK/s_reup.txt"
DR=$(diff "$WORK/s_after.txt" "$WORK/s_reup.txt" | grep -cE '^[<>]')
chk "ACL snapshot after ReUp equals first Up (diff=0)" "0" "$DR"
if [ "$DR" -ne 0 ]; then diff "$WORK/s_after.txt" "$WORK/s_reup.txt" | head -40 | sed 's/^/    /'; fi
chk "v3 functions present again" "6" "$(adm_q "SELECT count(*) FROM pg_proc WHERE proname LIKE 'gcos_ops_outbox_%_v3';")"
chk "matrix 20/19/12/7/6 again" "20|19|12|7|6" "$(adm_q "SELECT array_length(public.gcos_platform_role_permissions('PLATFORM_OWNER'::public.platform_role_name),1)||'|'||array_length(public.gcos_platform_role_permissions('PLATFORM_ADMIN'::public.platform_role_name),1)||'|'||array_length(public.gcos_platform_role_permissions('PLATFORM_SUPPORT'::public.platform_role_name),1)||'|'||array_length(public.gcos_platform_role_permissions('PLATFORM_VIEWER'::public.platform_role_name),1)||'|'||array_length(public.gcos_platform_role_permissions('PLATFORM_SRE'::public.platform_role_name),1);")"

title "[9] CLEANUP"
docker exec "$C" psql -U "$ADMIN" -d postgres -v ON_ERROR_STOP=1 -c "DROP DATABASE IF EXISTS $DB;" >/dev/null 2>&1 && ok "scratch DB dropped" || bad "drop failed"

echo ""
echo "SUMMARY PASS=$PASS FAIL=$FAIL END_UTC=$(date -u +%Y-%m-%dT%H:%M:%SZ)"
[ $FAIL -eq 0 ]
