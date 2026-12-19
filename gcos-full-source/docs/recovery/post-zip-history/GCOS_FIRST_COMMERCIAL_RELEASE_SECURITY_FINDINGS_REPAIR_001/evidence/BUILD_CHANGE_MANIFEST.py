from __future__ import annotations

import json
from pathlib import Path

EVIDENCE = Path(
    r"<AUTHORITY_WORKSPACE>/docs/recovery/post-zip-history/"
    r"GCOS_FIRST_COMMERCIAL_RELEASE_SECURITY_FINDINGS_REPAIR_001/evidence"
)

before = {
    r["path"]: r
    for r in json.loads((EVIDENCE / "SOURCE_BASELINE_BEFORE.json").read_text(encoding="utf-8"))["files"]
}
after = {
    r["path"]: r
    for r in json.loads((EVIDENCE / "SOURCE_BASELINE_AFTER.json").read_text(encoding="utf-8"))["files"]
}

AUTHORIZED = {
    ".env.example",
    "apps/api/src/auth/auth.controller.ts",
    "apps/api/src/auth/session.guard.ts",
    "apps/api/src/common/deployment-environment.test.ts",
    "apps/api/src/common/deployment-environment.ts",
    "apps/api/src/common/rate-limit/rate-limit-tokens.ts",
    "apps/api/src/common/rate-limit/rate-limit-rule.ts",
    "apps/api/src/common/rate-limit/rate-limit.guard.ts",
    "apps/api/src/common/rate-limit/rate-limit.test.ts",
    "apps/api/src/common/security-wiring.test.ts",
    "apps/api/src/config.ts",
    "apps/api/src/order/order.service.test.ts",
    "apps/api/src/order/order.service.ts",
    "apps/api/src/order/public-order.controller.ts",
    "apps/api/src/platform/platform-auth.controller.ts",
    "apps/api/src/platform/platform.guard.ts",
    "apps/api/vitest.config.ts",
}

added = sorted(set(after) - set(before))
removed = sorted(set(before) - set(after))
modified = sorted(p for p in set(before) & set(after) if before[p]["sha256"] != after[p]["sha256"])
all_changed = sorted(set(added) | set(removed) | set(modified))
out_of_scope = sorted(set(all_changed) - AUTHORIZED)

lines = [
    "TASK: GCOS-FIRST-COMMERCIAL-RELEASE-SECURITY-FINDINGS-REPAIR-001",
    "STAGE: POST_SOURCE_CHANGE_MANIFEST",
    f"BASELINE_BEFORE_FILES={len(before)}",
    f"BASELINE_AFTER_FILES={len(after)}",
    f"ADDED={len(added)}",
    f"MODIFIED={len(modified)}",
    f"REMOVED={len(removed)}",
    f"OUT_OF_SCOPE={len(out_of_scope)}",
    f"SOURCE_CHANGE_SCOPE={'PASS' if not out_of_scope else 'FAIL'}",
    "",
    "CHANGE|PATH|OLD_SHA256|NEW_SHA256",
]
for p in added:
    lines.append(f"ADDED|{p}|-|{after[p]['sha256']}")
for p in modified:
    lines.append(f"MODIFIED|{p}|{before[p]['sha256']}|{after[p]['sha256']}")
for p in removed:
    lines.append(f"REMOVED|{p}|{before[p]['sha256']}|-")
if out_of_scope:
    lines.extend(["", "OUT_OF_SCOPE_PATHS:"])
    lines.extend(f"- {p}" for p in out_of_scope)

(EVIDENCE / "SOURCE_CHANGE_MANIFEST.txt").write_text("\n".join(lines) + "\n", encoding="utf-8")
(EVIDENCE / "SOURCE_CHANGE_MANIFEST.json").write_text(
    json.dumps(
        {
            "added": added,
            "modified": modified,
            "removed": removed,
            "out_of_scope": out_of_scope,
            "source_change_scope": "PASS" if not out_of_scope else "FAIL",
        },
        ensure_ascii=False,
        indent=2,
    )
    + "\n",
    encoding="utf-8",
)
print("\n".join(lines[:8]))
