#!/usr/bin/env bash
# GCOS next-platform-security-commerce-media — isolated PG16 verification for
# migration 0065 (platform:ops:media:read, read-only platform Media monitoring).
# Scratch DB only (gcos_next_verify_003), dropped at the end.
set +e
WS="/e/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127"
DBDIR="$WS/infrastructure/db"
EVID="$WS/docs/internal-readiness/next-platform-security-commerce-media/evidence/db"
C="${PGCONTAINER:-gcos-phaseE-remediation-pg16}"
ADMIN="${PGADMIN:-migadmin}"
DB="${VERIFY_DB:-gcos_next_verify_003_$$}"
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
ORDER BY 1;
SQL
}

matrix(){ docker exec -i "$C" psql -U "$ADMIN" -d "$DB" -v ON_ERROR_STOP=1 -q -tA -f - <<'SQL' | tr -d '\r'
SELECT r::text || '|' || array_to_string(public.gcos_platform_role_permissions(r), ',')
FROM unnest(ARRAY['PLATFORM_OWNER','PLATFORM_ADMIN','PLATFORM_SUPPORT','PLATFORM_VIEWER','PLATFORM_SRE']::public.platform_role_name[]) r;
SQL
}
counts(){ adm_q "SELECT array_length(public.gcos_platform_role_permissions('PLATFORM_OWNER'::public.platform_role_name),1)||'|'||array_length(public.gcos_platform_role_permissions('PLATFORM_ADMIN'::public.platform_role_name),1)||'|'||array_length(public.gcos_platform_role_permissions('PLATFORM_SUPPORT'::public.platform_role_name),1)||'|'||array_length(public.gcos_platform_role_permissions('PLATFORM_VIEWER'::public.platform_role_name),1)||'|'||array_length(public.gcos_platform_role_permissions('PLATFORM_SRE'::public.platform_role_name),1);"; }

mkdir -p "$EVID"
echo "###############################################################################"
echo "# NEXT 0065 ISOLATED PG16 VERIFY START_UTC=$(date -u +%Y-%m-%dT%H:%M:%SZ)"
echo "# container=$C db=$DB"
echo "###############################################################################"

title "[0] PREFLIGHT"
docker ps --format '{{.Names}}' | grep -qx "$C" || { echo "container $C not running"; exit 97; }
ok "container ready"
docker exec "$C" psql -U "$ADMIN" -d postgres -v ON_ERROR_STOP=1 -c "DROP DATABASE IF EXISTS $DB;" -c "CREATE DATABASE $DB;" >/dev/null 2>&1 && ok "scratch DB created" || { bad "scratch db"; exit 95; }

title "[1] APPLY 0001..0064"
MIG_FAIL=0; MIG_N=0
while IFS= read -r f; do
  bn=$(basename "$f"); case "$bn" in *.down.sql|0065_*) continue;; esac
  MIG_N=$((MIG_N+1))
  out=$(docker exec -i "$C" psql -U "$ADMIN" -d "$DB" -v ON_ERROR_STOP=1 -q -f - < "$f" 2>&1); rc=$?
  if [ $rc -ne 0 ]; then echo "  UP FAIL $bn"; echo "$out" | tail -4; MIG_FAIL=$((MIG_FAIL+1)); fi
done < <(for f in "$DBDIR"/[0-9][0-9][0-9][0-9]*.sql; do
  bn=$(basename "$f"); case "$bn" in *.down.sql|0065_*) continue;; esac
  num=${bn:0:4}; rank=0
  case "$bn" in 0014a_*) num=0013; rank=2;; esac
  case "$bn" in *quote_access_write.patch*) rank=1;; esac
  printf '%s-%s-%s\t%s\n' "$num" "$rank" "$bn" "$f"
done | sort | cut -f2)
chk "0001..0064 applied without failure" "0" "$MIG_FAIL"
echo "  migration files applied: $MIG_N"
chk "pre-0065 matrix 20/19/12/7/6" "20|19|12|7|6" "$(counts)"
snapshot > "$WORK/s64.txt"

