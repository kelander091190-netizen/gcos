#!/usr/bin/env python3
"""Commercial V1 frozen-boundary reconciliation.

Reads the unmodified R2 frozen-boundary verification log produced during this
session, excludes the five explicit Commercial V1 source changes, and requires
every other check to be MATCH/OK. Intentional changes are recorded with their
current SHA-256 for cross-reference against the Commercial V1 SHA manifest.
Offline only: no database, SQL, migration, provider or production access.
"""
from __future__ import annotations

import hashlib
from pathlib import Path

HERE = Path(__file__).resolve().parent
WORKSPACE = HERE.parents[4]
RAW = HERE / "R2_FROZEN_SCRIPT_RAW.log"
OUT = HERE / "COMMERCIAL_V1_FROZEN_BOUNDARY.log"

INTENTIONAL = {
    "apps/api/src/app.module.ts",
    "apps/api/src/common/api-error.ts",
    "apps/api/src/refund/platform-refund.controller.ts",
    "apps/api/src/refund/refund.dto.ts",
    "apps/api/src/refund/refund.module.ts",
}

SKIP_PREFIXES = (
    "[R2_FROZEN_BOUNDARY_AFTER_IMPLEMENTATION]",
    "[FROZEN_59]",
    "[R1_SOURCE_UNCHANGED_EXCEPT_MODULE]",
    "[DECISION_ARCHIVES_UNCHANGED]",
    "[OTHER_FROZEN_FILES_EXPLICIT]",
    "[R2_AUTHORIZED_CHANGES_EXPLICIT]",
    "[R2_NEGATIVE_ASSERTIONS]",
    "[FROZEN_59_SUMMARY]",
    "[R1_SOURCE_UNCHANGED_SUMMARY]",
    "[R2_FROZEN_SUMMARY]",
)

lines = RAW.read_text(encoding="utf-8").splitlines()
out: list[str] = ["[COMMERCIAL_V1_FROZEN_BOUNDARY]"]
checked = 0
matched = 0
intentional = 0
failures = 0

def sha256(rel: str) -> str:
    return hashlib.sha256((WORKSPACE / rel).read_bytes()).hexdigest()

for line in lines:
    if not line.strip():
        continue
    if line.startswith(SKIP_PREFIXES):
        continue
    if line.startswith("[") and "_SUMMARY]" in line:
        continue
    parts = line.split("\t")
    if not parts:
        continue
    status = parts[0]
    rel = ""
    for candidate in parts[1:]:
        if candidate.startswith(("apps/", "packages/", "infrastructure/", "docs/")):
            rel = candidate
            break
    if rel in INTENTIONAL:
        intentional += 1
        out.append(
            f"INTENTIONAL_CHANGE\t{parts[1] if len(parts) > 1 else 'UNKNOWN'}\t{rel}\t{sha256(rel)}"
        )
        continue
    checked += 1
    ok = status in {"MATCH", "OK"}
    if ok:
        matched += 1
    else:
        failures += 1
    out.append(("PASS\t" if ok else "FAIL\t") + line)

out.append(
    f"[COMMERCIAL_V1_FROZEN_SUMMARY] checked={checked} pass={matched} "
    f"intentional_changes={intentional} failures={failures}"
)
OUT.write_text("\n".join(out) + "\n", encoding="utf-8")
print(f"checked={checked} pass={matched} intentional_changes={intentional} failures={failures}")
if failures:
    raise SystemExit(1)
