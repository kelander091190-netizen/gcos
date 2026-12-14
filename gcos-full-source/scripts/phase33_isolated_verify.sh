#!/usr/bin/env bash
# GCOS Phase33 / F组 — isolated PG16 full migration + security/RLS verification.
# ---------------------------------------------------------------------------
# ISOLATION CONTRACT (hard):
#   * Runs ONLY against a dedicated local container (default: gcos-phase33-migverify-pg16)
#     and a scratch database gcos_full_mig_verify_009.
#   * NEVER connects to production, NEVER touches the authoritative migration
#     ledger (V2 Phase B = NOT AUTHORIZED). No registration / no APPLIED writes.
#   * Final step drops the scratch DB and leaves zero residue (verify-clean).
#   * All migration files are read from the authoritative E: workspace.
#
# WHAT IT VERIFIES:
#   1. Correct ordered application of ALL migrations 0001..0052 (incl. C group 0052).
#      Special order constraints encoded: 0013 base before its .patch; 0014a guard
#      fix before 0014_cart; harness role gcos_test_app bootstrapped at cluster level.
#   2. Structural: expected tables exist; numeric-minor money columns; no float money.
#   3. RLS: FORCE ROW LEVEL SECURITY on tenant-scoped tables and fee_snapshot.
#   4. gcos_app has NO BYPASSRLS; migadmin (admin) is the only bypass role used.
#   5. Dual-GUC fail-closed on fee_snapshot PLATFORM branch (0052):
#        - no GUC        -> 0 rows visible (fail closed)
#        - scope only    -> 0 rows visible (fail closed)
#        - actor only    -> 0 rows visible (fail closed)
#        - BOTH GUCs     -> insert/select OK
#   6. Cross-tenant negative query: tenant A cannot see tenant B rows.
#   7. Append-only grants: gcos_app has no UPDATE/DELETE on fee_snapshot.
#   8. 0052 Up -> Down -> Re-Up -> final Down idempotence.
#   9. 0053 subscription lifecycle: 8-state / 13-event CHECK widening,
#        renewal metadata columns, (tenant_id,event_key) idempotency UNIQUE,
#        FORCE RLS + tenant fail-closed, Down/Re-Up; verify-clean.
#
# USAGE:
#   bash scripts/phase33_isolated_verify.sh 2>&1 | tee <evidence-log>
# Exit code 0 = all checks passed; non-zero = at least one check failed.
# ---------------------------------------------------------------------------
set +e

WS="/e/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127"
DBDIR="$WS/infrastructure/db"
C="${PGCONTAINER:-gcos-phase33-migverify-pg16}"
ADMIN="${PGADMIN:-migadmin}"
DB="gcos_full_mig_verify_009"
PSQL="docker exec $C psql -U $ADMIN -d $DB -v ON_ERROR_STOP=1"
PSQLQ="docker exec $C psql -U $ADMIN -d $DB -tAc"
PSQL_POSTGRES="docker exec $C psql -U $ADMIN -d postgres -v ON_ERROR_STOP=1"

PASS=0; FAIL=0
ok(){ echo "  [PASS] $1"; PASS=$((PASS+1)); }
bad(){ echo "  [FAIL] $1"; FAIL=$((FAIL+1)); }
title(){ echo ""; echo "===== $1 ====="; }

echo "###############################################################################"
echo "# GCOS PHASE33 ISOLATED PG16 MIGRATION + SECURITY/RLS VERIFICATION"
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
  echo "-- starting dedicated container $C"
  docker run -d --name "$C" \
    -e POSTGRES_USER="$ADMIN" -e POSTGRES_PASSWORD="migadmin_dev_only" \
    -e POSTGRES_DB=postgres postgres:16.6 >/dev/null
fi
for i in $(seq 1 30); do
  docker exec "$C" pg_isready -U "$ADMIN" -d postgres >/dev/null 2>&1 && break
  sleep 1
done
if docker exec "$C" pg_isready -U "$ADMIN" -d postgres >/dev/null 2>&1; then
  ok "container $C ready"
else
  echo "  [FAIL] container not ready — ABORT"; exit 97; fi
echo "-- server: $(docker exec "$C" psql -U "$ADMIN" -d postgres -tAc "SELECT split_part(version(),',',1);" 2>&1)"

