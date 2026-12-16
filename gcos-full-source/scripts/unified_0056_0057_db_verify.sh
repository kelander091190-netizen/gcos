#!/usr/bin/env bash
# GCOS unified package 0056/0057 — isolated PG16 verification.
# ISOLATION: dedicated local container (default gcos-phaseE-remediation-pg16),
# scratch DB gcos_unified_verify_001. Never production. Never writes the
# authoritative V2 migration ledger (Phase B not authorized). Scratch DB is
# dropped at the end. All migration files read from the E: workspace.
# USAGE: bash scripts/unified_0056_0057_db_verify.sh 2>&1 | tee <log>
set +e
WS="/e/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127"
DBDIR="$WS/infrastructure/db"
C="${PGCONTAINER:-gcos-phaseE-remediation-pg16}"
ADMIN="${PGADMIN:-migadmin}"
DB="gcos_unified_verify_001"
PASS=0; FAIL=0
ok(){ echo "  [PASS] $1"; PASS=$((PASS+1)); }
bad(){ echo "  [FAIL] $1"; FAIL=$((FAIL+1)); }
title(){ echo ""; echo "===== $1 ====="; }
run_admin(){ docker exec -i "$C" psql -U "$ADMIN" -d "$DB" -v ON_ERROR_STOP=1 -q -f -; }
run_app(){ docker exec -i "$C" psql -U gcos_app -d "$DB" -v ON_ERROR_STOP=1 -q -tA -f -; }
app_q(){ docker exec "$C" psql -U gcos_app -d "$DB" -v ON_ERROR_STOP=1 -tAc "$1" 2>&1 | tr -d '\r'; }
adm_q(){ docker exec "$C" psql -U "$ADMIN" -d "$DB" -v ON_ERROR_STOP=1 -tAc "$1" 2>&1 | tr -d '\r'; }
# expect_kv <label> <expected> <output-text> <key>
kv(){ local label="$1" exp="$2" out="$3" key="$4"; local v; v=$(printf '%s\n' "$out" | tr -d '\r' | grep -E "^${key}=" | tail -1 | cut -d= -f2-); if [ "$v" = "$exp" ]; then ok "$label ($key=$v)"; else bad "$label ($key got '$v' expected '$exp')"; fi; }
chk_adm(){ local label="$1" exp="$2" q="$3"; local v; v=$(adm_q "$q"); if [ "$v" = "$exp" ]; then ok "$label (= $v)"; else bad "$label (got '$v' expected '$exp')"; fi; }

TEN_A="01J0000000000000000000000A"; TEN_B="01J0000000000000000000000B"
TOK_A="$(printf 'a%.0s' $(seq 1 64))"; TOK_B="$(printf 'b%.0s' $(seq 1 64))"

echo "###############################################################################"
echo "# UNIFIED 0056/0057 ISOLATED PG16 VERIFY  START_UTC=$(date -u +%Y-%m-%dT%H:%M:%SZ)"
echo "# container=$C db=$DB admin=$ADMIN"
echo "###############################################################################"

title "[0] PREFLIGHT"
docker info >/dev/null 2>&1 || { echo "docker unavailable"; exit 99; }
docker ps --format '{{.Names}}' | grep -qx "$C" || { echo "container $C not running"; exit 97; }
for i in $(seq 1 20); do docker exec "$C" pg_isready -U "$ADMIN" -d postgres >/dev/null 2>&1 && break; sleep 1; done
ok "container ready: $(docker exec "$C" psql -U "$ADMIN" -d postgres -tAc 'SELECT split_part(version(),'\'','\'',1);' | tr -d '\r')"

title "[1] FRESH SCRATCH DB"
docker exec "$C" psql -U "$ADMIN" -d postgres -v ON_ERROR_STOP=1 -c "DROP DATABASE IF EXISTS $DB;" -c "CREATE DATABASE $DB;" >/dev/null 2>&1 \
  && ok "scratch DB $DB created" || { bad "scratch DB create"; exit 95; }

