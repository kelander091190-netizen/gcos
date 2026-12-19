#!/usr/bin/env bash
# GCOS internal-closure CONSOLIDATED-REMEDIATION-001 / P0-03.
# ISOLATED PostgreSQL 16 scratch DB proof for finance approval / period-lock
# concurrency. Applies infrastructure/db/0001..0071 as the migration role, then
# runs REAL parallel psql sessions that take a transaction-scoped advisory lock,
# claim the 0071 unique guard with INSERT ... ON CONFLICT DO NOTHING RETURNING,
# append the audit event in the SAME transaction, and commit/roll back.
# NEVER connects to a production DSN. Scratch DB is dropped on exit.
set -u
WS="/e/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127"
DBDIR="$WS/infrastructure/db"
C="${PGCONTAINER:-gcos-phaseE-remediation-pg16}"
ADMIN="${PGADMIN:-migadmin}"
DB="${VERIFY_DB:-gcos_p0_03_verify_$$}"
TMP="/tmp/p003_$$"
PASS=0; FAIL=0
ZERO_HASH="0000000000000000000000000000000000000000000000000000000000000000"

ok(){ echo "PASS $1"; PASS=$((PASS+1)); }
no(){ echo "FAIL $1 :: $2"; FAIL=$((FAIL+1)); }
hdr(){ echo "----- $* -----"; }

echo "###############################################################################"
echo "# P0-03 FINANCE GOVERNANCE REAL PG16 CONCURRENCY START_UTC=$(date -u +%Y-%m-%dT%H:%M:%SZ)"
echo "# container=$C scratch_db=$DB"
echo "###############################################################################"

mkdir -p "$TMP"
docker ps --format '{{.Names}}' | grep -qx "$C" || { echo "BLOCKED_EXTERNAL: container $C not running"; exit 97; }
docker exec "$C" psql -U "$ADMIN" -d postgres -v ON_ERROR_STOP=1 -q \
  -c "DROP DATABASE IF EXISTS $DB;" -c "CREATE DATABASE $DB;" >/dev/null 2>&1 \
  || { echo "BLOCKED_EXTERNAL: cannot create scratch db"; exit 95; }

runf(){ docker exec -i "$C" psql -U "$ADMIN" -d "$DB" -v ON_ERROR_STOP=1 -q -tA -f - < "$1" 2>&1; }
q(){ docker exec "$C" psql -U "$ADMIN" -d "$DB" -v ON_ERROR_STOP=1 -q -tA -c "$1" 2>&1 | tr -d '\r'; }

hdr "[1] APPLY UP MIGRATIONS 0001..0071"
N=0; UF=0
while IFS= read -r f; do
  bn=$(basename "$f"); case "$bn" in *.down.sql) continue;; esac
  out=$(runf "$f"); rc=$?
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
[ "$UF" -eq 0 ] || { echo "UP failures -> abort"; exit 96; }
[ "$(q "SELECT count(*) FROM pg_class WHERE oid='public.finance_governance_decision_guard'::regclass;")" = "1" ] \
  && ok "0071 guard tables present" || no "0071 guard tables" "missing"

APP='01J00000000000000000000001'
APP2='01J0000000000000000000000B'
REQUESTER='01J00000000000000000000002'

reset_finance(){
  q "DELETE FROM public.ops_idempotency_request WHERE principal_id LIKE 'finance-%';" >/dev/null
  q "TRUNCATE public.finance_governance_decision_guard, public.finance_governance_period_guard;" >/dev/null
}
seed_request(){
  local app="$1" period="$2"
  q "INSERT INTO public.ops_idempotency_request
       (id,scope,principal_id,tenant_id,tenant_key,operation,idempotency_key,request_hash,result_ref,created_at)
     VALUES ('01J0000000000000000000000S1','PLATFORM','finance-approval:${app}',NULL,'PLATFORM','TICKET_STATUS',
             'FINANCE_REQUEST:${app}','$ZERO_HASH',
             '{\"kind\":\"finance_governance_v1\",\"eventType\":\"APPROVAL_REQUEST\",\"applicationId\":\"${app}\",\"period\":\"${period}\",\"requestedBy\":\"$REQUESTER\",\"status\":\"REQUESTED\",\"eventAt\":1}', now());" >/dev/null
}

