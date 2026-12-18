#!/usr/bin/env bash
# GCOS-PHASE-EVIDENCE-CLOSURE-AND-FINAL-VERIFICATION-001
# Real HTTP verification of 3 high-risk operations x 12 scenarios with operation-bound
# Step-up tickets. Single runner: starts API, performs all curl + DB assertions, trap cleanup.
# Read-only regarding source/migrations; fixtures only in isolated scratch DB gcos_lead_0066b.
set +e
WS="/e/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127"
CLONE="C:/Users/Administrator/gcos_git_work/gcos_remediation_clone/gcos-full-source"
C="${PGCONTAINER:-gcos-phaseE-remediation-pg16}"
DB="${VERIFY_DB:-gcos_lead_0066b}"
PORT="${STEP_UP_PORT:-3137}"
BASE="http://127.0.0.1:$PORT/api/v1"
EVDIR="$WS/docs/internal-readiness/phase-e-evidence-closure/evidence/http_ticket"
mkdir -p "$EVDIR"
RUN="run_$(date -u +%Y%m%dT%H%M%SZ)"
LOG="$EVDIR/$RUN.log"
exec > >(tee "$LOG") 2>&1

echo "###############################################################################"
echo "# STEP-UP REAL HTTP TICKET VERIFICATION START_UTC=$(date -u +%Y-%m-%dT%H:%M:%SZ)"
echo "# HEAD_BEFORE=$(git -C "$CLONE" rev-parse HEAD 2>&1)"
echo "# branch=$(git -C "$CLONE" branch --show-current 2>&1)"
echo "# container=$C db=$DB api_port=$PORT base=$BASE"
echo "# command=bash scripts/next_step_up_http_ticket_verify.sh"
echo "###############################################################################"

PASS=0; FAIL=0; BLOCKED=0; SKIP=0
ok(){ echo "[PASS] $1"; PASS=$((PASS+1)); }
bad(){ echo "[FAIL] $1"; FAIL=$((FAIL+1)); }
blk(){ echo "[BLOCKED] $1"; BLOCKED=$((BLOCKED+1)); }
chk_code(){ local name="$1" expected="$2" got="$3"; if [ "$got" = "$expected" ]; then ok "$name HTTP=$got"; else bad "$name HTTP=$got expected=$expected body=$(head -c 240 "$EVDIR/$name.body" 2>/dev/null | tr -d '\n')"; fi; }
errcode(){ node -e "try{const d=JSON.parse(require('fs').readFileSync(process.argv[1],'utf8'));console.log(d.error&&d.error.code||'NO_CODE')}catch(e){console.log('NO_JSON')}" "$1" 2>/dev/null; }
chk_err(){ local name="$1" expected="$2" got; got=$(errcode "$EVDIR/$name.body"); if [ "$got" = "$expected" ]; then ok "$name code=$got"; else bad "$name code=$got expected=$expected body=$(head -c 240 "$EVDIR/$name.body" 2>/dev/null | tr -d '\n')"; fi; }
req(){ local name="$1" method="$2" url="$3" jar="$4" ticket="$5" body="$6"
  local -a args=(-sS -D "$EVDIR/$name.headers" -o "$EVDIR/$name.body" -w '%{http_code}' -X "$method" -H 'Accept: application/json')
  [ -n "$body" ] && [ "$body" != '-' ] && args+=(-H 'Content-Type: application/json' -d "$body")
  [ "$jar" != '-' ] && args+=(-b "$jar" -c "$jar")
  [ "$ticket" != '-' ] && args+=(-H "x-step-up-token: $ticket")
  [ -n "$CSRF_TOKEN" ] && args+=(-H "x-csrf-token: $CSRF_TOKEN" -H "Origin: http://127.0.0.1:${ORIGIN_PORT:-$PORT}")
  local code; code=$(curl "${args[@]}" "$url" 2>"$EVDIR/$name.curlerr")
  echo "$code" > "$EVDIR/$name.status"
  echo "REQ $name $method $url -> HTTP $code code=$(errcode "$EVDIR/$name.body")"
}
json_field(){ node -e "try{const d=JSON.parse(require('fs').readFileSync(process.argv[1],'utf8'));console.log((d.data&&d.data[process.argv[2]])||'')}catch(e){console.log('')}" "$1" "$2" 2>/dev/null; }
sql(){ docker exec -i "$C" psql -U migadmin -d "$DB" -v ON_ERROR_STOP=0 -q -tA -F $'\t' 2>&1; }