title "[2] APPLY ALL MIGRATIONS 0001..0057 IN ORDER"
ORDER_FILE=$(mktemp)
for f in "$DBDIR"/[0-9][0-9][0-9][0-9]*.sql; do
  bn=$(basename "$f"); case "$bn" in *.down.sql) continue;; esac
  num=${bn:0:4}; rank=0
  case "$bn" in 0014a_*) num=0013; rank=2;; esac
  case "$bn" in *quote_access_write.patch*) rank=1;; esac
  printf '%s-%s-%s\t%s\n' "$num" "$rank" "$bn" "$f"
done | sort | cut -f2 > "$ORDER_FILE"
MIG_TOTAL=$(wc -l < "$ORDER_FILE"); echo "-- migration count = $MIG_TOTAL"
MIG_FAIL=0
while IFS= read -r f; do
  bn=$(basename "$f")
  out=$(docker exec -i "$C" psql -U "$ADMIN" -d "$DB" -v ON_ERROR_STOP=1 -q -f - < "$f" 2>&1); rc=$?
  if [ $rc -eq 0 ]; then echo "    UP ok   $bn"; else echo "    UP FAIL $bn"; echo "$out" | tail -6; MIG_FAIL=$((MIG_FAIL+1)); fi
done < "$ORDER_FILE"
[ $MIG_FAIL -eq 0 ] && ok "all $MIG_TOTAL migrations applied, 0 failures" || bad "$MIG_FAIL migration(s) failed"

title "[3] 0056 CATALOG STATE"
chk_adm "order_access relrowsecurity" "t" "SELECT relrowsecurity FROM pg_class WHERE oid='public.order_access'::regclass;"
chk_adm "order_access relforcerowsecurity" "t" "SELECT relforcerowsecurity FROM pg_class WHERE oid='public.order_access'::regclass;"
chk_adm "ops_dispute relrowsecurity" "t" "SELECT relrowsecurity FROM pg_class WHERE oid='public.ops_dispute'::regclass;"
chk_adm "ops_dispute relforcerowsecurity" "t" "SELECT relforcerowsecurity FROM pg_class WHERE oid='public.ops_dispute'::regclass;"
chk_adm "ops_dispute_evidence relrowsecurity" "t" "SELECT relrowsecurity FROM pg_class WHERE oid='public.ops_dispute_evidence'::regclass;"
chk_adm "ops_dispute_evidence relforcerowsecurity" "t" "SELECT relforcerowsecurity FROM pg_class WHERE oid='public.ops_dispute_evidence'::regclass;"
chk_adm "resolver owner" "gcos_platform_definer_rls" "SELECT pg_get_userbyid(proowner) FROM pg_proc WHERE oid='public.gcos_order_access_resolve(text,character)'::regprocedure;"
chk_adm "resolver prosecdef" "t" "SELECT prosecdef FROM pg_proc WHERE oid='public.gcos_order_access_resolve(text,character)'::regprocedure;"
chk_adm "resolver search_path" "search_path=pg_catalog, public, pg_temp" "SELECT array_to_string(proconfig,',') FROM pg_proc WHERE oid='public.gcos_order_access_resolve(text,character)'::regprocedure;"
chk_adm "gcos_app order_access SELECT" "t" "SELECT has_table_privilege('gcos_app','public.order_access','SELECT');"
chk_adm "gcos_app order_access INSERT" "t" "SELECT has_table_privilege('gcos_app','public.order_access','INSERT');"
chk_adm "gcos_app order_access UPDATE revoked" "f" "SELECT has_table_privilege('gcos_app','public.order_access','UPDATE');"
chk_adm "gcos_app order_access DELETE revoked" "f" "SELECT has_table_privilege('gcos_app','public.order_access','DELETE');"
chk_adm "gcos_app resolver EXECUTE" "t" "SELECT has_function_privilege('gcos_app','public.gcos_order_access_resolve(text,character)','EXECUTE');"
chk_adm "PUBLIC resolver EXECUTE revoked" "f" "SELECT EXISTS (SELECT 1 FROM pg_proc p, aclexplode(p.proacl) a WHERE p.oid='public.gcos_order_access_resolve(text,character)'::regprocedure AND a.grantee=0);"