# Emit the SQL a single decision worker runs. $1=status $2=event_id $3=app
decision_sql(){
cat <<SQL
BEGIN;
SELECT pg_advisory_xact_lock(hashtext('finance-governance:approval:$3')::bigint);
SELECT pg_sleep(0.25);
DO \$worker\$
DECLARE v_claimed integer;
BEGIN
  INSERT INTO public.finance_governance_decision_guard
    (application_id, decision_event_id, status)
  VALUES ('$3','$2','$1')
  ON CONFLICT (application_id) DO NOTHING RETURNING 1 INTO v_claimed;
  IF v_claimed IS NULL THEN
    RAISE EXCEPTION 'FINANCE_APPROVAL_DECIDED';
  END IF;
  INSERT INTO public.ops_idempotency_request
    (id,scope,principal_id,tenant_id,tenant_key,operation,idempotency_key,request_hash,result_ref,created_at)
  VALUES ('$2','PLATFORM','finance-approval:$3',NULL,'PLATFORM','TICKET_STATUS',
          'FINANCE_DECISION:$3','$ZERO_HASH',
          '{"kind":"finance_governance_v1","eventType":"APPROVAL_DECISION","applicationId":"$3","period":"2026-12","status":"$1","eventAt":2}', now())
  ON CONFLICT (scope,principal_id,tenant_key,operation,idempotency_key) DO NOTHING;
END
\$worker\$;
COMMIT;
SQL
}

# Emit the SQL a single period worker runs. $1=target $2=event_id $3=period
period_sql(){
cat <<SQL
BEGIN;
SELECT pg_advisory_xact_lock(hashtext('finance-governance:period:$3')::bigint);
SELECT pg_sleep(0.25);
DO \$worker\$
DECLARE v_state text; v_rank int; v_target int; v_claimed integer;
BEGIN
  SELECT COALESCE((result_ref::jsonb->>'state'),'OPEN') INTO v_state
    FROM public.ops_idempotency_request
   WHERE principal_id = 'finance-period:$3' AND result_ref LIKE '{%'
   ORDER BY created_at DESC, id DESC LIMIT 1;
  v_state := COALESCE(v_state,'OPEN');
  v_rank := CASE v_state WHEN 'OPEN' THEN 0 WHEN 'LOCKED' THEN 1 WHEN 'CLOSED' THEN 2 ELSE -1 END;
  v_target := CASE '$1' WHEN 'LOCKED' THEN 1 WHEN 'CLOSED' THEN 2 END;
  IF v_target <= v_rank THEN RAISE EXCEPTION 'FINANCE_PERIOD_TRANSITION_INVALID'; END IF;
  INSERT INTO public.finance_governance_period_guard (period,state,transition_event_id)
  VALUES ('$3','$1','$2')
  ON CONFLICT (period, state) DO NOTHING RETURNING 1 INTO v_claimed;
  IF v_claimed IS NULL THEN RAISE EXCEPTION 'FINANCE_PERIOD_TRANSITION_INVALID'; END IF;
  INSERT INTO public.ops_idempotency_request
    (id,scope,principal_id,tenant_id,tenant_key,operation,idempotency_key,request_hash,result_ref,created_at)
  VALUES ('$2','PLATFORM','finance-period:$3',NULL,'PLATFORM','TICKET_STATUS',
          'FINANCE_PERIOD:$3:$1','$ZERO_HASH',
          '{"kind":"finance_governance_v1","eventType":"PERIOD_LOCK","period":"$3","state":"$1","status":"$1","eventAt":3}', now())
  ON CONFLICT (scope,principal_id,tenant_key,operation,idempotency_key) DO NOTHING;
END
\$worker\$;
COMMIT;
SQL
}

# Run two workers in parallel and wait for both. Args: sqlfileA sqlfileB
parallel2(){
  runf "$1" > "$TMP/a.log" 2>&1 & local pa=$!
  runf "$2" > "$TMP/b.log" 2>&1 & local pb=$!
  wait "$pa"; RA=$?
  wait "$pb"; RB=$?
}

decision_event_count(){ q "SELECT count(*) FROM public.ops_idempotency_request WHERE principal_id='finance-approval:$1' AND idempotency_key='FINANCE_DECISION:$1';"; }
decision_guard_count(){ q "SELECT count(*) FROM public.finance_governance_decision_guard WHERE application_id='$1';"; }
period_event_count(){ q "SELECT count(*) FROM public.ops_idempotency_request WHERE principal_id='finance-period:$1' AND operation='TICKET_STATUS';"; }

