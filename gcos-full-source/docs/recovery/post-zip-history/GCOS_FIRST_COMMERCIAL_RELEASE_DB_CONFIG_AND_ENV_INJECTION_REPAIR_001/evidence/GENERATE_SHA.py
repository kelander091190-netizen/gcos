from __future__ import annotations

import hashlib
from pathlib import Path

WORKSPACE = Path(r"<AUTHORITY_WORKSPACE>")
DELIVER = WORKSPACE / (
    "docs/recovery/post-zip-history/"
    "GCOS_FIRST_COMMERCIAL_RELEASE_DB_CONFIG_AND_ENV_INJECTION_REPAIR_001"
)
REL = DELIVER.relative_to(WORKSPACE).as_posix()

DELIVERABLES = [
    "FINAL_REPORT.md",
    "DB_CONFIG_SOURCE_REPORT.md",
    "ENV_INJECTION_DESIGN.md",
    "FAIL_CLOSED_BEHAVIOR_REPORT.md",
    "CONFIG_TEST_RESULTS.csv",
    "SOURCE_CHANGE_MANIFEST.md",
]

SOURCE = [
    "apps/api/src/db/db-env-keys.ts",
    "apps/api/src/db/database.config.ts",
    "apps/api/src/db/database.config.test.ts",
    "apps/api/src/db/database.module.ts",
    "apps/api/src/db/test-db.config.ts",
]

EVIDENCE = [
    "BASELINE_BEFORE.json",
    "BASELINE_AFTER.json",
    "SOURCE_DIFF_V2.diff",
    "STATIC_VALIDATION_RESULT.txt",
    "SECRET_SCAN_RESULT_V2.txt",
    "TYPECHECK_AFTER_SUMMARY.txt",
    "TESTS_AFTER_SUMMARY.txt",
    "TESTS_AFTER_raw.txt",
    "CONVERSATION_SNAPSHOT_MANIFEST.txt",
    "BACKUP_VERIFICATION.txt",
]

paths: list[Path] = []
paths.extend(DELIVER / name for name in DELIVERABLES)
paths.extend(WORKSPACE / rel for rel in SOURCE)
paths.extend(DELIVER / "evidence" / name for name in EVIDENCE)

lines = [
    "# SHA-256 manifest for GCOS-FIRST-COMMERCIAL-RELEASE-DB-CONFIG-AND-ENV-INJECTION-REPAIR-001",
    "# SHA256SUMS_V4.txt itself is intentionally excluded.",
]
for path in paths:
    digest = hashlib.sha256(path.read_bytes()).hexdigest()
    rel = path.relative_to(WORKSPACE).as_posix()
    lines.append(f"{digest}  {rel}")

(DELIVER / "SHA256SUMS_V4.txt").write_bytes(("\n".join(lines) + "\n").encode("utf-8"))
print(f"FILES={len(paths)}")
print(f"OUTPUT={DELIVER / 'SHA256SUMS_V4.txt'}")
