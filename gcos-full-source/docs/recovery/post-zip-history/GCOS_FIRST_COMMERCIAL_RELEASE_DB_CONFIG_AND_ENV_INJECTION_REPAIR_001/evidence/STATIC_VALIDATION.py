from __future__ import annotations

import json
import re
from pathlib import Path

WORKSPACE = Path(r"<AUTHORITY_WORKSPACE>")
DELIVER = WORKSPACE / (
    "docs/recovery/post-zip-history/"
    "GCOS_FIRST_COMMERCIAL_RELEASE_DB_CONFIG_AND_ENV_INJECTION_REPAIR_001"
)
EVIDENCE = DELIVER / "evidence"
SRC_DB = WORKSPACE / "apps/api/src/db"

before = json.loads((EVIDENCE / "BASELINE_BEFORE.json").read_text(encoding="utf-8"))
after = json.loads((EVIDENCE / "BASELINE_AFTER.json").read_text(encoding="utf-8"))
before_by_path = {r["path"]: r["sha256"] for r in before["files"]}
after_by_path = {r["path"]: r["sha256"] for r in after["files"]}

result: list[str] = []
checks: list[tuple[str, bool]] = []

def record(name: str, ok: bool) -> None:
    checks.append((name, ok))
    result.append(f"{name}: {'PASS' if ok else 'FAIL'}")

# Frozen files must be byte-identical to the pre-change baseline.
for rel in [
    "apps/api/src/db/test-db.config.test.ts",
    "apps/api/src/app.module.ts",
    "apps/api/src/main.ts",
    "apps/api/src/config.ts",
    "apps/api/src/cart/cart.module.ts",
    "apps/api/src/cart/cart.postgres.ts",
    "apps/api/src/cart/cart.postgres.integration.harness.ts",
    "apps/api/package.json",
]:
    record(f"UNCHANGED {rel}", before_by_path.get(rel) == after_by_path.get(rel))

# Authorized source changes must differ from baseline.
for rel in ["apps/api/src/db/database.module.ts", "apps/api/src/db/test-db.config.ts"]:
    record(f"MODIFIED {rel}", before_by_path.get(rel) != after_by_path.get(rel))

# New files must exist and be registered in the after baseline.
for rel in [
    "apps/api/src/db/db-env-keys.ts",
    "apps/api/src/db/database.config.ts",
    "apps/api/src/db/database.config.test.ts",
]:
    record(f"NEW {rel}", rel in after_by_path and (WORKSPACE / rel).is_file())

config_sources = [
    "db-env-keys.ts",
    "database.config.ts",
    "database.module.ts",
    "test-db.config.ts",
]
source_text = {name: (SRC_DB / name).read_text(encoding="utf-8") for name in config_sources}
all_text = "\n".join(source_text.values())

record("NO_HARDCODED_DEV_PASSWORD", "gcos_app_dev_only" not in all_text)
record(
    "NO_PROCESS_ENV_APP_PASSWORD_READ",
    not re.search(r"process\.env\.APP_PASSWORD|env\.APP_PASSWORD|\['APP_PASSWORD'\]", all_text),
)
record(
    "NO_NULLISH_PASSWORD_FALLBACK",
    not re.search(r"APP_DB_PASSWORD\s*\?\?", all_text),
)
record("NO_CONSOLE_LOGGING_IN_CONFIG", "console." not in all_text)

diff = (EVIDENCE / "SOURCE_DIFF_V2.diff").read_text(encoding="utf-8")
record("SOURCE_DIFF_NONEMPTY", len(diff.splitlines()) > 100)
record("SOURCE_DIFF_COVERS_NEW_FILES", "after/apps/api/src/db/database.config.ts" in diff)

result.insert(0, "TASK: GCOS-FIRST-COMMERCIAL-RELEASE-DB-CONFIG-AND-ENV-INJECTION-REPAIR-001")
result.insert(1, "STAGE: POST_MODIFICATION_STATIC_VALIDATION")
result.insert(2, f"CHECKS: {len(checks)}")
result.insert(3, f"PASSED: {sum(1 for _, ok in checks if ok)}")
result.insert(4, f"FAILED: {sum(1 for _, ok in checks if not ok)}")
result.append("")
result.append("NOTE: SOURCE_DIFF.diff is an empty/locked local attempt artifact; SOURCE_DIFF_V2.diff is authoritative.")

(EVIDENCE / "STATIC_VALIDATION_RESULT.txt").write_text("\n".join(result) + "\n", encoding="utf-8")
print(f"CHECKS={len(checks)}")
print(f"FAILED={sum(1 for _, ok in checks if not ok)}")
if not all(ok for _, ok in checks):
    raise SystemExit(1)