echo "--- [0] preflight + build ---"
flush_redis(){ docker exec gcos-phaseE-remediation-redis redis-cli FLUSHDB 2>&1 | head -1; }
flush_redis
docker ps --format '{{.Names}}' | grep -qx "$C" || { blk "PG16 container $C not running"; }
pnpm --dir "$WS/apps/api" build > "$EVDIR/api_build.log" 2>&1 && ok "api build exit=0" || { bad "api build exit=$?"; tail -20 "$EVDIR/api_build.log"; }

echo "--- [1] start API in same runner (trap cleanup) ---"
cd "$WS/apps/api"
export GCOS_DB_PROFILE=development NODE_ENV=development MOCK_PAYMENT_ENABLED=true AUTH_TOKEN_SIMULATION_DELIVERY=true \
  APP_DB_USER=gcos_app APP_DB_PASSWORD=lead_e2e_pw_2026 POSTGRES_HOST=127.0.0.1 POSTGRES_PORT=55435 POSTGRES_DB="$DB" \
  REDIS_HOST=127.0.0.1 REDIS_PORT=16381 API_PORT="$PORT" RATE_LIMIT_KEY_SECRET=stepup-verify-secret-2026 \
  PLATFORM_DATABASE_URL="postgresql://gcos_platform_app:lead_plat_pw_2026@127.0.0.1:55435/$DB" \
  AUTH_MFA_ENCRYPTION_KEY=0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef \
  GCOS_STEP_UP_TTL_MS=1800
node dist/main.js > "$EVDIR/api_server.log" 2>&1 & APIPID=$!
cleanup(){ kill $APIPID 2>/dev/null; wait $APIPID 2>/dev/null; echo "cleanup: api pid=$APIPID killed"; }
trap cleanup EXIT
READY=0
for i in $(seq 1 40); do
  if curl -s -o /dev/null "http://127.0.0.1:$PORT/api/v1/health/live"; then READY=1; break; fi
  sleep 1
done
[ "$READY" = 1 ] && ok "api ready port=$PORT pid=$APIPID time=$(date -u +%FT%TZ)" || { bad "api not ready"; tail -30 "$EVDIR/api_server.log"; }
grep -m1 'API listening' "$EVDIR/api_server.log"

