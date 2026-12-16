#!/usr/bin/env bash
# GCOS next-commerce-media — isolated PG16 verification for 0060 Media native core:
# apply 0001..0059, snapshot, apply 0060, catalog/RLS/ACL/two-tenant checks,
# Down -> snapshot compare, ReUp -> restore checks. Scratch DB only.
set +e
WS="/e/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127"
DBDIR="$WS/infrastructure/db"
C="${PGCONTAINER:-gcos-phaseE-remediation-pg16}"
ADMIN="${PGADMIN:-migadmin}"
DB="gcos_media_verify_001"
WORK="$(mktemp -d)"
PASS=0; FAIL=0
ok(){ echo "  [PASS] $1"; PASS=$((PASS+1)); }
bad(){ echo "  [FAIL] $1"; FAIL=$((FAIL+1)); }
title(){ echo ""; echo "===== $1 ====="; }
adm_q(){ docker exec "$C" psql -U "$ADMIN" -d "$DB" -v ON_ERROR_STOP=1 -tAc "$1" 2>&1 | tr -d '\r'; }
app_q(){ docker exec "$C" psql -U gcos_app -d "$DB" -v ON_ERROR_STOP=1 -tAc "$1" 2>&1 | tr -d '\r'; }
run_admin(){ docker exec -i "$C" psql -U "$ADMIN" -d "$DB" -v ON_ERROR_STOP=1 -q -f -; }
chk(){ local label="$1" exp="$2" got="$3"; if [ "$got" = "$exp" ]; then ok "$label (= $got)"; else bad "$label (got '$got' expected '$exp')"; fi; }

snapshot() {
  docker exec -i "$C" psql -U "$ADMIN" -d "$DB" -v ON_ERROR_STOP=1 -q -tA -f - <<'SQL' | tr -d '\r'
WITH rel AS (
  SELECT c.relname AS obj, a.grantor::regrole::text AS grantor,
         CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE a.grantee::regrole::text END AS grantee,
         a.privilege_type AS priv, a.is_grantable AS gopt
  FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
  CROSS JOIN LATERAL aclexplode(COALESCE(c.relacl, acldefault(
    CASE c.relkind WHEN 'S' THEN 's'::"char" WHEN 'f' THEN 'f'::"char" ELSE 'r'::"char" END, c.relowner))) a
  WHERE n.nspname = 'public'
), fn AS (
  SELECT p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')' AS obj,
         a.grantor::regrole::text AS grantor,
         CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE a.grantee::regrole::text END AS grantee,
         a.privilege_type AS priv, a.is_grantable AS gopt
  FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
  CROSS JOIN LATERAL aclexplode(COALESCE(p.proacl, acldefault('f'::"char", p.proowner))) a
  WHERE n.nspname = 'public'
), sch AS (
  SELECT n.nspname AS obj, a.grantor::regrole::text AS grantor,
         CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE a.grantee::regrole::text END AS grantee,
         a.privilege_type AS priv, a.is_grantable AS gopt
  FROM pg_namespace n
  CROSS JOIN LATERAL aclexplode(COALESCE(n.nspacl, acldefault('n'::"char", n.nspowner))) a
  WHERE n.nspname = 'public'
)
SELECT 'ACL|REL|' || obj || '|' || grantor || '|' || grantee || '|' || priv || '|' || gopt FROM rel
UNION ALL SELECT 'ACL|FN|' || obj || '|' || grantor || '|' || grantee || '|' || priv || '|' || gopt FROM fn
UNION ALL SELECT 'ACL|SCH|' || obj || '|' || grantor || '|' || grantee || '|' || priv || '|' || gopt FROM sch
UNION ALL
SELECT 'ROLE|' || rolname || '|SUPER=' || rolsuper || '|BYPASSRLS=' || rolbypassrls || '|LOGIN=' || rolcanlogin
  FROM pg_roles WHERE rolname LIKE 'gcos%'
ORDER BY 1;
SQL
}

TEN_A="01J0000000000000000000000A"; TEN_B="01J0000000000000000000000B"
U1="01J00000000000000000000U01"; U2="01J00000000000000000000U02"
CAMP1="01J00000000000000000000C01"; CAMP2="01J00000000000000000000C02"
LEAD1="01J00000000000000000000L01"; EV1="01J00000000000000000000E01"

