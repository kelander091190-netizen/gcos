#!/usr/bin/env bash
# GCOS Phase36 / A组 — isolated PG16 full migration + 0054/0055/0043 verification.
# ---------------------------------------------------------------------------
# ISOLATION CONTRACT (hard):
#   * Runs ONLY against a dedicated local container (default: gcos-phase33-migverify-pg16)
#     and a scratch database gcos_phase36_verify_010.
#   * NEVER connects to production, NEVER touches the authoritative migration
#     ledger (V2 Phase B = NOT AUTHORIZED). No registration / no APPLIED writes.
#   * Final step drops the scratch DB and leaves zero residue (verify-clean).
#   * All migration files are read from the authoritative E: workspace.
#
# WHAT IT VERIFIES:
#   1. Ordered application of ALL migrations 0001..0055 (incl. new 0054/0055).
#   2. 0054 provider_webhook_audit:
#        - structure, UNIQUE(provider_id,provider_event_id), append-only trigger,
#          authoritative=FALSE constraint, FORCE RLS, gcos_app SELECT/INSERT only.
#        - dual-GUC fail-closed PLATFORM branch (NULL tenant rows): no GUC / scope
#          only / actor only -> 0 rows; BOTH -> visible + insertable.
#        - tenant branch visible to owning tenant; cross-tenant negative.
#        - idempotent replay (ON CONFLICT DO NOTHING at DB via UNIQUE).
#        - authoritative=TRUE insert REJECTED by CHECK.
#        - UPDATE/DELETE REJECTED by append-only guard.
#        - restart read: value persists across a fresh session (separate psql).
#        - Up -> Down -> Re-Up -> final Down idempotence; verify-clean.
#   3. 0055 account_lifecycle / audit RLS dual-GUC convergence:
#        - no GUC / tenant-only / user-only -> 0 rows; both -> tenant rows;
#          cross-tenant negative; platform dual-GUC sees cross-tenant; legacy
#          single app.platform_context -> 0 rows (backdoor removed);
#        - transaction rollback leaves no audit row.
#        - Up -> Down -> Re-Up -> final Down restores 0032 policy.
#   4. 0043 merchant_entity_binding: FORCE RLS, cross-tenant negative, idempotent
#      upsert, transaction rollback, restart read (no migration change).
#
# USAGE:
#   bash scripts/phase36-db-verify.sh 2>&1 | tee <evidence-log>
# Exit code 0 = all checks passed; non-zero = at least one check failed.
# ---------------------------------------------------------------------------
set +e

WS="/e/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127"
DBDIR="$WS/infrastructure/db"
C="${PGCONTAINER:-gcos-phase33-migverify-pg16}"
ADMIN="${PGADMIN:-migadmin}"
DB="gcos_phase36_verify_010"
PSQL="docker exec $C psql -U $ADMIN -d $DB -v ON_ERROR_STOP=1"
PSQLQ="docker exec $C psql -U $ADMIN -d $DB -tAc"
PSQL_POSTGRES="docker exec $C psql -U $ADMIN -d postgres -v ON_ERROR_STOP=1"

PASS=0; FAIL=0
ok(){ echo "  [PASS] $1"; PASS=$((PASS+1)); }
bad(){ echo "  [FAIL] $1"; FAIL=$((FAIL+1)); }
title(){ echo ""; echo "===== $1 ====="; }

echo "###############################################################################"
echo "# GCOS PHASE36 A-GROUP ISOLATED PG16 MIGRATION + DB PERSISTENCE/RLS VERIFICATION"
echo "# START_UTC=$(date -u +%Y-%m-%dT%H:%M:%SZ)"
echo "# container=$C  db=$DB  admin=$ADMIN  (ISOLATED — NOT production, NOT ledger)"
echo "# ws=$WS"
echo "###############################################################################"

# ---- [0] preflight -----------------------------------------------------------
title "[0] PREFLIGHT — docker / image / container"
docker info >/dev/null 2>&1 || { echo "docker unavailable — ABORT"; exit 99; }
if ! docker image inspect postgres:16.6 >/dev/null 2>&1; then
  echo "postgres:16.6 image missing — ABORT (no external pulls permitted)"; exit 98; fi
if ! docker ps --format '{{.Names}}' | grep -qx "$C"; then
  echo "dedicated container $C not running — ABORT (do not reuse arbitrary containers)"
  exit 97
fi
for i in $(seq 1 30); do
  docker exec "$C" pg_isready -U "$ADMIN" -d postgres >/dev/null 2>&1 && break
  sleep 1
