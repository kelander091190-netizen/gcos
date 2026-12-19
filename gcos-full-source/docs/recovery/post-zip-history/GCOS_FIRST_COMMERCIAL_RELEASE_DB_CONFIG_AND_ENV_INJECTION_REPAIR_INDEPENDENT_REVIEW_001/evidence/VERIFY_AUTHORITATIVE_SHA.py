from __future__ import annotations

import hashlib
from pathlib import Path

WORKSPACE = Path(r"<AUTHORITY_WORKSPACE>")
MANIFEST = WORKSPACE / (
    "docs/recovery/post-zip-history/"
    "GCOS_FIRST_COMMERCIAL_RELEASE_DB_CONFIG_AND_ENV_INJECTION_REPAIR_001/SHA256SUMS_V4.txt"
)
OUT = Path(
    r"<AUTHORITY_WORKSPACE>/docs/recovery/post-zip-history/"
    r"GCOS_FIRST_COMMERCIAL_RELEASE_DB_CONFIG_AND_ENV_INJECTION_REPAIR_INDEPENDENT_REVIEW_001/"
    r"evidence/AUTHORITATIVE_SHA_VERIFY.txt"
)

raw = MANIFEST.read_bytes()
lines = raw.decode("utf-8").splitlines()
status: list[str] = []
ok = 0
bad = 0
for line in lines:
    if not line or line.startswith("#"):
        continue
    digest, rel = line.split("  ", 1)
    path = WORKSPACE / rel
    if not path.is_file():
        status.append(f"MISSING|{rel}")
        bad += 1
        continue
    actual = hashlib.sha256(path.read_bytes()).hexdigest()
    if actual == digest:
        status.append(f"MATCH|{rel}")
        ok += 1
    else:
        status.append(f"MISMATCH|{rel}")
        bad += 1

result = [
    "TASK: GCOS-FIRST-COMMERCIAL-RELEASE-DB-CONFIG-AND-ENV-INJECTION-REPAIR-INDEPENDENT-REVIEW-001",
    "AUTHORITATIVE_MANIFEST: SHA256SUMS_V4.txt",
    "MANIFEST_LINE_ENDINGS: LF" if b"\r\n" not in raw else "MANIFEST_LINE_ENDINGS: CRLF",
    "MANIFEST_MODIFIED_BY_REVIEW: NO",
    f"ENTRIES_CHECKED: {ok + bad}",
    f"MATCH: {ok}",
    f"MISMATCH_OR_MISSING: {bad}",
    f"RESULT: {'PASS' if bad == 0 else 'FAIL'}",
    "",
]
result.extend(status)
OUT.write_text("\n".join(result) + "\n", encoding="utf-8")
print(f"ENTRIES={ok + bad}")
print(f"MATCH={ok}")
print(f"BAD={bad}")
if bad:
    raise SystemExit(1)
