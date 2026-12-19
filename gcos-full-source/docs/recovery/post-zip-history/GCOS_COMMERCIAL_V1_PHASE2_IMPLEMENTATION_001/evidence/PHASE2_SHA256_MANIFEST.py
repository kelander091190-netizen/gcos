#!/usr/bin/env python3
"""Generate and verify the Commercial V1 Phase 2 SHA-256 delivery manifest."""
from __future__ import annotations

import hashlib
from pathlib import Path

HERE = Path(__file__).resolve().parent
WORKSPACE = HERE.parents[4]
PHASE_DIR = HERE.parent
PHASE1_MANIFEST = (
    WORKSPACE
    / "docs/recovery/post-zip-history/GCOS_COMMERCIAL_V1_MERCHANT_OPERATIONS_CLOSURE_001"
    / "COMMERCIAL_V1_SHA256.txt"
)
OUT = PHASE_DIR / "PHASE2_SHA256.txt"

PHASE2_CHANGED_PHASE1_FILES = {
    "apps/api/src/common/api-error.ts",
    "apps/api/src/platform/commercial-platform.guard.ts",
    "apps/api/src/platform/platform-operations.service.ts",
    "apps/api/src/platform/platform-operations.controller.ts",
    "apps/api/src/platform/commercial-v1.test.ts",
    "apps/api/src/refund/platform-refund.controller.ts",
    "apps/api/src/merchant/merchant-operations.service.ts",
    "apps/web/src/lib/auth-api.ts",
    "apps/web/src/lib/platform-api.ts",
    "apps/web/src/lib/platform-permissions.test.ts",
    "apps/web/src/components/platform-shell.tsx",
    "apps/web/src/app/dashboard/refunds/page.tsx",
    "apps/web/src/app/dashboard/transactions/page.tsx",
    "apps/web/src/app/platform/refunds/page.tsx",
    "apps/web/src/app/platform/ledger/page.tsx",
    "apps/web/src/app/platform/merchants/[id]/page.tsx",
}

NEW_OR_PHASE2_SOURCE_FILES = {
    "apps/api/src/refund/refund.errors.ts",
    "apps/api/src/refund/refund.service.ts",
    "apps/api/src/refund/refund.types.ts",
    "apps/api/src/refund/services/refund-ledger-integration.service.ts",
    "apps/api/src/refund/tests/refund-policy-b.test.ts",
    "infrastructure/db/0026_commercial_v1_operations.sql",
    "infrastructure/db/0026_commercial_v1_operations.down.sql",
    "docs/recovery/post-zip-history/GCOS_COMMERCIAL_V1_PHASE2_IMPLEMENTATION_001/0026_REGISTRY_EXTENSION_V2.sql",
    "docs/recovery/post-zip-history/GCOS_COMMERCIAL_V1_PHASE2_IMPLEMENTATION_001/PHASE2_PG16_RUNTIME_ACCEPTANCE.md",
    "docs/recovery/post-zip-history/GCOS_COMMERCIAL_V1_PHASE2_IMPLEMENTATION_001/evidence/PHASE2_PG16_VERIFICATION.sql",
    "docs/recovery/post-zip-history/GCOS_COMMERCIAL_V1_PHASE2_IMPLEMENTATION_001/evidence/PHASE2_PG16_VERIFICATION.out",
    "docs/recovery/post-zip-history/GCOS_COMMERCIAL_V1_PHASE2_IMPLEMENTATION_001/evidence/PHASE2_PG16_VERIFICATION.err",
    "docs/recovery/post-zip-history/GCOS_COMMERCIAL_V1_PHASE2_IMPLEMENTATION_001/evidence/PHASE2_PG16_DOWN_NONEMPTY_REFUSAL.out",
    "docs/recovery/post-zip-history/GCOS_COMMERCIAL_V1_PHASE2_IMPLEMENTATION_001/evidence/PHASE2_PG16_DOWN_NONEMPTY_REFUSAL.err",
    "docs/recovery/post-zip-history/GCOS_COMMERCIAL_V1_PHASE2_IMPLEMENTATION_001/evidence/PHASE2_PG16_DOWN_ATTEMPT_ID.txt",
    "docs/recovery/post-zip-history/GCOS_COMMERCIAL_V1_PHASE2_IMPLEMENTATION_001/evidence/PHASE2_FROZEN_BOUNDARY.py",
    "docs/recovery/post-zip-history/GCOS_COMMERCIAL_V1_PHASE2_IMPLEMENTATION_001/evidence/PHASE2_FROZEN_BOUNDARY.log",
    "docs/recovery/post-zip-history/GCOS_COMMERCIAL_V1_PHASE2_IMPLEMENTATION_001/evidence/PHASE2_SHA256_MANIFEST.py",
    "docs/recovery/post-zip-history/GCOS_COMMERCIAL_V1_PHASE2_IMPLEMENTATION_001/evidence/API_FULL_TEST.log",
    "docs/recovery/post-zip-history/GCOS_COMMERCIAL_V1_PHASE2_IMPLEMENTATION_001/evidence/WEB_FULL_TEST.log",
    "docs/recovery/post-zip-history/GCOS_COMMERCIAL_V1_PHASE2_IMPLEMENTATION_001/evidence/TYPECHECK_API.log",
    "docs/recovery/post-zip-history/GCOS_COMMERCIAL_V1_PHASE2_IMPLEMENTATION_001/evidence/TYPECHECK_WEB.log",
    "docs/recovery/post-zip-history/GCOS_COMMERCIAL_V1_PHASE2_IMPLEMENTATION_001/evidence/API_BUILD.log",
    "docs/recovery/post-zip-history/GCOS_COMMERCIAL_V1_PHASE2_IMPLEMENTATION_001/evidence/WEB_BUILD.log",
}


def sha256(rel: str) -> str:
    return hashlib.sha256((WORKSPACE / rel).read_bytes()).hexdigest()


rows: list[tuple[str, str, str]] = []
unchanged = changed = new = unexpected = 0

for raw in PHASE1_MANIFEST.read_text(encoding="utf-8").splitlines():
    if not raw.strip():
        continue
    baseline, rel = raw.split(maxsplit=1)
    current = sha256(rel)
    if current == baseline:
        status = "UNCHANGED"
        unchanged += 1
    elif rel in PHASE2_CHANGED_PHASE1_FILES:
        status = "PHASE2_CHANGE"
        changed += 1
    else:
        status = "UNEXPECTED_CHANGE"
        unexpected += 1
    rows.append((current, status, rel))

for rel in sorted(NEW_OR_PHASE2_SOURCE_FILES):
    rows.append((sha256(rel), "PHASE2_NEW", rel))
    new += 1

OUT.write_text(
    "".join(f"{digest}  {status}  {rel}\n" for digest, status, rel in rows),
    encoding="utf-8",
)
print(
    f"files={len(rows)} unchanged={unchanged} phase2_changes={changed} "
    f"phase2_new={new} unexpected={unexpected}"
)
if unexpected:
    raise SystemExit(1)
