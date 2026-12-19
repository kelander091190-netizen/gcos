#!/usr/bin/env bash
# GCOS-POST-PUSH-AUDIT-EVIDENCE-CLOSURE-003 / P0-3.2
# Isolated PG16 + REAL HTTP verification of SELLER-side account-closure
# prerequisites. No business source changes. No production DB. No irreversible
# account deletion. Fixtures only in scratch DB gcos_closure003_http.
set +e
WS="/e/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127"
CLONE="<USER_HOME>/gcos_git_work/gcos_remediation_clone"
C="${PGCONTAINER:-gcos-phaseE-remediation-pg16}"
DB="${VERIFY_DB:-gcos_closure003_http}"
PORT="${CLOSURE003_PORT:-3191}"
BASE="http://127.0.0.1:$PORT/api/v1"
EV="$WS/docs/internal-readiness/final-internal-completion/evidence"
EVPREFIX="ACCOUNT_CLOSURE_003_HTTP_"
mkdir -p "$EV"
RUNLOG="$EV/${EVPREFIX}run.log"
exec > >(tee "$RUNLOG") 2>&1

id26(){ local s="$1"; while [ ${#s} -lt 26 ]; do s="${s}0"; done; printf '%s' "${s:0:26}"; }
ono(){ local s; s=$(echo "$1" | tr a-z A-Z | sed 's/[^A-Z0-9]/X/g' | cut -c1-8); while [ ${#s} -lt 8 ]; do s="${s}X"; done; printf 'GC-20261218-%s' "$s"; }
flushredis(){ docker exec gcos-phaseE-remediation-redis redis-cli FLUSHDB >/dev/null 2>&1; }
errcode(){ node -e "try{const d=JSON.parse(require('fs').readFileSync(process.argv[1],'utf8'));console.log(d.error&&d.error.code||'NO_CODE')}catch(e){console.log('NO_JSON')}" "$1" 2>/dev/null; }
sql(){ docker exec -i "$C" psql -U migadmin -d "$DB" -v ON_ERROR_STOP=1 -q -tA -F '|' 2>&1; }
uid_of(){ docker exec -i "$C" psql -U migadmin -d "$DB" -q -tA -c "SELECT id FROM public.app_user WHERE email='$1';" 2>/dev/null | head -1; }
tid_of(){ docker exec -i "$C" psql -U migadmin -d "$DB" -q -tA -c "SELECT id FROM public.tenant WHERE owner_user_id='$1' AND deleted_at IS NULL ORDER BY created_at DESC LIMIT 1;" 2>/dev/null | head -1; }

PASS=0; FAIL=0
ok(){ echo "[PASS] $1"; PASS=$((PASS+1)); }
bad(){ echo "[FAIL] $1"; FAIL=$((FAIL+1)); }
chk(){ local n="$1" exp_http="$2" exp_code="$3"; local gh gc; gh=$(cat "$EV/${EVPREFIX}${n}.status"); gc=$(errcode "$EV/${EVPREFIX}${n}.body");
  if [ "$gh" = "$exp_http" ] && [ "$gc" = "$exp_code" ]; then ok "$n HTTP=$gh code=$gc (expected $exp_http/$exp_code)";
  else bad "$n HTTP=$gh code=$gc (expected $exp_http/$exp_code) body=$(head -c 220 "$EV/${EVPREFIX}${n}.body" | tr -d '\n')"; fi; }

AUTH_TOKEN=""
settok(){ local n="$1"; AUTH_TOKEN=$(grep -o 'gcos_session=[^;]*' "$EV/${EVPREFIX}${n}_register.headers" 2>/dev/null | head -1 | cut -d= -f2); }
req(){ local n="$1" method="$2" url="$3" jar="$4" body="$5"
  { echo "# REQUEST $(date -u +%FT%TZ)"; echo "curl -X $method $url"; [ -n "$AUTH_TOKEN" ] && echo "Cookie: gcos_session=<redacted>"; [ -n "$body" ] && [ "$body" != "-" ] && echo "Body: $body"; } > "$EV/${EVPREFIX}${n}.request.txt"
  local -a args=(-sS -D "$EV/${EVPREFIX}${n}.headers" -o "$EV/${EVPREFIX}${n}.body" -w '%{http_code}' -X "$method" -H 'Accept: application/json')
  [ -n "$body" ] && [ "$body" != "-" ] && args+=(-H 'Content-Type: application/json' -d "$body")
  [ -n "$AUTH_TOKEN" ] && args+=(-H "Cookie: gcos_session=$AUTH_TOKEN")
  local code; code=$(curl "${args[@]}" "$url" 2>"$EV/${EVPREFIX}${n}.curlerr")
  echo "$code" > "$EV/${EVPREFIX}${n}.status"
  echo "REQ $n $method -> HTTP $code code=$(errcode "$EV/${EVPREFIX}${n}.body")"
}

mk_fixture(){ # $1=name $2=tid $3=uid $4=email $5=kind
  local n="$1" T="$2" U="$3" E="$4" K="$5"
  local ST PR OR IT SP SO RF AP RA ONO1 ONO2 ONOS
  ST=$(id26 "CL${n}ST"); PR=$(id26 "CL${n}PR"); OR=$(id26 "CL${n}OR"); IT=$(id26 "CL${n}IT")
  SP=$(id26 "CL${n}SP"); SO=$(id26 "CL${n}SO"); RF=$(id26 "CL${n}RF"); AP=$(id26 "CL${n}AP"); RA=$(id26 "CL${n}RA")
  ONO1=$(ono "${n}a1"); ONO2=$(ono "${n}a2"); ONOS=$(ono "${n}sv")
  {
    echo "-- isolated fixture $n kind=$K tenant=$T user=$U email=$E  $(date -u +%FT%TZ)"
    echo "-- store/product + a CANCELLED anchor order (buyer=external, never the merchant) to satisfy FKs without opening obligations"
    echo "INSERT INTO public.store(id,tenant_id,name,slug,is_public) VALUES ('$ST','$T','CL003 $n Store','cl003-$(echo "$n"|tr A-Z a-z)-store',false) ON CONFLICT (id) DO NOTHING;"
    echo "INSERT INTO public.product(id,tenant_id,store_id,name,amount_minor,pricing_currency,type,status) VALUES ('$PR','$T','$ST','CL003 $n Product',1000,'USD','digital','active') ON CONFLICT (id) DO NOTHING;"
  } > "$EV/${EVPREFIX}${n}.fixture.sql"
  # CANCELLED anchor order: 'cancelled' is a terminal status -> not an open order obligation; buyer != merchant
  echo "INSERT INTO public.customer_order(id,tenant_id,order_no,store_id,product_id,status,buyer_email,amount_minor,pricing_currency,product_name_snapshot,is_mock_payment) VALUES ('$OR','$T','$ONO1','$ST','$PR','cancelled','ext-buyer-cl003@example.test',1000,'USD','CL003 $n Product',true) ON CONFLICT (id) DO NOTHING;" >> "$EV/${EVPREFIX}${n}.fixture.sql"
  case "$K" in
    seller_orders)
      echo "INSERT INTO public.customer_order(id,tenant_id,order_no,store_id,product_id,status,buyer_email,amount_minor,pricing_currency,product_name_snapshot,is_mock_payment) VALUES ('$(id26 "CL${n}O2")','$T','$ONO2','$ST','$PR','pending_payment','ext-buyer-cl003@example.test',1000,'USD','CL003 $n Product',true) ON CONFLICT (id) DO NOTHING;" >> "$EV/${EVPREFIX}${n}.fixture.sql";;
    seller_refunds)
      echo "INSERT INTO public.order_item(id,tenant_id,order_id,product_id,product_name,amount_minor,pricing_currency) VALUES ('$IT','$T','$OR','$PR','CL003 $n Product',1000,'USD') ON CONFLICT (id) DO NOTHING;" >> "$EV/${EVPREFIX}${n}.fixture.sql"
      echo "INSERT INTO public.refund_request(refund_id,tenant_id,order_id,order_item_id,order_no,product_id,buyer_ref,amount_minor,principal_minor,currency,reason,status,idempotency_key,refund_increment_minor,quote_snapshot_jsonb,is_mock_refund) VALUES ('$RF','$T','$OR','$IT','$ONO1','$PR','ext-buyer-ref-cl003',1000,1000,'USD','isolated fixture pending refund','REQUESTED','cl003-$n-refund',1000,'{}'::jsonb,true) ON CONFLICT (refund_id) DO NOTHING;" >> "$EV/${EVPREFIX}${n}.fixture.sql";;
    seller_disputes)
      echo "INSERT INTO public.ops_dispute(id,order_no,tenant_id,buyer_ref,reason,status) VALUES ('$(id26 "CL${n}DS")','$ONO1','$T','ext-buyer-ref-cl003','isolated fixture open dispute','OPEN') ON CONFLICT (id) DO NOTHING;" >> "$EV/${EVPREFIX}${n}.fixture.sql";;
    seller_fulfillment)
      echo "INSERT INTO public.service_profile(id,tenant_id,name,internal_only) VALUES ('$SP','$T','CL003 $n Service',true) ON CONFLICT (id) DO NOTHING;" >> "$EV/${EVPREFIX}${n}.fixture.sql"
      echo "INSERT INTO public.service_order(id,tenant_id,order_no,service_profile_id,title,state) VALUES ('$SO','$T','$ONOS','$SP','CL003 $n Service','IN_PROGRESS') ON CONFLICT (id) DO NOTHING;" >> "$EV/${EVPREFIX}${n}.fixture.sql";;
    seller_settlements)
      echo "INSERT INTO public.settlement_application(application_id,tenant_id,order_no,reason,idempotency_key,status,fact_mode,requested_by) VALUES ('$AP','$T','$ONO1','isolated fixture unsettled settlement','cl003-$n-settlement','REQUESTED','UNVERIFIED','$U') ON CONFLICT (application_id) DO NOTHING;" >> "$EV/${EVPREFIX}${n}.fixture.sql";;
    legal_hold)
      echo "INSERT INTO public.account_lifecycle(tenant_id,user_id,state,legal_hold,retention_basis) VALUES ('$T','$U','CLOSURE_REQUESTED',true,'ISOLATED-FIXTURE-LEGAL-HOLD') ON CONFLICT (tenant_id,user_id) DO UPDATE SET legal_hold=true, retention_basis='ISOLATED-FIXTURE-LEGAL-HOLD', state='CLOSURE_REQUESTED', updated_at=now();" >> "$EV/${EVPREFIX}${n}.fixture.sql";;
    positive|cross_tenant_pass)
      echo "INSERT INTO public.account_lifecycle(tenant_id,user_id,state,legal_hold,retention_basis) VALUES ('$T','$U','CLOSURE_REQUESTED',false,NULL) ON CONFLICT (tenant_id,user_id) DO UPDATE SET state='CLOSURE_REQUESTED', legal_hold=false, retention_basis=NULL, updated_at=now();" >> "$EV/${EVPREFIX}${n}.fixture.sql";;
  esac
  sql < "$EV/${EVPREFIX}${n}.fixture.sql" > "$EV/${EVPREFIX}${n}.fixture.out"
  echo "FIXTURE $n applied: $(grep -c 'ERROR' "$EV/${EVPREFIX}${n}.fixture.out" 2>/dev/null) errors -> $EV/${EVPREFIX}${n}.fixture.out"
}

