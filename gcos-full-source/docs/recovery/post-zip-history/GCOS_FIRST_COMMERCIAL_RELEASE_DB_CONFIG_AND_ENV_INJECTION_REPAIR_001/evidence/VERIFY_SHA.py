from __future__ import annotations

import hashlib
from pathlib import Path

WORKSPACE = Path(r"<AUTHORITY_WORKSPACE>")
DELIVER = WORKSPACE / (
    "docs/recovery/post-zip-history/"
    "GCOS_FIRST_COMMERCIAL_RELEASE_DB_CONFIG_AND_ENV_INJECTION_REPAIR_001"
)
MANIFEST = DELIVER / "SHA256SUMS_V4.txt"

lines = MANIFEST.read_bytes().decode("utf-8").splitlines()
checked = 0
failed: list[str] = []
for line in lines:
    if not line or line.startswith("#"):
        continue
    digest, rel = line.split("  ", 1)
    path = WORKSPACE / rel
    if not path.is_file():
        failed.append(f"MISSING|{rel}")
        continue
    actual = hashlib.sha256(path.read_bytes()).hexdigest()
    checked += 1
    if actual != digest:
        failed.append(f"MISMATCH|{rel}")

result = [
    "TASK: GCOS-FIRST-COMMERCIAL-RELEASE-DB-CONFIG-AND-ENV-INJECTION-REPAIR-001",
    "MANIFEST: SHA256SUMS_V4.txt",
    "LINE_ENDINGS: LF",
    f"FILES_CHECKED: {checked}",
    f"FAILED: {len(failed)}",
]
result.extend(failed)
result.append(f"RESULT: {'PASS' if not failed else 'FAIL'}")
(DELIVER / "evidence" / "SHA_VERIFY_RESULT_V3.txt").write_text("\n".join(result) + "\n", encoding="utf-8")
print(f"FILES={checked}")
print(f"FAILED={len(failed)}")
if failed:
    for item in failed:
        print(item)
    raise SystemExit(1)