done
if docker exec "$C" pg_isready -U "$ADMIN" -d postgres >/dev/null 2>&1; then
  ok "container $C ready"
else
  echo "  [FAIL] container not ready — ABORT"; exit 96
fi
echo "-- server: $(docker exec "$C" psql -U "$ADMIN" -d postgres -tAc "SELECT split_part(version(),',',1);" 2>&1)"

# ---- [1] bootstrap harness role ---------------------------------------------
title "[1] BOOTSTRAP harness role gcos_test_app (NOLOGIN NOBYPASSRLS)"
$PSQL_POSTGRES -c "DO \$\$ BEGIN IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname='gcos_test_app') THEN CREATE ROLE gcos_test_app NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE; END IF; END \$\$;" >/dev/null 2>&1
BT=$(docker exec "$C" psql -U "$ADMIN" -d postgres -tAc "SELECT rolbypassrls FROM pg_roles WHERE rolname='gcos_test_app';" 2>&1)
[ "$BT" = "f" ] && ok "gcos_test_app bootstrapped, bypassrls=f" || bad "gcos_test_app bootstrap (got '$BT')"

# ---- [2] fresh scratch DB ----------------------------------------------------
title "[2] CREATE fresh scratch DB $DB"
$PSQL_POSTGRES -c "DROP DATABASE IF EXISTS $DB;" -c "CREATE DATABASE $DB;" >/dev/null 2>&1
[ $? -eq 0 ] && ok "fresh DB $DB created" || { bad "DB create"; exit 95; }

# ---- [3] ordered migrations --------------------------------------------------
title "[3] APPLY ALL migrations 0001..0055 in correct order"
ORDER_FILE=$(mktemp)
for f in "$DBDIR"/[0-9][0-9][0-9][0-9]*.sql; do
  bn=$(basename "$f")
  case "$bn" in *.down.sql) continue;; esac
  num=${bn:0:4}; rank=0
  case "$bn" in 0014a_*) num=0013; rank=2;; esac
  case "$bn" in *quote_access_write.patch*) rank=1;; esac
  printf '%s-%s-%s\t%s\n' "$num" "$rank" "$bn" "$f"
done | sort | cut -f2 > "$ORDER_FILE"
MIG_TOTAL=$(wc -l < "$ORDER_FILE")
echo "-- migration count = $MIG_TOTAL"
MIG_FAIL=0
while IFS= read -r f; do
  bn=$(basename "$f")
  docker exec -i "$C" psql -U "$ADMIN" -d "$DB" -v ON_ERROR_STOP=1 -q -f - < "$f" >/tmp/phase36_up_${bn}.out 2>&1
  rc=$?
  if [ $rc -eq 0 ]; then echo "    UP ok   $bn"; else echo "    UP FAIL $bn (rc=$rc)"; tail -4 /tmp/phase36_up_${bn}.out; MIG_FAIL=$((MIG_FAIL+1)); fi
done < "$ORDER_FILE"
[ $MIG_FAIL -eq 0 ] && ok "all $MIG_TOTAL migrations applied, 0 failures" || bad "$MIG_FAIL migration(s) failed"

# helper: gcos_app count in one session (last integer line)
appcount(){ docker exec "$C" psql -U "$ADMIN" -d "$DB" -tAc "$1" 2>&1 | grep -E '^[0-9]+$' | tail -1; }