enroll(){ local n="$1" email="$2" pass="$3" mname="$4" jar="$EV/${EVPREFIX}${n}.cookies"; rm -f "$jar"
  # register() issues a valid gcos_session directly (verified: current=200 with register-only cookie),
  # so no login call is needed -> avoids the global auth-login endpoint rate limit (5/15min).
  req "${n}_register" POST "$BASE/auth/register" "$jar" "{\"email\":\"$email\",\"password\":\"$pass\",\"merchantName\":\"$mname\"}"
  local uid tid; uid=$(uid_of "$email"); tid=$(tid_of "$uid")
  echo "$uid" > "$EV/${EVPREFIX}${n}.uid"; echo "$tid" > "$EV/${EVPREFIX}${n}.tid"
  echo "ENROLL $n uid=$uid tid=$tid"
}

###############################################################################
echo "###############################################################################"
echo "# ACCOUNT_CLOSURE_003 SELLER HTTP VERIFY START $(date -u +%FT%TZ)"
echo "# HEAD_CLONE=$(git -C "$CLONE" rev-parse HEAD 2>&1) branch=$(git -C "$CLONE" branch --show-current 2>&1)"
echo "# container=$C db=$DB api_port=$PORT base=$BASE container_db_image=$(docker inspect -f '{{.Config.Image}}' "$C" 2>/dev/null)"
echo "# command=bash scripts/account_closure_003_seller_http_verify.sh"
echo "###############################################################################"

