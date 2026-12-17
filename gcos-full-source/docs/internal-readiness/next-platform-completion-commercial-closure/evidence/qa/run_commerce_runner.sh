#!/usr/bin/env bash
set +e
WS="/e/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127"; EV="$WS/docs/internal-readiness/next-platform-completion-commercial-closure/evidence/qa"
cd "$WS/apps/api"
NODE_ENV=development MOCK_PAYMENT_ENABLED=true AUTH_TOKEN_SIMULATION_DELIVERY=true GCOS_DB_PROFILE=development APP_DB_USER=gcos_app APP_DB_PASSWORD=lead_e2e_pw_2026 POSTGRES_HOST=127.0.0.1 POSTGRES_PORT=55435 POSTGRES_DB=gcos_lead_0066b REDIS_HOST=127.0.0.1 REDIS_PORT=16381 API_PORT=3105 API_PREFIX=api/v1 RATE_LIMIT_KEY_SECRET=commerce-e2e-qa-ratelimit-secret-2026 PLATFORM_DATABASE_URL='postgresql://gcos_platform_app:lead_plat_pw_2026@127.0.0.1:55435/gcos_lead_0066b' node dist/main.js > "$EV/api_3105_runner.log" 2>&1 & APID=$!
cd "$WS/apps/web"; NEXT_DIST_DIR=.next_commerce_e2e API_UPSTREAM=http://127.0.0.1:3105 node ./node_modules/next/dist/bin/next start -p 3104 > "$EV/web_3104_runner.log" 2>&1 & WEBD=$!
trap 'kill $APID $WEBD 2>/dev/null' EXIT
for i in $(seq 1 20); do curl -sf http://127.0.0.1:3105/api/v1/health/live >/dev/null && curl -sf http://127.0.0.1:3104/ >/dev/null && break; sleep 1; done
echo "API_PID=$APID WEB_PID=$WEBD HEALTH=$(curl -s http://127.0.0.1:3105/api/v1/health/live | head -c 120) WEB=$(curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:3104/)"
cd "$EV"; NEXT_DIST_DIR=.next_commerce_e2e PG_ADMIN_PASS=lead_admin_pw_2026 node commerce_am_http_e2e.cjs > ev_commerce_am_final_runner.log 2>&1; echo "E2E_RC=$?"; grep -aE "^\[(PASS|FAIL|FATAL)\]|^FINAL" ev_commerce_am_final_runner.log | tail -40
