#!/usr/bin/env python3
"""Commercial V1 Phase 2 decision-package frozen boundary verification.

Offline only. Re-reads the Phase 1 frozen-boundary log and Phase 1 SHA manifest,
recomputes every referenced file hash from the current workspace, and fails on
any mismatch. No database, SQL, migration, provider or production access.
"""
from __future__ import annotations

import hashlib
from pathlib import Path

HERE = Path(__file__).resolve().parent
WORKSPACE = HERE.parents[4]
PHASE1 = (
    WORKSPACE
    / "docs/recovery/post-zip-history/GCOS_COMMERCIAL_V1_MERCHANT_OPERATIONS_CLOSURE_001"
)
BASELINE_LOG = PHASE1 / "evidence/COMMERCIAL_V1_FROZEN_BOUNDARY.log"
BASELINE_MANIFEST = PHASE1 / "COMMERCIAL_V1_SHA256.txt"
OUT = HERE / "PHASE2_FROZEN_BOUNDARY.log"


def sha256(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


out: list[str] = ["[PHASE2_DECISION_FROZEN_BOUNDARY]"]
checked = 0
passed = 0
failures = 0

for line in BASELINE_LOG.read_text(encoding="utf-8").splitlines():
    if not line.strip() or line.startswith("["):
        continue
    parts = line.split("\t")
    rel = ""
    expected = ""
    for part in parts:
        if part.startswith(("apps/", "packages/", "infrastructure/", "docs/")):
            rel = part
        elif len(part) == 64 and all(c in "0123456789abcdef" for c in part):
            if not expected:
                expected = part
    if not rel or not expected:
        continue
    checked += 1
    current = sha256(WORKSPACE / rel)
    ok = current == expected
    passed += int(ok)
    failures += int(not ok)
    out.append(f"{'PASS' if ok else 'FAIL'}\t{rel}\tbaseline={expected}\tcurrent={current}")

out.append(
    f"[PHASE2_FROZEN_SUMMARY] checked={checked} pass={passed} failures={failures}"
)

manifest_entries = 0
manifest_ok = 0
manifest_fail = 0
for line in BASELINE_MANIFEST.read_text(encoding="utf-8").splitlines():
    parts = line.split("  ", 1)
    if len(parts) != 2:
        continue
    expected, rel = parts
    manifest_entries += 1
    if sha256(WORKSPACE / rel) == expected:
        manifest_ok += 1
    else:
        manifest_fail += 1
        out.append(f"FAIL\tPHASE1_MANIFEST_ENTRY\t{rel}")
out.append(
    f"[PHASE1_MANIFEST_VERIFY] entries={manifest_entries} ok={manifest_ok} "
    f"fail={manifest_fail}"
)

OUT.write_text("\n".join(out) + "\n", encoding="utf-8")
print(f"checked={checked} pass={passed} failures={failures}")
print(f"manifest_entries={manifest_entries} ok={manifest_ok} fail={manifest_fail}")
if failures or manifest_fail:
    raise SystemExit(1)
