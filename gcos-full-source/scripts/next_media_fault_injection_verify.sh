#!/usr/bin/env bash
# Isolated PG16 fault injection for Media worker (0001..0066 apply + REAL DB assertions).
set +e
WS="/e/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127"
C="${PGCONTAINER:-gcos-phaseE-remediation-pg16}"
ADMIN="${PGADMIN:-migadmin}"
DB="${MEDIA_FI_DB:-gcos_media_fi_001}"
EVDIR="$WS/docs/internal-readiness/next-platform-completion-commercial-closure/evidence/db"
mkdir -p "$EVDIR"
LOG="$EVDIR/media_fault_injection_$(date -u +%Y%m%dT%H%M%SZ).log"
exec > >(tee "$LOG") 2>&1
echo "started_at=$(date -u +%FT%TZ) db=$DB"
docker exec "$C" psql -U "$ADMIN" -d postgres -v ON_ERROR_STOP=1 -q -c "DROP DATABASE IF EXISTS $DB" || exit 1
docker exec "$C" psql -U "$ADMIN" -d postgres -v ON_ERROR_STOP=1 -q -c "CREATE DATABASE $DB" || exit 1
# Dedicated scratch-only admin role for the Node harness (does not alter existing roles).
docker exec "$C" psql -U "$ADMIN" -d postgres -v ON_ERROR_STOP=1 -q -c "DO \$\$ BEGIN IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname='fi_admin') THEN CREATE ROLE fi_admin LOGIN SUPERUSER PASSWORD 'fi_admin_pw_2026'; END IF; END \$\$;" || exit 1
MIG_FAIL=0; N=0
while IFS= read -r f; do
  bn=$(basename "$f"); N=$((N+1))
  out=$(docker exec -i "$C" psql -U "$ADMIN" -d "$DB" -v ON_ERROR_STOP=1 -q -f - < "$f" 2>&1); rc=$?
  if [ $rc -ne 0 ]; then echo "[MIG_FAIL] $bn"; echo "$out" | tail -5; MIG_FAIL=$((MIG_FAIL+1)); fi
done < <(for f in "$WS"/infrastructure/db/[0-9][0-9][0-9][0-9]*.sql; do
  bn=$(basename "$f"); case "$bn" in *.down.sql) continue;; esac
  num=${bn:0:4}; rank=0
  case "$bn" in 0014a_*) num=0013; rank=2;; esac
  case "$bn" in *quote_access_write.patch*) rank=1;; esac
  printf '%s-%s-%s\t%s\n' "$num" "$rank" "$bn" "$f"
done | sort | cut -f2)
echo "migrations_applied=$N failures=$MIG_FAIL"
[ "$MIG_FAIL" -eq 0 ] || exit 1
docker exec -i "$C" psql -U "$ADMIN" -d "$DB" -v ON_ERROR_STOP=1 -q -f - <<'SEED' || exit 1
INSERT INTO app_user(id,email,password_hash) VALUES ('01J00000000000000000000T01','fi@example.test','seed') ON CONFLICT DO NOTHING;
INSERT INTO tenant(id,owner_user_id,name) VALUES ('01J0000000000000000000000A','01J00000000000000000000T01','fi-tenant') ON CONFLICT DO NOTHING;
INSERT INTO identity_entity(id,tenant_id,legal_name,country_code,registered_address) VALUES ('01J00000000000000000000M01','01J0000000000000000000000A','FI Merchant','CN','addr') ON CONFLICT DO NOTHING;
INSERT INTO merchant_entity_binding(id,tenant_id,entity_id,status) VALUES ('01J00000000000000000000B01','01J0000000000000000000000A','01J00000000000000000000M01','ACTIVE') ON CONFLICT DO NOTHING;
INSERT INTO file_object(id,tenant_id,owner_user_id,object_key,purpose,filename,content_type,size_bytes,status,scan_status) VALUES ('01J00000000000000000000F01','01J0000000000000000000000A','01J00000000000000000000T01','fi/1','digital_delivery','a.png','image/png',100,'available','clean') ON CONFLICT DO NOTHING;
INSERT INTO media_asset(id,tenant_id,merchant_id,title,status,current_version) VALUES ('01J00000000000000000000A01','01J0000000000000000000000A','01J00000000000000000000M01','FI asset','ACTIVE',1) ON CONFLICT DO NOTHING;
INSERT INTO media_asset_version(id,asset_id,tenant_id,merchant_id,version_no,file_id,file_name,content_type,size_bytes,scan_status) VALUES ('01J00000000000000000000V01','01J00000000000000000000A01','01J0000000000000000000000A','01J00000000000000000000M01',1,'01J00000000000000000000F01','a.png','image/png',100,'CLEAN') ON CONFLICT DO NOTHING;
INSERT INTO media_channel_account(id,tenant_id,merchant_id,provider_code,display_name,status) VALUES ('01J00000000000000000000C01','01J0000000000000000000000A','01J00000000000000000000M01','mock_social_feed','FI channel','CONNECTED') ON CONFLICT DO NOTHING;
SEED
echo "seed_rc=$?"
cd "$WS/apps/api"
export MEDIA_FI_DB="$DB"
export MEDIA_FI_ADMIN_URL="postgresql://fi_admin:fi_admin_pw_2026@127.0.0.1:55435/$DB"
export MEDIA_FI_PLATFORM_URL="postgresql://gcos_platform_app:lead_plat_pw_2026@127.0.0.1:55435/$DB"
./node_modules/.bin/vitest run src/media/media.pg16.e2e.test.ts --reporter=verbose
echo "finished_at=$(date -u +%FT%TZ)"
echo "evidence=$LOG"
