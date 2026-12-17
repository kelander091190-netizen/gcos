#!/usr/bin/env bash
# GCOS P0 task B: real HTTP permission matrix (merchant vs platform) + replay audit.
set +e
WS="/e/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127"
EV="$WS/docs/internal-readiness/next-platform-completion-commercial-closure/evidence/http"
mkdir -p "$EV"
BASE="http://127.0.0.1:${API_PORT:-3110}/api/v1"
C="${PGCONTAINER:-gcos-phaseE-remediation-pg16}"
DB="${VERIFY_DB:-gcos_b_outbox_2892}"
MJAR="$EV/merchant.cookies"; PJAR="$EV/platform.cookies"
rm -f "$MJAR" "$PJAR"

req(){ local name="$1"; shift
  local code
  code=$(curl -sS -D "$EV/$name.headers" -o "$EV/$name.body" -w '%{http_code}' "$@")
  echo "[$name] HTTP $code | $(head -c 300 "$EV/$name.body" | tr -d '\n')"
  echo "$code" > "$EV/$name.status"
}
echo "BASE=$BASE DB=$DB $(date -u +%FT%TZ)"

echo "--- [B1] unauthenticated platform routes ---"
req unauth_outbox -H 'Accept: application/json' "$BASE/platform/ops/outbox"
req unauth_media "$BASE/platform/media/overview"
req health "$BASE/health/live"

echo "--- [B2] merchant owner session ---"
req register -X POST -H 'Content-Type: application/json' -c "$MJAR" \
  -d '{"email":"backend-merchant@example.test","password":"MerchantPass#2026","merchantName":"Backend Matrix Shop"}' \
  "$BASE/auth/register"
req merchant_login -X POST -H 'Content-Type: application/json' -c "$MJAR" \
  -d '{"email":"backend-merchant@example.test","password":"MerchantPass#2026"}' "$BASE/auth/login"
req merchant_outbox -b "$MJAR" "$BASE/platform/ops/outbox"
req merchant_media -b "$MJAR" "$BASE/platform/media/overview"
req merchant_replay -X POST -b "$MJAR" -H 'Content-Type: application/json' \
  -d '{"reason":"unauthorized merchant replay attempt"}' "$BASE/platform/ops/outbox/000000000000000000000000S7/replay"
req merchant_forged_guc -b "$MJAR" -H 'x-platform-actor-id: platform-owner@example.test' \
  -H 'x-platform-actor-role: PLATFORM_OWNER' -H 'x-app-platform-ops-scope: 1' "$BASE/platform/ops/outbox"

echo "--- [B3] platform owner session + authorized replay ---"
# fresh DEAD_LETTER entry for the HTTP replay (admin connection, fixture only)
docker exec -i "$C" psql -U migadmin -d "$DB" -v ON_ERROR_STOP=1 -q -tA <<'SQL' > "$EV/fixture.txt" 2>&1
INSERT INTO public.ops_outbox_entry
 (id, dedupe_key, scope, principal_id, type, title, body, status, attempts, generation)
VALUES (repeat('0',24)||'H1', 'pytest-http-replay', 'PLATFORM', 'system:verify', 'TEST', 't', 'b', 'DEAD_LETTER', 1, 2)
ON CONFLICT (dedupe_key) DO UPDATE SET status='DEAD_LETTER', attempts=1, lease_owner=NULL, lease_until_ms=NULL, generation=2;
SELECT id||'|'||status FROM public.ops_outbox_entry WHERE dedupe_key='pytest-http-replay';
SQL
cat "$EV/fixture.txt"
req platform_login -X POST -H 'Content-Type: application/json' -c "$PJAR" \
  -d '{"email":"backend-owner@example.test","password":"StrongPass#2026!"}' "$BASE/platform/auth/login"
req platform_outbox -b "$PJAR" "$BASE/platform/ops/outbox"
req platform_replay -X POST -b "$PJAR" -H 'Content-Type: application/json' \
  -d '{"reason":"verified via HTTP permission matrix"}' \
  "$BASE/platform/ops/outbox/000000000000000000000000H1/replay"

echo "--- [B3b] audit row after replay (real DB) ---"
docker exec -i "$C" psql -U migadmin -d "$DB" -v ON_ERROR_STOP=1 -q -tA <<'SQL' > "$EV/audit_after.txt" 2>&1
SELECT coalesce(actor_scope,'NULL')||'|'||coalesce(actor_id,'NULL')||'|'||coalesce(request_id,'NULL')||'|'||coalesce(result,'NULL')||'|'||coalesce(target,'NULL')||'|'||coalesce(reason,'NULL')||'|'||created_at
  FROM public.ops_audit_entry
 WHERE action='OUTBOX_REPLAY' AND target=repeat('0',24)||'H1'
 ORDER BY created_at DESC LIMIT 1;
SELECT status||'|'||attempts FROM public.ops_outbox_entry WHERE dedupe_key='pytest-http-replay';
SQL
cat "$EV/audit_after.txt"

echo "--- SUMMARY ---"
for n in unauth_outbox unauth_media merchant_outbox merchant_media merchant_replay merchant_forged_guc platform_login platform_outbox platform_replay; do
  printf '%-24s %s\n' "$n" "$(cat "$EV/$n.status" 2>/dev/null)"
done