echo "###############################################################################"
echo "# MEDIA 0060 ISOLATED PG16 VERIFY START_UTC=$(date -u +%Y-%m-%dT%H:%M:%SZ)"
echo "###############################################################################"

title "[0] PREFLIGHT / SCRATCH DB"
docker ps --format '{{.Names}}' | grep -qx "$C" || { echo "container not running"; exit 97; }
docker exec "$C" psql -U "$ADMIN" -d postgres -v ON_ERROR_STOP=1 -c "DROP DATABASE IF EXISTS $DB;" -c "CREATE DATABASE $DB;" >/dev/null 2>&1 && ok "scratch DB created" || { bad "scratch db"; exit 95; }

title "[1] APPLY 0001..0059 + SNAPSHOT S59"
MIG_FAIL=0; MIG_N=0
while IFS= read -r f; do
  bn=$(basename "$f"); case "$bn" in 0060_*) continue;; esac
  MIG_N=$((MIG_N+1))
  out=$(docker exec -i "$C" psql -U "$ADMIN" -d "$DB" -v ON_ERROR_STOP=1 -q -f - < "$f" 2>&1); rc=$?
  if [ $rc -ne 0 ]; then echo "  UP FAIL $bn"; echo "$out" | tail -4; MIG_FAIL=$((MIG_FAIL+1)); fi
done < <(for f in "$DBDIR"/[0-9][0-9][0-9][0-9]*.sql; do
  bn=$(basename "$f"); case "$bn" in *.down.sql) continue;; esac
  num=${bn:0:4}; rank=0
  case "$bn" in 0014a_*) num=0013; rank=2;; esac
  case "$bn" in *quote_access_write.patch*) rank=1;; esac
  printf '%s-%s-%s\t%s\n' "$num" "$rank" "$bn" "$f"
done | sort | cut -f2)
[ $MIG_FAIL -eq 0 ] && ok "applied $MIG_N migrations (0001..0059)" || bad "$MIG_FAIL migration failure(s)"
snapshot > "$WORK/s59.txt"

title "[2] APPLY 0060 + CATALOG / RLS / GRANTS"
if run_admin < "$DBDIR/0060_phase_media_native_core.sql" > "$WORK/up60.log" 2>&1; then ok "0060 Up rc=0"; else bad "0060 Up failed"; tail -8 "$WORK/up60.log"; fi
chk "15 media tables exist" "15" "$(adm_q "SELECT count(*) FROM information_schema.tables WHERE table_schema='public' AND table_name LIKE 'media_%';")"
chk "3 mock providers seeded" "3|3" "$(adm_q "SELECT count(*)||'|'||count(*) FILTER (WHERE enabled AND capabilities <> '{}'::jsonb) FROM public.media_channel_provider;")"
TENANT_TABLES="media_channel_account media_asset media_asset_version media_campaign media_tracking_link media_distribution media_distribution_attempt media_traffic_event media_analytics_daily media_growth_insight media_lead media_lead_activity media_attribution_touch media_order_attribution"
for t in $TENANT_TABLES; do
  chk "$t RLS enabled+forced + policy" "true|true|1" "$(adm_q "SELECT c.relrowsecurity||'|'||c.relforcerowsecurity||'|'||(SELECT count(*) FROM pg_policies p WHERE p.schemaname='public' AND p.tablename='$t') FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relname='$t';")"
done
chk "provider RLS enabled+forced" "true|true" "$(adm_q "SELECT relrowsecurity||'|'||relforcerowsecurity FROM pg_class WHERE oid='public.media_channel_provider'::regclass;")"
chk "provider grants: SELECT only" "true|false|false|false" "$(adm_q "SELECT has_table_privilege('gcos_app','public.media_channel_provider','SELECT')||'|'||has_table_privilege('gcos_app','public.media_channel_provider','INSERT')||'|'||has_table_privilege('gcos_app','public.media_channel_provider','UPDATE')||'|'||has_table_privilege('gcos_app','public.media_channel_provider','DELETE');")"
for t in media_channel_account media_asset media_asset_version media_campaign media_tracking_link media_distribution media_distribution_attempt media_analytics_daily media_growth_insight media_lead media_order_attribution; do
  chk "$t grants SELECT/INSERT/UPDATE no DELETE" "true|true|true|false" "$(adm_q "SELECT has_table_privilege('gcos_app','public.$t','SELECT')||'|'||has_table_privilege('gcos_app','public.$t','INSERT')||'|'||has_table_privilege('gcos_app','public.$t','UPDATE')||'|'||has_table_privilege('gcos_app','public.$t','DELETE');")"