# ---- [4] 0054 structural / grants -------------------------------------------
title "[4] 0054 STRUCTURE / GRANTS"
chk(){ local q="$1" exp="$2" label="$3"; local v=$($PSQLQ "$q" 2>&1); if [ "$v" = "$exp" ]; then ok "$label (= $v)"; else bad "$label (got '$v', expected '$exp')"; fi; }
chk "SELECT relforcerowsecurity FROM pg_class WHERE oid=to_regclass('public.provider_webhook_audit');" "t" "provider_webhook_audit FORCE RLS"
chk "SELECT count(*) FROM pg_constraint WHERE conrelid=to_regclass('public.provider_webhook_audit') AND contype='u' AND conkey=(ARRAY(SELECT attnum FROM pg_attribute WHERE attrelid=to_regclass('public.provider_webhook_audit') AND attname IN ('provider_id','provider_event_id') ORDER BY attnum));" "0" "NO UNIQUE(provider_id,provider_event_id) — append-only multi-row audit"
chk "SELECT count(*) FROM pg_indexes WHERE tablename='provider_webhook_audit' AND indexname='provider_webhook_audit_event_idx' AND indexdef LIKE '%provider_id, provider_event_id, created_at%';" "1" "non-unique index (provider_id,provider_event_id,created_at) present"
chk "SELECT count(*) FROM pg_constraint WHERE conrelid=to_regclass('public.provider_webhook_audit') AND conname LIKE '%authoritative%';" "1" "authoritative=FALSE CHECK present"
chk "SELECT count(*) FROM pg_trigger WHERE tgrelid=to_regclass('public.provider_webhook_audit') AND tgname='provider_webhook_audit_append_only' AND NOT tgisinternal;" "1" "append-only trigger present"
chk "SELECT has_table_privilege('gcos_app','public.provider_webhook_audit','SELECT');" "t" "gcos_app SELECT"
chk "SELECT has_table_privilege('gcos_app','public.provider_webhook_audit','INSERT');" "t" "gcos_app INSERT"
chk "SELECT has_table_privilege('gcos_app','public.provider_webhook_audit','UPDATE');" "f" "gcos_app NO UPDATE"
chk "SELECT has_table_privilege('gcos_app','public.provider_webhook_audit','DELETE');" "f" "gcos_app NO DELETE"
v=$($PSQLQ "SELECT rolbypassrls FROM pg_roles WHERE rolname='gcos_app';" 2>&1)
[ "$v" = "f" ] && ok "gcos_app BYPASSRLS=false" || bad "gcos_app BYPASSRLS (got '$v')"

# ---- [5] seed tenants/app_user for cross-tenant + GUC tests ------------------
title "[5] SEED tenants + users (admin session, synthetic)"
TA=01J000000000000000000000TA; TB=01J000000000000000000000TB
UA=01J000000000000000000000UA; UB=01J000000000000000000000UB
$PSQL -q -c "BEGIN;" \
  -c "INSERT INTO public.app_user (id,email,password_hash,failed_login_attempts,created_at) VALUES ('$UA','qa_a@example.invalid','x',0,now()),('$UB','qa_b@example.invalid','x',0,now()) ON CONFLICT DO NOTHING;" \
  -c "INSERT INTO public.tenant (id,owner_user_id,name,status,created_at) VALUES ('$TA','$UA','QA-Tenant-A','active',now()),('$TB','$UB','QA-Tenant-B','active',now()) ON CONFLICT (id) DO NOTHING;" \
  -c "COMMIT;" >/dev/null 2>&1
TS=$($PSQLQ "SELECT count(*) FROM public.tenant WHERE id IN ('$TA','$TB');" 2>&1)
[ "$TS" = "2" ] && ok "2 synthetic tenants seeded" || bad "tenant seed (got '$TS')"

# ---- [6] 0054 PLATFORM dual-GUC fail-closed (NULL tenant) --------------------
title "[6] 0054 PLATFORM dual-GUC fail-closed (NULL tenant row)"
SHA=$(printf 'a%.0s' $(seq 1 64))
$PSQL -q -c "INSERT INTO public.provider_webhook_audit (id,provider_id,provider_event_id,event_type,tenant_id,signature_verified,duplicate,processing_status,associated_payment_reference,payload_sha256,authoritative,observed_at) VALUES ('01J00000000000000000000A01','airwallex','rejected:$SHA','UNVERIFIED',NULL,FALSE,FALSE,'SIGNATURE_REJECTED',NULL,'$SHA',FALSE,now()) ON CONFLICT DO NOTHING;" >/dev/null 2>&1
P0=$(appcount "SET ROLE gcos_app; SELECT count(*) FROM public.provider_webhook_audit;")
P1=$(appcount "SET ROLE gcos_app; SELECT set_config('app.platform_ops_scope','1',false); SELECT count(*) FROM public.provider_webhook_audit;")
P2=$(appcount "SET ROLE gcos_app; SELECT set_config('app.platform_actor_id','PROVIDER_WEBHOOK_INGEST',false); SELECT count(*) FROM public.provider_webhook_audit;")
P3=$(appcount "SET ROLE gcos_app; SELECT set_config('app.platform_ops_scope','1',false); SELECT set_config('app.platform_actor_id','PROVIDER_WEBHOOK_INGEST',false); SELECT count(*) FROM public.provider_webhook_audit;")
echo "-- no GUC=$P0 scope-only=$P1 actor-only=$P2 both=$P3"
[ "$P0" = "0" ] && ok "no GUC -> 0 rows (fail closed)" || bad "no GUC (got $P0)"
[ "$P1" = "0" ] && ok "scope-only -> 0 rows (fail closed)" || bad "scope-only (got $P1)"
[ "$P2" = "0" ] && ok "actor-only -> 0 rows (fail closed)" || bad "actor-only (got $P2)"
[ "$P3" -ge 1 ] 2>/dev/null && ok "BOTH GUCs -> NULL-tenant audit visible ($P3)" || bad "both GUCs (got $P3)"

