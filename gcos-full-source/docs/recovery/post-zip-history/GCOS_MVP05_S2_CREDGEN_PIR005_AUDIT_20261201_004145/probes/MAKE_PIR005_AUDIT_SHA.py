from __future__ import annotations

import csv
import hashlib
from pathlib import Path

AUDIT = Path(__file__).resolve().parents[1]
OUT = AUDIT / "INDEPENDENT_AUDIT_SHA256_V4.csv"
SKIP_NAMES = {"INDEPENDENT_AUDIT_SHA256.csv", "__pycache__"}


def sha(p: Path) -> str:
    return hashlib.sha256(p.read_bytes()).hexdigest().upper()


rows = []
for p in sorted(AUDIT.rglob("*")):
    if not p.is_file():
        continue
    if any(part in SKIP_NAMES for part in p.parts):
        continue
    rel = p.relative_to(AUDIT).as_posix()
    h = sha(p)
    rows.append({
        "relative_path": rel,
        "bytes": str(p.stat().st_size),
        "sha256_part1": h[:32],
        "sha256_part2": h[32:],
    })

with OUT.open("w", newline="", encoding="utf-8") as f:
    w = csv.DictWriter(f, fieldnames=["relative_path", "bytes", "sha256_part1", "sha256_part2"])
    w.writeheader()
    w.writerows(rows)

print("ROWS", len(rows))
