#!/usr/bin/env bash
# GCOS next-commerce-media 3.2 — Migration 0056 ACL rollback audit (isolated PG16).
# Snapshot actual ACLs via aclexplode (not GRANT text) after 0055, after 0056 Up,
# after 0056 Down and after ReUp; diff snapshots and verify RLS/privileges/business path.
# Scratch DB only; dropped at end. Never writes authoritative ledger.
set +e
WS="/e/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127"
DBDIR="$WS/infrastructure/db"
C="${PGCONTAINER:-gcos-phaseE-remediation-pg16}"
ADMIN="${PGADMIN:-migadmin}"
DB="gcos_acl_audit_001"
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
  SELECT c.relname AS obj,
         a.grantor::regrole::text AS grantor,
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
  SELECT n.nspname AS obj,
         a.grantor::regrole::text AS grantor,
         CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE a.grantee::regrole::text END AS grantee,
         a.privilege_type AS priv, a.is_grantable AS gopt
  FROM pg_namespace n
  CROSS JOIN LATERAL aclexplode(COALESCE(n.nspacl, acldefault('n'::"char", n.nspowner))) a
  WHERE n.nspname = 'public'
), col AS (
  SELECT c.relname || '.' || at.attname AS obj,
         a.grantor::regrole::text AS grantor,
         CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE a.grantee::regrole::text END AS grantee,
         a.privilege_type AS priv, a.is_grantable AS gopt
  FROM pg_attribute at JOIN pg_class c ON c.oid = at.attrelid JOIN pg_namespace n ON n.oid = c.relnamespace
  CROSS JOIN LATERAL aclexplode(at.attacl) a
  WHERE n.nspname = 'public' AND at.attnum > 0 AND NOT at.attisdropped AND at.attacl IS NOT NULL
)
SELECT 'ACL|REL|' || obj || '|' || grantor || '|' || grantee || '|' || priv || '|' || gopt FROM rel
UNION ALL SELECT 'ACL|FN|' || obj || '|' || grantor || '|' || grantee || '|' || priv || '|' || gopt FROM fn
UNION ALL SELECT 'ACL|SCH|' || obj || '|' || grantor || '|' || grantee || '|' || priv || '|' || gopt FROM sch
UNION ALL SELECT 'ACL|COL|' || obj || '|' || grantor || '|' || grantee || '|' || priv || '|' || gopt FROM col
UNION ALL
SELECT 'ROLE|' || rolname || '|SUPER=' || rolsuper || '|BYPASSRLS=' || rolbypassrls || '|LOGIN=' || rolcanlogin
  FROM pg_roles WHERE rolname LIKE 'gcos%'
ORDER BY 1;
SQL
}

echo "###############################################################################"
echo "# 0056 ACL ROLLBACK AUDIT  START_UTC=$(date -u +%Y-%m-%dT%H:%M:%SZ)"
echo "# container=$C db=$DB"
echo "###############################################################################"

title "[0] PREFLIGHT"
docker ps --format '{{.Names}}' | grep -qx "$C" || { echo "container $C not running"; exit 97; }
ok "container ready"

title "[1] FRESH SCRATCH DB"
docker exec "$C" psql -U "$ADMIN" -d postgres -v ON_ERROR_STOP=1 -c "DROP DATABASE IF EXISTS $DB;" -c "CREATE DATABASE $DB;" >/dev/null 2>&1 \
  && ok "scratch DB $DB created" || { bad "scratch DB create"; exit 95; }
grep -q "DB=\"gcos_acl_audit_001\"" "$0" || { echo "safety: unexpected DB name"; exit 96; }

title "[2] APPLY MIGRATIONS 0001..0055"
MIG_FAIL=0; MIG_N=0
while IFS= read -r f; do
  bn=$(basename "$f"); case "$bn" in 0056_*|0057_*) continue;; esac
  MIG_N=$((MIG_N+1))
  out=$(docker exec -i "$C" psql -U "$ADMIN" -d "$DB" -v ON_ERROR_STOP=1 -q -f - < "$f" 2>&1); rc=$?
  if [ $rc -ne 0 ]; then echo "    UP FAIL $bn"; echo "$out" | tail -5; MIG_FAIL=$((MIG_FAIL+1)); fi