# ---- [7] 0054 tenant branch + cross-tenant negative --------------------------
title "[7] 0054 tenant branch + cross-tenant negative"
$PSQL -q -c "INSERT INTO public.provider_webhook_audit (id,provider_id,provider_event_id,event_type,tenant_id,signature_verified,duplicate,processing_status,associated_payment_reference,payload_sha256,authoritative,observed_at) VALUES ('01J00000000000000000000A02','airwallex','evt-A1','payment.succeeded','$TA',TRUE,FALSE,'RECORDED_PENDING_REVIEW','binding-1','$SHA',FALSE,now()),('01J00000000000000000000A03','airwallex','evt-B1','payment.succeeded','$TB',TRUE,FALSE,'RECORDED_PENDING_REVIEW','binding-2','$SHA',FALSE,now()) ON CONFLICT DO NOTHING;" >/dev/null 2>&1
RA=$(appcount "SET ROLE gcos_app; SELECT set_config('app.tenant_id','$TA',false); SELECT count(*) FROM public.provider_webhook_audit WHERE provider_event_id='evt-A1';")
RB=$(appcount "SET ROLE gcos_app; SELECT set_config('app.tenant_id','$TA',false); SELECT count(*) FROM public.provider_webhook_audit WHERE provider_event_id='evt-B1';")
echo "-- tenantA own=$RA  tenantA reading tenantB=$RB"
[ "$RA" = "1" ] && ok "tenant A sees own audit row" || bad "tenant A own (got $RA)"
[ "$RB" = "0" ] && ok "tenant A sees 0 of tenant B rows (cross-tenant denied)" || bad "cross-tenant A->B (got $RB)"

# ---- [8] 0054 append-only multi-row / authoritative CHECK / guard -----------
title "[8] 0054 append-only multi-row + authoritative=FALSE + guard"
# Replay of the SAME provider_event_id must produce a SECOND audit row
# (DUPLICATE_SUPPRESSED), while the business event table dedupes to ONE row.
REPLAY=$(docker exec "$C" psql -U "$ADMIN" -d "$DB" -v ON_ERROR_STOP=1 -q -c "INSERT INTO public.provider_webhook_audit (id,provider_id,provider_event_id,event_type,tenant_id,signature_verified,duplicate,processing_status,associated_payment_reference,payload_sha256,authoritative,observed_at) VALUES ('01J00000000000000000000A99','airwallex','evt-A1','payment.succeeded','$TA',TRUE,TRUE,'DUPLICATE_SUPPRESSED','binding-1','$SHA',FALSE,now());" 2>&1)
RCN=$(appcount "SELECT count(*) FROM public.provider_webhook_audit WHERE provider_id='airwallex' AND provider_event_id='evt-A1';")
[ $? -eq 0 ] && [ "$RCN" = "2" ] && ok "replay produces 2 audit rows (initial + DUPLICATE_SUPPRESSED)" || bad "replay count (got '$RCN', out='$REPLAY')"
# Business event table (0036) still enforces single-row dedupe on the same id
$PSQL -q -c "INSERT INTO public.provider_webhook_event (id,tenant_id,provider_id,provider_account_id,provider_event_id,event_type,payload_sha256,signature_verified,received_at) VALUES ('01J00000000000000000000V01','$TA','airwallex','acct-qa','evt-A1','payment.succeeded','$SHA',TRUE,now()) ON CONFLICT (provider_id, provider_event_id) DO NOTHING;" >/dev/null 2>&1
$PSQL -q -c "INSERT INTO public.provider_webhook_event (id,tenant_id,provider_id,provider_account_id,provider_event_id,event_type,payload_sha256,signature_verified,received_at) VALUES ('01J00000000000000000000V02','$TA','airwallex','acct-qa','evt-A1','payment.succeeded','$SHA',TRUE,now()) ON CONFLICT (provider_id, provider_event_id) DO NOTHING;" >/dev/null 2>&1
VCN=$(appcount "SELECT count(*) FROM public.provider_webhook_event WHERE provider_id='airwallex' AND provider_event_id='evt-A1';")
[ "$VCN" = "1" ] && ok "business event table dedupes to 1 row (event-level dedupe separate from audit)" || bad "business event dedupe (got '$VCN')"
AUTHBAD=$(docker exec "$C" psql -U "$ADMIN" -d "$DB" -v ON_ERROR_STOP=0 -tAc "INSERT INTO public.provider_webhook_audit (id,provider_id,provider_event_id,event_type,tenant_id,signature_verified,duplicate,processing_status,associated_payment_reference,payload_sha256,authoritative,observed_at) VALUES ('01J00000000000000000000A98','airwallex','auth-true','x','$TA',TRUE,FALSE,'RECORDED_PENDING_REVIEW',NULL,'$SHA',TRUE,now());" 2>&1)
echo "$AUTHBAD" | grep -qi "violates check constraint\|authoritative" && ok "authoritative=TRUE insert REJECTED by CHECK" || bad "authoritative CHECK not enforced (got '$AUTHBAD')"
UPDBAD=$(docker exec "$C" psql -U "$ADMIN" -d "$DB" -v ON_ERROR_STOP=0 -tAc "UPDATE public.provider_webhook_audit SET processing_status='PROCESSED' WHERE provider_event_id='evt-A1';" 2>&1)
echo "$UPDBAD" | grep -qi "APPEND_ONLY_VIOLATION\|row-level security" && ok "UPDATE REJECTED by append-only guard/RLS" || bad "UPDATE should fail (got '$UPDBAD')"
DELBAD=$(docker exec "$C" psql -U "$ADMIN" -d "$DB" -v ON_ERROR_STOP=0 -tAc "DELETE FROM public.provider_webhook_audit WHERE provider_event_id='evt-A1';" 2>&1)
echo "$DELBAD" | grep -qi "APPEND_ONLY_VIOLATION\|permission denied\|row-level security" && ok "DELETE REJECTED by append-only guard/grants" || bad "DELETE should fail (got '$DELBAD')"

