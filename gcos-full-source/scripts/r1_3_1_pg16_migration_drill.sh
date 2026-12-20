#!/usr/bin/env bash
# GCOS Phase38 R1.3.1 isolated PG16 migration drill.
#
# Uses a SEPARATE PostgreSQL container so the delivered 0073 Down (which drops
# gcos_quota_definer_owner) cannot be blocked by dependencies in the older R1.3
# test database. Schema and roles are copied from the authoritative isolated
# PG16 source, domain data is truncated, then:
#   0073 Down -> Up -> Down -> Re-Up -> 0074 Up -> Down -> Re-Up
# Every step is logged verbatim with its exit code.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
DB="${R1_3_1_DB:-gcos_r1_3_1_pg16_test}"
SOURCE_CONTAINER="${R1_3_1_SOURCE_CONTAINER:-gcos-r1-pg16}"
SOURCE_DB="${R1_3_1_SOURCE_DB:-gcos_r1_pg16_test}"
TARGET_CONTAINER="${R1_3_1_TARGET_CONTAINER:-gcos-r1-3-1-pg16}"
ADMIN_USER="${R1_3_1_ADMIN_USER:-migadmin}"
ADMIN_PW="${R1_3_1_ADMIN_PW:-lead_admin_pw_2026}"
APP_PW="${R1_3_1_APP_PW:-lead_e2e_pw_2026}"
PLATFORM_PW="${R1_3_1_PLATFORM_PW:-lead_plat_pw_2026}"
EVID="$ROOT/docs/delivery/GCOS-PHASE38-CORE-INTERNAL-COMPLETION-AND-COMMERCE-CLOSURE-001/remediation-r1.3.1/evidence"
LOG="$EVID/pg16_r1_3_1_migration_drill.log"
ROLES_SQL="$EVID/pg16_r1_3_1_roles.sql"
SCHEMA_SQL="$EVID/pg16_r1_3_1_schema.sql"

mkdir -p "$EVID"
: > "$LOG"

log() {
  printf '%s %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$*" | tee -a "$LOG"
}

psql_source() {
  docker exec -i -e PGPASSWORD="$ADMIN_PW" "$SOURCE_CONTAINER" \
    psql -X -v ON_ERROR_STOP=1 -h 127.0.0.1 -U "$ADMIN_USER" -d "$SOURCE_DB" "$@"
}

psql_target() {
  local db="$1"
  shift
  docker exec -i -e PGPASSWORD="$ADMIN_PW" "$TARGET_CONTAINER" \
    psql -X -v ON_ERROR_STOP=1 -h 127.0.0.1 -U "$ADMIN_USER" -d "$db" "$@"
}

log_step() {
  local label="$1"
  local rc="$2"
  log "STEP_END $label exit_code=$rc"
  if [ "$rc" -ne 0 ]; then
    log "FATAL $label failed with exit_code=$rc"
    exit "$rc"
  fi
}

apply_sql() {
  local label="$1"
  local file="$2"
  log "STEP_BEGIN $label file=$file"
  set +e
  psql_target "$DB" -f - < "$file" 2>&1 | tee -a "$LOG"
  local rc=${PIPESTATUS[0]}
  set -e
  log_step "$label" "$rc"
}

state() {
  local label="$1"
  log "STATE_BEGIN $label"
  psql_target "$DB" -Atc "
SELECT jsonb_pretty(jsonb_build_object(
  'server_version', current_setting('server_version'),
  'database', current_database(),
  'confirm_owner', (SELECT r.rolname FROM pg_proc p JOIN pg_roles r ON r.oid=p.proowner WHERE p.oid='public.gcos_quota_confirm(character,character)'::regprocedure),
  'confirm_prosecdef', (SELECT prosecdef FROM pg_proc WHERE oid='public.gcos_quota_confirm(character,character)'::regprocedure),
  'release_owner', (SELECT r.rolname FROM pg_proc p JOIN pg_roles r ON r.oid=p.proowner WHERE p.oid='public.gcos_quota_release(character,character)'::regprocedure),
  'release_prosecdef', (SELECT prosecdef FROM pg_proc WHERE oid='public.gcos_quota_release(character,character)'::regprocedure),
  'app_update_quota_reservation', has_table_privilege('gcos_app','public.quota_reservation','UPDATE'),
  'app_execute_confirm', has_function_privilege('gcos_app','public.gcos_quota_confirm(character,character)','EXECUTE'),
  'app_execute_release', has_function_privilege('gcos_app','public.gcos_quota_release(character,character)','EXECUTE'),
  'app_execute_global_expire', has_function_privilege('gcos_app','public.gcos_quota_expire_stale(timestamptz)','EXECUTE'),
  'public_execute_confirm', has_function_privilege('public','public.gcos_quota_confirm(character,character)','EXECUTE'),
  'public_execute_release', has_function_privilege('public','public.gcos_quota_release(character,character)','EXECUTE'),
  'confirm_search_path', (SELECT proconfig FROM pg_proc WHERE oid='public.gcos_quota_confirm(character,character)'::regprocedure),
  'release_search_path', (SELECT proconfig FROM pg_proc WHERE oid='public.gcos_quota_release(character,character)'::regprocedure),
  'quota_policy', (SELECT qual::text FROM pg_policies WHERE schemaname='public' AND tablename='quota_reservation' AND policyname='quota_reservation_isolation')
))::text;" 2>&1 | tee -a "$LOG"
  log "STATE_END $label"
}

