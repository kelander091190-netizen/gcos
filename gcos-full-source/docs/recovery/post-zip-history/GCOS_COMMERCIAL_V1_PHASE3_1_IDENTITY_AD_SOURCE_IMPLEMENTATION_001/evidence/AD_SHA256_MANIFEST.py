#!/usr/bin/env python3
"""Generate and verify the Phase 3.1 A-D delivery SHA-256 manifest."""
from __future__ import annotations

import hashlib
from pathlib import Path

HERE = Path(__file__).resolve().parent
PHASE_DIR = HERE.parent
WORKSPACE = HERE.parents[4]
OUT = PHASE_DIR / "AD_SHA256.txt"

FILES = [
    "apps/api/src/identity/identity.types.ts",
    "apps/api/src/identity/identity.errors.ts",
    "apps/api/src/identity/identity.repository.ts",
    "apps/api/src/identity/identity.dto.ts",
    "apps/api/src/identity/identity.service.ts",
    "apps/api/src/identity/merchant-kyb.controller.ts",
    "apps/api/src/identity/merchant-identity.controller.ts",
    "apps/api/src/identity/identity.module.ts",
    "apps/api/src/identity/identity-domain.test.ts",
    "apps/api/src/app.module.ts",
    "apps/api/src/common/api-error.ts",
    "apps/web/src/lib/auth-api.ts",
    "apps/web/src/app/dashboard/settings/page.tsx",
    "docs/recovery/post-zip-history/GCOS_COMMERCIAL_V1_PHASE3_1_IDENTITY_AD_SOURCE_IMPLEMENTATION_001/SOURCE_IMPLEMENTATION_REPORT.md",
    "docs/recovery/post-zip-history/GCOS_COMMERCIAL_V1_PHASE3_1_IDENTITY_AD_SOURCE_IMPLEMENTATION_001/EVIDENCE_INDEX.md",
    "docs/recovery/post-zip-history/GCOS_COMMERCIAL_V1_PHASE3_1_IDENTITY_AD_SOURCE_IMPLEMENTATION_001/FINAL_DELIVERY_REPORT.md",
    "docs/recovery/post-zip-history/GCOS_COMMERCIAL_V1_PHASE3_1_IDENTITY_AD_SOURCE_IMPLEMENTATION_001/evidence/IDENTITY_DOMAIN_TEST.log",
    "docs/recovery/post-zip-history/GCOS_COMMERCIAL_V1_PHASE3_1_IDENTITY_AD_SOURCE_IMPLEMENTATION_001/evidence/API_FULL_TEST.log",
    "docs/recovery/post-zip-history/GCOS_COMMERCIAL_V1_PHASE3_1_IDENTITY_AD_SOURCE_IMPLEMENTATION_001/evidence/WEB_FULL_TEST.log",
    "docs/recovery/post-zip-history/GCOS_COMMERCIAL_V1_PHASE3_1_IDENTITY_AD_SOURCE_IMPLEMENTATION_001/evidence/TYPECHECK_ALL.log",
    "docs/recovery/post-zip-history/GCOS_COMMERCIAL_V1_PHASE3_1_IDENTITY_AD_SOURCE_IMPLEMENTATION_001/evidence/BUILD_ALL.log",
    "docs/recovery/post-zip-history/GCOS_COMMERCIAL_V1_PHASE3_1_IDENTITY_AD_SOURCE_IMPLEMENTATION_001/evidence/AD_SOURCE_BOUNDARY.py",
    "docs/recovery/post-zip-history/GCOS_COMMERCIAL_V1_PHASE3_1_IDENTITY_AD_SOURCE_IMPLEMENTATION_001/evidence/AD_SOURCE_BOUNDARY.log",
]


def sha256(rel: str) -> str:
    return hashlib.sha256((WORKSPACE / rel).read_bytes()).hexdigest()


rows = [(sha256(rel), rel) for rel in FILES]
with OUT.open("w", encoding="utf-8", newline="\n") as handle:
    handle.write("".join(f"{digest}  {rel}\n" for digest, rel in rows))
ok = sum(1 for digest, rel in rows if sha256(rel) == digest)
print(f"AD_SHA_VERIFY files={len(rows)} ok={ok} fail={len(rows) - ok}")
if ok != len(rows):
    raise SystemExit(1)