title "[4] SEED AS ADMIN"
SEED=$(cat <<SQL
DELETE FROM public.ops_dispute_evidence; DELETE FROM public.ops_dispute; DELETE FROM public.order_access;
INSERT INTO public.order_access(token_hash, order_no, order_id, tenant_id) VALUES
 ('$TOK_A','GC-A-1','01J00000000000000000000001','$TEN_A'),
 ('$TOK_B','GC-B-1','01J00000000000000000000002','$TEN_B');
INSERT INTO public.ops_dispute(id, order_no, tenant_id, buyer_ref, reason, status) VALUES
 ('disp-A','GC-A-1','$TEN_A','buyer-1','r','OPEN'),
 ('disp-B','GC-B-1','$TEN_B','buyer-2','r','OPEN'),
 ('disp-BUYER','GC-A-1',NULL,'buyer-1','r','OPEN');
INSERT INTO public.ops_dispute_evidence(id, dispute_id, author_scope, author_id, content, sha256) VALUES
 ('ev-A','disp-A','MERCHANT','$TEN_A','a','h'),
 ('ev-B','disp-B','MERCHANT','$TEN_B','b','h'),
 ('ev-PLAT','disp-A','PLATFORM','support-1','p','h'),
 ('ev-BUYER','disp-BUYER','BUYER','buyer-1','c','h');
SQL
)
echo "$SEED" | run_admin >/tmp/unified_seed.out 2>&1 && ok "seed rows inserted (2 order_access / 3 disputes / 4 evidence)" || { bad "seed failed"; cat /tmp/unified_seed.out; }

title "[5] NO-GUC FAIL-CLOSED (gcos_app)"
OUT=$(run_app 2>&1 <<'SQL'
SELECT 'T01='||count(*) FROM public.order_access;
SELECT 'T02='||count(*) FROM public.ops_dispute;
SELECT 'T03='||count(*) FROM public.ops_dispute_evidence;
SELECT 'T04='||count(*) FROM public.gcos_order_access_resolve('GC-A-1'::text, repeat('a',64)::char(64));
SQL
)
kv "T01 no-GUC order_access" "0" "$OUT" T01
kv "T02 no-GUC ops_dispute" "0" "$OUT" T02
kv "T03 no-GUC ops_dispute_evidence" "0" "$OUT" T03
kv "T04 resolver works without GUC (definer)" "1" "$OUT" T04

title "[6] TENANT A CONTEXT"
OUT=$(run_app 2>&1 <<SQL
BEGIN;
SELECT set_config('app.tenant_id','$TEN_A',true), set_config('app.user_id','user-a',true);
SELECT 'T05='||string_agg(tenant_id::text,',') FROM public.order_access;
SELECT 'T06='||string_agg(id,',' ORDER BY id) FROM public.ops_dispute;
SELECT 'T07='||string_agg(id,',' ORDER BY id) FROM public.ops_dispute_evidence;
WITH u AS (UPDATE public.ops_dispute SET reason='hacked' WHERE id='disp-B' RETURNING 1) SELECT 'T08='||count(*) FROM u;
COMMIT;
SQL
)
kv "T05 tenant A sees only own order_access" "$TEN_A" "$OUT" T05
kv "T06 tenant A sees only own dispute" "disp-A" "$OUT" T06
kv "T07 tenant A sees own + platform evidence of own dispute only" "ev-A,ev-PLAT" "$OUT" T07
kv "T08 tenant A cross-tenant UPDATE affects 0 rows" "0" "$OUT" T08
[ "$(adm_q "SELECT reason FROM public.ops_dispute WHERE id='disp-B';")" = "r" ] && ok "cross-tenant row unchanged in DB" || bad "cross-tenant row mutated"

title "[7] TENANT B CONTEXT (symmetric)"
OUT=$(run_app 2>&1 <<SQL
BEGIN;
SELECT set_config('app.tenant_id','$TEN_B',true), set_config('app.user_id','user-b',true);
SELECT 'T09='||string_agg(tenant_id::text,',') FROM public.order_access;
SELECT 'T10='||string_agg(id,',' ORDER BY id) FROM public.ops_dispute;
SELECT 'T11='||string_agg(id,',' ORDER BY id) FROM public.ops_dispute_evidence;
COMMIT;
SQL
)
kv "T09 tenant B sees only own order_access" "$TEN_B" "$OUT" T09
kv "T10 tenant B sees only own dispute" "disp-B" "$OUT" T10
kv "T11 tenant B sees only own evidence" "ev-B" "$OUT" T11

