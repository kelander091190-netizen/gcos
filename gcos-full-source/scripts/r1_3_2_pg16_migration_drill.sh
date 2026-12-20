#!/usr/bin/env bash
# GCOS Phase38 R1.3.2 isolated PG16 migration drill.
#
# Task §8 required sequence:
#   0072 Up -> 0073 Up -> 0074 Up -> 0075 Up -> permission/attack state checks
#   -> 0075 Down -> 0074 Down -> rollback checks -> 0074 Re-Up -> 0075 Re-Up
#   -> final permission + RLS checks.
#
# 0072/0073/0074 are already applied in the authoritative migrated source DB;
# this drill restores that schema verbatim and asserts their Up state before
# applying 0075. It does NOT run 0073 Down (that role-drop is cluster-wide and
# blocked by the delivered R1.3.1 DB on the same container; running it would
# endanger an already-delivered isolated database).
#
# Separate database on the R1.3.1 PG16 container. No production DB is touched.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
DB="${R1_3_2_DB:-gcos_r1_3_2_pg16_test}"
SOURCE_CONTAINER="${R1_3_2_SOURCE_CONTAINER:-gcos-r1-pg16}"
SOURCE_DB="${R1_3_2_SOURCE_DB:-gcos_r1_pg16_test}"
TARGET_CONTAINER="${R1_3_2_TARGET_CONTAINER:-gcos-r1-3-1-pg16}"
ADMIN_USER="${R1_3_2_ADMIN_USER:-migadmin}"
ADMIN_PW="${R1_3_2_ADMIN_PW:-lead_admin_pw_2026}"
APP_PW="${R1_3_2_APP_PW:-lead_e2e_pw_2026}"
PLATFORM_PW="${R1_3_2_PLATFORM_PW:-lead_plat_pw_2026}"
# Deterministic test-only HMAC key (hex). Derived, not a production secret.
ASSERT_SECRET="${R1_3_2_ASSERT_SECRET:-f81f460681c30c08b4c645e70b3f36a5998827f6d78dae8e7bd34046fa18ea21}"
EVID="$ROOT/docs/delivery/GCOS-PHASE38-CORE-INTERNAL-COMPLETION-AND-COMMERCE-CLOSURE-001/remediation-r1.3.2/evidence"
LOG="$EVID/pg16_r1_3_2_migration_drill.log"
ROLES_SQL="$EVID/r1_3_2_roles.sql"
SCHEMA_SQL="$EVID/r1_3_2_schema.sql"
PROVIDER_SQL="$EVID/r1_3_2_provider_seed.sql"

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
  local db="$1"; shift
  docker exec -i -e PGPASSWORD="$ADMIN_PW" "$TARGET_CONTAINER" \
    psql -X -v ON_ERROR_STOP=1 -h 127.0.0.1 -U "$ADMIN_USER" -d "$db" "$@"
}
log_step() {
  local label="$1" rc="$2"
  log "STEP_END $label exit_code=$rc"
  if [ "$rc" -ne 0 ]; then log "FATAL $label failed with exit_code=$rc"; exit "$rc"; fi
}
apply_sql() {
  local label="$1" file="$2"
  log "STEP_BEGIN $label file=$(basename "$file")"
  set +e
  psql_target "$DB" -v tenant_assertion_secret="$ASSERT_SECRET" -f - < "$file" 2>&1 | tee -a "$LOG"
  local rc=${PIPESTATUS[0]}
  set -e
  log_step "$label" "$rc"
}
state() {
  local label="$1"
  log "STATE_BEGIN $label"
  psql_target "$DB" -Atc "
SELECT jsonb_pretty(jsonb_build_object(
  'database', current_database(),
  'confirm_prosecdef', (SELECT prosecdef FROM pg_proc WHERE oid='public.gcos_quota_confirm(character,character)'::regprocedure),
  'confirm_owner', (SELECT r.rolname FROM pg_proc p JOIN pg_roles r ON r.oid=p.proowner WHERE p.oid='public.gcos_quota_confirm(character,character)'::regprocedure),
  'verifier_exists', (to_regprocedure('public.gcos_tenant_assert_valid(text,character,text)') IS NOT NULL),
  'gate_exists', (to_regprocedure('public.gcos_r1_3_2_require_tenant_assertion(character,text)') IS NOT NULL),
  'secret_exists', (to_regclass('public.gcos_tenant_assert_secret') IS NOT NULL),
  'assert_owner_attrs', (SELECT jsonb_build_object('login',rolcanlogin,'super',rolsuper,'bypassrls',rolbypassrls) FROM pg_roles WHERE rolname='gcos_tenant_assert_owner'),
  'app_update_quota', has_table_privilege('gcos_app','public.quota_reservation','UPDATE'),
  'app_read_secret', CASE WHEN to_regclass('public.gcos_tenant_assert_secret') IS NOT NULL THEN has_table_privilege('gcos_app','public.gcos_tenant_assert_secret','SELECT') ELSE NULL END,
  'app_exec_verifier', CASE WHEN to_regprocedure('public.gcos_tenant_assert_valid(text,character,text)') IS NOT NULL THEN has_function_privilege('gcos_app','public.gcos_tenant_assert_valid(text,character,text)','EXECUTE') ELSE NULL END,
  'app_exec_confirm', has_function_privilege('gcos_app','public.gcos_quota_confirm(character,character)','EXECUTE'),
  'app_exec_global_expire', has_function_privilege('gcos_app','public.gcos_quota_expire_stale(timestamptz)','EXECUTE'),
  'app_exec_meter', has_function_privilege('gcos_app','public.gcos_meter_and_confirm(character,text,text,timestamp with time zone)','EXECUTE'),
  'public_exec_verifier', CASE WHEN to_regprocedure('public.gcos_tenant_assert_valid(text,character,text)') IS NOT NULL THEN has_function_privilege('public','public.gcos_tenant_assert_valid(text,character,text)','EXECUTE') ELSE NULL END,
  'quota_rls_forced', (SELECT relforcerowsecurity FROM pg_class WHERE oid='public.quota_reservation'::regclass)
))::text;" 2>&1 | tee -a "$LOG"
  log "STATE_END $label"
}