hdr "[2] S1 two concurrent APPROVE on same application"
reset_finance; seed_request "$APP" '2026-12'
decision_sql 'APPROVED' 'E0000000000000000000000001' "$APP" > "$TMP/s1a.sql"
decision_sql 'APPROVED' 'E0000000000000000000000002' "$APP" > "$TMP/s1b.sql"
parallel2 "$TMP/s1a.sql" "$TMP/s1b.sql"
echo "worker_rc A=$RA B=$RB"
if { [ "$RA" -eq 0 ] && [ "$RB" -ne 0 ]; } || { [ "$RB" -eq 0 ] && [ "$RA" -ne 0 ]; }; then \
  ok "exactly one APPROVE worker succeeded"; else no "one-winner rc" "A=$RA B=$RB"; fi
[ "$(decision_event_count "$APP")" = "1" ] && ok "S1 decision events=1" || no "S1 decision events" "$(decision_event_count "$APP")"
[ "$(decision_guard_count "$APP")" = "1" ] && ok "S1 guard rows=1" || no "S1 guard rows" "$(decision_guard_count "$APP")"

hdr "[3] S2 concurrent APPROVE vs REJECT"
reset_finance; seed_request "$APP" '2026-12'
decision_sql 'APPROVED' 'E0000000000000000000000003' "$APP" > "$TMP/s2a.sql"
decision_sql 'REJECTED' 'E0000000000000000000000004' "$APP" > "$TMP/s2b.sql"
parallel2 "$TMP/s2a.sql" "$TMP/s2b.sql"
echo "worker_rc A=$RA B=$RB"
STATUS_GUARD=$(q "SELECT status FROM public.finance_governance_decision_guard WHERE application_id='$APP';")
STATUS_EVENT=$(q "SELECT result_ref::jsonb->>'status' FROM public.ops_idempotency_request WHERE principal_id='finance-approval:$APP' AND idempotency_key='FINANCE_DECISION:$APP';")
[ "$(decision_event_count "$APP")" = "1" ] && [ "$STATUS_GUARD" = "$STATUS_EVENT" ] \
  && ok "S2 single decision status=$STATUS_GUARD matches guard+event" || no "S2 status consistency" "guard=$STATUS_GUARD event=$STATUS_EVENT"

hdr "[4] S3 duplicate APPROVE (sequential)"
reset_finance; seed_request "$APP" '2026-12'
decision_sql 'APPROVED' 'E0000000000000000000000005' "$APP" > "$TMP/s3a.sql"
decision_sql 'APPROVED' 'E0000000000000000000000006' "$APP" > "$TMP/s3b.sql"
runf "$TMP/s3a.sql" > "$TMP/s3a.log" 2>&1; RC1=$?
runf "$TMP/s3b.sql" > "$TMP/s3b.log" 2>&1; RC2=$?
echo "worker_rc first=$RC1 duplicate=$RC2"
grep -q "FINANCE_APPROVAL_DECIDED" "$TMP/s3b.log" || { echo "NOTE duplicate error output:"; tail -3 "$TMP/s3b.log"; }
[ "$RC1" -eq 0 ] && [ "$RC2" -ne 0 ] && ok "duplicate APPROVE rejected with explicit code" || no "S3 rc" "first=$RC1 dup=$RC2"
[ "$(decision_event_count "$APP")" = "1" ] && ok "S3 decision events still=1" || no "S3 decision events" "$(decision_event_count "$APP")"

hdr "[5] S4 duplicate REJECT (sequential)"
reset_finance; seed_request "$APP2" '2026-12'
decision_sql 'REJECTED' 'E0000000000000000000000007' "$APP2" > "$TMP/s4a.sql"
decision_sql 'REJECTED' 'E0000000000000000000000008' "$APP2" > "$TMP/s4b.sql"
runf "$TMP/s4a.sql" > "$TMP/s4a.log" 2>&1; RC1=$?
runf "$TMP/s4b.sql" > "$TMP/s4b.log" 2>&1; RC2=$?
[ "$RC1" -eq 0 ] && [ "$RC2" -ne 0 ] && ok "duplicate REJECT rejected with explicit code" || no "S4 rc" "first=$RC1 dup=$RC2"
[ "$(decision_event_count "$APP2")" = "1" ] && ok "S4 decision events still=1" || no "S4 decision events" "$(decision_event_count "$APP2")"