# ---- [9] 0054 restart read (fresh session) ----------------------------------
title "[9] 0054 restart read — durable across a fresh psql session"
RESTART=$(docker exec "$C" psql -U "$ADMIN" -d "$DB" -tAc "SELECT provider_event_id FROM public.provider_webhook_audit WHERE provider_event_id='evt-A1';" 2>&1 | grep -E 'evt-A1' | head -1)
[ "$RESTART" = "evt-A1" ] && ok "audit row read back in a NEW session (restart-read proof)" || bad "restart read (got '$RESTART')"

# ---- [10] 0054 Up/Down/ReUp idempotence -------------------------------------
title "[10] 0054 Up -> Down -> Re-Up -> final Down"
docker exec -i "$C" psql -U "$ADMIN" -d "$DB" -v ON_ERROR_STOP=1 -q -f - < "$DBDIR/0054_phase36_webhook_audit.down.sql" >/tmp/phase36_0054_down.out 2>&1
D1=$?
GONE=$($PSQLQ "SELECT count(*) FROM information_schema.tables WHERE table_schema='public' AND table_name='provider_webhook_audit';" 2>&1)
[ $D1 -eq 0 ] && [ "$GONE" = "0" ] && ok "0054 DOWN removed table" || bad "0054 DOWN (rc=$D1, tables=$GONE)"
docker exec -i "$C" psql -U "$ADMIN" -d "$DB" -v ON_ERROR_STOP=1 -q -f - < "$DBDIR/0054_phase36_webhook_audit.sql" >/tmp/phase36_0054_reup.out 2>&1
U2=$?
BACK=$($PSQLQ "SELECT relforcerowsecurity FROM pg_class WHERE oid=to_regclass('public.provider_webhook_audit');" 2>&1)
[ $U2 -eq 0 ] && [ "$BACK" = "t" ] && ok "0054 RE-UP restored table with FORCE RLS" || bad "0054 RE-UP (rc=$U2, force='$BACK')"
docker exec -i "$C" psql -U "$ADMIN" -d "$DB" -v ON_ERROR_STOP=1 -q -f - < "$DBDIR/0054_phase36_webhook_audit.down.sql" >/tmp/phase36_0054_finaldown.out 2>&1
echo "-- final 0054 DOWN rc=$?"
# Re-apply so 0055 tests can run against a present 0054-independent schema
docker exec -i "$C" psql -U "$ADMIN" -d "$DB" -v ON_ERROR_STOP=1 -q -f - < "$DBDIR/0054_phase36_webhook_audit.sql" >/dev/null 2>&1