title "[8] FORGED tenant_id / CROSS-TENANT EVIDENCE / AUTHOR SCOPE (must fail)"
OUT=$(run_app 2>&1 <<SQL
BEGIN;
SELECT set_config('app.tenant_id','$TEN_A',true), set_config('app.user_id','user-a',true);
INSERT INTO public.ops_dispute(id, order_no, tenant_id, buyer_ref, reason, status) VALUES ('disp-forged','GC-B-1','$TEN_B','buyer-9','x','OPEN');
ROLLBACK;
SQL
)
echo "$OUT" | grep -q "row-level security" && ok "T12 forged tenant_id INSERT rejected by RLS" || bad "T12 forged tenant_id INSERT NOT rejected: $(echo "$OUT" | tail -2)"
OUT=$(run_app 2>&1 <<SQL
BEGIN;
SELECT set_config('app.tenant_id','$TEN_A',true), set_config('app.user_id','user-a',true);
INSERT INTO public.ops_dispute_evidence(id, dispute_id, author_scope, author_id, content, sha256) VALUES ('ev-x1','disp-B','MERCHANT','$TEN_A','x','h');
ROLLBACK;
SQL
)
echo "$OUT" | grep -q "row-level security" && ok "T13 cross-tenant evidence INSERT rejected" || bad "T13 cross-tenant evidence INSERT NOT rejected: $(echo "$OUT" | tail -2)"
OUT=$(run_app 2>&1 <<SQL
BEGIN;
SELECT set_config('app.tenant_id','$TEN_A',true), set_config('app.user_id','user-a',true);
INSERT INTO public.ops_dispute_evidence(id, dispute_id, author_scope, author_id, content, sha256) VALUES ('ev-x2','disp-A','PLATFORM','user-a','x','h');
ROLLBACK;
SQL
)
echo "$OUT" | grep -q "row-level security" && ok "T14 tenant cannot author PLATFORM evidence" || bad "T14 tenant PLATFORM evidence NOT rejected: $(echo "$OUT" | tail -2)"
OUT=$(run_app 2>&1 <<SQL
BEGIN;
SELECT set_config('app.tenant_id','$TEN_A',true), set_config('app.user_id','user-a',true);
INSERT INTO public.ops_dispute_evidence(id, dispute_id, author_scope, author_id, content, sha256) VALUES ('ev-ok1','disp-A','MERCHANT','$TEN_A','x','h');
SELECT 'T15='||count(*) FROM public.ops_dispute_evidence WHERE id='ev-ok1';
ROLLBACK;
SQL
)
kv "T15 own-tenant MERCHANT evidence INSERT allowed in tx" "1" "$OUT" T15
[ "$(adm_q "SELECT count(*) FROM public.ops_dispute_evidence WHERE id='ev-ok1';")" = "0" ] && ok "T16 rollback left no evidence row" || bad "T16 rollback residual row"

title "[9] DIRECT PRIVILEGE ESCALATION (must be denied)"
OUT=$(app_q "UPDATE public.order_access SET tenant_id='$TEN_B' WHERE order_no='GC-A-1';")
echo "$OUT" | grep -qi "permission denied" && ok "T17 gcos_app UPDATE order_access denied" || bad "T17 UPDATE order_access not denied: $OUT"
OUT=$(app_q "DELETE FROM public.order_access WHERE order_no='GC-A-1';")
echo "$OUT" | grep -qi "permission denied" && ok "T18 gcos_app DELETE order_access denied" || bad "T18 DELETE order_access not denied: $OUT"
OUT=$(run_app 2>&1 <<SQL
BEGIN; SELECT set_config('app.tenant_id','$TEN_A',true), set_config('app.user_id','user-a',true);
DELETE FROM public.ops_dispute WHERE id='disp-A'; ROLLBACK;
SQL
)
echo "$OUT" | grep -qi "permission denied" && ok "T19 gcos_app DELETE ops_dispute denied" || bad "T19 DELETE ops_dispute not denied: $(echo "$OUT" | tail -1)"

