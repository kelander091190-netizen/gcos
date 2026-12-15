#!/usr/bin/env bash
LOG="$1"; ART="$2"; CMD="$3"
EXEC_UTC=$(date -u +%Y-%m-%dT%H:%M:%SZ); TMP=$(mktemp)
eval "$CMD" > "$TMP" 2>&1; RC=$?
{ echo "EXEC_UTC: $EXEC_UTC"; echo "END_UTC: $(date -u +%Y-%m-%dT%H:%M:%SZ)"; echo "GIT_HEAD: 1ca62e7aebbdae7261c71a1fb2af68eb08621251 (baseline; 工作区改动未提交; 无 .git)"; echo "WORKDIR: /e/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127"; echo "COMMAND: $CMD"; echo "EXIT_CODE: $RC"; echo "SUMMARY: "; echo "ARTIFACT: $ART"; echo "===== OUTPUT ====="; cat "$TMP"; } > "$LOG"; rm -f "$TMP"; exit $RC