echo "--- [0] preflight ---"
docker ps --format '{{.Names}}' | grep -qx "$C" && ok "PG16 container $C running" || bad "PG16 container $C not running"
docker exec "$C" psql -U migadmin -d "$DB" -c 'SELECT 1;' >/dev/null 2>&1 && ok "scratch DB $DB reachable" || bad "scratch DB $DB unreachable"
cp /tmp/cl003_build.log "$EV/${EVPREFIX}api_build.log" 2>/dev/null || echo "(no build log)" > "$EV/${EVPREFIX}api_build.log"
echo "ENV: GCOS_DB_PROFILE=development NODE_ENV=development MOCK_PAYMENT_ENABLED=true AUTH_TOKEN_SIMULATION_DELIVERY=true ACCOUNT_LIFECYCLE_PERSISTENCE_MODE=postgres APP_DB_USER=gcos_app POSTGRES_HOST=127.0.0.1 POSTGRES_PORT=55435 POSTGRES_DB=$DB REDIS_HOST=127.0.0.1 REDIS_PORT=16381 API_PORT=$PORT (127.0.0.1 only)" > "$EV/${EVPREFIX}env.txt"
echo "HEAD=$(git -C "$CLONE" rev-parse HEAD 2>&1) START=$(date -u +%FT%TZ)" >> "$EV/${EVPREFIX}env.txt"