title "[10] BUYER-OWN BRANCH"
OUT=$(run_app 2>&1 <<SQL
BEGIN; SELECT set_config('app.user_id','buyer-1',true);
SELECT 'T20='||string_agg(id,',' ORDER BY id) FROM public.ops_dispute;
SELECT 'T21='||string_agg(id,',' ORDER BY id) FROM public.ops_dispute_evidence;
COMMIT;
SQL
)
kv "T20 buyer-1 sees own NULL-tenant dispute only" "disp-BUYER" "$OUT" T20
kv "T21 buyer-1 sees own evidence only" "ev-BUYER" "$OUT" T21
OUT=$(run_app 2>&1 <<SQL
BEGIN; SELECT set_config('app.user_id','buyer-2',true);
SELECT 'T22='||count(*) FROM public.ops_dispute;
COMMIT;
SQL
)
kv "T22 other buyer sees 0 (buyer-2 owns none seeded visible)" "0" "$OUT" T22
OUT=$(run_app 2>&1 <<SQL
BEGIN; SELECT set_config('app.user_id','buyer-1',true);
INSERT INTO public.ops_dispute_evidence(id, dispute_id, author_scope, author_id, content, sha256) VALUES ('ev-b2','disp-BUYER','BUYER','buyer-1','x','h');
SELECT 'T23='||count(*) FROM public.ops_dispute_evidence WHERE id='ev-b2';
ROLLBACK;
SQL
)
kv "T23 buyer appends BUYER evidence to own dispute" "1" "$OUT" T23
OUT=$(run_app 2>&1 <<SQL
BEGIN; SELECT set_config('app.user_id','buyer-1',true);
INSERT INTO public.ops_dispute_evidence(id, dispute_id, author_scope, author_id, content, sha256) VALUES ('ev-b3','disp-BUYER','PLATFORM','buyer-1','x','h');
ROLLBACK;
SQL
)
echo "$OUT" | grep -q "row-level security" && ok "T24 buyer cannot author PLATFORM evidence" || bad "T24 buyer PLATFORM evidence NOT rejected: $(echo "$OUT" | tail -1)"
OUT=$(run_app 2>&1 <<SQL
BEGIN; SELECT set_config('app.user_id','buyer-1',true);
SELECT 'T25='||count(*) FROM public.ops_dispute WHERE id='disp-A';
COMMIT;
SQL
)
kv "T25 buyer cannot see tenant dispute" "0" "$OUT" T25

title "[11] PLATFORM DUAL-GUC + PARTIAL GUC"
OUT=$(run_app 2>&1 <<SQL
BEGIN; SELECT set_config('app.platform_actor_id','support-1',true);
SELECT 'T26='||count(*) FROM public.ops_dispute;
SELECT 'T27='||count(*) FROM public.ops_dispute_evidence;
SELECT 'T28='||count(*) FROM public.order_access;
COMMIT;
SQL
)
kv "T26 actor-only ops_dispute = 0" "0" "$OUT" T26
kv "T27 actor-only evidence = 0" "0" "$OUT" T27
kv "T28 actor-only order_access = 0" "0" "$OUT" T28
OUT=$(run_app 2>&1 <<SQL
BEGIN; SELECT set_config('app.platform_ops_scope','1',true);
SELECT 'T29='||count(*) FROM public.ops_dispute;
SELECT 'T30='||count(*) FROM public.ops_dispute_evidence;
SELECT 'T31='||count(*) FROM public.order_access;
COMMIT;
SQL
)
kv "T29 scope-only ops_dispute = 0" "0" "$OUT" T29
kv "T30 scope-only evidence = 0" "0" "$OUT" T30
kv "T31 scope-only order_access = 0" "0" "$OUT" T31
OUT=$(run_app 2>&1 <<SQL
BEGIN;
SELECT set_config('app.platform_ops_scope','1',true), set_config('app.platform_actor_id','support-1',true);
SELECT 'T32='||count(*) FROM public.order_access;
SELECT 'T33='||count(*) FROM public.ops_dispute;
SELECT 'T34='||count(*) FROM public.ops_dispute_evidence;
INSERT INTO public.ops_dispute_evidence(id, dispute_id, author_scope, author_id, content, sha256) VALUES ('ev-p2','disp-B','PLATFORM','support-1','x','h');
SELECT 'T35='||count(*) FROM public.ops_dispute_evidence WHERE id='ev-p2';
ROLLBACK;
SQL
)
kv "T32 platform dual-GUC order_access=2" "2" "$OUT" T32
kv "T33 platform dual-GUC ops_dispute=3" "3" "$OUT" T33
kv "T34 platform dual-GUC evidence=4" "4" "$OUT" T34
kv "T35 platform appends PLATFORM evidence to tenant dispute" "1" "$OUT" T35
OUT=$(run_app 2>&1 <<SQL
BEGIN; SELECT set_config('app.platform_context','1',true);
SELECT 'T36='||count(*) FROM public.ops_dispute;
ROLLBACK;
SQL
)
kv "T36 legacy single app.platform_context grants nothing" "0" "$OUT" T36