# ---- [1] bootstrap harness role (cluster-level, not a migration) ------------
title "[1] BOOTSTRAP harness role gcos_test_app (NOLOGIN NOBYPASSRLS)"
$PSQL_POSTGRES -c "DO \$\$ BEGIN IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname='gcos_test_app') THEN CREATE ROLE gcos_test_app NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE; END IF; END \$\$;" >/dev/null 2>&1
BT=$(docker exec "$C" psql -U "$ADMIN" -d postgres -tAc "SELECT rolbypassrls FROM pg_roles WHERE rolname='gcos_test_app';" 2>&1)
[ "$BT" = "f" ] && ok "gcos_test_app bootstrapped, bypassrls=f" || bad "gcos_test_app bootstrap (got '$BT')"

# ---- [2] fresh scratch DB -----------------------------------------------------
title "[2] CREATE fresh scratch DB $DB"
$PSQL_POSTGRES -c "DROP DATABASE IF EXISTS $DB;" -c "CREATE DATABASE $DB;" >/dev/null 2>&1
[ $? -eq 0 ] && ok "fresh DB $DB created" || { bad "DB create"; exit 96; }

# ---- [3] ordered migrations ---------------------------------------------------
title "[3] APPLY ALL migrations 0001..0052 in correct order"
# Order key: numeric prefix, then rank. Special constraints:
#   - 0013_quote_fee  (rank 0) before 0013_quote_access_write.patch (rank 1)
#   - 0014a_cart_guard_fix (mapped to prefix 0013 rank 2) before 0014_cart
# Any other *.patch.sql sorts after its base within the same prefix.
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
  docker exec -i "$C" psql -U "$ADMIN" -d "$DB" -v ON_ERROR_STOP=1 -q -f - < "$f" >/tmp/phase33_up_${bn}.out 2>&1
  rc=$?
  if [ $rc -eq 0 ]; then echo "    UP ok   $bn"; else echo "    UP FAIL $bn (rc=$rc)"; tail -4 /tmp/phase33_up_${bn}.out; MIG_FAIL=$((MIG_FAIL+1)); fi
done < "$ORDER_FILE"
[ $MIG_FAIL -eq 0 ] && ok "all $MIG_TOTAL migrations applied, 0 failures" || bad "$MIG_FAIL migration(s) failed"

# ---- [4] structural -----------------------------------------------------------
title "[4] STRUCTURAL — key tables / money types / no float money"
chk(){ local q="$1" exp="$2" label="$3"; local v=$($PSQLQ "$q" 2>&1); if [ "$v" = "$exp" ]; then ok "$label (= $v)"; else bad "$label (got '$v', expected '$exp')"; fi; }
chk "SELECT count(*) FROM information_schema.tables WHERE table_schema='public' AND table_name IN ('tenant','store','product','customer_order','payment_state','fee_snapshot');" "6" "6 key tables exist"
chk "SELECT data_type FROM information_schema.columns WHERE table_schema='public' AND table_name='fee_snapshot' AND column_name='platform_fee_minor';" "numeric" "fee_snapshot.platform_fee_minor is NUMERIC"
chk "SELECT count(*) FROM information_schema.columns WHERE table_schema='public' AND table_name='fee_snapshot' AND data_type IN ('real','double precision','money');" "0" "no float money column in fee_snapshot"
chk "SELECT count(*) FROM pg_constraint WHERE conrelid=to_regclass('public.fee_snapshot') AND contype='p' AND conname='fee_snapshot_pkey';" "1" "snapshot_key is PRIMARY KEY (append idempotence)"

# ---- [5] FORCE RLS ------------------------------------------------------------
title "[5] RLS — FORCE on tenant-scoped tables + fee_snapshot"
for t in tenant store product fee_snapshot; do
  v=$($PSQLQ "SELECT relforcerowsecurity FROM pg_class WHERE oid=to_regclass('public.$t');" 2>&1)
  [ "$v" = "t" ] && ok "FORCE RLS on $t" || bad "FORCE RLS on $t (got '$v')"
done

# ---- [6] gcos_app no BYPASSRLS ------------------------------------------------
title "[6] PRIVILEGE — gcos_app must NOT have BYPASSRLS"
v=$($PSQLQ "SELECT rolbypassrls FROM pg_roles WHERE rolname='gcos_app';" 2>&1)
[ "$v" = "f" ] && ok "gcos_app BYPASSRLS=false" || bad "gcos_app BYPASSRLS (got '$v')"
v=$($PSQLQ "SELECT rolbypassrls FROM pg_roles WHERE rolname='migadmin';" 2>&1)
echo "-- (admin migadmin BYPASSRLS=$v — cluster admin only, not used by app runtime)"