echo "--- [1] start API (trap cleanup) ---"
cd "$WS/apps/api"
export GCOS_DB_PROFILE=development NODE_ENV=development MOCK_PAYMENT_ENABLED=true AUTH_TOKEN_SIMULATION_DELIVERY=true \
  APP_DB_USER=gcos_app APP_DB_PASSWORD=lead_e2e_pw_2026 POSTGRES_HOST=127.0.0.1 POSTGRES_PORT=55435 POSTGRES_DB="$DB" \
  REDIS_HOST=127.0.0.1 REDIS_PORT=16381 API_PORT="$PORT" RATE_LIMIT_KEY_SECRET=cl003-verify-secret-2026 \
  ACCOUNT_LIFECYCLE_PERSISTENCE_MODE=postgres \
  PLATFORM_DATABASE_URL="postgresql://gcos_platform_app:lead_plat_pw_2026@127.0.0.1:55435/$DB" \
  AUTH_MFA_ENCRYPTION_KEY=0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef GCOS_STEP_UP_TTL_MS=1800
node dist/main.js > "$EV/${EVPREFIX}api_server.log" 2>&1 & APIPID=$!
cleanup(){ kill $APIPID 2>/dev/null; wait $APIPID 2>/dev/null; echo "cleanup api pid=$APIPID"; }
trap cleanup EXIT
READY=0
for i in $(seq 1 40); do c=$(curl -s -o /dev/null -w '%{http_code}' "$BASE/health/live" 2>/dev/null); [ "$c" = "200" ] && { READY=1; break; }; sleep 1; done
[ "$READY" = 1 ] && ok "api ready port=$PORT pid=$APIPID" || { bad "api not ready"; tail -25 "$EV/${EVPREFIX}api_server.log"; }
grep -m1 'API listening' "$EV/${EVPREFIX}api_server.log" >> "$EV/${EVPREFIX}env.txt" 2>/dev/null

echo "--- [2] enroll 8 isolated merchants via REAL HTTP ---"
PW='Cl003Pass#2026'
enroll sord "cl003-sord@example.test" "$PW" "CL003 Seller Orders"
enroll sref "cl003-sref@example.test" "$PW" "CL003 Seller Refunds"
enroll sdis "cl003-sdis@example.test" "$PW" "CL003 Seller Disputes"
enroll sful "cl003-sful@example.test" "$PW" "CL003 Seller Fulfillment"
enroll sset "cl003-sset@example.test" "$PW" "CL003 Seller Settlement"
enroll sleg "cl003-sleg@example.test" "$PW" "CL003 Seller LegalHold"
enroll spos "cl003-spos@example.test" "$PW" "CL003 Seller Positive"
enroll sx_a "cl003-sxa@example.test" "$PW" "CL003 CrossTenant A"
enroll sx_b "cl003-sxb@example.test" "$PW" "CL003 CrossTenant B"

echo "--- [3] seller negative scenarios (fixture -> real HTTP verify -> structured deny) ---"
JAR_SORD="$EV/${EVPREFIX}sord.cookies"
mk_fixture sord "$(cat "$EV/${EVPREFIX}sord.tid")" "$(cat "$EV/${EVPREFIX}sord.uid")" "cl003-sord@example.test" seller_orders
settok sord
req sord_verify POST "$BASE/merchant/account-lifecycle/verify" "$JAR_SORD" -
chk sord_verify 403 ACCOUNT_CLOSURE_SELLER_OPEN_ORDERS