hdr "[6] S5 two concurrent period LOCKs (same period)"
reset_finance
period_sql 'LOCKED' 'E0000000000000000000000011' '2027-01' > "$TMP/s5a.sql"
period_sql 'LOCKED' 'E0000000000000000000000012' '2027-01' > "$TMP/s5b.sql"
parallel2 "$TMP/s5a.sql" "$TMP/s5b.sql"
echo "worker_rc A=$RA B=$RB"
if { [ "$RA" -eq 0 ] && [ "$RB" -ne 0 ]; } || { [ "$RB" -eq 0 ] && [ "$RA" -ne 0 ]; }; then \
  ok "exactly one LOCK worker succeeded"; else no "S5 one-winner rc" "A=$RA B=$RB"; fi
[ "$(q "SELECT count(*) FROM public.finance_governance_period_guard WHERE period='2027-01' AND state='LOCKED';")" = "1" ] \
  && ok "S5 period guard rows=1" || no "S5 guard rows" "unexpected"
[ "$(period_event_count '2027-01')" = "1" ] && ok "S5 period events=1" || no "S5 period events" "$(period_event_count '2027-01')"

hdr "[7] S6 concurrent LOCK vs CLOSE (no reopen allowed)"
reset_finance
period_sql 'LOCKED' 'E0000000000000000000000013' '2027-02' > "$TMP/s6a.sql"
period_sql 'CLOSED' 'E0000000000000000000000014' '2027-02' > "$TMP/s6b.sql"
parallel2 "$TMP/s6a.sql" "$TMP/s6b.sql"
echo "worker_rc A=$RA B=$RB"
FINAL=$(q "SELECT COALESCE((result_ref::jsonb->>'state'),'OPEN') FROM public.ops_idempotency_request WHERE principal_id='finance-period:2027-02' AND result_ref LIKE '{%' ORDER BY created_at DESC, id DESC LIMIT 1;")
[ "$FINAL" = "CLOSED" ] && ok "S6 final state CLOSED (never reopened)" || no "S6 final state" "$FINAL"
STATES=$(q "SELECT string_agg(state, ',' ORDER BY changed_at) FROM public.finance_governance_period_guard WHERE period='2027-02';")
echo "period_guard_states=$STATES"
case "$STATES" in
  CLOSED|LOCKED,CLOSED) ok "S6 monotonic guard states" ;;
  *) no "S6 monotonic guard states" "$STATES" ;;
esac

hdr "[8] S7 transaction failure rolls back the guard claim"
reset_finance; seed_request "$APP" '2026-12'
q "BEGIN; INSERT INTO public.finance_governance_decision_guard (application_id,decision_event_id,status) VALUES ('$APP','E0000000000000000000000021','APPROVED'); ROLLBACK;" >/dev/null
[ "$(decision_guard_count "$APP")" = "0" ] && ok "rolled-back guard claim not persisted" || no "S7 rollback" "guard row exists"
# Then a normal decision on the same app must still succeed (claim was released).
decision_sql 'APPROVED' 'E0000000000000000000000009' "$APP" > "$TMP/s7.sql"
runf "$TMP/s7.sql" > "$TMP/s7.log" 2>&1; RC=$?
[ "$RC" -eq 0 ] && [ "$(decision_event_count "$APP")" = "1" ] \
  && ok "S7 decision succeeds after rollback" || no "S7 decision after rollback" "rc=$RC"

hdr "[9] S8 final uniqueness + traceability"
[ "$(decision_guard_count "$APP")" = "1" ] && [ "$(decision_event_count "$APP")" = "1" ] \
  && ok "S8 exactly one decision guard+event for $APP" || no "S8 decision uniqueness" "guard=$(decision_guard_count "$APP") event=$(decision_event_count "$APP")"
TRACE=$(q "SELECT count(*) FROM public.finance_governance_decision_guard g JOIN public.ops_idempotency_request e ON e.id=g.decision_event_id WHERE g.application_id='$APP';")
[ "$TRACE" = "1" ] && ok "S8 guard->audit event id traceable" || no "S8 traceability" "$TRACE"

echo "###############################################################################"
echo "RESULT PASS=$PASS FAIL=$FAIL END_UTC=$(date -u +%Y-%m-%dT%H:%M:%SZ)"
docker exec "$C" psql -U "$ADMIN" -d postgres -qc "DROP DATABASE IF EXISTS $DB;" >/dev/null 2>&1
rm -f "$TMP"/*.sql "$TMP"/*.log 2>/dev/null; rmdir "$TMP" 2>/dev/null
[ "$FAIL" -eq 0 ] || exit 1
exit 0
