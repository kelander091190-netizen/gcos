#!/usr/bin/env bash
# GCOS next-platform-security-commerce-media — 0056..0060 audit (READ-ONLY on
# the frozen files; runs only in a scratch PG16 database that is dropped).
# For every migration: Up -> Up again (idempotency) -> Down -> ACL snapshot
# diff against the pre-Up state -> ReUp. Plus per-migration catalog facts:
# RLS / FORCE RLS, grants, SECURITY DEFINER owner + search_path, PUBLIC EXECUTE.
set +e
WS="/e/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127"
DBDIR="$WS/infrastructure/db"
EVID="$WS/docs/internal-readiness/next-platform-security-commerce-media/evidence/db"
C="${PGCONTAINER:-gcos-phaseE-remediation-pg16}"
ADMIN="${PGADMIN:-migadmin}"
DB="${AUDIT_DB:-gcos_next_audit_001_$$}"
WORK="$(mktemp -d)"
PASS=0; FAIL=0
ok(){ echo "  [PASS] $1"; PASS=$((PASS+1)); }
bad(){ echo "  [FAIL] $1"; FAIL=$((FAIL+1)); }
title(){ echo ""; echo "===== $1 ====="; }
adm_q(){ docker exec "$C" psql -U "$ADMIN" -d "$DB" -v ON_ERROR_STOP=1 -tAc "$1" 2>&1 | tr -d '\r'; }
run_admin(){ docker exec -i "$C" psql -U "$ADMIN" -d "$DB" -v ON_ERROR_STOP=1 -q -tA -f - 2>&1 | tr -d '\r'; }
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
definer(){ adm_q "SELECT p.proname||'|owner='||pg_get_userbyid(p.proowner)||'|secdef='||p.prosecdef::text||'|cfg='||COALESCE(array_to_string(p.proconfig,','),'-')||'|public_exec='||has_function_privilege('public',p.oid,'EXECUTE')::text||'|app_exec='||has_function_privilege('gcos_app',p.oid,'EXECUTE')::text FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname = ANY(string_to_array('$1',',')::name[]) ORDER BY 1;"; }
rls(){ adm_q "SELECT relname||'|rls='||relrowsecurity::text||'|force='||relforcerowsecurity::text||'|policies='||(SELECT count(*) FROM pg_policies WHERE schemaname='public' AND tablename=c.relname) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relname = ANY(string_to_array('$1',',')::name[]) ORDER BY 1;"; }
priv(){ adm_q "SELECT '$1|'||has_table_privilege('gcos_app','public.$1','SELECT')::text||'|'||has_table_privilege('gcos_app','public.$1','INSERT')::text||'|'||has_table_privilege('gcos_app','public.$1','UPDATE')::text||'|'||has_table_privilege('gcos_app','public.$1','DELETE')::text;"; }
indexes(){ adm_q "SELECT count(*) FROM pg_indexes WHERE schemaname='public' AND tablename = ANY(string_to_array('$1',',')::name[]);"; }

TEN_A="01J0000000000000000000000A"; TEN_B="01J0000000000000000000000B"
U1="01J00000000000000000000U01"; U2="01J00000000000000000000U02"
F1="01J00000000000000000000F01"

mkdir -p "$EVID"
echo "###############################################################################"
echo "# AUDIT 0056-0060 START_UTC=$(date -u +%Y-%m-%dT%H:%M:%SZ) db=$DB"
echo "###############################################################################"

title "[0] PREFLIGHT + APPLY 0001..0055"
docker ps --format '{{.Names}}' | grep -qx "$C" || { echo "container $C not running"; exit 97; }
docker exec "$C" psql -U "$ADMIN" -d postgres -v ON_ERROR_STOP=1 -c "DROP DATABASE IF EXISTS $DB;" -c "CREATE DATABASE $DB;" >/dev/null 2>&1 && ok "scratch DB created" || { bad "scratch db"; exit 95; }
MIG_FAIL=0; MIG_N=0
while IFS= read -r f; do
  bn=$(basename "$f"); case "$bn" in 005[6-9]_*|006[0-9]_*) continue;; esac
  MIG_N=$((MIG_N+1))
  out=$(docker exec -i "$C" psql -U "$ADMIN" -d "$DB" -v ON_ERROR_STOP=1 -q -f - < "$f" 2>&1); rc=$?
  if [ $rc -ne 0 ]; then echo "  UP FAIL $bn"; echo "$out" | tail -3; MIG_FAIL=$((MIG_FAIL+1)); fi
