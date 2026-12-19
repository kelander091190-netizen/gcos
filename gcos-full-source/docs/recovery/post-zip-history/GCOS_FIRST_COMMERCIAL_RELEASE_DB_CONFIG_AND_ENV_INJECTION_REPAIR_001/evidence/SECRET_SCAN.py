from __future__ import annotations

import re
from pathlib import Path

WORKSPACE = Path(r"<AUTHORITY_WORKSPACE>")
DELIVER = WORKSPACE / (
    "docs/recovery/post-zip-history/"
    "GCOS_FIRST_COMMERCIAL_RELEASE_DB_CONFIG_AND_ENV_INJECTION_REPAIR_001"
)
EVIDENCE = DELIVER / "evidence"
SRC_DB = WORKSPACE / "apps/api/src/db"

FILES = [
    DELIVER / "FINAL_REPORT.md",
    DELIVER / "DB_CONFIG_SOURCE_REPORT.md",
    DELIVER / "ENV_INJECTION_DESIGN.md",
    DELIVER / "FAIL_CLOSED_BEHAVIOR_REPORT.md",
    DELIVER / "CONFIG_TEST_RESULTS.csv",
    DELIVER / "SOURCE_CHANGE_MANIFEST.md",
    SRC_DB / "db-env-keys.ts",
    SRC_DB / "database.config.ts",
    SRC_DB / "database.module.ts",
    SRC_DB / "test-db.config.ts",
    EVIDENCE / "BACKUP_VERIFICATION.txt",
]

PATTERNS = {
    "HARDCODED_DEV_PASSWORD": re.compile(r"gcos_app_dev_only"),
    "LONG_HEX": re.compile(r"\b[0-9a-fA-F]{40,}\b"),
    "LONG_BASE64": re.compile(r"\b[A-Za-z0-9+/]{44,}={0,2}\b"),
    "DSN_LITERAL": re.compile(r"postgresql://[^\s\"']+:[^\s\"']+@"),
    "PG_VERIFIER": re.compile(r"rolpassword|SCRAM-SHA-256\$|scram-sha-256\$"),
    "PASSWORD_LITERAL_ASSIGNMENT": re.compile(
        r"(?:password|PASSWORD)\s*[:=]\s*['\"][^'\"]{8,}['\"]"
    ),
}

hits: list[str] = []
for path in FILES:
    text = path.read_text(encoding="utf-8")
    for label, pattern in PATTERNS.items():
        for match in pattern.finditer(text):
            line = text.count("\n", 0, match.start()) + 1
            hits.append(f"{label}|{path.relative_to(WORKSPACE)}|line={line}")

lines = [
    "TASK: GCOS-FIRST-COMMERCIAL-RELEASE-DB-CONFIG-AND-ENV-INJECTION-REPAIR-001",
    "STAGE: POST_REPAIR_SECRET_SCAN",
    f"FILES_SCANNED: {len(FILES)}",
    f"HIT_COUNT: {len(hits)}",
    "",
]
lines.extend(hits)
lines.extend(
    [
        "",
        "EXCLUDED_BY_DESIGN:",
        "- SHA256SUMS*.txt and BASELINE_*.json/.txt contain hashes by design",
        "- SOURCE_DIFF*.diff contains sourcetext including fake test placeholders",
        "- *.test.ts contains explicit UNIT_TEST_*_NOT_A_SECRET placeholders only",
        "- TESTS_AFTER_raw.txt contains test names only",
        "",
        "SECRET_VALUES_READ: NO",
        f"RESULT: {'PASS' if not hits else 'FAIL'}",
    ]
)

(EVIDENCE / "SECRET_SCAN_RESULT_V2.txt").write_text("\n".join(lines) + "\n", encoding="utf-8")
print(f"FILES={len(FILES)}")
print(f"HITS={len(hits)}")
if hits:
    for hit in hits:
        print(hit)
    raise SystemExit(1)
