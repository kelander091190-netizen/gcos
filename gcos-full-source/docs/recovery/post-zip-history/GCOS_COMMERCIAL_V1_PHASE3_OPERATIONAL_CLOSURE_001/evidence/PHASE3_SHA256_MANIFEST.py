#!/usr/bin/env python3
"""Generate and verify the Commercial V1 Phase 3 SHA-256 delivery manifest."""
from __future__ import annotations

import hashlib
from pathlib import Path

HERE = Path(__file__).resolve().parent
WORKSPACE = HERE.parents[4]
PHASE_DIR = HERE.parent
BASELINE = (
    WORKSPACE
    / "docs/recovery/post-zip-history/GCOS_COMMERCIAL_V1_PHASE2_IMPLEMENTATION_001"
    / "PHASE2_SHA256.txt"
)
OUT = PHASE_DIR / "PHASE3_SHA256.txt"

PHASE3_CHANGED_BASELINE_FILES = {
    "apps/api/src/platform/platform-operations.service.ts",
    "apps/api/src/platform/platform-operations.controller.ts",
    "apps/api/src/merchant/merchant-operations.service.ts",
    "apps/web/src/lib/auth-api.ts",
    "apps/web/src/lib/platform-api.ts",
    "apps/web/src/app/dashboard/refunds/page.tsx",
    "apps/web/src/app/dashboard/transactions/page.tsx",
    "apps/web/src/app/platform/refunds/page.tsx",
    "apps/web/src/app/platform/ledger/page.tsx",
    "apps/web/src/app/dashboard/store/page.tsx",
    "apps/web/src/app/platform/risk/page.tsx",
}

