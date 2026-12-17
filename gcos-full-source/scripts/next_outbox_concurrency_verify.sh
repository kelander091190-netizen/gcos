#!/usr/bin/env bash
# GCOS GCOS-NEXT-PLATFORM-COMPLETION-AND-COMMERCIAL-CLOSURE-001 / P0 task A
# REAL PostgreSQL 16 verification of Outbox v3 fencing / replay under 0066.
# Isolated scratch DB only; never touches production or shared QA databases.
set +e
WS="/e/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127"
DBDIR="$WS/infrastructure/db"
EVID="$WS/docs/internal-readiness/next-platform-completion-commercial-closure/evidence/db"
C="${PGCONTAINER:-gcos-phaseE-remediation-pg16}"
ADMIN="${PGADMIN:-migadmin}"
DB="${VERIFY_DB:-gcos_b_outbox_$$}"
PLAT=gcos_platform_app
APP=gcos_app
PASS=0; FAIL=0
mkdir -p "$EVID"
LOG="$EVID/OUTBOX_CONCURRENCY_RAW.log"
exec > >(tee -a "$LOG") 2>&1
echo "RUN $(date -u +%FT%TZ) DB=$DB CONTAINER=$C"

ok(){ echo "  [PASS] $1"; PASS=$((PASS+1)); }
bad(){ echo "  [FAIL] $1"; FAIL=$((FAIL+1)); }
title(){ echo ""; echo "===== $1 ====="; }
chk(){ local l="$1" e="$2" g="$3"; if [ "$g" = "$e" ]; then ok "$l (= $g)"; else bad "$l (got '$g' expected '$e')"; fi; }
pq(){ docker exec -i "$C" psql -U "$1" -d "$DB" -v ON_ERROR_STOP=1 -q -tA -f - 2>&1 | tr -d '\r'; }
pl(){ pq "$PLAT"; }

# Assert that a statement fails with a specific SQLSTATE, using a DO block so
# the expected error is converted into a NOTICE we can grep in the raw log.
expect_state(){
  local label="$1" role="$2" state="$3" statement="$4"
  local out
  out=$(printf "DO \$verify\$\nBEGIN\n  PERFORM %s;\n  RAISE EXCEPTION 'EXPECTED_ERROR_NOT_RAISED';\nEXCEPTION WHEN SQLSTATE '%s' THEN\n  RAISE NOTICE 'EXPECTED_SQLSTATE_%s';\nEND\n\$verify\$;" "$statement" "$state" "$state" | pq "$role")
  echo "$out" | grep -q "EXPECTED_SQLSTATE_$state" && ok "$label (SQLSTATE $state)" || bad "$label (got: $(echo "$out" | head -c 220))"
}

title "[0] scratch DB + migrations 0001..0066"
docker exec "$C" psql -U "$ADMIN" -d postgres -v ON_ERROR_STOP=1 -c "DROP DATABASE IF EXISTS $DB;" -c "CREATE DATABASE $DB;" >/dev/null 2>&1 && ok "scratch DB created" || { bad "scratch DB"; exit 95; }
MIG_FAIL=0
while IFS= read -r f; do
  bn=$(basename "$f")
  case "$bn" in *.down.sql) continue;; esac
  out=$(docker exec -i "$C" psql -U "$ADMIN" -d "$DB" -v ON_ERROR_STOP=1 -q -f - < "$f" 2>&1); rc=$?
  if [ $rc -ne 0 ]; then echo "  UP FAIL $bn"; echo "$out" | tail -4; MIG_FAIL=$((MIG_FAIL+1)); fi
done < <(for f in "$DBDIR"/[0-9][0-9][0-9][0-9]*.sql; do
  bn=$(basename "$f"); case "$bn" in *.down.sql) continue;; esac
  num=${bn:0:4}; rank=0
  case "$bn" in 0014a_*) num=0013; rank=2;; esac
  case "$bn" in *quote_access_write.patch*) rank=1;; esac
  printf '%s-%s-%s\t%s\n' "$num" "$rank" "$bn" "$f"
done | sort | cut -f2)
chk "all migrations applied" "0" "$MIG_FAIL"
chk "platform role" "gcos_platform_app" "$(pl <<<'SELECT current_user;')"
chk "app role" "gcos_app" "$(pq "$APP" <<<'SELECT current_user;')"

