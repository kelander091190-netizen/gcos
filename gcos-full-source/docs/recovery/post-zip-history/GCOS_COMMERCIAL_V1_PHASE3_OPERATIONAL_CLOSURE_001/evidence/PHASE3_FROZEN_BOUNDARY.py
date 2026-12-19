#!/usr/bin/env python3
"""Commercial V1 Phase 3 frozen-boundary reconciliation.

Reads the unmodified R2 frozen-boundary verification log, recomputes the current
SHA-256 of every listed source file, and requires all files outside the
authorized Phase 1 / Phase 2 / Phase 3 change sets to be byte-identical.
Offline only.
"""
from __future__ import annotations

import hashlib
import re
from pathlib import Path

HERE = Path(__file__).resolve().parent
WORKSPACE = HERE.parents[4]
RAW = (
    WORKSPACE
    / "docs/recovery/post-zip-history/GCOS_COMMERCIAL_V1_MERCHANT_OPERATIONS_CLOSURE_001"
    / "evidence/R2_FROZEN_SCRIPT_RAW.log"
)
OUT = HERE / "PHASE3_FROZEN_BOUNDARY.log"

INTENTIONAL = {
    # Phase 1 authorized changes.
    "apps/api/src/app.module.ts",
    "apps/api/src/common/api-error.ts",
    "apps/api/src/refund/platform-refund.controller.ts",
    "apps/api/src/refund/refund.dto.ts",
    "apps/api/src/refund/refund.module.ts",
    # Phase 2 authorized changes.
    "apps/api/src/refund/refund.errors.ts",
    "apps/api/src/refund/refund.service.ts",
    "apps/api/src/refund/refund.types.ts",
    "apps/api/src/refund/services/refund-ledger-integration.service.ts",
    "apps/api/src/refund/tests/refund-policy-b.test.ts",
    "apps/api/src/platform/commercial-platform.guard.ts",
    "apps/api/src/platform/commercial-v1.test.ts",
    "apps/api/src/platform/platform-operations.service.ts",
    "apps/api/src/platform/platform-operations.controller.ts",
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
    "infrastructure/db/0026_commercial_v1_operations.sql",
    "infrastructure/db/0026_commercial_v1_operations.down.sql",
    "docs/recovery/post-zip-history/GCOS_COMMERCIAL_V1_PHASE2_IMPLEMENTATION_001/0026_REGISTRY_EXTENSION_V2.sql",
    # Phase 3 authorized source changes.
    "apps/api/src/order/order.dto.ts",
    "apps/api/src/order/order.service.ts",
    "apps/api/src/order/order.service.test.ts",
    "apps/web/src/lib/order-api.ts",
    "apps/web/src/lib/file-management.ts",
    "apps/web/src/lib/file-management.test.ts",
    "apps/web/src/app/order/[orderNo]/page.tsx",
    "apps/web/src/app/dashboard/store/page.tsx",
    "apps/web/src/app/dashboard/settings/page.tsx",
    "apps/web/src/components/product-form.tsx",
    "apps/web/src/app/platform/layout.tsx",
    "apps/web/src/app/platform/orders/page.tsx",
    "apps/web/src/app/platform/orders/[orderNo]/page.tsx",
    "apps/web/src/app/platform/risk/page.tsx",
    "docs/recovery/post-zip-history/GCOS_COMMERCIAL_V1_PHASE3_OPERATIONAL_CLOSURE_001/PHASE3_SOURCE_AUDIT.md",
    "docs/recovery/post-zip-history/GCOS_COMMERCIAL_V1_PHASE3_OPERATIONAL_CLOSURE_001/DECISION_REQUEST.md",
    "docs/recovery/post-zip-history/GCOS_COMMERCIAL_V1_PHASE3_OPERATIONAL_CLOSURE_001/FINAL_DELIVERY_REPORT.md",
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
SHA_RE = re.compile(r"^[0-9a-f]{64}$")
PATH_PREFIXES = ("apps/", "packages/", "infrastructure/", "docs/", "scripts/")


def sha256(rel: str) -> str:
    return hashlib.sha256((WORKSPACE / rel).read_bytes()).hexdigest()


lines = RAW.read_text(encoding="utf-8").splitlines()
out: list[str] = ["[PHASE3_FROZEN_BOUNDARY]"]
checked = matched = intentional = failures = no_path = 0

for line in lines:
    if not line.strip() or line.startswith(SKIP_PREFIXES):
        continue
    if line.startswith("[") and "_SUMMARY]" in line:
        continue
    parts = line.split("\t")
    rel = ""
    for candidate in parts[1:]:
        if candidate.startswith(PATH_PREFIXES):
            rel = candidate
            break
    if not rel:
        no_path += 1
        out.append(f"PASS_NO_PATH\t{line}")
        continue

    if rel in INTENTIONAL:
        intentional += 1
        out.append(f"INTENTIONAL_CHANGE\t{rel}\t{sha256(rel)}")
        continue

    checked += 1
    expected = ""
    for candidate in parts[parts.index(rel) + 1:]:
        if SHA_RE.match(candidate):
            expected = candidate
            break
    current = sha256(rel)
    if expected and expected == current:
        matched += 1
        out.append(f"PASS\tMATCH\t{rel}\t{current}")
    else:
        failures += 1
        out.append(f"FAIL\tEXPECTED={expected}\tCURRENT={current}\t{rel}")

out.append(
    f"[PHASE3_FROZEN_SUMMARY] checked={checked} pass={matched} "
    f"intentional_changes={intentional} no_path={no_path} failures={failures}"
)
OUT.write_text("\n".join(out) + "\n", encoding="utf-8")
print(f"checked={checked} pass={matched} intentional_changes={intentional} no_path={no_path} failures={failures}")
if failures:
    raise SystemExit(1)