done < <(for f in "$DBDIR"/[0-9][0-9][0-9][0-9]*.sql; do
  bn=$(basename "$f"); case "$bn" in *.down.sql|005[6-9]_*|006[0-9]_*) continue;; esac
  num=${bn:0:4}; rank=0
  case "$bn" in 0014a_*) num=0013; rank=2;; esac
  case "$bn" in *quote_access_write.patch*) rank=1;; esac
  printf '%s-%s-%s\t%s\n' "$num" "$rank" "$bn" "$f"
done | sort | cut -f2)
chk "base 0001..0055 applied (fail count)" "0" "$MIG_FAIL"
echo "  base files: $MIG_N"
snapshot > "$WORK/s55.txt"

# per-migration audit helper: Up -> Up again -> checks -> Down -> diff -> ReUp
audit_mig(){
  local num="$1"; local up="$DBDIR/$num.sql"; local down="$DBDIR/$num.down.sql"; local before="$2"
  title "[$num] UP"
  if run_admin < "$up" > "$WORK/up_$num.log" 2>&1; then ok "$num Up rc=0"; else bad "$num Up failed"; tail -6 "$WORK/up_$num.log"; fi
  snapshot > "$WORK/s_$num.txt"
  if run_admin < "$up" > "$WORK/up2_$num.log" 2>&1; then ok "$num Up (2nd, idempotency) rc=0"; else bad "$num Up 2nd failed"; tail -6 "$WORK/up2_$num.log"; fi
  local D2; D2=$(diff "$WORK/s_$num.txt" <(snapshot) | grep -cE '^[<>]')
  chk "$num second Up changes no ACL (diff=0)" "0" "$D2"
  title "[$num] DOWN"
  if run_admin < "$down" > "$WORK/down_$num.log" 2>&1; then ok "$num Down rc=0"; else bad "$num Down failed"; tail -6 "$WORK/down_$num.log"; fi
  snapshot > "$WORK/sd_$num.txt"
  local D; D=$(diff "$before" "$WORK/sd_$num.txt" | grep -cE '^[<>]')
  chk "$num Down restores the ACL snapshot of the pre-Up state (diff=0)" "0" "$D"
  if [ "$D" -ne 0 ]; then diff "$before" "$WORK/sd_$num.txt" | head -20 | sed 's/^/    /'; fi
  title "[$num] RE-UP"
  if run_admin < "$up" > "$WORK/reup_$num.log" 2>&1; then ok "$num ReUp rc=0"; else bad "$num ReUp failed"; tail -6 "$WORK/reup_$num.log"; fi
  local D3; D3=$(diff "$WORK/s_$num.txt" <(snapshot) | grep -cE '^[<>]')
  chk "$num ReUp reproduces the same ACL snapshot (diff=0)" "0" "$D3"
}

# ---------------------------------------------------------------- 0056
audit_mig 0056_phase_unified_tenant_isolation "$WORK/s55.txt"
title "[0056] CATALOG"
rls "order_access,ops_dispute,ops_dispute_evidence" | sed 's/^/  /'
definer "gcos_order_access_resolve" | sed 's/^/  /'
chk "order_access FORCE RLS + 1 policy" "order_access|rls=true|force=true|policies=1" "$(rls "order_access")"
chk "ops_dispute FORCE RLS + 1 policy" "ops_dispute|rls=true|force=true|policies=1" "$(rls "ops_dispute")"
chk "ops_dispute_evidence FORCE RLS + 1 policy" "ops_dispute_evidence|rls=true|force=true|policies=1" "$(rls "ops_dispute_evidence")"
chk "gcos_order_access_resolve is SECURITY DEFINER by gcos_platform_definer_rls, PUBLIC revoked, gcos_app granted" "gcos_order_access_resolve|owner=gcos_platform_definer_rls|secdef=true|cfg=search_path=pg_catalog, public, pg_temp|public_exec=false|app_exec=true" "$(definer "gcos_order_access_resolve")"
chk "order_access gcos_app S/I only (no UPDATE/DELETE)" "order_access|true|true|false|false" "$(priv order_access)"
chk "ops_dispute gcos_app keeps S/I/U, no DELETE" "ops_dispute|true|true|true|false" "$(priv ops_dispute)"
chk "ops_dispute_evidence gcos_app S/I only" "ops_dispute_evidence|true|true|false|false" "$(priv ops_dispute_evidence)"