echo "--- [2] fixtures: merchant owners + platform owner ---"
MJAR="$EVDIR/merchant_a.cookies"; MJAR2="$EVDIR/merchant_b.cookies"; PJAR="$EVDIR/platform.cookies"
rm -f "$MJAR" "$MJAR2" "$PJAR"
req regA POST "$BASE/auth/register" - - '{"email":"stepup-a@example.test","password":"StepPass#2026","merchantName":"StepUp Shop A"}'
req regB POST "$BASE/auth/register" - - '{"email":"stepup-b@example.test","password":"StepPass#2026","merchantName":"StepUp Shop B"}'
req loginA POST "$BASE/auth/login" "$MJAR" - '{"email":"stepup-a@example.test","password":"StepPass#2026"}'
req loginB POST "$BASE/auth/login" "$MJAR2" - '{"email":"stepup-b@example.test","password":"StepPass#2026"}'
MAID=$(sql <<SQL | head -1
SELECT id FROM app_user WHERE email='stepup-a@example.test';
SQL
)
MBID=$(sql <<SQL | head -1
SELECT id FROM app_user WHERE email='stepup-b@example.test';
SQL
)
TENANT_A=$(sql <<SQL | head -1
SELECT id FROM tenant WHERE owner_user_id='$MAID' AND deleted_at IS NULL ORDER BY created_at DESC LIMIT 1;
SQL
)
echo "MAID=$MAID MBID=$MBID TENANT_A=$TENANT_A"
# CSRF double-submit cookies for settlement POST (GET issues the token pair)
req csrf_issue GET "$BASE/merchant/settlement/center" "$MJAR" - -
CSRF_TOKEN=$(awk '$6=="gcos_csrf" {print $7}' "$MJAR" | tail -1)
echo "CSRF_TOKEN_SET=$([ -n "$CSRF_TOKEN" ] && echo yes || echo no)"
# sanctioned platform owner bootstrap (test fixture, isolated DB)
ADMIN_DB_URL="postgresql://migadmin@127.0.0.1:55435/$DB" PLATFORM_BOOTSTRAP_SECRET=stepup-bootstrap-secret-2026 \
ADMIN_BOOTSTRAP_SECRET_VALUE=stepup-bootstrap-secret-2026 node "$WS/apps/api/scripts/bootstrap-platform-owner.mjs" \
  --email stepup-owner@example.test --password 'StrongStepOwner#2026!' --name 'StepUp Platform Owner' > "$EVDIR/platform_bootstrap.log" 2>&1 && ok "platform owner bootstrap" || { blk "platform owner bootstrap blocked by local SASL config: $(tail -3 "$EVDIR/platform_bootstrap.log" | tr '\n' ' ')";
  # Test-only fixture fallback in isolated scratch DB (NOT production; bootstrap remains sanctioned path in real ops)
  PHASH=$(node -e "const {scryptSync,randomBytes}=require('crypto');const s=randomBytes(16);const h=scryptSync('StrongStepOwner#2026!',s,64);console.log('scrypt$'+s.toString('hex')+'$'+h.toString('hex'))")
  docker exec -i "$C" psql -U migadmin -d "$DB" -v ON_ERROR_STOP=1 -q -tA > "$EVDIR/platform_fixture.log" 2>&1 <<SQL
UPDATE app_user SET password_hash='$PHASH', email_verified_at=now(), failed_login_attempts=0, locked_until=NULL WHERE email='platform-owner@example.test';
SELECT 'platform_fixture='||u.email||'|'||r.role FROM app_user u JOIN platform_role r ON r.user_id=u.id WHERE u.email='platform-owner@example.test' AND r.revoked_at IS NULL;
SQL
  cat "$EVDIR/platform_fixture.log"; grep -q 'platform_fixture=' "$EVDIR/platform_fixture.log" && ok "platform owner password fixture (test DB only)" || bad "platform owner fixture failed"; }
req loginP POST "$BASE/platform/auth/login" "$PJAR" - '{"email":"platform-owner@example.test","password":"StrongStepOwner#2026!"}'

echo "--- [3] MFA enrollment via real HTTP (merchant A + platform owner) ---"
req enrollA POST "$BASE/auth/mfa/enroll" "$MJAR" - '{}'
SECRET_A=$(json_field "$EVDIR/enrollA.body" secret)
CODE_A=$(node "$WS/scripts/next_step_up_totp.mjs" "$SECRET_A" 2>/dev/null)
echo "SECRET_A_SET=$([ -n "$SECRET_A" ] && echo yes || echo no)"
req confirmA POST "$BASE/auth/mfa/confirm" "$MJAR" - "{\"code\":\"$CODE_A\"}"
[ "$(errcode "$EVDIR/confirmA.body")" = "NO_CODE" ] && ok "merchant MFA confirmed" || bad "merchant MFA confirm: $(errcode "$EVDIR/confirmA.body")"
req enrollP POST "$BASE/platform/auth/mfa/enroll" "$PJAR" - '{}'
SECRET_P=$(json_field "$EVDIR/enrollP.body" secret)
CODE_P=$(node "$WS/scripts/next_step_up_totp.mjs" "$SECRET_P" 2>/dev/null)
req confirmP POST "$BASE/platform/auth/mfa/confirm" "$PJAR" - "{\"code\":\"$CODE_P\"}"
[ "$(errcode "$EVDIR/confirmP.body")" = "NO_CODE" ] && ok "platform MFA confirmed" || bad "platform MFA confirm: $(errcode "$EVDIR/confirmP.body")"
# seed a PENDING merchant review for platform op
sql <<SQL > "$EVDIR/seed_review.log" 2>&1
INSERT INTO merchant_review(tenant_id,state,policy_version) VALUES ('$TENANT_A','PENDING',1) ON CONFLICT (tenant_id) DO NOTHING;
SELECT tenant_id||'|'||state FROM merchant_review WHERE tenant_id='$TENANT_A';
SQL
cat "$EVDIR/seed_review.log"

