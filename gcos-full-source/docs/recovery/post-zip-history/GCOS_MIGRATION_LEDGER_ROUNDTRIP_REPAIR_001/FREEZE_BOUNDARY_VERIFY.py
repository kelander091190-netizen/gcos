#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Read-only verifier for the Migration Ledger repair freeze-boundary decision."""

from __future__ import annotations

import hashlib
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[3]
LOG = HERE / "FREEZE_BOUNDARY_VERIFY.log"

EXPECTED = {
    "infrastructure/db/postgres_migration_ledger_control.sql":
        "f2bab4253e85d3d018147bfa5ba44b0bbdc1525bd0a75d938747e64ba3d28621",
    "docs/recovery/post-zip-history/GCOS_MVP05_BUYER_CHECKOUT_RUNTIME_INTEGRATION_001/RT_MIGRATION_HARNESS.py":
        "90a5edb68cfb8b9b293c2eddd00d4f9804a3dfe3123459e986f557f51f00ebf7",
    "docs/recovery/post-zip-history/GCOS_MVP05_BUYER_CHECKOUT_RUNTIME_INTEGRATION_001/RT_DOWN_STRUCTURAL.py":
        "7363139065c50cab8269154292f93d692d607641bacdf83d5f0a4c8a0c9c5bd1",
    "docs/MIGRATION_EXECUTION_LEDGER.md":
        "4346854398ad7f4fb0b1bb446ce7a945a29d82924450286eecc1fcf595e86fc6",
    "scripts/verify-migration-ledger.mjs":
        "474bd0e144b7bb5adab0d37a82f08056f38b76c60d5e675fe23171edf60a1a96",
}

FINAL_SHA = ROOT / (
    "docs/recovery/post-zip-history/"
    "GCOS_MVP05_BUYER_CHECKOUT_RUNTIME_INTEGRATION_001/FINAL_SHA256.txt"
)
HISTORICAL_FREEZE_EVIDENCE = ROOT / (
    "docs/recovery/post-zip-history/0014A_OIDVECTOR_DEFECT_ANALYSIS_REPORT.md"
)

results: list[str] = []
failures = 0


def record(name: str, ok: bool, detail: str) -> None:
    global failures
    status = "PASS" if ok else "FAIL"
    if not ok:
        failures += 1
    line = f"{status} {name}: {detail}"
    results.append(line)


def sha256(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


for rel, expected in EXPECTED.items():
    path = ROOT / rel
    if not path.exists():
        record(f"SHA_EXISTS {rel}", False, "missing")
        continue
    actual = sha256(path)
    record(f"SHA_FROZEN {rel}", actual == expected, f"expected={expected} actual={actual}")

control_text = (ROOT / list(EXPECTED)[0]).read_text(encoding="utf-8")
harness_text = (ROOT / list(EXPECTED)[1]).read_text(encoding="utf-8")
final_sha_text = FINAL_SHA.read_text(encoding="utf-8")
history_text = HISTORICAL_FREEZE_EVIDENCE.read_text(encoding="utf-8")

record(
    "CONTROL_PK_DIRECTION_BLIND",
    "migration_id       TEXT        PRIMARY KEY" in control_text,
    "P0-01 root cause still present and unchanged",
)
direction_blind_count = control_text.count("WHERE a.migration_id = p_migration_id;")
record(
    "CONTROL_ASSERT_AND_BEGIN_DIRECTION_BLIND",
    direction_blind_count >= 2,
    f"found {direction_blind_count} direction-blind APPLIED queries (P0-02/P0-03)",
)
record(
    "CONTROL_DOWN_REVERSE_CLAIM",
    "DOWN is the exact reverse" in control_text,
    "P0-04 declared semantics present in frozen control file",
)
record(
    "CONTROL_UNKNOWN_SECOND_FINISH",
    "AND attempt_status IN ('ATTEMPTING','UNKNOWN')" in control_text,
    "P1-03 root cause still present and unchanged",
)
record(
    "CONTROL_RESOLVE_EVIDENCE_WEAK",
    "IF p_resolution_evidence IS NULL OR length(btrim(p_resolution_evidence)) = 0 THEN"
    in control_text,
    "P2-01 root cause still present and unchanged",
)
record(
    "HARNESS_IGNORES_STEP_ORDER",
    "for mid, rel, _order in NEW_DOWN:" in harness_text,
    "P1-02 root cause still present and unchanged",
)
record(
    "FINAL_SHA_CONTROL_FROZEN",
    f"{EXPECTED[list(EXPECTED)[0]]} *infrastructure/db/postgres_migration_ledger_control.sql"
    in final_sha_text,
    "control file SHA appears in runtime integration final manifest",
)
record(
    "FINAL_SHA_HARNESS_FROZEN",
    f"{EXPECTED[list(EXPECTED)[1]]} *docs/recovery/post-zip-history/"
    "GCOS_MVP05_BUYER_CHECKOUT_RUNTIME_INTEGRATION_001/RT_MIGRATION_HARNESS.py"
    in final_sha_text,
    "harness SHA appears in runtime integration final manifest",
)
record(
    "HISTORICAL_FREEZE_LABEL",
    "冻结账本；本任务未更新" in history_text,
    "historical document explicitly labels control SQL as frozen ledger",
)

results.append(f"SUMMARY pass={len(results) - failures} fail={failures}")
if failures == 0:
    results.append(
        "VERIFICATION PASS — FREEZE BOUNDARY CONFIRMED; "
        "PHASE A REQUIRES FOUNDER DECISION; NO SOURCE MODIFICATIONS"
    )
else:
    results.append("VERIFICATION FAIL — freeze-boundary evidence incomplete")

LOG.write_text("\n".join(results) + "\n", encoding="utf-8")
print("\n".join(results))
raise SystemExit(1 if failures else 0)
