#!/usr/bin/env bash
set +e
D="/e/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127/infrastructure/db"; C=gcos-phaseE-remediation-pg16; DB="$1"
Q(){ docker exec -i $C psql -U migadmin -d $DB -X -v ON_ERROR_STOP=1 -q -tA -f - 2>&1 | tr -d '\r'; }
docker exec $C psql -U migadmin -d postgres -X -v ON_ERROR_STOP=1 -c "DROP DATABASE IF EXISTS $DB;" -c "CREATE DATABASE $DB;" >/dev/null 2>&1
for file in "$D"/[0-9][0-9][0-9][0-9]*.sql; do b=$(basename "$file"); case "$b" in *.down.sql) continue;; esac; docker exec -i $C psql -U migadmin -d $DB -X -v ON_ERROR_STOP=1 -q -f - < "$file" >/dev/null 2>&1 || echo "UP_FAIL $b"; done
echo "== definer functions executable by PUBLIC =="
Q <<'SQL'
SELECT n.nspname||'.'||p.proname AS fn, pg_get_userbyid(p.proowner) AS owner, coalesce(array_to_string(p.proconfig,','),'-') AS config, left(pg_get_functiondef(p.oid),160) AS def_snip
FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
WHERE n.nspname='public' AND p.prosecdef AND has_function_privilege('public',p.oid,'EXECUTE') ORDER BY 1;
SQL
echo "== check exists functions for retention job =="
Q <<'SQL'
SELECT p.proname FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND (p.proname ILIKE '%retention%' OR p.proname ILIKE '%lead%purge%') ORDER BY 1;
SQL
docker exec $C psql -U migadmin -d postgres -X -c "DROP DATABASE IF EXISTS $DB;" >/dev/null 2>&1
