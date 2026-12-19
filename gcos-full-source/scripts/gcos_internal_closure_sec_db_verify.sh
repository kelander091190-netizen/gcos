#!/usr/bin/env bash
# GCOS internal-closure task #5 - isolated PG16 verification for NEW_GAP-001..004.
# Creates a scratch DB, applies infrastructure/db/0001..0070 (Up), runs real
# role/RLS/permission assertions, exercises each new Down then re-Up, and drops
# the scratch DB. NEVER connects to a production DSN. NEVER writes to <BACKUP_ROOT>.
set -u
WS="/e/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127"
DBDIR="$WS/infrastructure/db"
C="${PGCONTAINER:-gcos-phaseE-remediation-pg16}"
ADMIN="${PGADMIN:-migadmin}"
DB="${VERIFY_DB:-gcos_int_closure_sec_$$}"
PASS=0; FAIL=0

hdr(){ echo "----- $* -----"; }
ok(){ echo "PASS $1"; PASS=$((PASS+1)); }
no(){ echo "FAIL $1 :: $2"; FAIL=$((FAIL+1)); }

echo "###############################################################################"
echo "# GCOS INTERNAL CLOSURE SEC DB VERIFY START_UTC=$(date -u +%Y-%m-%dT%H:%M:%SZ)"
echo "# container=$C scratch_db=$DB"
echo "###############################################################################"

docker ps --format '{{.Names}}' | grep -qx "$C" || { echo "container $C not running -> BLOCKED"; exit 97; }
docker exec "$C" psql -U "$ADMIN" -d postgres -v ON_ERROR_STOP=1 -q \
  -c "DROP DATABASE IF EXISTS $DB;" -c "CREATE DATABASE $DB;" >/dev/null 2>&1 \
  || { echo "cannot create scratch db -> BLOCKED"; exit 95; }

psqlq(){ docker exec "$C" psql -U "$ADMIN" -d "$DB" -v ON_ERROR_STOP=1 -q -tA -c "$1" 2>&1 | tr -d '\r'; }
apply(){ docker exec -i "$C" psql -U "$ADMIN" -d "$DB" -v ON_ERROR_STOP=1 -q -f - < "$1" 2>&1; }

hdr "[1] APPLY UP MIGRATIONS 0001..latest"
N=0; UF=0
while IFS= read -r f; do
  bn=$(basename "$f"); case "$bn" in *.down.sql) continue;; esac
  out=$(apply "$f"); rc=$?
  N=$((N+1))
  [ $rc -eq 0 ] || { UF=$((UF+1)); echo "  UP FAIL $bn :: $(echo "$out" | tail -2 | tr '\n' ' ')"; }
done < <(for f in "$DBDIR"/[0-9][0-9][0-9][0-9]*.sql; do
  bn=$(basename "$f"); case "$bn" in *.down.sql) continue;; esac
  num="${bn%%_*}"; rank=0
  case "$bn" in 0014a_*) num=0013; rank=2;; esac
  case "$bn" in *quote_access_write.patch*) rank=1;; esac
  printf '%s\t%s\t%s\n' "$num" "$rank" "$f"
done | sort | cut -f3)
echo "MIGRATIONS_APPLIED=$N UP_FAIL=$UF"
[ "$UF" -eq 0 ] || { echo "UP migration failures -> abort"; docker exec "$C" psql -U "$ADMIN" -d postgres -qc "DROP DATABASE IF EXISTS $DB;" >/dev/null 2>&1; exit 96; }

TENANT='01J0000000000000000000000A'
USER='01J0000000000000000000000V'