done < <(for f in "$DBDIR"/[0-9][0-9][0-9][0-9]*.sql; do
  bn=$(basename "$f"); case "$bn" in *.down.sql) continue;; esac
  num=${bn:0:4}; rank=0
  case "$bn" in 0014a_*) num=0013; rank=2;; esac
  case "$bn" in *quote_access_write.patch*) rank=1;; esac
  printf '%s-%s-%s\t%s\n' "$num" "$rank" "$bn" "$f"
done | sort | cut -f2)
[ $MIG_FAIL -eq 0 ] && ok "applied $MIG_N migrations (0001..0055), 0 failures" || bad "$MIG_FAIL migration failure(s)"

title "[3] SNAPSHOT S0 (AFTER 0055)"
snapshot > "$WORK/s0.txt"
echo "  S0 lines: $(wc -l < "$WORK/s0.txt")"
grep -E "\|(order_access|ops_dispute|ops_dispute_evidence|gcos_order_access_resolve.*)\|" "$WORK/s0.txt" | sed 's/^/  S0: /'

title "[4] APPLY 0056 UP + SNAPSHOT S1"
if run_admin < "$DBDIR/0056_phase_unified_tenant_isolation.sql" > "$WORK/up1.log" 2>&1; then ok "0056 Up rc=0"; else bad "0056 Up failed"; tail -5 "$WORK/up1.log"; fi
snapshot > "$WORK/s1.txt"
echo "  --- diff S0 -> S1 ---"; diff "$WORK/s0.txt" "$WORK/s1.txt" | sed 's/^/  /'
chk "order_access RLS enabled+forced" "true|true" "$(adm_q "SELECT relrowsecurity||'|'||relforcerowsecurity FROM pg_class WHERE oid='public.order_access'::regclass;")"
chk "ops_dispute RLS enabled+forced" "true|true" "$(adm_q "SELECT relrowsecurity||'|'||relforcerowsecurity FROM pg_class WHERE oid='public.ops_dispute'::regclass;")"
chk "ops_dispute_evidence RLS enabled+forced" "true|true" "$(adm_q "SELECT relrowsecurity||'|'||relforcerowsecurity FROM pg_class WHERE oid='public.ops_dispute_evidence'::regclass;")"
chk "resolver owner" "gcos_platform_definer_rls" "$(adm_q "SELECT pg_get_userbyid(proowner) FROM pg_proc WHERE oid='public.gcos_order_access_resolve(text,character)'::regprocedure;")"
chk "gcos_app order_access SELECT" "t" "$(adm_q "SELECT has_table_privilege('gcos_app','public.order_access','SELECT');")"
chk "gcos_app order_access INSERT" "t" "$(adm_q "SELECT has_table_privilege('gcos_app','public.order_access','INSERT');")"
chk "gcos_app order_access UPDATE" "f" "$(adm_q "SELECT has_table_privilege('gcos_app','public.order_access','UPDATE');")"
chk "gcos_app order_access DELETE" "f" "$(adm_q "SELECT has_table_privilege('gcos_app','public.order_access','DELETE');")"
chk "gcos_app resolver EXECUTE" "t" "$(adm_q "SELECT has_function_privilege('gcos_app','public.gcos_order_access_resolve(text,character)','EXECUTE');")"

