#!/usr/bin/env bash
# GCOS Phase36/37 F组独立 QA — 确定性门禁执行器 (D1/D2/D3/D4)
# 只执行，不修改源码。每个门禁的 stdout+stderr 与 EXIT_CODE 落盘到 F_QA_AUDIT/evidence。
# 用法: bash scripts/phase36-qa-run-gates.sh <tag> <gate...>
#   gate ∈ typecheck | lint | unittest | format
# 示例: bash scripts/phase36-qa-run-gates.sh baseline_20261213 typecheck lint unittest
set +e
WS="/e/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127"
EV="$WS/docs/internal-readiness/phase36-37/F_QA_AUDIT/evidence"
TAG="${1:?usage: phase36-qa-run-gates.sh <tag> <gate...>}"; shift
GATES="$*"
cd "$WS" || exit 99

run(){
  local gate="$1"; shift
  local log="$EV/${TAG}_${gate}.log"
  {
    echo "###############################################################################"
    echo "# GCOS F-QA GATE=$gate TAG=$TAG"
    echo "# START_UTC=$(date -u +%Y-%m-%dT%H:%M:%SZ)"
    echo "# CMD: $*"
    echo "# CWD: $(pwd)"
    echo "###############################################################################"
  } > "$log" 2>&1
  "$@" >> "$log" 2>&1
  local ec=$?
  {
    echo "###############################################################################"
    echo "# END_UTC=$(date -u +%Y-%m-%dT%H:%M:%SZ)"
    echo "# EXIT_CODE=$ec"
    echo "###############################################################################"
  } >> "$log" 2>&1
  echo "GATE=$gate EXIT_CODE=$ec LOG=$log"
}

for g in $GATES; do
  case "$g" in
    typecheck) run typecheck pnpm typecheck ;;
    lint)      run lint pnpm lint ;;
    unittest)  run unittest pnpm test ;;
    format)    run format pnpm format:check ;;
    *) echo "UNKNOWN_GATE=$g";;
  esac
done