JAR_SREF="$EV/${EVPREFIX}sref.cookies"
mk_fixture sref "$(cat "$EV/${EVPREFIX}sref.tid")" "$(cat "$EV/${EVPREFIX}sref.uid")" "cl003-sref@example.test" seller_refunds
settok sref
req sref_verify POST "$BASE/merchant/account-lifecycle/verify" "$JAR_SREF" -
chk sref_verify 403 ACCOUNT_CLOSURE_SELLER_OPEN_REFUNDS

JAR_SDIS="$EV/${EVPREFIX}sdis.cookies"
mk_fixture sdis "$(cat "$EV/${EVPREFIX}sdis.tid")" "$(cat "$EV/${EVPREFIX}sdis.uid")" "cl003-sdis@example.test" seller_disputes
settok sdis
req sdis_verify POST "$BASE/merchant/account-lifecycle/verify" "$JAR_SDIS" -
chk sdis_verify 403 ACCOUNT_CLOSURE_SELLER_OPEN_DISPUTES

JAR_SFUL="$EV/${EVPREFIX}sful.cookies"
mk_fixture sful "$(cat "$EV/${EVPREFIX}sful.tid")" "$(cat "$EV/${EVPREFIX}sful.uid")" "cl003-sful@example.test" seller_fulfillment
settok sful
req sful_verify POST "$BASE/merchant/account-lifecycle/verify" "$JAR_SFUL" -
chk sful_verify 403 ACCOUNT_CLOSURE_SELLER_OPEN_FULFILLMENT

JAR_SSET="$EV/${EVPREFIX}sset.cookies"
mk_fixture sset "$(cat "$EV/${EVPREFIX}sset.tid")" "$(cat "$EV/${EVPREFIX}sset.uid")" "cl003-sset@example.test" seller_settlements
settok sset
req sset_verify POST "$BASE/merchant/account-lifecycle/verify" "$JAR_SSET" -
chk sset_verify 403 ACCOUNT_CLOSURE_SELLER_OPEN_SETTLEMENTS

JAR_SLEG="$EV/${EVPREFIX}sleg.cookies"
mk_fixture sleg "$(cat "$EV/${EVPREFIX}sleg.tid")" "$(cat "$EV/${EVPREFIX}sleg.uid")" "cl003-sleg@example.test" legal_hold
settok sleg
req sleg_verify POST "$BASE/merchant/account-lifecycle/verify" "$JAR_SLEG" -
chk sleg_verify 403 ACCOUNT_CLOSURE_LEGAL_HOLD

echo "--- [4] positive: no obligations -> prerequisites pass, transition to VERIFIED ---"
JAR_SPOS="$EV/${EVPREFIX}spos.cookies"
mk_fixture spos "$(cat "$EV/${EVPREFIX}spos.tid")" "$(cat "$EV/${EVPREFIX}spos.uid")" "cl003-spos@example.test" positive
settok spos
req spos_current GET "$BASE/merchant/account-lifecycle/current" "$JAR_SPOS" -
settok spos
req spos_verify POST "$BASE/merchant/account-lifecycle/verify" "$JAR_SPOS" -
spos_http=$(cat "$EV/${EVPREFIX}spos_verify.status")
if { [ "$spos_http" = "200" ] || [ "$spos_http" = "201" ]; } && errcode "$EV/${EVPREFIX}spos_verify.body" | grep -q NO_CODE; then
  ok "spos_verify HTTP=$spos_http no-error (prerequisites passed)"
  node -e "const d=JSON.parse(require('fs').readFileSync(process.argv[1],'utf8'));const v=d.data||{};console.log('state='+v.state+' permanentDeleteAllowed='+v.permanentDeleteAllowed+' legalHold='+v.legalHold);if(v.state==='VERIFIED'&&v.permanentDeleteAllowed===false){process.exit(0)}else{process.exit(1)}" "$EV/${EVPREFIX}spos_verify.body" && ok "positive state VERIFIED + permanentDeleteAllowed=false" || bad "positive view invariants"
else bad "spos_verify HTTP=$spos_http code=$(errcode "$EV/${EVPREFIX}spos_verify.body") body=$(head -c 220 "$EV/${EVPREFIX}spos_verify.body"|tr -d '\n')"; fi