done
for t in media_traffic_event media_lead_activity media_attribution_touch; do
  chk "$t append-only grants SELECT/INSERT only" "true|true|false|false" "$(adm_q "SELECT has_table_privilege('gcos_app','public.$t','SELECT')||'|'||has_table_privilege('gcos_app','public.$t','INSERT')||'|'||has_table_privilege('gcos_app','public.$t','UPDATE')||'|'||has_table_privilege('gcos_app','public.$t','DELETE');")"
done

title "[3] TWO-TENANT RLS / PLATFORM GUC / FAIL-CLOSED (gcos_app)"
echo "INSERT INTO app_user(id,email,password_hash) VALUES ('$U1','u1@t.local','x'),('$U2','u2@t.local','x') ON CONFLICT DO NOTHING; INSERT INTO tenant(id,owner_user_id,name) VALUES ('$TEN_A','$U1','A'),('$TEN_B','$U2','B') ON CONFLICT DO NOTHING;" | run_admin >/dev/null 2>&1 && ok "seed tenants" || bad "seed tenants"
INS_A="INSERT INTO public.media_campaign(id,tenant_id,merchant_id,name,status) VALUES ('$CAMP1','$TEN_A','MERCH-A','A campaign','DRAFT')"
echo "BEGIN; SELECT set_config('app.tenant_id','$TEN_A',true); $INS_A; INSERT INTO public.media_lead(id,tenant_id,merchant_id,display_name,status,first_seen_at,last_seen_at) VALUES ('$LEAD1','$TEN_A','MERCH-A','Lead A','NEW',now(),now()); INSERT INTO public.media_traffic_event(id,tenant_id,merchant_id,event_type,source_type,occurred_at) VALUES ('$EV1','$TEN_A','MERCH-A','VISIT','MOCK_ADAPTER',now()); COMMIT;" | docker exec -i "$C" psql -U gcos_app -d "$DB" -v ON_ERROR_STOP=1 -q -f - >/dev/null 2>&1 && ok "tenant A inserts campaign/lead/traffic event" || bad "tenant A insert failed"
chk "tenant A sees own campaign/lead/event" "1|1|1" "$(app_q "BEGIN; SELECT set_config('app.tenant_id','$TEN_A',true); SELECT (SELECT count(*) FROM public.media_campaign)||'|'||(SELECT count(*) FROM public.media_lead)||'|'||(SELECT count(*) FROM public.media_traffic_event); COMMIT;" | sed -n 3p)"
chk "tenant B sees 0 rows across media tables" "0|0|0" "$(app_q "BEGIN; SELECT set_config('app.tenant_id','$TEN_B',true); SELECT (SELECT count(*) FROM public.media_campaign)||'|'||(SELECT count(*) FROM public.media_lead)||'|'||(SELECT count(*) FROM public.media_traffic_event); COMMIT;" | sed -n 3p)"
chk "no GUC sees 0 (fail-closed)" "0|0" "$(app_q "SELECT (SELECT count(*) FROM public.media_campaign)||'|'||(SELECT count(*) FROM public.media_lead);")"
chk "single GUC (scope only) sees 0" "0" "$(app_q "BEGIN; SELECT set_config('app.platform_ops_scope','1',true); SELECT count(*) FROM public.media_campaign; COMMIT;" | sed -n 3p)"
chk "platform dual GUC sees tenant rows (worker path)" "1" "$(app_q "BEGIN; SELECT set_config('app.platform_ops_scope','1',true); SELECT set_config('app.platform_actor_id','system:media-worker',true); SELECT count(*) FROM public.media_campaign; COMMIT;" | sed -n 4p)"
chk "tenant B cannot UPDATE tenant A campaign" "1" "$(app_q "BEGIN; SELECT set_config('app.tenant_id','$TEN_B',true); UPDATE public.media_campaign SET name='hacked' WHERE id='$CAMP1'; COMMIT;" >/dev/null 2>&1; adm_q "SELECT count(*) FROM public.media_campaign WHERE id='$CAMP1' AND name='A campaign';")"
chk "tenant B INSERT with tenant A rejected by WITH CHECK" "0" "$(app_q "BEGIN; SELECT set_config('app.tenant_id','$TEN_B',true); INSERT INTO public.media_campaign(id,tenant_id,merchant_id,name,status) VALUES ('$CAMP2','$TEN_A','MERCH-B','evil','DRAFT'); COMMIT;" >/dev/null 2>&1; adm_q "SELECT count(*) FROM public.media_campaign WHERE id='$CAMP2';")"
chk "gcos_app DELETE on campaign denied by privilege (row intact)" "1" "$(app_q "BEGIN; SELECT set_config('app.tenant_id','$TEN_A',true); DELETE FROM public.media_campaign WHERE id='$CAMP1'; COMMIT;" >/dev/null 2>&1; adm_q "SELECT count(*) FROM public.media_campaign WHERE id='$CAMP1';")"
chk "gcos_app UPDATE on append-only traffic_event denied" "f" "$(app_q "BEGIN; SELECT set_config('app.tenant_id','$TEN_A',true); UPDATE public.media_traffic_event SET event_type='CLICK' WHERE id='$EV1'; COMMIT;" >/dev/null 2>&1; adm_q "SELECT has_table_privilege('gcos_app','public.media_traffic_event','UPDATE');")"
chk "tenant B cannot read tenant A lead/event" "0|0" "$(app_q "BEGIN; SELECT set_config('app.tenant_id','$TEN_B',true); SELECT (SELECT count(*) FROM public.media_lead)||'|'||(SELECT count(*) FROM public.media_traffic_event); COMMIT;" | sed -n 3p)"