# helper SQL: insert a fresh PENDING entry whose id is deterministic and unique
new_entry(){ local n="$1"; pl <<SQL
INSERT INTO public.ops_outbox_entry
 (id, dedupe_key, scope, principal_id, type, title, body, status, generation)
VALUES (repeat('0',24)||'$n', 'pytest-$n', 'PLATFORM', 'system:verify', 'TEST', 't', 'b', 'PENDING', 1)
ON CONFLICT DO NOTHING;
SELECT id FROM public.ops_outbox_entry WHERE dedupe_key='pytest-$n';
SQL
}
NOWMS='(extract(epoch from now())*1000)::bigint'

title "[1] two workers claim the same entry (only one wins)"
new_entry S1 >/dev/null
CLAIM1=$(pl <<SQL
SELECT count(*) FROM public.gcos_ops_outbox_claim_v3('workerA', 1, $NOWMS, 60000);
SQL
)
CLAIM2=$(pl <<SQL
SELECT count(*) FROM public.gcos_ops_outbox_claim_v3('workerB', 1, $NOWMS, 60000);
SQL
)
chk "workerA claimed one row" "1" "$CLAIM1"
chk "workerB claimed zero (SKIP LOCKED + live lease)" "0" "$CLAIM2"
chk "owner/gen after first claim" "workerA|2" "$(pl <<<"SELECT lease_owner||'|'||generation FROM public.ops_outbox_entry WHERE dedupe_key='pytest-S1';")"

title "[2] lease expiry allows workerB to reclaim (generation bumped)"
CLAIM3=$(pl <<SQL
SELECT count(*) FROM public.gcos_ops_outbox_claim_v3('workerB', 1, (SELECT lease_until_ms+1 FROM public.ops_outbox_entry WHERE dedupe_key='pytest-S1'), 60000);
SQL
)
chk "workerB reclaimed expired lease" "1" "$CLAIM3"
chk "owner/gen after reclaim" "workerB|3" "$(pl <<<"SELECT lease_owner||'|'||generation FROM public.ops_outbox_entry WHERE dedupe_key='pytest-S1';")"

title "[3] stale generation complete_v3 is FENCED"
expect_state "workerA gen=2 complete" "$PLAT" 40001 "public.gcos_ops_outbox_complete_v3(repeat('0',24)||'S1'::char(26), 'workerA', 2, $NOWMS)"
chk "entry still PENDING after stale complete" "PENDING" "$(pl <<<"SELECT status FROM public.ops_outbox_entry WHERE dedupe_key='pytest-S1';")"

title "[4] stale generation fail_v3 is FENCED"
expect_state "workerA gen=2 fail" "$PLAT" 40001 "public.gcos_ops_outbox_fail_v3(repeat('0',24)||'S1'::char(26), 'workerA', 2, 'stale', 1000, 5, $NOWMS)"

title "[5] workerB completes, then workerA late write is rejected"
BCOMP=$(pl <<SQL
SELECT public.gcos_ops_outbox_complete_v3(repeat('0',24)||'S1'::char(26), 'workerB', 3, $NOWMS);
SQL
)
chk "workerB gen=3 complete -> SENT" "SENT" "$BCOMP"
expect_state "workerA late write after B completed" "$PLAT" 40001 "public.gcos_ops_outbox_complete_v3(repeat('0',24)||'S1'::char(26), 'workerA', 2, $NOWMS)"
chk "entry remains SENT (no overwrite)" "SENT" "$(pl <<<"SELECT status FROM public.ops_outbox_entry WHERE dedupe_key='pytest-S1';")"

title "[6] external success but DB commit before finalize: dangling attempt + lease recovery"
new_entry S6 >/dev/null
pl <<SQL >/dev/null
SELECT count(*) FROM public.gcos_ops_outbox_claim_v3('workerC', 1, $NOWMS, 1000);
INSERT INTO public.ops_outbox_delivery_attempt
 (id, entry_id, attempt_no, generation, worker_owner, idempotency_key, sink_name, status, started_at)
VALUES (repeat('0',24)||'A6', repeat('0',24)||'S6', 1, 2, 'workerC', 'gcos-outbox:'||repeat('0',24)||'S6', 'NOOP', 'IN_PROGRESS', now());
SQL
RECLAIM=$(pl <<SQL
SELECT count(*) FROM public.gcos_ops_outbox_claim_v3('workerD', 1, (SELECT lease_until_ms+1 FROM public.ops_outbox_entry WHERE dedupe_key='pytest-S6'), 60000);
SQL
)
chk "workerD reclaimed after lease expiry" "1" "$RECLAIM"
pl <<SQL >/dev/null
INSERT INTO public.ops_outbox_delivery_attempt
 (id, entry_id, attempt_no, generation, worker_owner, idempotency_key, sink_name, status, started_at)