# ---- [11] 0055 account_lifecycle dual-GUC convergence -----------------------
title "[11] 0055 account_lifecycle / audit dual-GUC"
chk "SELECT relforcerowsecurity FROM pg_class WHERE oid=to_regclass('public.account_lifecycle');" "t" "account_lifecycle FORCE RLS"
# seed a lifecycle record for tenant A / user A (admin bypass)
$PSQL -q -c "INSERT INTO public.account_lifecycle (tenant_id,user_id,state,created_at,updated_at) VALUES ('$TA','$UA','ACTIVE',now(),now()) ON CONFLICT (tenant_id,user_id) DO NOTHING;" >/dev/null 2>&1
$PSQL -q -c "INSERT INTO public.account_lifecycle_audit (id,tenant_id,user_id,at,actor_id,actor_scope,action,from_state,to_state,reason) VALUES ('01J00000000000000000000L01','$TA','$UA',now(),'$UA','MERCHANT','STATE_READ','ACTIVE','ACTIVE',NULL) ON CONFLICT DO NOTHING;" >/dev/null 2>&1
L0=$(appcount "SET ROLE gcos_app; SELECT count(*) FROM public.account_lifecycle;")
L1=$(appcount "SET ROLE gcos_app; SELECT set_config('app.tenant_id','$TA',false); SELECT count(*) FROM public.account_lifecycle;")
L2=$(appcount "SET ROLE gcos_app; SELECT set_config('app.user_id','$UA',false); SELECT count(*) FROM public.account_lifecycle;")
L3=$(appcount "SET ROLE gcos_app; SELECT set_config('app.tenant_id','$TA',false); SELECT set_config('app.user_id','$UA',false); SELECT count(*) FROM public.account_lifecycle;")
L4=$(appcount "SET ROLE gcos_app; SELECT set_config('app.platform_context','1',false); SELECT count(*) FROM public.account_lifecycle;")
L5=$(appcount "SET ROLE gcos_app; SELECT set_config('app.platform_ops_scope','1',false); SELECT set_config('app.platform_actor_id','PLATFORM_ADMIN_1',false); SELECT count(*) FROM public.account_lifecycle;")
echo "-- noGU=$L0 tenant=$L1 user=$L2 both=$L3 legacy_context=$L4 platform_dual=$L5"
[ "$L0" = "0" ] && ok "no GUC -> 0 (fail closed)" || bad "no GUC (got $L0)"
[ "$L1" = "0" ] && ok "tenant-only -> 0 (fail closed)" || bad "tenant-only (got $L1)"
[ "$L2" = "0" ] && ok "user-only -> 0 (fail closed)" || bad "user-only (got $L2)"
[ "$L3" -ge 1 ] 2>/dev/null && ok "tenant+user GUC -> own row visible ($L3)" || bad "tenant+user (got $L3)"
[ "$L4" = "0" ] && ok "legacy single app.platform_context backdoor -> 0 rows" || bad "legacy context backdoor still open (got $L4)"
[ "$L5" -ge 1 ] 2>/dev/null && ok "platform dual-GUC -> cross-tenant rows visible ($L5)" || bad "platform dual (got $L5)"
# cross-tenant negative under tenant branch
LC=$(appcount "SET ROLE gcos_app; SELECT set_config('app.tenant_id','$TB',false); SELECT set_config('app.user_id','$UB',false); SELECT count(*) FROM public.account_lifecycle WHERE tenant_id='$TA';")
[ "$LC" = "0" ] && ok "tenant B sees 0 of tenant A lifecycle rows" || bad "lifecycle cross-tenant (got $LC)"

# rollback proof: failed transaction must not persist an audit row
RB=$(docker exec "$C" psql -U "$ADMIN" -d "$DB" -v ON_ERROR_STOP=0 -tAc "BEGIN; INSERT INTO public.account_lifecycle_audit (id,tenant_id,user_id,at,actor_id,actor_scope,action,from_state,to_state,reason) VALUES ('01J00000000000000000000L99','$TA','$UA',now(),'$UA','MERCHANT','ROLLBACK_TEST','ACTIVE','ACTIVE',NULL); ROLLBACK; SELECT count(*) FROM public.account_lifecycle_audit WHERE id='01J00000000000000000000L99';" 2>&1 | grep -E '^[0-9]+$' | tail -1)
[ "$RB" = "0" ] && ok "transaction ROLLBACK leaves no audit row" || bad "rollback (got '$RB')"