PHASE3_NEW_FILES = {
    "apps/api/src/order/order.dto.ts",
    "apps/api/src/order/order.service.ts",
    "apps/api/src/order/order.service.test.ts",
    "apps/web/src/lib/order-api.ts",
    "apps/web/src/lib/file-management.ts",
    "apps/web/src/lib/file-management.test.ts",
    "apps/web/src/app/order/[orderNo]/page.tsx",
    "apps/web/src/app/dashboard/settings/page.tsx",
    "apps/web/src/components/product-form.tsx",
    "apps/web/src/app/platform/layout.tsx",
    "apps/web/src/app/platform/orders/page.tsx",
    "apps/web/src/app/platform/orders/[orderNo]/page.tsx",
    "docs/recovery/post-zip-history/GCOS_COMMERCIAL_V1_PHASE3_OPERATIONAL_CLOSURE_001/PHASE3_SOURCE_AUDIT.md",
    "docs/recovery/post-zip-history/GCOS_COMMERCIAL_V1_PHASE3_OPERATIONAL_CLOSURE_001/DECISION_REQUEST.md",
    "docs/recovery/post-zip-history/GCOS_COMMERCIAL_V1_PHASE3_OPERATIONAL_CLOSURE_001/evidence/PREFLIGHT_WORKSPACE_GATE.md",
    "docs/recovery/post-zip-history/GCOS_COMMERCIAL_V1_PHASE3_OPERATIONAL_CLOSURE_001/evidence/PHASE3_PREIMPL_BACKUP_STDOUT.json",
    "docs/recovery/post-zip-history/GCOS_COMMERCIAL_V1_PHASE3_OPERATIONAL_CLOSURE_001/evidence/PHASE3_PREIMPL_BACKUP_STDERR.log",
    "docs/recovery/post-zip-history/GCOS_COMMERCIAL_V1_PHASE3_OPERATIONAL_CLOSURE_001/evidence/PHASE3_PREIMPL_BACKUP_VERIFY.json",
    "docs/recovery/post-zip-history/GCOS_COMMERCIAL_V1_PHASE3_OPERATIONAL_CLOSURE_001/evidence/PHASE3_PREIMPL_BACKUP_VERIFY_ERR.log",
    "docs/recovery/post-zip-history/GCOS_COMMERCIAL_V1_PHASE3_OPERATIONAL_CLOSURE_001/evidence/API_FULL_TEST.log",
    "docs/recovery/post-zip-history/GCOS_COMMERCIAL_V1_PHASE3_OPERATIONAL_CLOSURE_001/evidence/API_FULL_TEST_ERR.log",
    "docs/recovery/post-zip-history/GCOS_COMMERCIAL_V1_PHASE3_OPERATIONAL_CLOSURE_001/evidence/WEB_FULL_TEST.log",
    "docs/recovery/post-zip-history/GCOS_COMMERCIAL_V1_PHASE3_OPERATIONAL_CLOSURE_001/evidence/WEB_FULL_TEST_ERR.log",
    "docs/recovery/post-zip-history/GCOS_COMMERCIAL_V1_PHASE3_OPERATIONAL_CLOSURE_001/evidence/TYPECHECK_API.log",
    "docs/recovery/post-zip-history/GCOS_COMMERCIAL_V1_PHASE3_OPERATIONAL_CLOSURE_001/evidence/TYPECHECK_WEB.log",
    "docs/recovery/post-zip-history/GCOS_COMMERCIAL_V1_PHASE3_OPERATIONAL_CLOSURE_001/evidence/API_BUILD.log",
    "docs/recovery/post-zip-history/GCOS_COMMERCIAL_V1_PHASE3_OPERATIONAL_CLOSURE_001/evidence/WEB_BUILD.log",
    "docs/recovery/post-zip-history/GCOS_COMMERCIAL_V1_PHASE3_OPERATIONAL_CLOSURE_001/evidence/KEY_BUSINESS_CHAIN_API_EXECUTABLE.log",
    "docs/recovery/post-zip-history/GCOS_COMMERCIAL_V1_PHASE3_OPERATIONAL_CLOSURE_001/evidence/KEY_BUSINESS_CHAIN_WEB_TARGETED.log",
    "docs/recovery/post-zip-history/GCOS_COMMERCIAL_V1_PHASE3_OPERATIONAL_CLOSURE_001/evidence/PHASE3_FROZEN_BOUNDARY.py",
    "docs/recovery/post-zip-history/GCOS_COMMERCIAL_V1_PHASE3_OPERATIONAL_CLOSURE_001/evidence/PHASE3_FROZEN_BOUNDARY.log",
    "docs/recovery/post-zip-history/GCOS_COMMERCIAL_V1_PHASE3_OPERATIONAL_CLOSURE_001/evidence/PHASE3_SHA256_MANIFEST.py",
}


def sha256(rel: str) -> str:
    return hashlib.sha256((WORKSPACE / rel).read_bytes()).hexdigest()


rows: list[tuple[str, str, str]] = []
unchanged = changed = new = unexpected = 0

for raw in BASELINE.read_text(encoding="utf-8").splitlines():
    if not raw.strip():
        continue
    baseline_digest, _baseline_status, rel = raw.split(maxsplit=2)
    current = sha256(rel)
    if current == baseline_digest:
        status = "UNCHANGED"
        unchanged += 1
    elif rel in PHASE3_CHANGED_BASELINE_FILES:
        status = "PHASE3_CHANGE"
        changed += 1
    else:
        status = "UNEXPECTED_CHANGE"
        unexpected += 1
    rows.append((current, status, rel))

for rel in sorted(PHASE3_NEW_FILES):
    rows.append((sha256(rel), "PHASE3_NEW", rel))
    new += 1

OUT.write_text(
    "".join(f"{digest}  {status}  {rel}\n" for digest, status, rel in rows),
    encoding="utf-8",
)

ok = fail = 0
for raw in OUT.read_text(encoding="utf-8").splitlines():
    digest, _status, rel = raw.split(maxsplit=2)
    if sha256(rel) == digest:
        ok += 1
    else:
        fail += 1

print(
    f"files={len(rows)} unchanged={unchanged} phase3_changes={changed} "
    f"phase3_new={new} unexpected={unexpected}"
)
print(f"PHASE3_SHA_VERIFY files={len(rows)} ok={ok} fail={fail}")
if unexpected or fail:
    raise SystemExit(1)