# ---- [7] append-only grants ---------------------------------------------------
title "[7] GRANTS — gcos_app SELECT+INSERT only on fee_snapshot (no UPDATE/DELETE)"
chk "SELECT has_table_privilege('gcos_app','public.fee_snapshot','SELECT');" "t" "gcos_app SELECT"
chk "SELECT has_table_privilege('gcos_app','public.fee_snapshot','INSERT');" "t" "gcos_app INSERT"
chk "SELECT has_table_privilege('gcos_app','public.fee_snapshot','UPDATE');" "f" "gcos_app NO UPDATE"
chk "SELECT has_table_privilege('gcos_app','public.fee_snapshot','DELETE');" "f" "gcos_app NO DELETE"

# ---- [8] seed tenants (as admin, bypass RLS) ---------------------------------
title "[8] SEED two tenants for cross-tenant / GUC tests (admin session)"
$PSQL -q -c "BEGIN;" \
  -c "INSERT INTO public.app_user (id,email,password_hash,failed_login_attempts,created_at) VALUES ('01J000000000000000000000UA','qa_a@example.invalid','x',0,now()) ON CONFLICT DO NOTHING;" \
  -c "INSERT INTO public.app_user (id,email,password_hash,failed_login_attempts,created_at) VALUES ('01J000000000000000000000UB','qa_b@example.invalid','x',0,now()) ON CONFLICT DO NOTHING;" \
  -c "INSERT INTO public.tenant (id,owner_user_id,name,status,created_at) VALUES
       ('01J000000000000000000000TA','01J000000000000000000000UA','QA-Tenant-A','active',now()),
       ('01J000000000000000000000TB','01J000000000000000000000UB','QA-Tenant-B','active',now())
       ON CONFLICT (id) DO NOTHING;" \
  -c "COMMIT;" >/dev/null 2>&1
TA=01J000000000000000000000TA; TB=01J000000000000000000000TB
TS=$($PSQLQ "SELECT count(*) FROM public.tenant WHERE id IN ('$TA','$TB');" 2>&1)
[ "$TS" = "2" ] && ok "2 tenants seeded (A=$TA, B=$TB)" || bad "tenant seed (got '$TS')"
# app_user column check fallback
echo "-- app_user email col: $($PSQLQ "SELECT column_name FROM information_schema.columns WHERE table_name='app_user' AND column_name='email';" 2>&1)"

# ---- [9] dual-GUC fail-closed on fee_snapshot PLATFORM branch ----------------
title "[9] 0052 DUAL-GUC fail-closed — PLATFORM rows"
# seed a PLATFORM row as admin (bypasses RLS)
$PSQL -q -c "INSERT INTO public.fee_snapshot (snapshot_key,owner_scope,policy_id,rule_version,rule_type,region,business_type,plan_id,approval_ref,original_amount_minor,platform_fee_minor,currency,calculated_at)
  VALUES ('qa-platform-00000000000000000000001','PLATFORM','pol-qa','v1','PERCENT','CN','QA','plan-qa','APPROVED-QA',10000,200,'CNY',now())
  ON CONFLICT (snapshot_key) DO NOTHING;" >/dev/null 2>&1
# helper: run SQL as gcos_app in ONE -c (all statements share one session so
# session-level GUCs set via set_config(...,false) persist for the count query).
# -tAc prints one row per statement; take the LAST non-empty line as the result.
# only pure-integer lines are counts; the final SELECT count is emitted last
appcount(){ docker exec "$C" psql -U "$ADMIN" -d "$DB" -tAc "$1" 2>&1 | grep -E '^[0-9]+$' | tail -1; }
C0=$(appcount "SET ROLE gcos_app; SELECT count(*) FROM public.fee_snapshot;")
C1=$(appcount "SET ROLE gcos_app; SELECT set_config('app.platform_ops_scope','1',false); SELECT count(*) FROM public.fee_snapshot;")
C2=$(appcount "SET ROLE gcos_app; SELECT set_config('app.platform_actor_id','01J000000000000000000000UA',false); SELECT count(*) FROM public.fee_snapshot;")
C3=$(appcount "SET ROLE gcos_app; SELECT set_config('app.platform_ops_scope','1',false); SELECT set_config('app.platform_actor_id','01J000000000000000000000UA',false); SELECT count(*) FROM public.fee_snapshot;")
echo "-- no GUC=$C0  scope-only=$C1  actor-only=$C2  both=$C3"
[ "$C0" = "0" ] && ok "no GUC -> 0 rows (fail closed)" || bad "no GUC (got $C0)"
[ "$C1" = "0" ] && ok "scope-only GUC -> 0 rows (fail closed)" || bad "scope-only (got $C1)"
[ "$C2" = "0" ] && ok "actor-only GUC -> 0 rows (fail closed)" || bad "actor-only (got $C2)"
[ "$C3" -ge 1 ] 2>/dev/null && ok "BOTH GUCs -> platform row visible ($C3)" || bad "both GUCs (got $C3)"