title "[4] DOWN 0060 -> SNAPSHOT EQUALS S59 -> REUP"
if run_admin < "$DBDIR/0060_phase_media_native_core.down.sql" > "$WORK/down60.log" 2>&1; then ok "0060 Down rc=0"; else bad "0060 Down failed"; tail -8 "$WORK/down60.log"; fi
snapshot > "$WORK/s_d60.txt"
D=$(diff "$WORK/s59.txt" "$WORK/s_d60.txt" | grep -cE '^[<>]')
chk "0060 Down restores exact ACL snapshot vs pre-0060 (diff=0)" "0" "$D"
if [ "$D" -ne 0 ]; then diff "$WORK/s59.txt" "$WORK/s_d60.txt" | head -20 | sed 's/^/    /'; fi
chk "0060 Down: 0 media tables remain" "0" "$(adm_q "SELECT count(*) FROM information_schema.tables WHERE table_schema='public' AND table_name LIKE 'media_%';")"
if run_admin < "$DBDIR/0060_phase_media_native_core.sql" > "$WORK/reup60.log" 2>&1; then ok "0060 ReUp rc=0"; else bad "0060 ReUp failed"; tail -8 "$WORK/reup60.log"; fi
chk "0060 ReUp: 15 tables + 3 providers + policies restored" "15|3|14" "$(adm_q "SELECT (SELECT count(*) FROM information_schema.tables WHERE table_schema='public' AND table_name LIKE 'media_%') || '|' || (SELECT count(*) FROM public.media_channel_provider) || '|' || (SELECT count(DISTINCT tablename) FROM pg_policies WHERE schemaname='public' AND tablename LIKE 'media_%' AND policyname LIKE '%tenant_platform_isolation');")"
chk "ReUp: tenant A rows still isolated (B sees 0)" "0" "$(app_q "BEGIN; SELECT set_config('app.tenant_id','$TEN_B',true); SELECT count(*) FROM public.media_campaign; COMMIT;" | sed -n 3p)"

title "[5] CLEANUP"
docker exec "$C" psql -U "$ADMIN" -d postgres -v ON_ERROR_STOP=1 -c "DROP DATABASE IF EXISTS $DB;" >/dev/null 2>&1 && ok "scratch DB dropped" || bad "drop failed"

echo ""
echo "SUMMARY PASS=$PASS FAIL=$FAIL END_UTC=$(date -u +%Y-%m-%dT%H:%M:%SZ)"
[ $FAIL -eq 0 ]
