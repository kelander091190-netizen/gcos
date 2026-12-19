from __future__ import annotations

import hashlib
import json
from pathlib import Path

WORKSPACE = Path(r"<AUTHORITY_WORKSPACE>")
EVIDENCE = WORKSPACE / (
    "docs/recovery/post-zip-history/"
    "GCOS_FIRST_COMMERCIAL_RELEASE_DB_CONFIG_AND_ENV_INJECTION_REPAIR_001/evidence"
)

FILES = [
    "apps/api/src/db/database.module.ts",
    "apps/api/src/db/test-db.config.ts",
    "apps/api/src/db/test-db.config.test.ts",
    "apps/api/src/app.module.ts",
    "apps/api/src/main.ts",
    "apps/api/src/config.ts",
    "apps/api/src/cart/cart.module.ts",
    "apps/api/src/cart/cart.postgres.ts",
    "apps/api/src/cart/cart.postgres.integration.harness.ts",
    "apps/api/package.json",
]

# Environment variable NAMES only. Values are never read, printed, or copied.
ENV_KEY_NAMES = [
    "APP_DB_USER",
    "APP_DB_PASSWORD",
    "APP_PASSWORD",
    "POSTGRES_HOST",
    "POSTGRES_PORT",
    "POSTGRES_DB",
    "TEST_DATABASE_URL",
    "GCOS_DB_PROFILE",
]

records = []
for rel in FILES:
    path = WORKSPACE / rel
    raw = path.read_bytes()
    records.append(
        {
            "path": rel,
            "bytes": len(raw),
            "lines": raw.count(b"\n"),
            "sha256": hashlib.sha256(raw).hexdigest(),
        }
    )

payload = {
    "task": "GCOS-FIRST-COMMERCIAL-RELEASE-DB-CONFIG-AND-ENV-INJECTION-REPAIR-001",
    "stage": "BEFORE_SOURCE_MODIFICATION",
    "secret_values_read": False,
    "database_connection_attempted": False,
    "env_key_names_only": ENV_KEY_NAMES,
    "files": records,
}

(EVIDENCE / "BASELINE_BEFORE.json").write_text(
    json.dumps(payload, indent=2, ensure_ascii=False) + "\n", encoding="utf-8"
)
lines = [
    "TASK: GCOS-FIRST-COMMERCIAL-RELEASE-DB-CONFIG-AND-ENV-INJECTION-REPAIR-001",
    "STAGE: BEFORE_SOURCE_MODIFICATION",
    "SECRET_VALUES_READ: NO",
    "DATABASE_CONNECTION_ATTEMPTED: NO",
    "ENV_KEY_NAMES_ONLY: " + ", ".join(ENV_KEY_NAMES),
    "",
]
lines.extend(
    f"{r['sha256']}  {r['bytes']:>8} bytes  {r['lines']:>5} lines  {r['path']}"
    for r in records
)
(EVIDENCE / "BASELINE_BEFORE.txt").write_text("\n".join(lines) + "\n", encoding="utf-8")
print(f"BASELINE_FILES={len(records)}")
print(f"OUTPUT={EVIDENCE / 'BASELINE_BEFORE.json'}")