log "R1_3_1_MIGRATION_DRILL_BEGIN target=$TARGET_CONTAINER db=$DB source=$SOURCE_CONTAINER/$SOURCE_DB"
log "TARGET_SERVER_VERSION $(docker exec -e PGPASSWORD="$ADMIN_PW" "$TARGET_CONTAINER" psql -X -At -h 127.0.0.1 -U "$ADMIN_USER" -d postgres -c 'show server_version;')"

log "STEP_BEGIN export_roles_and_schema"
set +e
psql_source -Atc "
SELECT 'CREATE ROLE ' || quote_ident(rolname) || ' ' ||
       CASE WHEN rolcanlogin THEN 'LOGIN' ELSE 'NOLOGIN' END ||
       CASE WHEN rolsuper THEN ' SUPERUSER' ELSE ' NOSUPERUSER' END ||
       CASE WHEN rolbypassrls THEN ' BYPASSRLS' ELSE ' NOBYPASSRLS' END ||
       CASE WHEN rolcreatedb THEN ' CREATEDB' ELSE ' NOCREATEDB' END ||
       CASE WHEN rolcreaterole THEN ' CREATEROLE' ELSE ' NOCREATEROLE' END ||
       CASE WHEN rolreplication THEN ' REPLICATION' ELSE ' NOREPLICATION' END || ';'
  FROM pg_roles
 WHERE rolname NOT LIKE 'pg\_%' AND rolname NOT IN ('postgres', '$ADMIN_USER')
 ORDER BY 1;" > "$ROLES_SQL" 2>> "$LOG"
rc1=${PIPESTATUS[0]}
docker exec -e PGPASSWORD="$ADMIN_PW" "$SOURCE_CONTAINER" \
  pg_dump -h 127.0.0.1 -U "$ADMIN_USER" -d "$SOURCE_DB" \
    --schema-only --no-owner > "$SCHEMA_SQL" 2>> "$LOG"
rc2=$?
set -e
rc=$(( rc1 != 0 ? rc1 : rc2 ))
log "ROLES_SQL lines=$(wc -l < "$ROLES_SQL") SCHEMA_SQL bytes=$(wc -c < "$SCHEMA_SQL")"
log_step "export_roles_and_schema" "$rc"

log "STEP_BEGIN create_isolated_database"
EXISTS_COUNT="$(docker exec -e PGPASSWORD="$ADMIN_PW" "$TARGET_CONTAINER" psql -X -v ON_ERROR_STOP=1 -h 127.0.0.1 -U "$ADMIN_USER" -d postgres -Atc "SELECT count(*) FROM pg_database WHERE datname='$DB';" | tr -d '[:space:]')"
if [ "$EXISTS_COUNT" != "0" ]; then
  if [ "${R1_3_1_FORCE_RECREATE:-0}" != "1" ]; then
    log "FATAL isolated database already exists: $DB"
    exit 90
  fi
  log "FORCE_RECREATE dropping existing isolated database: $DB"
  docker exec -e PGPASSWORD="$ADMIN_PW" "$TARGET_CONTAINER" psql -X -v ON_ERROR_STOP=1 -h 127.0.0.1 -U "$ADMIN_USER" -d postgres -Atc "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname='$DB' AND pid <> pg_backend_pid();" 2>&1 | tee -a "$LOG"
  docker exec -e PGPASSWORD="$ADMIN_PW" "$TARGET_CONTAINER" psql -X -v ON_ERROR_STOP=1 -h 127.0.0.1 -U "$ADMIN_USER" -d postgres -Atc "DROP DATABASE $DB;" 2>&1 | tee -a "$LOG"
fi
set +e
docker exec -e PGPASSWORD="$ADMIN_PW" "$TARGET_CONTAINER" psql -X -v ON_ERROR_STOP=1 -h 127.0.0.1 -U "$ADMIN_USER" -d postgres -Atc "CREATE DATABASE $DB OWNER $ADMIN_USER;" 2>&1 | tee -a "$LOG"
rc=${PIPESTATUS[0]}
set -e
log_step "create_isolated_database" "$rc"

log "STEP_BEGIN restore_roles"
# Roles are cluster-wide and survive database recreation. CREATE ROLE errors for
# pre-existing roles are therefore benign here; the final assertion below is
# the authoritative check.
set +e
docker exec -i -e PGPASSWORD="$ADMIN_PW" "$TARGET_CONTAINER" \
  psql -X -h 127.0.0.1 -U "$ADMIN_USER" -d postgres -f - < "$ROLES_SQL" 2>&1 | tee -a "$LOG"
