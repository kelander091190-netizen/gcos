#!/usr/bin/env python3
"""Phase 3.1 A-D source-boundary reconciliation (offline only)."""
from __future__ import annotations

import hashlib
import re
from pathlib import Path

HERE = Path(__file__).resolve().parent
WORKSPACE = HERE.parents[4]
PHASE3_DIR = WORKSPACE / "docs/recovery/post-zip-history/GCOS_COMMERCIAL_V1_PHASE3_OPERATIONAL_CLOSURE_001"
PHASE3_SHA = PHASE3_DIR / "PHASE3_SHA256.txt"
PHASE3_FROZEN = PHASE3_DIR / "evidence/PHASE3_FROZEN_BOUNDARY.log"
OUT = HERE / "AD_SOURCE_BOUNDARY.log"

AD_CHANGED_BASELINE_FILES = {
    "apps/api/src/app.module.ts",
    "apps/api/src/common/api-error.ts",
    "apps/web/src/lib/auth-api.ts",
    "apps/web/src/app/dashboard/settings/page.tsx",
}

AD_NEW_FILES = sorted((WORKSPACE / "apps/api/src/identity").glob("*.ts"))
AD_REL_FILES = [str(p.relative_to(WORKSPACE)).replace("\\", "/") for p in AD_NEW_FILES]

FORBIDDEN_SOURCE_TOKENS = (
    "client.query",
    "new Pool(",
    "DATABASE_POOL",
    "https://",
    "http://",
    "presigned",
    "SELECT ",
    "INSERT ",
    "UPDATE ",
    "DELETE FROM",
    "ALTER TABLE",
    "CREATE TABLE",
    "GRANT ",
    "REVOKE ",
    "PASSWORD",
)

SHA_RE = re.compile(r"^[0-9a-f]{64}$")


def sha256(rel: str) -> str:
    return hashlib.sha256((WORKSPACE / rel).read_bytes()).hexdigest()


out: list[str] = ["[AD_SOURCE_BOUNDARY]"]
failures = 0
baseline_files = changed = frozen_checked = frozen_pass = frozen_intentional = 0

for raw in PHASE3_SHA.read_text(encoding="utf-8").splitlines():
    if not raw.strip():
        continue
    expected, _status, rel = raw.split(maxsplit=2)
    current = sha256(rel)
    baseline_files += 1
    if current == expected:
        continue
    if rel in AD_CHANGED_BASELINE_FILES:
        changed += 1
        out.append(f"AD_INTENTIONAL_CHANGE\t{rel}\t{current}")
    else:
        failures += 1
        out.append(f"FAIL_UNEXPECTED_CHANGE\t{rel}\texpected={expected}\tcurrent={current}")

for raw in PHASE3_FROZEN.read_text(encoding="utf-8").splitlines():
    if not raw.strip() or raw.startswith("["):
        continue
    parts = raw.split("\t")
    if parts[0] not in {"PASS", "FAIL", "INTENTIONAL_CHANGE"}:
        continue
    rel = ""
    for candidate in parts:
        if candidate.startswith(("apps/", "packages/", "infrastructure/", "docs/", "scripts/")):
            rel = candidate
            break
    if not rel or not (WORKSPACE / rel).exists():
        continue
    current = sha256(rel)
    if rel in AD_CHANGED_BASELINE_FILES:
        frozen_intentional += 1
        continue
    frozen_checked += 1
    expected = next((p for p in parts if SHA_RE.match(p)), "")
    if expected and expected == current:
        frozen_pass += 1
    else:
        failures += 1
        out.append(f"FAIL_FROZEN\t{rel}\texpected={expected}\tcurrent={current}")

migration_hits = sorted(
    str(p.relative_to(WORKSPACE)).replace("\\", "/")
    for p in (WORKSPACE / "infrastructure/db").glob("002[78]*")
)
if migration_hits:
    failures += 1
    for rel in migration_hits:
        out.append(f"FAIL_NEW_MIGRATION\t{rel}")
else:
    out.append("PASS_NO_NEW_MIGRATION\t0027*\t0028*")

for rel in AD_REL_FILES:
    text = (WORKSPACE / rel).read_text(encoding="utf-8")
    hits = [token for token in FORBIDDEN_SOURCE_TOKENS if token in text]
    if hits:
        failures += 1
        out.append(f"FAIL_FORBIDDEN_TOKENS\t{rel}\t{hits}")
    else:
        out.append(f"PASS_SOURCE_ONLY\t{rel}")

out.append(
    f"[AD_SOURCE_BOUNDARY_SUMMARY] baseline_files={baseline_files} "
    f"ad_intentional_changes={changed} frozen_checked={frozen_checked} "
    f"frozen_pass={frozen_pass} frozen_intentional={frozen_intentional} "
    f"new_identity_files={len(AD_REL_FILES)} failures={failures}"
)
OUT.write_text("\n".join(out) + "\n", encoding="utf-8")
print(out[-1])
if failures:
    raise SystemExit(1)