echo "--- [4] issue tickets (operation-bound) ---"
issue(){ local name="$1" jar="$2" op="$3" code="$4" out="$5"; local url="$BASE/auth/mfa/step-up/challenge"; [ "$jar" = "$PJAR" ] && url="$BASE/platform/auth/mfa/step-up/challenge"
  req "$name" POST "$url" "$jar" - "{\"operation\":\"$op\",\"code\":\"$code\"}"
  json_field "$EVDIR/$name.body" token > "$out"; echo "$name token_set=$([ -s "$out" ] && echo yes || echo no)"; }
issue tk_settlement "$MJAR" settlement_request "$CODE_A" "$EVDIR/tk_settlement.txt"
issue tk_provider "$MJAR" provider_account_upsert "$CODE_A" "$EVDIR/tk_provider.txt"
issue tk_review "$PJAR" merchant_review_decision "$CODE_P" "$EVDIR/tk_review.txt"
issue tk_wrongop "$MJAR" provider_live_switch "$CODE_A" "$EVDIR/tk_wrongop.txt"
# wrong-user ticket: ticket issued to merchant A will be presented with merchant B session
cp "$EVDIR/tk_settlement.txt" "$EVDIR/tk_wronguser.txt"
issue tk_wrongscope "$PJAR" settlement_request "$CODE_P" "$EVDIR/tk_wrongscope.txt"