title "[5] APPLY 0056 DOWN + SNAPSHOT S2 + COMPARE S0 vs S2"
if run_admin < "$DBDIR/0056_phase_unified_tenant_isolation.down.sql" > "$WORK/down.log" 2>&1; then ok "0056 Down rc=0"; else bad "0056 Down failed"; tail -5 "$WORK/down.log"; fi
snapshot > "$WORK/s2.txt"
DIFF_CNT=$(diff "$WORK/s0.txt" "$WORK/s2.txt" | grep -cE '^[<>]')
echo "  --- diff S0 -> S2 (lines=$DIFF_CNT) ---"; diff "$WORK/s0.txt" "$WORK/s2.txt" | sed 's/^/  /'
if [ "$DIFF_CNT" -eq 0 ]; then ok "ACL snapshot restored EXACTLY by 0056 Down (S0 == S2)"; else bad "ACL snapshot NOT restored exactly by 0056 Down (diff lines=$DIFF_CNT)"; fi
chk "order_access RLS disabled" "false|false" "$(adm_q "SELECT relrowsecurity||'|'||relforcerowsecurity FROM pg_class WHERE oid='public.order_access'::regclass;")"
chk "order_access policy count after Down" "0" "$(adm_q "SELECT count(*) FROM pg_policy WHERE polrelid='public.order_access'::regclass;")"
chk "resolver dropped" "0" "$(adm_q "SELECT count(*) FROM pg_proc WHERE proname='gcos_order_access_resolve';")"
chk "gcos_app order_access SELECT after Down" "t" "$(adm_q "SELECT has_table_privilege('gcos_app','public.order_access','SELECT');")"
chk "gcos_app order_access INSERT after Down" "t" "$(adm_q "SELECT has_table_privilege('gcos_app','public.order_access','INSERT');")"

title "[6] REUP 0056 + SNAPSHOT S3 + COMPARE S1 vs S3"
if run_admin < "$DBDIR/0056_phase_unified_tenant_isolation.sql" > "$WORK/up2.log" 2>&1; then ok "0056 ReUp rc=0"; else bad "0056 ReUp failed"; tail -5 "$WORK/up2.log"; fi
snapshot > "$WORK/s3.txt"
DIFF13=$(diff "$WORK/s1.txt" "$WORK/s3.txt" | grep -cE '^[<>]')
if [ "$DIFF13" -eq 0 ]; then ok "ReUp yields identical ACL snapshot (S1 == S3)"; else bad "ReUp ACL snapshot differs from first Up (lines=$DIFF13)"; diff "$WORK/s1.txt" "$WORK/s3.txt" | sed 's/^/  /'; fi
chk "order_access RLS enabled+forced after ReUp" "true|true" "$(adm_q "SELECT relrowsecurity||'|'||relforcerowsecurity FROM pg_class WHERE oid='public.order_access'::regclass;")"

title "[7] BUSINESS PATH RE-VERIFY AS gcos_app (RLS + resolver)"
TEN_A="01J0000000000000000000000A"; TEN_B="01J0000000000000000000000B"
TOK="$(printf 'a%.0s' $(seq 1 64))"
run_admin > /dev/null <<SQL
INSERT INTO public.order_access(token_hash, order_no, order_id, tenant_id)
VALUES ('$TOK','ORD-ACL-1','01J00000000000000000000001','$TEN_A');
SQL
chk "app tenant A sees own order_access" "1" "$(app_q "BEGIN; SELECT set_config('app.tenant_id','$TEN_A',true); SELECT count(*) FROM public.order_access; COMMIT;" | sed -n 3p)"
chk "app tenant B sees 0 order_access" "0" "$(app_q "BEGIN; SELECT set_config('app.tenant_id','$TEN_B',true); SELECT count(*) FROM public.order_access; COMMIT;" | sed -n 3p)"
chk "app no GUC sees 0 order_access (fail-closed)" "0" "$(app_q "SELECT count(*) FROM public.order_access;")"
chk "app resolver returns tenant" "$TEN_A" "$(app_q "SELECT tenant_id_out FROM public.gcos_order_access_resolve('ORD-ACL-1','$TOK');")"
chk "app direct UPDATE denied" "f" "$(adm_q "SELECT has_table_privilege('gcos_app','public.order_access','UPDATE');")"
chk "app direct DELETE denied" "f" "$(adm_q "SELECT has_table_privilege('gcos_app','public.order_access','DELETE');")"

title "[8] CLEANUP"
docker exec "$C" psql -U "$ADMIN" -d postgres -v ON_ERROR_STOP=1 -c "DROP DATABASE IF EXISTS $DB;" >/dev/null 2>&1 && ok "scratch DB dropped" || bad "scratch DB drop failed"

echo ""
echo "SUMMARY PASS=$PASS FAIL=$FAIL END_UTC=$(date -u +%Y-%m-%dT%H:%M:%SZ)"
[ $FAIL -eq 0 ]