title "[2] 0065 UP"
if run_admin < "$DBDIR/0065_phase_platform_media_read_permission.sql" > "$WORK/up65.log" 2>&1; then ok "0065 Up rc=0"; else bad "0065 Up failed"; tail -6 "$WORK/up65.log"; fi
M="$(matrix)"; echo "$M" | sed 's/^/  /'
chk "matrix 21/20/13/8/7" "21|20|13|8|7" "$(counts)"
has_perm(){ printf '%s\n' "$M" | grep "^$1|" | cut -d'|' -f2 | tr ',' '\n' | grep -qx "$2"; }
for r in PLATFORM_OWNER PLATFORM_ADMIN PLATFORM_SUPPORT PLATFORM_VIEWER PLATFORM_SRE; do
  if has_perm "$r" platform:ops:media:read; then ok "$r has platform:ops:media:read"; else bad "$r missing platform:ops:media:read"; fi
done
chk "no media write bit introduced" "0" "$(printf '%s\n' "$M" | tr ',' '\n' | grep -c 'media:manage\|media:write\|media:update')"
chk "OWNER platform:ops:* bits = 4 (0062) + 1 (0065 media:read) = 5" "5" "$(printf '%s\n' "$M" | grep '^PLATFORM_OWNER|' | cut -d'|' -f2 | tr ',' '\n' | grep -c 'platform:ops:')"
chk "NULL role -> empty array" "0" "$(adm_q "SELECT COALESCE(array_length(public.gcos_platform_role_permissions(NULL::public.platform_role_name),1),0);")"
chk "function attrs unchanged (IMMUTABLE sql, search_path=public)" "i|sql|search_path=public" "$(adm_q "SELECT p.provolatile::text||'|'||l.lanname||'|'||array_to_string(p.proconfig,',') FROM pg_proc p JOIN pg_language l ON l.oid=p.prolang WHERE p.proname='gcos_platform_role_permissions';")"
snapshot > "$WORK/s65.txt"
D=$(diff "$WORK/s64.txt" "$WORK/s65.txt" | grep -cE '^[<>]')
chk "0065 changes no ACL (diff=0)" "0" "$D"
cp "$WORK/s65.txt" "$EVID/ACL_SNAPSHOT_AFTER_0065.txt"

title "[3] 0065 DOWN"
if run_admin < "$DBDIR/0065_phase_platform_media_read_permission.down.sql" > "$WORK/down65.log" 2>&1; then ok "0065 Down rc=0"; else bad "0065 Down failed"; tail -6 "$WORK/down65.log"; fi
chk "matrix back to 20/19/12/7/6" "20|19|12|7|6" "$(counts)"
snapshot > "$WORK/s_d65.txt"
D2=$(diff "$WORK/s64.txt" "$WORK/s_d65.txt" | grep -cE '^[<>]')
chk "ACL after Down equals pre-0065 (diff=0)" "0" "$D2"

title "[4] 0065 RE-UP (twice, idempotent)"
for pass in 1 2; do
  if run_admin < "$DBDIR/0065_phase_platform_media_read_permission.sql" > "$WORK/reup${pass}.log" 2>&1; then ok "ReUp pass$pass rc=0"; else bad "ReUp pass$pass failed"; tail -6 "$WORK/reup${pass}.log"; fi
done
chk "matrix 21/20/13/8/7 after ReUp" "21|20|13|8|7" "$(counts)"
snapshot > "$WORK/s_reup.txt"
D3=$(diff "$WORK/s65.txt" "$WORK/s_reup.txt" | grep -cE '^[<>]')
chk "ACL after ReUp equals first Up (diff=0)" "0" "$D3"

title "[5] CLEANUP"
docker exec "$C" psql -U "$ADMIN" -d postgres -v ON_ERROR_STOP=1 -c "DROP DATABASE IF EXISTS $DB;" >/dev/null 2>&1 && ok "scratch DB dropped" || bad "drop failed"

echo ""
echo "SUMMARY PASS=$PASS FAIL=$FAIL END_UTC=$(date -u +%Y-%m-%dT%H:%M:%SZ)"
[ $FAIL -eq 0 ]