echo "--- [5] cross-tenant isolation: B has open order; A must not read/affect B ---"
TA=$(cat "$EV/${EVPREFIX}sx_a.tid"); UA=$(cat "$EV/${EVPREFIX}sx_a.uid")
TB=$(cat "$EV/${EVPREFIX}sx_b.tid"); UB=$(cat "$EV/${EVPREFIX}sx_b.uid")
# B gets a genuine blocking open seller order (fixture) -> B's own verify must be DENIED
mk_fixture sxb "$TB" "$UB" "cl003-sxb@example.test" seller_orders
JAR_XB="$EV/${EVPREFIX}sx_b.cookies"
settok sx_b
req sxb_verify POST "$BASE/merchant/account-lifecycle/verify" "$JAR_XB" -
chk sxb_verify 403 ACCOUNT_CLOSURE_SELLER_OPEN_ORDERS
# A (clean, CLOSURE_REQUESTED) verify must be unaffected by B's obligation
mk_fixture sxa "$TA" "$UA" "cl003-sxa@example.test" positive
B_ORDER_SQL="SELECT count(*) FROM public.customer_order WHERE tenant_id='$TB' AND lower(status) NOT IN ('completed','cancelled','canceled','refunded','failed','delivered_accepted','expired');"
echo "-- B open orders BEFORE A verify: $(sql <<< "$B_ORDER_SQL")" > "$EV/${EVPREFIX}cross_tenant_before.txt"
settok sx_a
req sxa_verify_cross POST "$BASE/merchant/account-lifecycle/verify" "$EV/${EVPREFIX}sx_a.cookies" -
xh=$(cat "$EV/${EVPREFIX}sxa_verify_cross.status")
if [ "$xh" = "200" ] || [ "$xh" = "201" ]; then ok "cross-tenant: tenant A verify HTTP=$xh (did NOT read B's open order)"; else bad "cross-tenant: tenant A verify HTTP=$xh code=$(errcode "$EV/${EVPREFIX}sxa_verify_cross.body")"; fi
{
  echo "-- cross-tenant DB state AFTER tenant A verify $(date -u +%FT%TZ)"
  echo "TA=$TA UA=$UA TB=$TB UB=$UB"
  echo "B_open_orders_after|$(sql <<< "$B_ORDER_SQL")"
  echo "B_lifecycle|$(sql <<< "SELECT tenant_id||'|'||user_id||'|'||state||'|'||legal_hold FROM public.account_lifecycle WHERE tenant_id='$TB' AND user_id='$UB';")"
  echo "A_lifecycle|$(sql <<< "SELECT tenant_id||'|'||user_id||'|'||state||'|'||legal_hold FROM public.account_lifecycle WHERE tenant_id='$TA' AND user_id='$UA';")"
} > "$EV/${EVPREFIX}cross_tenant_after.txt"
cat "$EV/${EVPREFIX}cross_tenant_after.txt"
b_after=$(grep '^B_open_orders_after|' "$EV/${EVPREFIX}cross_tenant_after.txt" | cut -d'|' -f2)
[ "$b_after" = "1" ] && ok "cross-tenant: B's obligation still intact after A verify (no cross-tenant mutation)" || bad "cross-tenant: B's obligation count=$b_after unexpected"

echo "--- [6] summary ---"
printf '%-24s %s\n' "PASS" "$PASS" "FAIL" "$FAIL" > "$EV/${EVPREFIX}summary.txt"
echo "END $(date -u +%FT%TZ) PASS=$PASS FAIL=$FAIL" | tee -a "$EV/${EVPREFIX}summary.txt"
# AUDIT-5.3: a verification script MUST return non-zero when any check failed.
# `exec > >(tee ...)` makes tee run in a process substitution whose status is
# not the script status, so the previous trailing `echo|tee` always exited 0
# even with FAIL>0. Exit explicitly on the authoritative counters; SKIP is
# never counted as PASS (ok/bad are the only increments).
if [ "$FAIL" -gt 0 ]; then
  echo "VERIFY_RESULT=FAIL PASS=$PASS FAIL=$FAIL"
  exit 1
fi
if [ "$PASS" -le 0 ]; then
  echo "VERIFY_RESULT=FAIL no checks executed (PASS=0 FAIL=0)"
  exit 2
fi
echo "VERIFY_RESULT=PASS PASS=$PASS FAIL=$FAIL"
exit 0