# insert with both GUCs must succeed (append)
INS=$(appcount "SET ROLE gcos_app; SELECT set_config('app.platform_ops_scope','1',false); SELECT set_config('app.platform_actor_id','01J000000000000000000000UA',false); INSERT INTO public.fee_snapshot (snapshot_key,owner_scope,policy_id,rule_version,rule_type,region,business_type,plan_id,approval_ref,original_amount_minor,platform_fee_minor,currency,calculated_at) VALUES ('qa-app-both-00000000000000000001','PLATFORM','pol-qa','v1','PERCENT','CN','QA','plan-qa','APPROVED-QA',5000,100,'CNY',now()); SELECT count(*) FROM public.fee_snapshot;")
[ "$INS" -ge 2 ] 2>/dev/null && ok "gcos_app INSERT with both GUCs succeeded (rows=$INS)" || bad "gcos_app INSERT with both GUCs (got '$INS')"
# insert with only scope GUC must FAIL (RLS WITH CHECK violation) — capture full output for the error text
INSBAD=$(docker exec "$C" psql -U "$ADMIN" -d "$DB" -v ON_ERROR_STOP=0 -tAc "SET ROLE gcos_app; SELECT set_config('app.platform_ops_scope','1',false); INSERT INTO public.fee_snapshot (snapshot_key,owner_scope,policy_id,rule_version,rule_type,region,business_type,plan_id,approval_ref,original_amount_minor,platform_fee_minor,currency,calculated_at) VALUES ('qa-app-bad-000000000000000000001','PLATFORM','pol-qa','v1','PERCENT','CN','QA','plan-qa','APPROVED-QA',5000,100,'CNY',now());" 2>&1)
echo "$INSBAD" | grep -qi "row-level security\|violates row" && ok "gcos_app INSERT without both GUCs REJECTED" || bad "gcos_app partial-GUC INSERT should fail (got '$INSBAD')"

# ---- [10] cross-tenant negative query ---------------------------------------
title "[10] CROSS-TENANT negative query — tenant A cannot read tenant B"
# seed per-tenant rows as admin
$PSQL -q -c "INSERT INTO public.fee_snapshot (snapshot_key,tenant_id,owner_scope,policy_id,rule_version,rule_type,region,business_type,plan_id,approval_ref,original_amount_minor,platform_fee_minor,currency,calculated_at)
  VALUES ('qa-tenantA-000000000000000000001','$TA','TENANT','pol','v1','PERCENT','CN','QA','p','APPR',1000,20,'CNY',now()),
         ('qa-tenantB-000000000000000000001','$TB','TENANT','pol','v1','PERCENT','CN','QA','p','APPR',1000,20,'CNY',now())
  ON CONFLICT (snapshot_key) DO NOTHING;" >/dev/null 2>&1
RA=$(appcount "SET ROLE gcos_app; SELECT set_config('app.tenant_id','$TA',false); SELECT count(*) FROM public.fee_snapshot WHERE tenant_id='$TB';")
RB=$(appcount "SET ROLE gcos_app; SELECT set_config('app.tenant_id','$TB',false); SELECT count(*) FROM public.fee_snapshot WHERE tenant_id='$TA';")
echo "-- tenantA reading tenantB rows=$RA ; tenantB reading tenantA rows=$RB"
[ "$RA" = "0" ] && ok "tenant A sees 0 of tenant B rows" || bad "cross-tenant A->B (got $RA)"
[ "$RB" = "0" ] && ok "tenant B sees 0 of tenant A rows" || bad "cross-tenant B->A (got $RB)"

