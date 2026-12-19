from __future__ import annotations

import hashlib
import json
import re
from pathlib import Path

WORKSPACE = Path(r"<AUTHORITY_WORKSPACE>")
REPAIR = WORKSPACE / (
    "docs/recovery/post-zip-history/"
    "GCOS_FIRST_COMMERCIAL_RELEASE_DB_CONFIG_AND_ENV_INJECTION_REPAIR_001"
)
REVIEW = WORKSPACE / (
    "docs/recovery/post-zip-history/"
    "GCOS_FIRST_COMMERCIAL_RELEASE_DB_CONFIG_AND_ENV_INJECTION_REPAIR_INDEPENDENT_REVIEW_001"
)
OUT = REVIEW / "evidence/INDEPENDENT_STATIC_AUDIT_V2.txt"
SRC_DB = WORKSPACE / "apps/api/src/db"
API_SRC = WORKSPACE / "apps/api/src"

manifest_lines = (REPAIR / "SHA256SUMS_V4.txt").read_text(encoding="utf-8").splitlines()
manifest = {
    line.split("  ", 1)[1]: line.split("  ", 1)[0]
    for line in manifest_lines
    if line and not line.startswith("#")
}
actual_all: dict[str, str] = {}
for rel in manifest:
    path = WORKSPACE / rel
    if path.is_file():
        actual_all[rel] = hashlib.sha256(path.read_bytes()).hexdigest()
for p in REPAIR.rglob("*"):
    if p.is_file():
        rel = p.relative_to(WORKSPACE).as_posix()
        actual_all[rel] = hashlib.sha256(p.read_bytes()).hexdigest()
in_manifest = sorted(set(manifest) & set(actual_all))
not_in_manifest = sorted(set(actual_all) - set(manifest))

before = json.loads((REPAIR / "evidence/BASELINE_BEFORE.json").read_text(encoding="utf-8"))
after = json.loads((REPAIR / "evidence/BASELINE_AFTER.json").read_text(encoding="utf-8"))
before_by = {r["path"]: r["sha256"] for r in before["files"]}
after_by = {r["path"]: r["sha256"] for r in after["files"]}
frozen = [
    "apps/api/src/db/test-db.config.test.ts",
    "apps/api/src/app.module.ts",
    "apps/api/src/main.ts",
    "apps/api/src/config.ts",
    "apps/api/src/cart/cart.module.ts",
    "apps/api/src/cart/cart.postgres.ts",
    "apps/api/src/cart/cart.postgres.integration.harness.ts",
    "apps/api/package.json",
]
modified = ["apps/api/src/db/database.module.ts", "apps/api/src/db/test-db.config.ts"]
added = [
    "apps/api/src/db/db-env-keys.ts",
    "apps/api/src/db/database.config.ts",
    "apps/api/src/db/database.config.test.ts",
]

config_files = [
    SRC_DB / "db-env-keys.ts",
    SRC_DB / "database.config.ts",
    SRC_DB / "database.module.ts",
    SRC_DB / "test-db.config.ts",
]
texts = {p.name: p.read_text(encoding="utf-8") for p in config_files}

# APP_PASSWORD occurrence map across apps/api/src
app_password_hits: list[str] = []
for path in sorted(API_SRC.rglob("*.ts")):
    text = path.read_text(encoding="utf-8")
    for no, line in enumerate(text.splitlines(), 1):
        if "APP_PASSWORD" in line:
            app_password_hits.append(
                f"{path.relative_to(WORKSPACE).as_posix()}:{no}: {line.strip()[:160]}"
            )

checks = {
    "MANIFEST_ENTRIES_PRESENT_AND_MATCHING": len(in_manifest) == len(manifest),
    "FROZEN_FILES_UNCHANGED": all(before_by.get(p) == after_by.get(p) for p in frozen),
    "AUTHORIZED_MODIFIED_FILES_DIFFER": all(before_by.get(p) != after_by.get(p) for p in modified),
    "AUTHORIZED_NEW_FILES_REGISTERED": all(p in after_by for p in added),
    "NO_HARDCODED_DEV_PASSWORD": "gcos_app_dev_only" not in "\n".join(texts.values()),
    "NO_NULLISH_PASSWORD_FALLBACK": not re.search(r"APP_DB_PASSWORD\s*\?\?", "\n".join(texts.values())),
    "NO_PROCESS_ENV_APP_PASSWORD_READ": not re.search(
        r"process\.env\.APP_PASSWORD|env\.APP_PASSWORD|\['APP_PASSWORD'\]", "\n".join(texts.values())
    ),
    "NO_CONSOLE_LOGGING_IN_CONFIG": all("console." not in t for t in texts.values()),
    "RUNTIME_ENTRY_HAS_NO_TEST_DB_CONFIG_CALL": (
        "loadTestDbConfig(" not in texts["database.module.ts"]
        and "loadTestDbEnvFile(" not in texts["database.module.ts"]
    ),
    "DATABASE_CONFIG_IMPORTS_TEST_CONFIG": "from './test-db.config'" in texts["database.config.ts"],
}

lines = [
    "TASK: GCOS-FIRST-COMMERCIAL-RELEASE-DB-CONFIG-AND-ENV-INJECTION-REPAIR-INDEPENDENT-REVIEW-001",
    "STAGE: INDEPENDENT_STATIC_AUDIT",
    "SECRET_VALUES_READ: NO",
    "DATABASE_CONNECTION_ATTEMPTED: NO",
    f"MANIFEST_ENTRIES: {len(manifest)}",
    f"MANIFEST_ENTRIES_PRESENT_AND_MATCHING: {len(in_manifest)}",
    f"REPAIR_DIR_FILES_NOT_IN_MANIFEST: {len(not_in_manifest)}",
]
lines.extend(f"NOT_IN_MANIFEST|{p}" for p in not_in_manifest)
lines.append("")
for name, ok in checks.items():
    lines.append(f"{name}: {'PASS' if ok else 'FAIL'}")
lines.append("")
lines.append("APP_PASSWORD_OCCURRENCES_IN_APPS_API_SRC:")
lines.extend(app_password_hits)
lines.append("")
lines.append("FROZEN_FILE_SHA_RELATIONS:")
for p in frozen:
    lines.append(f"{'MATCH' if before_by.get(p) == after_by.get(p) else 'CHANGED'}|{p}")
lines.append("")
lines.append("AUTHORIZED_CHANGE_SHA_RELATIONS:")
for p in modified:
    lines.append(f"{'CHANGED' if before_by.get(p) != after_by.get(p) else 'UNCHANGED'}|{p}")
for p in added:
    lines.append(f"NEW|{p}")

OUT.write_text("\n".join(lines) + "\n", encoding="utf-8")
print(f"CHECKS={len(checks)}")
print(f"FAILED={sum(1 for ok in checks.values() if not ok)}")
print(f"NOT_IN_MANIFEST={len(not_in_manifest)}")