title "[12] RESOLVER EDGE CASES"
OUT=$(run_app 2>&1 <<SQL
SELECT 'T37='||count(*) FROM public.gcos_order_access_resolve('GC-A-1'::text, repeat('b',64)::char(64));
SELECT 'T38='||count(*) FROM public.gcos_order_access_resolve('GC-A-1'::text, 'short'::char(64));
SELECT 'T39='||count(*) FROM public.gcos_order_access_resolve(''::text, repeat('a',64)::char(64));
SELECT 'T40='||tenant_id_out||','||order_id_out FROM public.gcos_order_access_resolve('GC-B-1'::text, repeat('b',64)::char(64));
SQL
)
kv "T37 wrong token -> 0 rows" "0" "$OUT" T37
kv "T38 malformed hash -> 0 rows" "0" "$OUT" T38
kv "T39 empty order_no -> 0 rows" "0" "$OUT" T39
kv "T40 resolver returns tenant/order for B" "$TEN_B,01J00000000000000000000002" "$OUT" T40

title "[13] GUC ERROR VALUE / TX SWITCH / POST-TX CLEANUP"
OUT=$(run_app 2>&1 <<SQL
BEGIN; SELECT set_config('app.tenant_id','NOT-A-ULID',true), set_config('app.user_id','u',true);
SELECT 'T41='||count(*) FROM public.ops_dispute;
SELECT 'T42='||count(*) FROM public.order_access;
ROLLBACK;
SQL
)
kv "T41 invalid tenant GUC -> 0 disputes" "0" "$OUT" T41
kv "T42 invalid tenant GUC -> 0 order_access" "0" "$OUT" T42
OUT=$(run_app 2>&1 <<SQL
BEGIN;
SELECT set_config('app.tenant_id','$TEN_A',true), set_config('app.user_id','u',true);
SELECT set_config('app.tenant_id','$TEN_B',true);
SELECT 'T43='||string_agg(id,',' ORDER BY id) FROM public.ops_dispute;
COMMIT;
SELECT 'T44='||count(*) FROM public.ops_dispute;
SQL
)
kv "T43 in-tx tenant switch sees only B" "disp-B" "$OUT" T43
kv "T44 after COMMIT local GUC gone -> 0 rows" "0" "$OUT" T44