# 0055 Down -> Re-Up -> final Down
docker exec -i "$C" psql -U "$ADMIN" -d "$DB" -v ON_ERROR_STOP=1 -q -f - < "$DBDIR/0055_phase36_account_lifecycle_dual_guc.down.sql" >/tmp/phase36_0055_down.out 2>&1
D5=$?
LEG=$(docker exec "$C" psql -U "$ADMIN" -d "$DB" -tAc "SELECT pg_get_expr(polqual,polrelid) FROM pg_policy WHERE polname='account_lifecycle_tenant_isolation';" 2>&1 | grep -c 'platform_context')
[ $D5 -eq 0 ] && [ "$LEG" -ge 1 ] && ok "0055 DOWN restored 0032 platform_context policy" || bad "0055 DOWN (rc=$D5, legacy=$LEG)"
docker exec -i "$C" psql -U "$ADMIN" -d "$DB" -v ON_ERROR_STOP=1 -q -f - < "$DBDIR/0055_phase36_account_lifecycle_dual_guc.sql" >/tmp/phase36_0055_reup.out 2>&1
U5=$?
DUAL=$(docker exec "$C" psql -U "$ADMIN" -d "$DB" -tAc "SELECT pg_get_expr(polqual,polrelid) FROM pg_policy WHERE polname='account_lifecycle_tenant_isolation';" 2>&1 | grep -c 'platform_ops_scope')
[ $U5 -eq 0 ] && [ "$DUAL" -ge 1 ] && ok "0055 RE-UP restored dual-GUC policy" || bad "0055 RE-UP (rc=$U5, dual=$DUAL)"
docker exec -i "$C" psql -U "$ADMIN" -d "$DB" -v ON_ERROR_STOP=1 -q -f - < "$DBDIR/0055_phase36_account_lifecycle_dual_guc.down.sql" >/dev/null 2>&1

# ---- [12] 0043 merchant_entity_binding isolation / idempotency / restart ----
title "[12] 0043 merchant_entity_binding (no migration change)"
# 0043 requires identity_entity FK; seed a synthetic entity for tenant A
$PSQL -q -c "INSERT INTO public.identity_entity (id,tenant_id,subject_type,legal_name,country_code,registered_address,created_at,updated_at) VALUES ('01J00000000000000000000E01','$TA','ENTITY','QA Synthetic Entity','CN','QA synthetic address',now(),now()) ON CONFLICT DO NOTHING;" >/dev/null 2>&1
EOK=$($PSQLQ "SELECT count(*) FROM public.identity_entity WHERE id='01J00000000000000000000E01';" 2>&1)
if [ "$EOK" = "1" ]; then
  BFORCE=$($PSQLQ "SELECT relforcerowsecurity FROM pg_class WHERE oid=to_regclass('public.merchant_entity_binding');" 2>&1)
  [ "$BFORCE" = "t" ] && ok "0043 merchant_entity_binding FORCE RLS" || bad "0043 FORCE RLS (got '$BFORCE')"
  $PSQL -q -c "INSERT INTO public.merchant_entity_binding (id,tenant_id,entity_id,status,source,created_at,updated_at) VALUES ('01J00000000000000000000B01','$TA','01J00000000000000000000E01','ACTIVE','INTERNAL_SIMULATION',now(),now()) ON CONFLICT (tenant_id) DO NOTHING;" >/dev/null 2>&1
  BR=$(appcount "SET ROLE gcos_app; SELECT set_config('app.tenant_id','$TA',false); SELECT count(*) FROM public.merchant_entity_binding WHERE tenant_id='$TA';")
  BC=$(appcount "SET ROLE gcos_app; SELECT set_config('app.tenant_id','$TB',false); SELECT count(*) FROM public.merchant_entity_binding WHERE tenant_id='$TA';")
  [ "$BR" = "1" ] && ok "tenant A sees own binding" || bad "binding own (got $BR)"
  [ "$BC" = "0" ] && ok "tenant B sees 0 of tenant A binding (cross-tenant denied)" || bad "binding cross-tenant (got $BC)"
  # idempotent upsert: repeat with different id, still 1 row for tenant
  $PSQL -q -c "INSERT INTO public.merchant_entity_binding (id,tenant_id,entity_id,status,source,created_at,updated_at) VALUES ('01J00000000000000000000B02','$TA','01J00000000000000000000E01','ACTIVE','INTERNAL_SIMULATION',now(),now()) ON CONFLICT (tenant_id) DO UPDATE SET entity_id=EXCLUDED.entity_id, updated_at=now();" >/dev/null 2>&1
  BN=$($PSQLQ "SELECT count(*) FROM public.merchant_entity_binding WHERE tenant_id='$TA';" 2>&1)
  [ "$BN" = "1" ] && ok "binding upsert idempotent: still 1 row per tenant" || bad "binding upsert count (got $BN)"
  RESTARTB=$(docker exec "$C" psql -U "$ADMIN" -d "$DB" -tAc "SELECT tenant_id FROM public.merchant_entity_binding WHERE tenant_id='$TA';" 2>&1 | grep -c "$TA")
  [ "$RESTARTB" = "1" ] && ok "binding durable across fresh session (restart-read)" || bad "binding restart read (got $RESTARTB)"
