#!/usr/bin/env bash
# Real HTTP DRAFT evidence for Media distributions (isolated PG16 scratch DB).
set +e
WS="/e/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127"
C="${PGCONTAINER:-gcos-phaseE-remediation-pg16}"
ADMIN="${PGADMIN:-migadmin}"
DB="${MEDIA_FI_DB:-gcos_media_fi_001}"
PORT="${MEDIA_HTTP_PORT:-3119}"
EVDIR="$WS/docs/internal-readiness/next-platform-completion-commercial-closure/evidence/db"
mkdir -p "$EVDIR"; LOG="$EVDIR/media_draft_http_$(date -u +%Y%m%dT%H%M%SZ).log"
exec > >(tee "$LOG") 2>&1
TOKEN='fi-draft-session-token-2026'
TOKEN_HASH=$(node -e "console.log(require('crypto').createHash('sha256').update('$TOKEN').digest('hex'))")
docker exec -i "$C" psql -U "$ADMIN" -d "$DB" -v ON_ERROR_STOP=1 -q -f - <<SQL || exit 1
INSERT INTO membership(tenant_id,user_id,role) VALUES ('01J0000000000000000000000A','01J00000000000000000000T01','MERCHANT_OWNER') ON CONFLICT DO NOTHING;
INSERT INTO app_session(id,user_id,tenant_id,token_hash,expires_at) VALUES ('01J00000000000000000000S01','01J00000000000000000000T01','01J0000000000000000000000A','$TOKEN_HASH',now()+interval '1 day') ON CONFLICT (token_hash) DO UPDATE SET expires_at=excluded.expires_at, revoked_at=NULL;
SQL
cd "$WS/apps/api"
pnpm build > "$EVDIR/media_http_build.log" 2>&1 || { tail -20 "$EVDIR/media_http_build.log"; exit 1; }
export GCOS_DB_PROFILE=development APP_DB_USER=gcos_app APP_DB_PASSWORD=lead_e2e_pw_2026 POSTGRES_HOST=127.0.0.1 POSTGRES_PORT=55435 POSTGRES_DB="$DB" REDIS_HOST=127.0.0.1 REDIS_PORT=16381 API_PORT="$PORT" RATE_LIMIT_KEY_SECRET=media-fi-secret-2026 PLATFORM_DATABASE_URL="postgresql://gcos_platform_app:lead_plat_pw_2026@127.0.0.1:55435/$DB"
node dist/main.js > "$EVDIR/media_http_server.log" 2>&1 & APIPID=$!
cleanup(){ kill $APIPID 2>/dev/null; }; trap cleanup EXIT
for i in $(seq 1 30); do curl -s -o /dev/null "http://127.0.0.1:$PORT/api/v1/media/channels" && break; sleep 1; done
BODY='{"asset_id":"01J00000000000000000000A01","channel_account_id":"01J00000000000000000000C01","caption":"fi draft"}'
echo "[HTTP] POST /media/distributions"
CREATE=$(curl -s -w '\n%{http_code}' -H 'Content-Type: application/json' -H "Cookie: gcos_session=$TOKEN" -d "$BODY" "http://127.0.0.1:$PORT/api/v1/media/distributions")
echo "$CREATE" | head -c 900; echo
CODE=$(echo "$CREATE" | tail -1)
[ "$CODE" = "201" ] || [ "$CODE" = "200" ] || { echo "[FAIL] create status=$CODE"; exit 1; }
ID=$(echo "$CREATE" | head -n -1 | node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>{const j=JSON.parse(s);console.log(j.data.distribution.id||j.data.distribution.id)})")
echo "[ASSERT] created id=$ID"
echo "[ASSERT] initial status:"; echo "$CREATE" | head -n -1 | grep -o '"status":"[A-Z_]*"' | head -1
docker exec "$C" psql -U "$ADMIN" -d "$DB" -tAc "SELECT status FROM media_distribution WHERE id='$ID'" | sed 's/^/[DB] initial=/'
echo "[HTTP] POST /media/distributions/$ID/queue"
curl -s -w '\nHTTP=%{http_code}\n' -H 'Content-Type: application/json' -H "Cookie: gcos_session=$TOKEN" -d '{"reason":"fi"}' "http://127.0.0.1:$PORT/api/v1/media/distributions/$ID/queue" | head -c 900; echo
docker exec "$C" psql -U "$ADMIN" -d "$DB" -tAc "SELECT status FROM media_distribution WHERE id='$ID'" | sed 's/^/[DB] after_queue=/'
echo "[HTTP] POST /media/distributions/$ID/queue AGAIN (expect 409 MEDIA_STATE_CONFLICT)"
curl -s -w '\nHTTP=%{http_code}\n' -H 'Content-Type: application/json' -H "Cookie: gcos_session=$TOKEN" -d '{"reason":"fi again"}' "http://127.0.0.1:$PORT/api/v1/media/distributions/$ID/queue" | head -c 900; echo
echo "[HTTP] reconcile note validation (2 chars -> 400)"
docker exec "$C" psql -U "$ADMIN" -d "$DB" -q -c "DELETE FROM media_distribution WHERE idempotency_key = 'fi-unknown'" >/dev/null
docker exec "$C" psql -U "$ADMIN" -d "$DB" -q -c "INSERT INTO media_distribution(id,tenant_id,merchant_id,asset_id,channel_account_id,idempotency_key,status,reconciliation_required,generation) VALUES ('01J00000000000000000000D09','01J0000000000000000000000A','01J00000000000000000000M01','01J00000000000000000000A01','01J00000000000000000000C01','fi-unknown','UNKNOWN_RESULT',true,1) ON CONFLICT DO NOTHING"
curl -s -w '\nHTTP=%{http_code}\n' -H 'Content-Type: application/json' -H "Cookie: gcos_session=$TOKEN" -d '{"resolution":"SUCCEEDED","note":"no"}' "http://127.0.0.1:$PORT/api/v1/media/distributions/01J00000000000000000000D09/reconcile" | head -c 700; echo
echo "[HTTP] UNKNOWN_RESULT retry/cancel (expect 409)"
for op in retry cancel; do curl -s -w " HTTP=%{http_code}\n" -X POST -H "Cookie: gcos_session=$TOKEN" "http://127.0.0.1:$PORT/api/v1/media/distributions/01J00000000000000000000D09/$op" | head -c 400; echo; done
echo "finished_at=$(date -u +%FT%TZ) evidence=$LOG"