# ---- [11] 0052 Up/Down/Re-Up idempotence -------------------------------------
title "[11] 0052 Up -> Down -> Re-Up -> final Down (idempotence)"
docker exec -i "$C" psql -U "$ADMIN" -d "$DB" -v ON_ERROR_STOP=1 -q -f - < "$DBDIR/0052_phase33_fee_rules.down.sql" >/tmp/phase33_0052_down.out 2>&1
D1=$?
GONE=$($PSQLQ "SELECT count(*) FROM information_schema.tables WHERE table_schema='public' AND table_name='fee_snapshot';" 2>&1)
[ $D1 -eq 0 ] && [ "$GONE" = "0" ] && ok "0052 DOWN removed fee_snapshot" || bad "0052 DOWN (rc=$D1, tables=$GONE)"
docker exec -i "$C" psql -U "$ADMIN" -d "$DB" -v ON_ERROR_STOP=1 -q -f - < "$DBDIR/0052_phase33_fee_rules.sql" >/tmp/phase33_0052_reup.out 2>&1
U2=$?
BACK=$($PSQLQ "SELECT relforcerowsecurity FROM pg_class WHERE oid=to_regclass('public.fee_snapshot');" 2>&1)
[ $U2 -eq 0 ] && [ "$BACK" = "t" ] && ok "0052 RE-UP restored fee_snapshot with FORCE RLS" || bad "0052 RE-UP (rc=$U2, force='$BACK')"
docker exec -i "$C" psql -U "$ADMIN" -d "$DB" -v ON_ERROR_STOP=1 -q -f - < "$DBDIR/0052_phase33_fee_rules.down.sql" >/tmp/phase33_0052_finaldown.out 2>&1
echo "-- final 0052 DOWN rc=$?"

# ---- [11b] 0053 subscription lifecycle ---------------------------------------
title "[11b] 0053 subscription lifecycle — widen / metadata / idempotency / RLS"
# structural: new columns + constraints present
chk "SELECT count(*) FROM information_schema.columns WHERE table_schema='public' AND table_name='merchant_subscription' AND column_name IN ('billing_period_key','applied_renewal_keys');" "2" "0053 renewal metadata columns present"
chk "SELECT count(*) FROM information_schema.columns WHERE table_schema='public' AND table_name='merchant_subscription_event' AND column_name='event_key';" "1" "0053 event_key column present"
chk "SELECT count(*) FROM pg_constraint WHERE conname IN ('merchant_subscription_state_phase33_chk','merchant_subscription_event_event_phase33_chk','merchant_subscription_event_from_state_phase33_chk','merchant_subscription_event_to_state_phase33_chk');" "4" "4 widened CHECK constraints present"
chk "SELECT count(*) FROM pg_constraint WHERE conname='merchant_subscription_event_tenant_event_key_uq';" "1" "(tenant_id,event_key) UNIQUE present"
# FORCE RLS still on both subscription tables
for t in merchant_subscription merchant_subscription_event; do
  v=$($PSQLQ "SELECT relforcerowsecurity FROM pg_class WHERE oid=to_regclass('public.$t');" 2>&1)
  [ "$v" = "t" ] && ok "0053 FORCE RLS on $t" || bad "0053 FORCE RLS on $t (got '$v')"