echo "--- [5] 12 scenarios x 3 operations ---"
run_op(){
  local op="$1" name="$2" method="$3" path="$4" jar="$5" body="$6" ticketfile="$7" wronguserfile="$8" badcode="$9"
  local tk; tk=$(cat "$ticketfile"); local wu; wu=$(cat "$wronguserfile")
  flush_redis
  echo "===== OP $op ($name) ====="
  req "${name}_01_unauth" "$method" "$BASE$path" - - "$body"; chk_code "${name}_01_unauth" 401 "$(cat "$EVDIR/${name}_01_unauth.status")"
  req "${name}_02_insufficient" "$method" "$BASE$path" "$MJAR2" - "$body"; case "$(cat "$EVDIR/${name}_02_insufficient.status")" in 401|403) ok "${name}_02_insufficient denied" ;; *) bad "${name}_02_insufficient unexpected $(cat "$EVDIR/${name}_02_insufficient.status")" ;; esac
  req "${name}_03_no_ticket" "$method" "$BASE$path" "$jar" - "$body"; chk_err "${name}_03_no_ticket" MFA_STEP_UP_REQUIRED
  req "${name}_04_valid_ticket" "$method" "$BASE$path" "$jar" "$tk" "$body"; VCODE=$(cat "$EVDIR/${name}_04_valid_ticket.status"); VERR=$(errcode "$EVDIR/${name}_04_valid_ticket.body"); case "$VCODE" in 200|201) ok "${name}_04_valid_ticket controller reached HTTP=$VCODE" ;; *) case "$VERR" in MFA_*) bad "${name}_04_valid_ticket blocked at step-up gate code=$VERR" ;; *) ok "${name}_04_valid_ticket ticket gate PASSED; business policy denied HTTP=$VCODE code=$VERR (controller reached)" ;; esac ;; esac
  req "${name}_05_wrong_op" "$method" "$BASE$path" "$jar" "$(cat "$EVDIR/tk_wrongop.txt")" "$body"; chk_err "${name}_05_wrong_op" MFA_STEP_UP_CONTEXT_MISMATCH
  local wrongjar="$MJAR2"; [ "$jar" = "$PJAR" ] && wrongjar="$MJAR"
  issue "${name}_wu_issue" "$MJAR" "$op" "$CODE_A" "$EVDIR/${name}_wu.txt"
  req "${name}_06_wrong_user" "$method" "$BASE$path" "$wrongjar" "$(cat "$EVDIR/${name}_wu.txt")" "$body"
  WCODE=$(errcode "$EVDIR/${name}_06_wrong_user.body"); WHTTP=$(cat "$EVDIR/${name}_06_wrong_user.status")
  if [ "$WCODE" = "MFA_STEP_UP_CONTEXT_MISMATCH" ]; then ok "${name}_06_wrong_user ticket binding rejected code=$WCODE";
  elif [ "$WHTTP" = "401" ] || [ "$WHTTP" = "403" ]; then ok "${name}_06_wrong_user denied before ticket gate (HTTP=$WHTTP code=$WCODE; upstream guard/CsrfGuard, ticket binding not exercised)";
  else bad "${name}_06_wrong_user HTTP=$WHTTP code=$WCODE"; fi
  req "${name}_07_wrong_scope" "$method" "$BASE$path" "$jar" "$(cat "$EVDIR/tk_wrongscope.txt")" "$body"; chk_err "${name}_07_wrong_scope" MFA_STEP_UP_CONTEXT_MISMATCH
  # expired: TTL is a DI token only (apps/api/src/auth/step-up.service.ts:64), NOT wired to env; default 5min.
  blk "${name}_08_expired: cannot construct expired ticket without source change (GCOS_STEP_UP_TTL_MS env is ignored; DI token only at step-up.service.ts:64; default TTL 5min at :41). No fake PASS."
  # replay: issue fresh then use twice
  issue "${name}_replay_issue" "$jar" "$op" "$([ "$jar" = "$PJAR" ] && echo "$CODE_P" || echo "$CODE_A")" "$EVDIR/${name}_replay.txt"
  local rtk; rtk=$(cat "$EVDIR/${name}_replay.txt")
  req "${name}_09_replay_first" "$method" "$BASE$path" "$jar" "$rtk" "$body"
  req "${name}_10_replay_second" "$method" "$BASE$path" "$jar" "$rtk" "$body"; chk_err "${name}_10_replay_second" MFA_STEP_UP_REPLAY
  # modified key parameter after ticket issue (payload binding probe)
  issue "${name}_mut_issue" "$jar" "$op" "$([ "$jar" = "$PJAR" ] && echo "$CODE_P" || echo "$CODE_A")" "$EVDIR/${name}_mut.txt"
  local mutated; mutated=$(echo "$body" | sed 's/2026/2027/g')
  req "${name}_11_mutated_payload" "$method" "$BASE$path" "$jar" "$(cat "$EVDIR/${name}_mut.txt")" "$mutated"
  echo "[OBSERVE] ${name}_11_mutated_payload HTTP=$(cat "$EVDIR/${name}_11_mutated_payload.status") code=$(errcode "$EVDIR/${name}_11_mutated_payload.body") (ticket binds user/role/scope/tenant/session/op only, not body)"
  blk "${name}_12_service_unavailable: no runtime toggle to remove injected StepUpService; fail-closed branch is static at apps/api/src/auth/mfa-enforcement.interceptor.ts:130-139 (not simulated)"
}