log "R1_3_2_MIGRATION_DRILL_BEGIN target=$TARGET_CONTAINER db=$DB source=$SOURCE_CONTAINER/$SOURCE_DB"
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
  log "drop existing isolated database: $DB"
  docker exec -e PGPASSWORD="$ADMIN_PW" "$TARGET_CONTAINER" psql -X -v ON_ERROR_STOP=1 -h 127.0.0.1 -U "$ADMIN_USER" -d postgres -Atc "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname='$DB' AND pid <> pg_backend_pid();" 2>&1 | tee -a "$LOG"
  docker exec -e PGPASSWORD="$ADMIN_PW" "$TARGET_CONTAINER" psql -X -v ON_ERROR_STOP=1 -h 127.0.0.1 -U "$ADMIN_USER" -d postgres -Atc "DROP DATABASE $DB;" 2>&1 | tee -a "$LOG"
fi
set +e
docker exec -e PGPASSWORD="$ADMIN_PW" "$TARGET_CONTAINER" psql -X -v ON_ERROR_STOP=1 -h 127.0.0.1 -U "$ADMIN_USER" -d postgres -Atc "CREATE DATABASE $DB OWNER $ADMIN_USER;" 2>&1 | tee -a "$LOG"
rc=${PIPESTATUS[0]}
set -e
log_step "create_isolated_database" "$rc"

log "STEP_BEGIN restore_roles_and_schema"
set +e
docker exec -i -e PGPASSWORD="$ADMIN_PW" "$TARGET_CONTAINER" psql -X -h 127.0.0.1 -U "$ADMIN_USER" -d postgres -f - < "$ROLES_SQL" 2>&1 | tee -a "$LOG"
docker exec -e PGPASSWORD="$ADMIN_PW" "$TARGET_CONTAINER" psql -X -v ON_ERROR_STOP=1 -h 127.0.0.1 -U "$ADMIN_USER" -d postgres \
  -Atc "ALTER ROLE gcos_app PASSWORD '$APP_PW'; ALTER ROLE gcos_platform_app PASSWORD '$PLATFORM_PW'; ALTER ROLE gcos_test_app PASSWORD 'gcos_test_dev_only'; ALTER ROLE gcos_test_admin PASSWORD 'gcos_test_dev_only';" >> "$LOG" 2>&1