hdr "[2] NEW_GAP-001 tenant GUC forgery guard"
owner=$(psqlq "SELECT pg_get_userbyid(proowner) FROM pg_proc WHERE oid='public.gcos_internal_set_tenant_context(text,text)'::regprocedure;")
[ "$owner" = "gcos_tenant_ctx_owner" ] && ok "0067 guard owner=$owner" || no "0067 guard owner" "$owner"
super=$(psqlq "SELECT rolsuper::text||'/'||rolcanlogin::text FROM pg_roles WHERE rolname='gcos_tenant_ctx_owner';")
[ "$super" = "false/false" ] && ok "0067 guard role NOSUPERUSER/NOLOGIN" || no "0067 guard role attrs" "$super"
# Forged raw set_config as gcos_app must be detected as invalid.
forged=$(psqlq "BEGIN; SET LOCAL ROLE gcos_app; SELECT set_config('app.tenant_id','$TENANT',true); SELECT public.gcos_internal_tenant_context_valid()::text; COMMIT;" | tail -1)
[ "$forged" = "false" ] && ok "raw forged app.tenant_id detected invalid" || no "forged GUC detection" "$forged"
# gcos_app cannot read the seal table.
sealerr=$(psqlq "BEGIN; SET LOCAL ROLE gcos_app; SELECT secret FROM public.gcos_tenant_context_seal; COMMIT;" 2>&1)
echo "$sealerr" | grep -qi "permission denied" && ok "seal table denied to gcos_app" || no "seal table ACL" "$sealerr"
# Positive path: seed one tenant/membership, then the trusted setter validates.
psqlq "INSERT INTO public.app_user(id,email,password_hash) VALUES ('$USER','sec-closure@test.local','x') ON CONFLICT DO NOTHING;" >/dev/null
psqlq "INSERT INTO public.tenant(id,owner_user_id,name) VALUES ('$TENANT','$USER','sec-closure') ON CONFLICT DO NOTHING;" >/dev/null
psqlq "INSERT INTO public.membership(tenant_id,user_id) VALUES ('$TENANT','$USER') ON CONFLICT DO NOTHING;" >/dev/null
valid=$(psqlq "BEGIN; SET LOCAL ROLE gcos_app; SELECT public.gcos_internal_set_tenant_context('$TENANT','$USER'); SELECT public.gcos_internal_tenant_context_valid()::text; COMMIT;" | tail -1)
[ "$valid" = "true" ] && ok "trusted setter yields valid context" || no "trusted setter positive" "$valid"
bad=$(psqlq "BEGIN; SET LOCAL ROLE gcos_app; SELECT public.gcos_internal_set_tenant_context('$TENANT','01J0000000000000000000000Z'); COMMIT;" 2>&1)
echo "$bad" | grep -q "INT_CLOSURE_0067_MEMBERSHIP_NOT_FOUND" && ok "non-member user rejected" || no "membership validation" "$bad"

hdr "[3] NEW_GAP-002 definer owner hardening"
mig=$(psqlq "SELECT count(*) FROM pg_proc WHERE prosecdef AND pronamespace='public'::regnamespace AND pg_get_userbyid(proowner)='migadmin';")
[ "$mig" = "0" ] && ok "migadmin-owned SECURITY DEFINER = 0 (was 16)" || no "migadmin definer count" "$mig"
new=$(psqlq "SELECT count(*) FROM pg_proc WHERE prosecdef AND pronamespace='public'::regnamespace AND pg_get_userbyid(proowner)='gcos_internal_definer_owner';")
[ "$new" -gt 0 ] && ok "re-owned SECURITY DEFINER functions = $new" || no "re-owned definer count" "$new"
logged=$(psqlq "SELECT count(*) FROM public.gcos_internal_definer_owner_reassign;")
[ "$logged" = "$new" ] && ok "reassign log rows=$logged matches" || no "reassign log" "$logged=$logged new=$new"