# ---------------------------------------------------------------- 0057
audit_mig 0057_phase_unified_platform_permission_restore "$WORK/s_0056_phase_unified_tenant_isolation.txt"
title "[0057] CATALOG"
definer "gcos_platform_role_permissions" | sed 's/^/  /'
chk "0057 matrix 16/15/10/7/2" "16|15|10|7|2" "$(adm_q "SELECT array_length(public.gcos_platform_role_permissions('PLATFORM_OWNER'::public.platform_role_name),1)||'|'||array_length(public.gcos_platform_role_permissions('PLATFORM_ADMIN'::public.platform_role_name),1)||'|'||array_length(public.gcos_platform_role_permissions('PLATFORM_SUPPORT'::public.platform_role_name),1)||'|'||array_length(public.gcos_platform_role_permissions('PLATFORM_VIEWER'::public.platform_role_name),1)||'|'||array_length(public.gcos_platform_role_permissions('PLATFORM_SRE'::public.platform_role_name),1);")"

# ---------------------------------------------------------------- 0058
audit_mig 0058_phase_automation_outbox_sla "$WORK/s_0057_phase_unified_platform_permission_restore.txt"
title "[0058] CATALOG"
rls "ops_sla_rule,ops_sla_instance,ops_sla_event" | sed 's/^/  /'
definer "gcos_ops_outbox_claim_v2,gcos_ops_outbox_complete_v2,gcos_ops_outbox_fail_v2,gcos_ops_outbox_replay" | sed 's/^/  /'
chk "ops_sla_rule FORCE RLS" "ops_sla_rule|rls=true|force=true|policies=2" "$(rls "ops_sla_rule")"
chk "ops_sla_instance FORCE RLS" "ops_sla_instance|rls=true|force=true|policies=1" "$(rls "ops_sla_instance")"
chk "ops_sla_event FORCE RLS" "ops_sla_event|rls=true|force=true|policies=2" "$(rls "ops_sla_event")"
chk "gcos_app sla_rule S/I/U no DELETE" "ops_sla_rule|true|true|true|false" "$(priv ops_sla_rule)"
chk "gcos_app sla_event S/I only" "ops_sla_event|true|true|false|false" "$(priv ops_sla_event)"
chk "v2 outbox functions: SECURITY DEFINER + fixed search_path + gcos_app EXECUTE" "4" "$(definer "gcos_ops_outbox_claim_v2,gcos_ops_outbox_complete_v2,gcos_ops_outbox_fail_v2,gcos_ops_outbox_replay" | grep -c 'secdef=true|cfg=search_path=pg_catalog, public|public_exec=false|app_exec=true')"
chk "0058 seed: 7 SLA rules disabled + PENDING_BUSINESS_DECISION + no invented durations" "7|7" "$(adm_q "SELECT count(*)||'|'||count(*) FILTER (WHERE enabled=false AND decision_status='PENDING_BUSINESS_DECISION' AND duration_seconds IS NULL) FROM public.ops_sla_rule;")"
chk "0058 known defect (unchanged, reported not fixed): complete_v2 and fail_v2 both fence only on lease_owner (2 functions); replay has no platform GUC check" "2" "$(adm_q "SELECT count(*) FROM pg_proc WHERE proname IN ('gcos_ops_outbox_complete_v2','gcos_ops_outbox_fail_v2') AND prosrc NOT LIKE '%generation%';")"