title "[14] 0057 PERMISSION MATRIX"
OUT=$(adm_q "SELECT 'P1='||array_length(public.gcos_platform_role_permissions('PLATFORM_OWNER'::public.platform_role_name),1)||','||array_length(public.gcos_platform_role_permissions('PLATFORM_ADMIN'::public.platform_role_name),1)||','||array_length(public.gcos_platform_role_permissions('PLATFORM_SUPPORT'::public.platform_role_name),1)||','||array_length(public.gcos_platform_role_permissions('PLATFORM_VIEWER'::public.platform_role_name),1)||','||coalesce(array_length(public.gcos_platform_role_permissions('PLATFORM_SRE'::public.platform_role_name),1),0);")
kv "P1 role bit counts OWNER/ADMIN/SUPPORT/VIEWER/SRE" "16,15,10,7,2" "$OUT" P1
OUT=$(adm_q "SELECT 'P2='||(
 (public.gcos_platform_role_permissions('PLATFORM_OWNER'::public.platform_role_name) @> ARRAY['platform:refund:read','platform:refund:decide','platform:refund:submit','platform:refund:resolve','platform:ledger:read','platform:risk:read','platform:account:legal-hold','platform:account:recovery-approve','platform:role:manage']::text[])::text
 ||','||(public.gcos_platform_role_permissions('PLATFORM_ADMIN'::public.platform_role_name) @> ARRAY['platform:refund:resolve','platform:account:legal-hold','platform:account:recovery-approve']::text[])::text
 ||','||(NOT (public.gcos_platform_role_permissions('PLATFORM_ADMIN'::public.platform_role_name) @> ARRAY['platform:role:manage']::text[]))::text
 ||','||(public.gcos_platform_role_permissions('PLATFORM_SUPPORT'::public.platform_role_name) @> ARRAY['platform:refund:read','platform:refund:decide','platform:refund:submit','platform:risk:read']::text[])::text
 ||','||(NOT (public.gcos_platform_role_permissions('PLATFORM_SUPPORT'::public.platform_role_name) @> ARRAY['platform:refund:resolve','platform:account:legal-hold','platform:ledger:read']::text[]))::text
 ||','||(public.gcos_platform_role_permissions('PLATFORM_VIEWER'::public.platform_role_name) @> ARRAY['platform:refund:read','platform:risk:read']::text[])::text
 ||','||(NOT (public.gcos_platform_role_permissions('PLATFORM_VIEWER'::public.platform_role_name) @> ARRAY['platform:refund:decide']::text[]))::text
 ||','||(public.gcos_platform_role_permissions('PLATFORM_SRE'::public.platform_role_name) @> ARRAY['platform:dashboard:read','platform:role:manage']::text[])::text
 ||','||(array_length(public.gcos_platform_role_permissions(NULL::public.platform_role_name),1) IS NULL)::text
);")
kv "P2 per-role membership assertions" "true,true,true,true,true,true,true,true,true" "$OUT" P2

title "[15] IDEMPOTENT RE-APPLY (0056 + 0057 Up again)"
docker exec -i "$C" psql -U "$ADMIN" -d "$DB" -v ON_ERROR_STOP=1 -q -f - < "$DBDIR/0056_phase_unified_tenant_isolation.sql" >/tmp/unified_reup56.out 2>&1 \
  && ok "0056 Up re-apply idempotent" || { bad "0056 re-apply failed"; tail -4 /tmp/unified_reup56.out; }
docker exec -i "$C" psql -U "$ADMIN" -d "$DB" -v ON_ERROR_STOP=1 -q -f - < "$DBDIR/0057_phase_unified_platform_permission_restore.sql" >/tmp/unified_reup57.out 2>&1 \
  && ok "0057 Up re-apply idempotent" || { bad "0057 re-apply failed"; tail -4 /tmp/unified_reup57.out; }

title "[16] DOWN 0056 + 0057"
docker exec -i "$C" psql -U "$ADMIN" -d "$DB" -v ON_ERROR_STOP=1 -q -f - < "$DBDIR/0056_phase_unified_tenant_isolation.down.sql" >/tmp/unified_down56.out 2>&1 \
  && ok "0056 Down applied" || { bad "0056 Down failed"; tail -4 /tmp/unified_down56.out; }
docker exec -i "$C" psql -U "$ADMIN" -d "$DB" -v ON_ERROR_STOP=1 -q -f - < "$DBDIR/0057_phase_unified_platform_permission_restore.down.sql" >/tmp/unified_down57.out 2>&1 \
  && ok "0057 Down applied" || { bad "0057 Down failed"; tail -4 /tmp/unified_down57.out; }