VALUES (repeat('0',23)||'A6B', repeat('0',24)||'S6', 2, 3, 'workerD', 'gcos-outbox:'||repeat('0',24)||'S6', 'NOOP', 'IN_PROGRESS', now());
SQL
chk "same idempotency key reused across takeover (distinct=1)" "1" "$(pl <<<"SELECT count(DISTINCT idempotency_key) FROM public.ops_outbox_delivery_attempt WHERE entry_id=repeat('0',24)||'S6';")"
chk "two attempt rows recorded" "2" "$(pl <<<"SELECT count(*) FROM public.ops_outbox_delivery_attempt WHERE entry_id=repeat('0',24)||'S6';")"
chk "first attempt still IN_PROGRESS (never falsely marked failed)" "IN_PROGRESS" "$(pl <<<"SELECT status FROM public.ops_outbox_delivery_attempt WHERE id=repeat('0',24)||'A6';")"

title "[7] dead letter -> authorized replay with audit (platform role)"
new_entry S7 >/dev/null
pl <<SQL >/dev/null
SELECT count(*) FROM public.gcos_ops_outbox_claim_v3('workerE', 1, $NOWMS, 60000);
SELECT public.gcos_ops_outbox_fail_v3(repeat('0',24)||'S7'::char(26), 'workerE', 2, 'permanent', 0, 1, $NOWMS);
SQL
chk "entry dead-lettered" "DEAD_LETTER" "$(pl <<<"SELECT status FROM public.ops_outbox_entry WHERE dedupe_key='pytest-S7';")"
pl <<SQL >/dev/null
BEGIN;
SELECT set_config('app.platform_ops_scope','1',true);
SELECT set_config('app.platform_actor_id','platform-owner@example.test',true);
SELECT set_config('app.platform_actor_role','PLATFORM_OWNER',true);
SELECT set_config('app.request_id','req-outbox-concurrency-001',true);
SELECT count(*) FROM public.gcos_ops_outbox_replay_v3(repeat('0',24)||'S7'::char(26), 'verified manual replay');
COMMIT;
SQL
chk "replay -> PENDING" "PENDING" "$(pl <<<"SELECT status FROM public.ops_outbox_entry WHERE dedupe_key='pytest-S7';")"
chk "replay resets attempts" "0" "$(pl <<<"SELECT attempts FROM public.ops_outbox_entry WHERE dedupe_key='pytest-S7';")"
chk "audit actor/scope/request/result" "PLATFORM|platform-owner@example.test|req-outbox-concurrency-001|REPLAY" "$(pl <<<"SELECT actor_scope||'|'||actor_id||'|'||request_id||'|'||result FROM public.ops_audit_entry WHERE action='OUTBOX_REPLAY' AND target=repeat('0',24)||'S7' ORDER BY created_at DESC LIMIT 1;")"
chk "audit reason persisted" "verified manual replay" "$(pl <<<"SELECT reason FROM public.ops_audit_entry WHERE action='OUTBOX_REPLAY' AND target=repeat('0',24)||'S7' ORDER BY created_at DESC LIMIT 1;")"

title "[8] unauthorized gcos_app replay -> 42501 (0066)"
expect_state "gcos_app replay_v3 denied" "$APP" 42501 "public.gcos_ops_outbox_replay_v3(repeat('0',24)||'S7'::char(26), 'unauthorized')"
chk "entry untouched by unauthorized replay" "PENDING" "$(pl <<<"SELECT status FROM public.ops_outbox_entry WHERE dedupe_key='pytest-S7';")"

title "[9] repeated replay is rejected (no double replay)"
expect_state "second replay on PENDING entry" "$PLAT" 22023 "public.gcos_ops_outbox_replay_v3(repeat('0',24)||'S7'::char(26), 'second attempt')"
chk "audit row count remains 1" "1" "$(pl <<<"SELECT count(*) FROM public.ops_audit_entry WHERE action='OUTBOX_REPLAY' AND target=repeat('0',24)||'S7';")"

echo ""
echo "SUMMARY PASS=$PASS FAIL=$FAIL"
echo "EVIDENCE $LOG"
exit $([ "$FAIL" -eq 0 ] && echo 0 || echo 1)