done
# legacy values preserved: original 5-state CHECK no longer present (widened)
chk "SELECT count(*) FROM pg_constraint WHERE conname='merchant_subscription_state_check';" "0" "legacy 5-state CHECK replaced (widened)"
# 8-state insert accepted (as admin)
INS8=$(docker exec "$C" psql -U "$ADMIN" -d "$DB" -tAc "INSERT INTO public.merchant_subscription (id,tenant_id,plan_id,plan_version,state,effective_from,billing_period_key,applied_renewal_keys) VALUES ('01J00000000000000000000S01','$TA','p','v1','RENEWING',now(),'2027-01',JSON_BUILD_ARRAY('EVT_1')::jsonb) RETURNING state;" 2>&1 | grep -E 'RENEWING|ERROR' | head -1)
[ "$INS8" = "RENEWING" ] && ok "new state RENEWING accepted" || bad "new state RENEWING (got '$INS8')"
# 13-event insert accepted + event-level idempotency (replay rejected)
EV1=$(docker exec "$C" psql -U "$ADMIN" -d "$DB" -tAc "INSERT INTO public.merchant_subscription_event (id,tenant_id,subscription_id,event,from_state,to_state,actor_ref,occurred_at,event_key) VALUES ('01J00000000000000000000E01','$TA','01J00000000000000000000S01','RENEW_SUCCEEDED','RENEWING','ACTIVE','qa',now(),'EVT_1') RETURNING event;" 2>&1 | grep -E 'RENEW_SUCCEEDED|ERROR' | head -1)
[ "$EV1" = "RENEW_SUCCEEDED" ] && ok "new event RENEW_SUCCEEDED accepted" || bad "new event (got '$EV1')"
REPLAY=$(docker exec "$C" psql -U "$ADMIN" -d "$DB" -tAc "INSERT INTO public.merchant_subscription_event (id,tenant_id,subscription_id,event,from_state,to_state,actor_ref,occurred_at,event_key) VALUES ('01J00000000000000000000E02','$TA','01J00000000000000000000S01','RENEW_SUCCEEDED','RENEWING','ACTIVE','qa',now(),'EVT_1');" 2>&1)
echo "$REPLAY" | grep -qi "duplicate key\|unique constraint" && ok "event_key replay REJECTED (idempotent)" || bad "event_key replay not rejected (got '$REPLAY')"
# cross-tenant negative on subscription (tenant B cannot see tenant A subscription)
RSUB=$(docker exec "$C" psql -U "$ADMIN" -d "$DB" -tAc "SET ROLE gcos_app; SELECT set_config('app.tenant_id','$TB',false); SELECT count(*) FROM public.merchant_subscription WHERE tenant_id='$TA';" 2>&1 | grep -E '^[0-9]+$' | tail -1)
[ "$RSUB" = "0" ] && ok "0053 cross-tenant: tenant B sees 0 of tenant A subscriptions" || bad "0053 cross-tenant (got '$RSUB')"
# clean rows so DOWN can restore 5-state CHECK (fail-closed by design)
docker exec "$C" psql -U "$ADMIN" -d "$DB" -q -c "DELETE FROM public.merchant_subscription_event WHERE tenant_id='$TA'; DELETE FROM public.merchant_subscription WHERE tenant_id='$TA';" >/dev/null 2>&1
# Down -> Re-Up -> final Down
docker exec -i "$C" psql -U "$ADMIN" -d "$DB" -v ON_ERROR_STOP=1 -q -f - < "$DBDIR/0053_phase33_subscription_lifecycle.down.sql" >/tmp/phase33_0053_down.out 2>&1
D3=$?
REST5=$($PSQLQ "SELECT count(*) FROM pg_constraint WHERE conname='merchant_subscription_state_check';" 2>&1)
[ $D3 -eq 0 ] && [ "$REST5" = "1" ] && ok "0053 DOWN restored 5-state CHECK" || bad "0053 DOWN (rc=$D3, restored5=$REST5)"
docker exec -i "$C" psql -U "$ADMIN" -d "$DB" -v ON_ERROR_STOP=1 -q -f - < "$DBDIR/0053_phase33_subscription_lifecycle.sql" >/tmp/phase33_0053_reup.out 2>&1
U3=$?
REUP8=$($PSQLQ "SELECT count(*) FROM pg_constraint WHERE conname='merchant_subscription_state_phase33_chk';" 2>&1)
[ $U3 -eq 0 ] && [ "$REUP8" = "1" ] && ok "0053 RE-UP restored 8-state CHECK" || bad "0053 RE-UP (rc=$U3, reup8=$REUP8)"
docker exec -i "$C" psql -U "$ADMIN" -d "$DB" -v ON_ERROR_STOP=1 -q -f - < "$DBDIR/0053_phase33_subscription_lifecycle.down.sql" >/tmp/phase33_0053_finaldown.out 2>&1
echo "-- final 0053 DOWN rc=$?"

# ---- [12] cleanup — verify-clean ---------------------------------------------
title "[12] CLEANUP — drop scratch DB (verify-clean, zero residue)"
$PSQL_POSTGRES -c "DROP DATABASE IF EXISTS $DB;" >/dev/null 2>&1
LEFT=$($PSQL_POSTGRES -c "SELECT 1 FROM pg_database WHERE datname='$DB';" 2>&1 | grep -c '1')
[ "$LEFT" = "0" ] && ok "scratch DB $DB dropped (zero residue)" || bad "scratch DB cleanup (left=$LEFT)"

# ---- summary ------------------------------------------------------------------
echo ""
echo "###############################################################################"
echo "# SUMMARY: PASS=$PASS FAIL=$FAIL  MIGRATIONS_APPLIED=$MIG_TOTAL MIG_FAIL=$MIG_FAIL"
echo "# END_UTC=$(date -u +%Y-%m-%dT%H:%M:%SZ)"
echo "###############################################################################"
[ $FAIL -eq 0 ] && [ $MIG_FAIL -eq 0 ] && exit 0 || exit 1