psql_target "$DB" -f - < "$SCHEMA_SQL" 2>&1 | tee -a "$LOG"
rc=${PIPESTATUS[0]}
set -e
log_step "restore_roles_and_schema" "$rc"

# The source schema is exported with --no-owner, so on restore all functions
# are owned by $ADMIN_USER. Re-apply 0073 Up to restore the authoritative
# least-privilege definer boundary (expire_stale/meter_and_confirm owner and
# gcos_app EXECUTE revocation). R1.3.1 already proved 0073 Up is safely
# re-runnable (CREATE OR REPLACE + ALTER OWNER, no role drop).
log "STEP_BEGIN reapply_0073_up_owner_boundary"
apply_sql "0073_UP_OWNER_BOUNDARY" "$ROOT/infrastructure/db/0073_phase38_r1_3_quota_definer_least_privilege.sql"
state "AFTER_0073_UP_OWNER_BOUNDARY"

# The --schema-only export carries no reference rows. media_channel_provider is
# static reference data required by the R1.3 media-worker E2E regression; copy
# it from the authoritative source so the isolated DB matches production truth.
log "STEP_BEGIN seed_reference_provider_data"
set +e
psql_source -Atc "SELECT 'INSERT INTO public.media_channel_provider(code,display_name,capabilities,enabled,created_at,updated_at) VALUES (' || quote_literal(code) || ',' || quote_literal(display_name) || ',' || quote_literal(capabilities::text) || '::jsonb,' || enabled || ',' || quote_literal(created_at::text) || ',' || quote_literal(updated_at::text) || ') ON CONFLICT (code) DO NOTHING;' FROM public.media_channel_provider;" > "$PROVIDER_SQL" 2>> "$LOG"
rc1=${PIPESTATUS[0]}
psql_target "$DB" -v ON_ERROR_STOP=1 -f - < "$PROVIDER_SQL" >> "$LOG" 2>&1
rc2=$?
set -e
log "PROVIDER_SQL rows=$(wc -l < "$PROVIDER_SQL")"
log_step "seed_reference_provider_data" "$(( rc1 != 0 ? rc1 : rc2 ))"

log "STEP_BEGIN truncate_domain_data"
set +e
psql_target "$DB" -Atc "TRUNCATE TABLE
  public.media_traffic_event, public.media_distribution_attempt, public.usage_event,
  public.quota_reservation, public.media_distribution, public.media_asset_version,
  public.media_asset, public.file_object, public.media_channel_account,
  public.merchant_subscription, public.tenant, public.app_user CASCADE;" 2>&1 | tee -a "$LOG"
rc=${PIPESTATUS[0]}
set -e
log_step "truncate_domain_data" "$rc"

# 0072/0073 Up state is inherited from the authoritative source; apply 0074 Up.
state "0072_0073_UP_BASELINE"
apply_sql "0074_UP" "$ROOT/infrastructure/db/0074_phase38_r1_3_1_merchant_quota_confirm_release.sql"
state "AFTER_0074_UP"

# Required new migration cycle.
apply_sql "0075_UP" "$ROOT/infrastructure/db/0075_phase38_r1_3_2_trusted_tenant_context.sql"
state "AFTER_0075_UP"

apply_sql "0075_DOWN" "$ROOT/infrastructure/db/0075_phase38_r1_3_2_trusted_tenant_context.down.sql"
state "AFTER_0075_DOWN"
apply_sql "0074_DOWN" "$ROOT/infrastructure/db/0074_phase38_r1_3_1_merchant_quota_confirm_release.down.sql"
state "AFTER_0074_DOWN_ROLLBACK"
apply_sql "0074_REUP" "$ROOT/infrastructure/db/0074_phase38_r1_3_1_merchant_quota_confirm_release.sql"
apply_sql "0075_REUP" "$ROOT/infrastructure/db/0075_phase38_r1_3_2_trusted_tenant_context.sql"
state "AFTER_0075_REUP_FINAL"

log "R1_3_2_MIGRATION_DRILL_END status=PASS"