hdr "[4] NEW_GAP-003 read-all policy scoping"
opsq=$(psqlq "SELECT qual FROM pg_policies WHERE schemaname='public' AND tablename='ops_sla_rule' AND policyname='ops_sla_rule_read';")
echo "$opsq" | grep -q "gcos_platform_app" && ok "ops_sla_rule_read scoped to platform role" || no "ops_sla_rule policy" "$opsq"
medq=$(psqlq "SELECT qual FROM pg_policies WHERE schemaname='public' AND tablename='media_channel_provider' AND policyname='media_channel_provider_read_all';")
echo "$medq" | grep -q "tenant_id" && echo "$medq" | grep -q "enabled" && ok "media_channel_provider_read_all scoped" || no "media policy" "$medq"
appops=$(psqlq "BEGIN; SET LOCAL ROLE gcos_app; SELECT count(*)::text FROM public.ops_sla_rule; COMMIT;" | tail -1)
[ "$appops" = "0" ] && ok "gcos_app ops_sla_rule direct rows=0 (was 7)" || no "gcos_app ops_sla_rule rows" "$appops"
appmed=$(psqlq "BEGIN; SET LOCAL ROLE gcos_app; SELECT count(*)::text FROM public.media_channel_provider; COMMIT;" | tail -1)
[ "$appmed" = "0" ] && ok "gcos_app media_channel_provider direct rows=0 (was 3)" || no "gcos_app provider rows" "$appmed"
pfops=$(psqlq "BEGIN; SET LOCAL ROLE gcos_platform_app; SELECT count(*)::text FROM public.ops_sla_rule; COMMIT;" | tail -1)
[ "$pfops" = "7" ] && ok "gcos_platform_app ops_sla_rule rows=7 preserved" || no "platform ops_sla_rule rows" "$pfops"
pfmed=$(psqlq "BEGIN; SET LOCAL ROLE gcos_platform_app; SELECT count(*)::text FROM public.media_channel_provider; COMMIT;" | tail -1)
[ "$pfmed" = "3" ] && ok "gcos_platform_app provider rows=3 preserved" || no "platform provider rows" "$pfmed"
tenantmed=$(psqlq "BEGIN; SET LOCAL ROLE gcos_app; SELECT set_config('app.tenant_id','$TENANT',true); SELECT count(*)::text FROM public.media_channel_provider; COMMIT;" | tail -1)
[ "$tenantmed" = "3" ] && ok "bound-tenant provider read still works (3)" || no "tenant provider read" "$tenantmed"

hdr "[5] NEW_GAP-004 reconciliation EXECUTE revoke"
appexec=$(psqlq "SELECT has_function_privilege('gcos_app','public.gcos_reconciliation_case_list_v2()','EXECUTE')::text;")
[ "$appexec" = "false" ] && ok "gcos_app EXECUTE revoked" || no "gcos_app EXECUTE" "$appexec"
pfexec=$(psqlq "SELECT has_function_privilege('gcos_platform_app','public.gcos_reconciliation_case_list_v2()','EXECUTE')::text;")
[ "$pfexec" = "true" ] && ok "gcos_platform_app EXECUTE granted" || no "platform EXECUTE" "$pfexec"

hdr "[6] DOWN / RE-UP reversibility for 0067..0070"
for n in 0070 0069 0068 0067; do
  df=$(ls "$DBDIR"/${n}_*.down.sql 2>/dev/null | head -1)
  [ -n "$df" ] || { no "down file $n exists" "missing"; continue; }
  out=$(apply "$df"); rc=$?
  [ $rc -eq 0 ] && ok "down $n applies" || no "down $n" "$(echo "$out" | tail -2)"
done
back=$(psqlq "SELECT count(*) FROM pg_proc WHERE prosecdef AND pronamespace='public'::regnamespace AND pg_get_userbyid(proowner)='migadmin';")
[ "$back" = "16" ] && ok "down restored migadmin definer count=16" || no "down definer restore" "$back"
restoreexec=$(psqlq "SELECT has_function_privilege('gcos_app','public.gcos_reconciliation_case_list_v2()','EXECUTE')::text;")
[ "$restoreexec" = "true" ] && ok "down restored gcos_app reconciliation EXECUTE" || no "down reconciliation grant" "$restoreexec"
for n in 0067 0068 0069 0070; do
  uf=$(ls "$DBDIR"/${n}_*.sql 2>/dev/null | grep -v '\.down\.sql' | head -1)
  out=$(apply "$uf"); rc=$?
  [ $rc -eq 0 ] && ok "re-up $n applies" || no "re-up $n" "$(echo "$out" | tail -2)"
done

echo "###############################################################################"
echo "RESULT PASS=$PASS FAIL=$FAIL END_UTC=$(date -u +%Y-%m-%dT%H:%M:%SZ)"
docker exec "$C" psql -U "$ADMIN" -d postgres -qc "DROP DATABASE IF EXISTS $DB;" >/dev/null 2>&1
[ "$FAIL" -eq 0 ] || exit 1
exit 0
