from pathlib import Path
import hashlib

ROOT = Path(
    "<AUTHORITY_WORKSPACE>"
)
HISTORY = ROOT / "docs" / "recovery" / "post-zip-history"
REPORT = HISTORY / "GCOS_MVP05_S2_T1_T12_HARNESS_CLEANUP_REPAIR_003_REPORT.md"
EVIDENCE = HISTORY / "GCOS_MVP05_S2_T1_T12_HARNESS_CLEANUP_REPAIR_003_EVIDENCE"
MANIFEST = HISTORY / "GCOS_MVP05_S2_T1_T12_HARNESS_CLEANUP_REPAIR_003_SHA256.csv"

paths = [
    REPORT,
    ROOT / "apps/api/src/cart/cart.postgres.integration.harness.ts",
    ROOT / "apps/api/src/cart/cart.postgres.integration.test.ts",
    ROOT / "apps/api/src/cart/cart.postgres.integration.harness.test.ts",
    ROOT / "apps/api/src/db/test-db.config.ts",
    ROOT / "apps/api/src/db/test-db.config.test.ts",
    HISTORY / "GCOS_MVP05_S2_T1_T12_HARNESS_CLEANUP_REPAIR_003_BEFORE/BEFORE_SHA256.csv",
]
paths += sorted(p for p in EVIDENCE.iterdir() if p.is_file() and p.name != MANIFEST.name)

lines = ["path,sha256,bytes"]
for path in paths:
    rel = str(path.relative_to(ROOT)).replace("\\", "/")
    data = path.read_bytes()
    lines.append(f"{rel},{hashlib.sha256(data).hexdigest()},{len(data)}")

MANIFEST.write_text("\n".join(lines) + "\n", encoding="utf-8")
print(f"rows={len(paths)} manifest={MANIFEST}")