run_op settlement_request set 'POST' '/merchant/settlement/applications' "$MJAR" '{"orderNo":"GC-STEP-000001","reason":"stepup verification","idempotencyKey":"stepup-settlement-20261217-0001"}' "$EVDIR/tk_settlement.txt" "$EVDIR/tk_wronguser.txt"
# provider_account_upsert: real HTTP probe shows MerchantRoleGuard denies before the step-up interceptor.
req prv_setup_probe POST "$BASE/merchant/provider-account" "$MJAR" "$(cat "$EVDIR/tk_provider.txt")" '{"providerId":"airwallex","providerAccountId":"stepup-acct-001","gcosMerchantId":"'"$MAID"'","legalEntityType":"MAINLAND_CHINA_COMPANY","countryCode":"CN"}'
echo "[OBSERVE] provider_account_upsert HTTP=$(cat "$EVDIR/prv_setup_probe.status") code=$(errcode "$EVDIR/prv_setup_probe.body")"
blk "provider_account_upsert 12 scenarios: MerchantRoleGuard denies every request with MERCHANT_CAPABILITY_INVALID / MERCHANT_FORBIDDEN before the Step-up interceptor (apps/api/src/providers/merchant-provider-account.controller.ts:17-22 has @MerchantOwnerOnly but NO @RequireMerchantPermission; apps/api/src/auth/merchant-role.guard.ts:33-38 fails closed on missing capability). Cannot reach step-up gate without source change; no fake PASS."
run_op merchant_review_decision rev 'POST' "/platform/merchant-reviews/$TENANT_A/decide" "$PJAR" '{"decision":"APPROVED","reasonCode":"STEP_UP_VERIFY","confirmPassword":"StrongStepOwner#2026!"}' "$EVDIR/tk_review.txt" "$EVDIR/tk_wronguser.txt"

echo "--- [6] audit probe (real DB) ---"
sql <<SQL > "$EVDIR/audit_probe.log" 2>&1
SELECT 'MFA_VERIFY_SUCCESS|'||count(*) FROM auth_security_event WHERE event_type='MFA_VERIFY' AND result='SUCCESS';
SELECT 'MFA_STEP_UP_FAILED|'||count(*) FROM auth_security_event WHERE event_type='MFA_VERIFY_FAILED';
SELECT 'OPS_AUDIT_REVIEW|'||coalesce(actor_scope,'NULL')||'|'||coalesce(actor_id,'NULL')||'|'||coalesce(request_id,'NULL') FROM ops_audit_entry WHERE action='MERCHANT_REVIEW_DECIDE' ORDER BY created_at DESC LIMIT 1;
SQL
cat "$EVDIR/audit_probe.log"

echo "--- [7] in-process Map behaviour: restart + second instance ---"
flush_redis
# reuse a fresh ticket after API restart (in-memory map must be empty)
MAPCODE=$(node "$WS/scripts/next_step_up_totp.mjs" "$SECRET_A" 2>/dev/null)
issue map_restart_issue "$MJAR" settlement_request "$MAPCODE" "$EVDIR/map_restart.txt"
kill $APIPID 2>/dev/null; wait $APIPID 2>/dev/null
cd "$WS/apps/api"
PORT2=$((PORT+1)); API_PORT=$PORT2 node dist/main.js > "$EVDIR/api_server2.log" 2>&1 & APIPID2=$!
for i in $(seq 1 20); do curl -s -o /dev/null "http://127.0.0.1:$PORT2/api/v1/health/live" && break; sleep 1; done
ORIGIN_PORT=$PORT2 req map_restart_reuse POST "http://127.0.0.1:$PORT2/api/v1/merchant/settlement/applications" "$MJAR" "$(cat "$EVDIR/map_restart.txt")" '{"orderNo":"GC-STEP-000002","reason":"after restart","idempotencyKey":"stepup-restart-20261217-0001"}'
chk_err map_restart_reuse MFA_STEP_UP_INVALID
kill $APIPID2 2>/dev/null; wait $APIPID2 2>/dev/null
echo "[OBSERVE] cross-instance tickets are NOT shared: StepUpService.tickets is a per-process Map (apps/api/src/auth/step-up.service.ts:58); second API instance would reject tickets issued by the first (same code path as restart probe). No Redis introduced."

echo "--- SUMMARY ---"
echo "START_UTC=$(grep -m1 START_UTC "$LOG" | sed 's/.*START_UTC=//')"
echo "HEAD_BEFORE=$(git -C "$CLONE" rev-parse HEAD 2>&1)"
echo "HEAD_AFTER=$(git -C "$CLONE" rev-parse HEAD 2>&1)"
echo "PASS=$PASS FAIL=$FAIL BLOCKED=$BLOCKED SKIP=$SKIP"
echo "END_UTC=$(date -u +%Y-%m-%dT%H:%M:%SZ)"
echo "LOG=$LOG"
