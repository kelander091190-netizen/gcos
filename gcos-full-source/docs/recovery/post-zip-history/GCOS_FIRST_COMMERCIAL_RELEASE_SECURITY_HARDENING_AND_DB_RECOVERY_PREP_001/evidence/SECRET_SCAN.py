from __future__ import annotations

import re
from pathlib import Path

WORKSPACE = Path(r"<AUTHORITY_WORKSPACE>")
DELIVER = WORKSPACE / (
    "docs/recovery/post-zip-history/"
    "GCOS_FIRST_COMMERCIAL_RELEASE_SECURITY_HARDENING_AND_DB_RECOVERY_PREP_001"
)
EVIDENCE = DELIVER / "evidence"

FILES = [
    ".env.example",
    "apps/api/src/config.ts",
    "apps/api/src/app.module.ts",
    "apps/api/src/main.ts",
    "apps/api/src/common/api-error.ts",
    "apps/api/src/common/deployment-environment.ts",
    "apps/api/src/common/deployment-environment.test.ts",
    "apps/api/src/common/rate-limit/rate-limit-rule.ts",
    "apps/api/src/common/rate-limit/rate-limit-store.ts",
    "apps/api/src/common/rate-limit/rate-limit-tokens.ts",
    "apps/api/src/common/rate-limit/rate-limit.guard.ts",
    "apps/api/src/common/rate-limit/rate-limit.module.ts",
    "apps/api/src/common/rate-limit/rate-limit.test.ts",
    "apps/api/src/common/rate-limit/redis-rate-limit.store.ts",
    "apps/api/src/order/order.service.ts",
    "apps/api/src/order/public-order.controller.ts",
    "apps/api/src/auth/auth.controller.ts",
    "apps/api/src/platform/platform-auth.controller.ts",
    "FINAL_REPORT.md",
    "SOURCE_CHANGE_MANIFEST.md",
    "SECURITY_FIX_BEFORE_AFTER.md",
    "TEST_RESULTS.csv",
    "ORDER_IDEMPOTENCY_DESIGN.md",
    "DB_AUTH_RECOVERY_PREPARATION.md",
    "FOUNDER_DECISIONS.md",
    "STATIC_SECURITY_CHECK.md",
    "evidence/TYPECHECK_AFTER.log",
    "evidence/API_UNIT_TESTS_AFTER.log",
    "evidence/TARGETED_SECURITY_TESTS.log",
    "evidence/STATIC_SECURITY_CHECK_V2.txt",
]

PATTERNS = {
    "DEV_PASSWORD_PLACEHOLDER": re.compile(r"gcos_app_dev_only|gcos_dev_only|local_admin_pw"),
    "LONG_HEX": re.compile(r"\b[0-9a-fA-F]{40,}\b"),
    "LONG_BASE64": re.compile(r"\b[A-Za-z0-9+/]{44,}={0,2}\b"),
    "DSN_LITERAL": re.compile(r"postgresql://[^\s\"']+:[^\s\"']+@"),
    "PG_VERIFIER": re.compile(
        r"SCRAM-SHA-256\$|scram-sha-256\$|rolpassword\s*[:=]\s*['\"]"
    ),
    "PASSWORD_LITERAL_ASSIGNMENT": re.compile(
        r"(?:password|PASSWORD)\s*[:=]\s*['\"][^'\"]{8,}['\"]"
    ),
}

# Explicitly documented non-secret placeholders in .env.example. They are not
# real credentials and existed before this task.
ALLOWLIST = {
    ("DEV_PASSWORD_PLACEHOLDER", ".env.example"),
    ("DSN_LITERAL", ".env.example"),
}

hits: list[str] = []
allowlisted: list[str] = []
missing: list[str] = []
for rel in FILES:
    path = DELIVER / rel if not rel.startswith(("apps/", ".env")) else WORKSPACE / rel
    if not path.exists():
        missing.append(rel)
        continue
    content = path.read_text(encoding="utf-8")
    for label, pattern in PATTERNS.items():
        for match in pattern.finditer(content):
            line = content.count("\n", 0, match.start()) + 1
            entry = f"{label}|{rel}|line={line}"
            if (label, rel) in ALLOWLIST:
                allowlisted.append(entry)
            else:
                hits.append(entry)

lines = [
    "TASK: GCOS-FIRST-COMMERCIAL-RELEASE-SECURITY-HARDENING-AND-DB-RECOVERY-PREP-001",
    "STAGE: POST_SOURCE_CHANGE_SECRET_SCAN",
    f"FILES_EXPECTED: {len(FILES)}",
    f"FILES_SCANNED: {len(FILES) - len(missing)}",
    f"FILES_MISSING: {len(missing)}",
    f"HIT_COUNT: {len(hits)}",
    f"ALLOWLISTED_PLACEHOLDER_COUNT: {len(allowlisted)}",
    "",
    "UNEXPECTED_HITS:",
]
lines.extend(hits or ["- NONE"])
lines.extend(["", "ALLOWLISTED_DOCUMENTED_PLACEHOLDERS:"])
lines.extend(sorted(set(allowlisted)) or ["- NONE"])
lines.extend(
    [
        "",
        "EXCLUDED_BY_DESIGN:",
        "- SHA256SUMS.txt and BASELINE_BEFORE.* contain hashes by design",
        "- SOURCE_DIFF_AFTER.diff contains full source text including documented placeholders",
        "- SECRET_SCAN.py / STATIC_SECURITY_CHECK.py contain detection patterns only",
        "",
        f"FILES_MISSING_DETAIL: {missing or 'NONE'}",
        "SECRET_VALUES_READ: NO",
        "SECRET_VALUES_OUTPUT: NO",
        f"RESULT: {'PASS' if not hits and not missing else 'FAIL'}",
    ]
)
(EVIDENCE / "SECRET_SCAN_RESULT_V2.txt").write_text("\n".join(lines) + "\n", encoding="utf-8")
print(f"FILES={len(FILES) - len(missing)} HITS={len(hits)} ALLOWLISTED={len(allowlisted)} MISSING={len(missing)}")
for hit in hits:
    print(hit)
raise SystemExit(0 if not hits and not missing else 1)