# ---------------------------------------------------------------- 0059
audit_mig 0059_phase_file_security "$WORK/s_0058_phase_automation_outbox_sla.txt"
title "[0059] CATALOG"
rls "file_security_event" | sed 's/^/  /'
definer "gcos_file_scan_claim" | sed 's/^/  /'
chk "file_security_event FORCE RLS + 2 policies" "file_security_event|rls=true|force=true|policies=2" "$(rls "file_security_event")"
chk "gcos_app file_security_event S/I only" "file_security_event|true|true|false|false" "$(priv file_security_event)"
chk "gcos_file_scan_claim definer + fixed search_path + gcos_app EXECUTE" "gcos_file_scan_claim|owner=migadmin|secdef=true|cfg=search_path=pg_catalog, public|public_exec=false|app_exec=true" "$(definer "gcos_file_scan_claim")"

# ---------------------------------------------------------------- 0060
audit_mig 0060_phase_media_native_core "$WORK/s_0059_phase_file_security.txt"
title "[0060] CATALOG"
chk "0060 created 15 tables (providers + 14 tenant tables)" "15" "$(adm_q "SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind='r' AND c.relname LIKE 'media_%' AND c.relname NOT IN ('media_lead_retention_policy');")"
chk "0060: all 15 media tables ENABLE + FORCE RLS" "15" "$(adm_q "SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind='r' AND c.relname LIKE 'media_%' AND c.relname <> 'media_lead_retention_policy' AND c.relrowsecurity AND c.relforcerowsecurity;")"
chk "0060 creates no SECURITY DEFINER function" "0" "$(adm_q "SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname LIKE 'gcos_media%';")"
chk "0060 media_channel_provider gcos_app SELECT only" "true|false|false|false" "$(adm_q "SELECT has_table_privilege('gcos_app','public.media_channel_provider','SELECT')::text||'|'||has_table_privilege('gcos_app','public.media_channel_provider','INSERT')::text||'|'||has_table_privilege('gcos_app','public.media_channel_provider','UPDATE')::text||'|'||has_table_privilege('gcos_app','public.media_channel_provider','DELETE')::text;")"
chk "0060 gcos_app holds NO DELETE on any media_% table" "0" "$(adm_q "SELECT count(*) FROM information_schema.tables t WHERE t.table_schema='public' AND t.table_name LIKE 'media_%' AND has_table_privilege('gcos_app','public.'||quote_ident(t.table_name),'DELETE');")"
chk "0060 gcos_app holds NO DELETE on media_asset_version.file_id guard tables etc (append-only: traffic_event/lead_activity/attribution_touch have no UPDATE)" "0" "$(adm_q "SELECT count(*) FROM information_schema.tables t WHERE t.table_schema='public' AND t.table_name IN ('media_traffic_event','media_lead_activity','media_attribution_touch') AND has_table_privilege('gcos_app','public.'||quote_ident(t.table_name),'UPDATE');")"
chk "0060 DEFECT CONFIRMED: media_tracking_link.destination_path CHECK uses {0,298} > ARE limit 255 -> every INSERT raises invalid regular expression" "t" "$(adm_q "INSERT INTO public.media_tracking_link(id,tenant_id,merchant_id,slug,destination_path) VALUES ('01J00000000000000000000L01','$TEN_A','$TEN_A','abcde12345','/p/1');" | grep -q 'invalid regular expression' && echo t || echo f)"
echo "  note: 0060 is NOT repaired in place (frozen). 0063 replaces the constraint under the same name; see MIGRATION_0061_0065_DESIGN_NOTES.md."

title "[SUMMARY]"
snapshot > "$WORK/s_final.txt"
chk "final state equals post-0060 snapshot (all ReUp idempotent)" "0" "$(diff "$WORK/s_0060_phase_media_native_core.txt" "$WORK/s_final.txt" | grep -cE '^[<>]')"
docker exec "$C" psql -U "$ADMIN" -d postgres -v ON_ERROR_STOP=1 -c "DROP DATABASE IF EXISTS $DB;" >/dev/null 2>&1 && ok "scratch DB dropped" || bad "drop failed"
echo ""
echo "SUMMARY PASS=$PASS FAIL=$FAIL END_UTC=$(date -u +%Y-%m-%dT%H:%M:%SZ)"
[ $FAIL -eq 0 ]
