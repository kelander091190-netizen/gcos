#!/usr/bin/env bash
# Final-HEAD evidence logger: writes command + metadata + raw output to one log per command.
set +e
WS="/e/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127"
EV="$WS/docs/internal-readiness/next-platform-completion-commercial-closure/evidence/final_head"
API="$WS/apps/api"
HEAD_DECLARED="${FINAL_HEAD:-86b9750189a289ece6a569eb26e77f22946ae837}"
mkdir -p "$EV"
cd "$API" || exit 97

meta(){
  local log="$1" name="$2" cmd="$3"
  {
    echo "=== $name ==="
    echo "GIT_HEAD_DECLARED=$HEAD_DECLARED"
    echo "GIT_HEAD_LOCAL=$(git rev-parse HEAD 2>/dev/null || echo NO_GIT_METADATA)"
    echo "COMMAND=$cmd"
    echo "CWD=$API"
    echo "START_UTC=$(date -u +%FT%TZ)"
    echo "NODE=$(node --version 2>/dev/null) PNPM=$(pnpm --version 2>/dev/null)"
    echo "TYPESCRIPT=$(./node_modules/.bin/tsc --version 2>/dev/null)"
    echo "VITEST=$(./node_modules/.bin/vitest --version 2>/dev/null)"
    echo "OS=$(uname -s) $(uname -m)"
    echo "APP_DB_HOST=127.0.0.1 APP_DB_PORT=55435 (test env: no production)"
    echo "--- RAW OUTPUT ---"
  } > "$log"
}

finish(){ local log="$1" rc="$2"; {
  echo "--- END ---"
  echo "END_UTC=$(date -u +%FT%TZ)"
  echo "EXIT_CODE=$rc"
} >> "$log"; }

CMD_TSC="./node_modules/.bin/tsc --noEmit -p tsconfig.json"
meta "$EV/tsc_noemit.log" "API tsc --noEmit" "$CMD_TSC"
$CMD_TSC >> "$EV/tsc_noemit.log" 2>&1; rc=$?; finish "$EV/tsc_noemit.log" $rc
echo "tsc exit=$rc"

CMD_STEP="./node_modules/.bin/vitest run src/auth src/settlement src/providers src/platform"
meta "$EV/vitest_stepup_targeted.log" "Step-up targeted vitest" "$CMD_STEP"
$CMD_STEP >> "$EV/vitest_stepup_targeted.log" 2>&1; rc=$?; finish "$EV/vitest_stepup_targeted.log" $rc
echo "stepup targeted exit=$rc"

CMD_PERM="./node_modules/.bin/vitest run src/ops/ops-automation.permissions.test.ts src/ops/ops-task.permissions.test.ts src/ops/tests/outbox-security-static.test.ts src/files/file-authorization.test.ts"
meta "$EV/vitest_permissions_related.log" "Related permission vitest" "$CMD_PERM"
$CMD_PERM >> "$EV/vitest_permissions_related.log" 2>&1; rc=$?; finish "$EV/vitest_permissions_related.log" $rc
echo "permissions exit=$rc"

CMD_FULL="./node_modules/.bin/vitest run"
meta "$EV/vitest_full.log" "API full vitest" "$CMD_FULL"
$CMD_FULL >> "$EV/vitest_full.log" 2>&1; rc=$?; finish "$EV/vitest_full.log" $rc
echo "full exit=$rc"

CMD_BUILD="pnpm --filter @gcos/api build"
cd "$WS" || exit 97
meta "$EV/api_build.log" "API build" "$CMD_BUILD"
pnpm --filter @gcos/api build >> "$EV/api_build.log" 2>&1; rc=$?; finish "$EV/api_build.log" $rc
echo "build exit=$rc"

echo "EVIDENCE=$EV"
