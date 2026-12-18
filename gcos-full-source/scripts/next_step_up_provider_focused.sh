#!/usr/bin/env bash
# Focused real-HTTP recheck after the two Step-up fixes:
#  (1) provider_account_upsert reaches the ticket gate (capability declared)
#  (2) GCOS_STEP_UP_TTL_MS env makes tickets expire
set +e
WS="/e/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127"
EV="$WS/docs/internal-readiness/next-platform-completion-commercial-closure/evidence/http_ticket_provider/focused"
mkdir -p "$EV"
DB=gcos_b_outbox_2892
C=gcos-phaseE-remediation-pg16
JAR="$WS/docs/internal-readiness/next-platform-completion-commercial-closure/evidence/http_ticket_provider/merchant_a.cookies"
SECRET=$(node -e "try{process.stdout.write(JSON.parse(require('fs').readFileSync(process.argv[1],'utf8')).data.secret||'')}catch(e){}" "$WS/docs/internal-readiness/next-platform-completion-commercial-closure/evidence/http_ticket_provider/enrollA.body")
echo "SECRET_SET=$([ -n "$SECRET" ] && echo yes || echo no)"
PASS=0; FAIL=0
ok(){ echo "[PASS] $1"; PASS=$((PASS+1)); }
bad(){ echo "[FAIL] $1"; FAIL=$((FAIL+1)); }
errcode(){ node -e "try{console.log((JSON.parse(require('fs').readFileSync(process.argv[1],'utf8')).error||{}).code||'NO_CODE')}catch(e){console.log('NO_JSON')}" "$1" 2>/dev/null; }
req(){ local n="$1" p="$2" jar="$3" tk="$4" body="$5"; local -a a=(-sS -D "$EV/$n.headers" -o "$EV/$n.body" -w '%{http_code}' -X POST -H 'Accept: application/json' -H 'Content-Type: application/json' -b "$jar")
  [ -n "$tk" ] && a+=(-H "x-step-up-token: $tk"); a+=(-d "$body")
  local c; c=$(curl "${a[@]}" "http://127.0.0.1:$p/api/v1$5x" 2>/dev/null); printf '%s' "$c" > "$EV/$n.status"; :; }
post(){ local n="$1" p="$2" path="$3" jar="$4" tk="$5" body="$6"; local -a a=(-sS -D "$EV/$n.headers" -o "$EV/$n.body" -w '%{http_code}' -X POST -H 'Accept: application/json' -H 'Content-Type: application/json' -b "$jar")
  [ -n "$tk" ] && a+=(-H "x-step-up-token: $tk"); a+=(-d "$body")
  local c; c=$(curl "${a[@]}" "http://127.0.0.1:$p/api/v1$path"); echo "$c" > "$EV/$n.status"; echo "REQ $n -> HTTP $c code=$(errcode "$EV/$n.body")"; }
token(){ node -e "try{console.log((JSON.parse(require('fs').readFileSync(process.argv[1],'utf8')).data||{}).token||'')}catch(e){}" "$1" 2>/dev/null; }
common_env(){ export GCOS_DB_PROFILE=development NODE_ENV=development APP_DB_USER=gcos_app APP_DB_PASSWORD=lead_e2e_pw_2026 POSTGRES_HOST=127.0.0.1 POSTGRES_PORT=55435 POSTGRES_DB="$DB" REDIS_HOST=127.0.0.1 REDIS_PORT=16381 RATE_LIMIT_KEY_SECRET=stepup-focused-secret-2026 PLATFORM_DATABASE_URL="postgresql://gcos_platform_app:lead_plat_pw_2026@127.0.0.1:55435/$DB" AUTH_MFA_ENCRYPTION_KEY=0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef; }

BODY='{"providerId":"airwallex","providerAccountId":"focused-acct-002","gcosMerchantId":"M-FOCUS","legalEntityType":"MAINLAND_CHINA_COMPANY","countryCode":"CN"}'
common_env; cd "$WS/apps/api" || exit 97
GCOS_STEP_UP_TTL_MS=1800 API_PORT=3141 node dist/main.js > "$EV/api_3141.log" 2>&1 & P1=$!
for i in $(seq 1 20); do curl -s -o /dev/null http://127.0.0.1:3141/api/v1/health/live && break; sleep 1; done
post no_ticket 3141 /merchant/provider-account "$JAR" '' "$BODY"
[ "$(errcode "$EV/no_ticket.body")" = MFA_STEP_UP_REQUIRED ] && ok "no ticket reaches fail-closed gate" || bad "no ticket code=$(errcode "$EV/no_ticket.body")"
CODE=$(node "$WS/scripts/next_step_up_totp.mjs" "$SECRET" 2>/dev/null)
post challenge 3141 /auth/mfa/step-up/challenge "$JAR" '' "{\"operation\":\"provider_account_upsert\",\"code\":\"$CODE\"}"
TK=$(token "$EV/challenge.body"); echo "FRESH_TICKET_SET=$([ -n "$TK" ] && echo yes || echo no)"
post valid 3141 /merchant/provider-account "$JAR" "$TK" "$BODY"
VC=$(cat "$EV/valid.status"); VE=$(errcode "$EV/valid.body"); case "$VC" in 200|201) ok "fresh ticket reaches controller HTTP=$VC" ;; *) bad "fresh ticket HTTP=$VC code=$VE" ;; esac

# expired: second process with env TTL=1ms; issue there, wait, consume there
common_env
GCOS_STEP_UP_TTL_MS=1 API_PORT=3142 node dist/main.js > "$EV/api_3142.log" 2>&1 & P2=$!
for i in $(seq 1 20); do curl -s -o /dev/null http://127.0.0.1:3142/api/v1/health/live && break; sleep 1; done
CODE2=$(node "$WS/scripts/next_step_up_totp.mjs" "$SECRET" 2>/dev/null)
post challenge_exp 3142 /auth/mfa/step-up/challenge "$JAR" '' "{\"operation\":\"provider_account_upsert\",\"code\":\"$CODE2\"}"
TK2=$(token "$EV/challenge_exp.body"); echo "EXP_TICKET_SET=$([ -n "$TK2" ] && echo yes || echo no)"
sleep 1
post expired 3142 /merchant/provider-account "$JAR" "$TK2" "$BODY"
[ "$(errcode "$EV/expired.body")" = MFA_STEP_UP_EXPIRED ] && ok "GCOS_STEP_UP_TTL_MS=1 -> MFA_STEP_UP_EXPIRED" || bad "expired code=$(errcode "$EV/expired.body")"

kill $P1 $P2 2>/dev/null; wait $P1 2>/dev/null; wait $P2 2>/dev/null
echo "SUMMARY PASS=$PASS FAIL=$FAIL EVIDENCE=$EV"
exit $([ "$FAIL" -eq 0 ] && echo 0 || echo 1)