chk_adm "DOWN order_access RLS disabled" "f" "SELECT relrowsecurity FROM pg_class WHERE oid='public.order_access'::regclass;"
chk_adm "DOWN ops_dispute RLS disabled" "f" "SELECT relrowsecurity FROM pg_class WHERE oid='public.ops_dispute'::regclass;"
chk_adm "DOWN ops_dispute_evidence RLS disabled" "f" "SELECT relrowsecurity FROM pg_class WHERE oid='public.ops_dispute_evidence'::regclass;"
chk_adm "DOWN resolver dropped" "f" "SELECT to_regprocedure('public.gcos_order_access_resolve(text,character)') IS NOT NULL;"
chk_adm "DOWN order_access UPDATE restored" "t" "SELECT has_table_privilege('gcos_app','public.order_access','UPDATE');"
chk_adm "DOWN order_access DELETE restored" "t" "SELECT has_table_privilege('gcos_app','public.order_access','DELETE');"
OUT=$(adm_q "SELECT 'D1='||array_length(public.gcos_platform_role_permissions('PLATFORM_OWNER'::public.platform_role_name),1)||','||array_length(public.gcos_platform_role_permissions('PLATFORM_SUPPORT'::public.platform_role_name),1)||','||array_length(public.gcos_platform_role_permissions('PLATFORM_SRE'::public.platform_role_name),1);")
kv "DOWN 0057 restores 0050 matrix (8,6,2)" "8,6,2" "$OUT" D1
OUT=$(run_app 2>&1 <<'SQL'
SELECT 'D2='||count(*) FROM public.order_access;
SELECT 'D3='||count(*) FROM public.ops_dispute;
SQL
)
kv "DOWN 0056 restores legacy visibility order_access=2" "2" "$OUT" D2
kv "DOWN 0056 restores legacy visibility ops_dispute=3" "3" "$OUT" D3

title "[17] RE-UP 0056 + 0057"
docker exec -i "$C" psql -U "$ADMIN" -d "$DB" -v ON_ERROR_STOP=1 -q -f - < "$DBDIR/0056_phase_unified_tenant_isolation.sql" >/tmp/unified_reup56b.out 2>&1 \
  && ok "0056 ReUp applied" || { bad "0056 ReUp failed"; tail -4 /tmp/unified_reup56b.out; }
docker exec -i "$C" psql -U "$ADMIN" -d "$DB" -v ON_ERROR_STOP=1 -q -f - < "$DBDIR/0057_phase_unified_platform_permission_restore.sql" >/tmp/unified_reup57b.out 2>&1 \
  && ok "0057 ReUp applied" || { bad "0057 ReUp failed"; tail -4 /tmp/unified_reup57b.out; }
OUT=$(run_app 2>&1 <<'SQL'
SELECT 'R1='||count(*) FROM public.order_access;
SELECT 'R2='||count(*) FROM public.gcos_order_access_resolve('GC-A-1'::text, repeat('a',64)::char(64));
SQL
)
kv "ReUp no-GUC order_access=0" "0" "$OUT" R1
kv "ReUp resolver works" "1" "$OUT" R2
OUT=$(run_app 2>&1 <<SQL
BEGIN; SELECT set_config('app.tenant_id','$TEN_A',true), set_config('app.user_id','u',true);
SELECT 'R3='||string_agg(id,',' ORDER BY id) FROM public.ops_dispute;
COMMIT;
SQL
)
kv "ReUp tenant A isolation restored" "disp-A" "$OUT" R3
OUT=$(adm_q "SELECT 'R4='||array_length(public.gcos_platform_role_permissions('PLATFORM_OWNER'::public.platform_role_name),1);")
kv "ReUp 0057 OWNER=16" "16" "$OUT" R4

title "[18] CLEANUP"
docker exec "$C" psql -U "$ADMIN" -d postgres -v ON_ERROR_STOP=1 -c "DROP DATABASE IF EXISTS $DB WITH (FORCE);" >/dev/null 2>&1
RES=$(docker exec "$C" psql -U "$ADMIN" -d postgres -tAc "SELECT count(*) FROM pg_database WHERE datname='$DB';" | tr -d '\r')
[ "$RES" = "0" ] && ok "scratch DB dropped, zero residue" || bad "scratch DB residue ($RES)"
rm -f "$ORDER_FILE"

echo ""
echo "###############################################################################"
echo "# RESULT PASS=$PASS FAIL=$FAIL  END_UTC=$(date -u +%Y-%m-%dT%H:%M:%SZ)"
echo "###############################################################################"
[ $FAIL -eq 0 ] && exit 0 || exit 1
