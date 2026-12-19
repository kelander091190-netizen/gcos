from __future__ import annotations

import hashlib
from pathlib import Path

WORKSPACE = Path(r"<AUTHORITY_WORKSPACE>")
DELIVER = WORKSPACE / (
    "docs/recovery/post-zip-history/"
    "GCOS_FIRST_COMMERCIAL_RELEASE_SECURITY_FINDINGS_REPAIR_001"
)
OUTPUT = DELIVER / "SHA256SUMS_FINAL.txt"

rows = []
for p in sorted(DELIVER.rglob("*")):
    if p.name in {"SHA256SUMS.txt", "SHA256SUMS_FINAL.txt"} or not p.is_file():
        continue
    rel = p.relative_to(WORKSPACE).as_posix()
    rows.append((hashlib.sha256(p.read_bytes()).hexdigest(), rel))

lines = [
    "# SHA-256 manifest for GCOS-FIRST-COMMERCIAL-RELEASE-SECURITY-FINDINGS-REPAIR-001",
    "# SHA256SUMS.txt is intentionally excluded.",
]
lines.extend(f"{digest}  {rel}" for digest, rel in rows)
OUTPUT.write_text("\n".join(lines) + "\n", encoding="utf-8")
print(f"ENTRIES={len(rows)} OUTPUT={OUTPUT}")