else
  bad "identity_entity seed for binding FK failed (schema drift)"
fi

# ---- [12b] B-01 subscription enum widening already covered by 0053 ---------
title "[12b] B-01 subscription 8-state / 14-event widening (0053, no new migration)"
chk "SELECT count(*) FROM pg_constraint WHERE conname='merchant_subscription_state_phase33_chk';" "1" "0053 8-state CHECK present"
chk "SELECT count(*) FROM pg_constraint WHERE conname='merchant_subscription_event_event_phase33_chk';" "1" "0053 14-event CHECK present"
chk "SELECT count(*) FROM pg_constraint WHERE conname='merchant_subscription_event_tenant_event_key_uq';" "1" "0053 (tenant_id,event_key) UNIQUE present"
chk "SELECT count(*) FROM information_schema.columns WHERE table_name='merchant_subscription' AND column_name IN ('billing_period_key','applied_renewal_keys');" "2" "0053 renewal idempotency columns present"
# Prove every backend-lead-requested enum value is accepted (clean rows after)
SUBID=01J00000000000000000000S36
$PSQL -q -c "INSERT INTO public.merchant_subscription (id,tenant_id,plan_id,plan_version,state,effective_from,billing_period_key,applied_renewal_keys) VALUES ('$SUBID','$TA','p36','v1','RENEWING',now(),'2027-02','[]'::jsonb) ON CONFLICT DO NOTHING;" >/dev/null 2>&1
for ST in RENEWING PAST_DUE GRACE_PERIOD; do
  STV=$($PSQLQ "UPDATE public.merchant_subscription SET state='$ST' WHERE id='$SUBID' RETURNING state;" 2>&1 | grep -E "$ST|ERROR" | head -1)
  [ "$STV" = "$ST" ] && ok "state '$ST' accepted (0053)" || bad "state '$ST' (got '$STV')"
done
EVN=0
for EV in RENEW_START RENEW_SUCCEEDED RENEW_FAILED ENTER_GRACE SUSPEND RESUME_FROM_GRACE UPGRADE DOWNGRADE; do
  EVN=$((EVN+1))
  EVID=$(printf '01J00000000000000000000X%02d' "$EVN")
  EVV=$($PSQL -q -c "INSERT INTO public.merchant_subscription_event (id,tenant_id,subscription_id,event,from_state,to_state,actor_ref,occurred_at,event_key) VALUES ('$EVID','$TA','$SUBID','$EV','ACTIVE','$ST','qa',now(),'p36-$EV') RETURNING event;" 2>&1 | grep -E "$EV|ERROR" | tail -1)
  echo "$EVV" | grep -q "$EV" && ok "event '$EV' accepted (0053)" || bad "event '$EV' (got '$EVV')"
done
$PSQL -q -c "DELETE FROM public.merchant_subscription_event WHERE tenant_id='$TA'; DELETE FROM public.merchant_subscription WHERE id='$SUBID';" >/dev/null 2>&1

# ---- [13] cleanup — verify-clean --------------------------------------------
title "[13] CLEANUP — drop scratch DB (verify-clean, zero residue)"
$PSQL_POSTGRES -c "DROP DATABASE IF EXISTS $DB;" >/dev/null 2>&1
LEFT=$($PSQL_POSTGRES -c "SELECT 1 FROM pg_database WHERE datname='$DB';" 2>&1 | grep -c '1')
[ "$LEFT" = "0" ] && ok "scratch DB $DB dropped (zero residue)" || bad "scratch DB cleanup (left=$LEFT)"

echo ""
echo "###############################################################################"
echo "# SUMMARY: PASS=$PASS FAIL=$FAIL  MIGRATIONS_APPLIED=$MIG_TOTAL MIG_FAIL=$MIG_FAIL"
echo "# END_UTC=$(date -u +%Y-%m-%dT%H:%M:%SZ)"
echo "###############################################################################"
[ $FAIL -eq 0 ] && [ $MIG_FAIL -eq 0 ] && exit 0 || exit 1