docker exec -e PGPASSWORD="$ADMIN_PW" "$TARGET_CONTAINER" \
  psql -X -v ON_ERROR_STOP=1 -h 127.0.0.1 -U "$ADMIN_USER" -d postgres \
  -Atc "ALTER ROLE gcos_app PASSWORD '$APP_PW'; ALTER ROLE gcos_platform_app PASSWORD '$PLATFORM_PW'; ALTER ROLE gcos_test_app PASSWORD 'gcos_test_dev_only'; ALTER ROLE gcos_test_admin PASSWORD 'gcos_test_dev_only';" >> "$LOG" 2>&1
rc=$?
set -e
ROLE_COUNT="$(docker exec -e PGPASSWORD="$ADMIN_PW" "$TARGET_CONTAINER" psql -X -v ON_ERROR_STOP=1 -h 127.0.0.1 -U "$ADMIN_USER" -d postgres -Atc "SELECT count(*) FROM pg_roles WHERE rolname IN ('gcos_app','gcos_platform_app','gcos_quota_definer_owner');" | tr -d '[:space:]')"
if [ "$ROLE_COUNT" != "3" ]; then
  log "FATAL required roles missing after restore: count=$ROLE_COUNT"
  rc=91
fi
log_step "restore_roles" "$rc"

log "STEP_BEGIN restore_schema"
set +e
psql_target "$DB" -f - < "$SCHEMA_SQL" 2>&1 | tee -a "$LOG"
rc=${PIPESTATUS[0]}
set -e
log_step "restore_schema" "$rc"

log "STEP_BEGIN truncate_domain_data"
set +e
psql_target "$DB" -Atc "TRUNCATE TABLE
  public.media_traffic_event,
  public.media_distribution_attempt,
  public.usage_event,
  public.quota_reservation,
  public.media_distribution,
  public.media_asset_version,
  public.media_asset,
  public.file_object,
  public.media_channel_account,
  public.merchant_subscription,
  public.tenant,
  public.app_user
  CASCADE;" 2>&1 | tee -a "$LOG"
rc=${PIPESTATUS[0]}
set -e
log_step "truncate_domain_data" "$rc"

log "STEP_BEGIN restore_media_channel_provider_seed"
set +e
psql_target "$DB" -Atc "INSERT INTO public.media_channel_provider
  (code, display_name, capabilities, enabled, created_at, updated_at)
VALUES
  ('mock_social_feed','Mock Social Feed','{\"text\":true,\"image\":true,\"video\":true,\"max_caption\":2200,\"schedulable\":true}',true,now(),now()),
  ('mock_video_channel','Mock Video Channel','{\"text\":true,\"image\":false,\"video\":true,\"max_caption\":1500,\"schedulable\":true}',true,now(),now()),
  ('mock_shop_broadcast','Mock Shop Broadcast','{\"text\":true,\"image\":true,\"video\":false,\"max_caption\":500,\"schedulable\":false}',true,now(),now())
ON CONFLICT (code) DO NOTHING;" 2>&1 | tee -a "$LOG"
rc=${PIPESTATUS[0]}
set -e
log_step "restore_media_channel_provider_seed" "$rc"

# Restored schema already contains delivered 0073. Establish the documented
# pre-0073 baseline first so the required Up/Down/Re-Up cycle is real.
apply_sql "0073_DOWN_TO_PRE_UP_BASELINE" "$ROOT/infrastructure/db/0073_phase38_r1_3_quota_definer_least_privilege.down.sql"
state "BEFORE_0073_UP"

apply_sql "0073_UP" "$ROOT/infrastructure/db/0073_phase38_r1_3_quota_definer_least_privilege.sql"
state "AFTER_0073_UP"

apply_sql "0073_DOWN" "$ROOT/infrastructure/db/0073_phase38_r1_3_quota_definer_least_privilege.down.sql"
state "AFTER_0073_DOWN"

apply_sql "0073_REUP" "$ROOT/infrastructure/db/0073_phase38_r1_3_quota_definer_least_privilege.sql"
state "AFTER_0073_REUP"

apply_sql "0074_UP" "$ROOT/infrastructure/db/0074_phase38_r1_3_1_merchant_quota_confirm_release.sql"
state "AFTER_0074_UP"

apply_sql "0074_DOWN" "$ROOT/infrastructure/db/0074_phase38_r1_3_1_merchant_quota_confirm_release.down.sql"
state "AFTER_0074_DOWN"

apply_sql "0074_REUP" "$ROOT/infrastructure/db/0074_phase38_r1_3_1_merchant_quota_confirm_release.sql"
state "AFTER_0074_REUP_FINAL"

log "R1_3_1_MIGRATION_DRILL_END status=PASS"
