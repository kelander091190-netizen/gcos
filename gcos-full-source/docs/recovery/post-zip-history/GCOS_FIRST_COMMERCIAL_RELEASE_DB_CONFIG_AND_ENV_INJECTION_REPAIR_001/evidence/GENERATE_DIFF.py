from __future__ import annotations

import difflib
from pathlib import Path

WORKSPACE = Path(r"<AUTHORITY_WORKSPACE>")
DELIVER = WORKSPACE / (
    "docs/recovery/post-zip-history/"
    "GCOS_FIRST_COMMERCIAL_RELEASE_DB_CONFIG_AND_ENV_INJECTION_REPAIR_001"
)
EVIDENCE = DELIVER / "evidence"
SRC = WORKSPACE / "apps/api/src/db"

PAIRS = [
    (EVIDENCE / "before/database.module.ts", SRC / "database.module.ts", "database.module.ts"),
    (EVIDENCE / "before/test-db.config.ts", SRC / "test-db.config.ts", "test-db.config.ts"),
    (
        EVIDENCE / "before/test-db.config.test.ts",
        SRC / "test-db.config.test.ts",
        "test-db.config.test.ts",
    ),
]

NEW_FILES = [
    SRC / "db-env-keys.ts",
    SRC / "database.config.ts",
    SRC / "database.config.test.ts",
]

chunks: list[str] = []
for before, after, name in PAIRS:
    old = before.read_text(encoding="utf-8").splitlines(keepends=True)
    new = after.read_text(encoding="utf-8").splitlines(keepends=True)
    chunks.extend(
        difflib.unified_diff(
            old,
            new,
            fromfile=f"before/apps/api/src/db/{name}",
            tofile=f"after/apps/api/src/db/{name}",
            n=3,
        )
    )

for path in NEW_FILES:
    new = path.read_text(encoding="utf-8").splitlines(keepends=True)
    chunks.extend(
        difflib.unified_diff(
            [],
            new,
            fromfile="/dev/null",
            tofile=f"after/apps/api/src/db/{path.name}",
            n=3,
        )
    )

(EVIDENCE / "SOURCE_DIFF_V2.diff").write_text("".join(chunks), encoding="utf-8")
print(f"DIFF_LINES={len(''.join(chunks).splitlines())}")
print(f"OUTPUT={EVIDENCE / 'SOURCE_DIFF_V2.diff'}")
