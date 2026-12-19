"""Build SHA manifest for the independent audit evidence, split into two halves."""
import csv
import hashlib
from pathlib import Path

HERE = Path(__file__).parent
OUT = HERE / "INDEPENDENT_AUDIT_SHA256.csv"
EXCLUDE = {"MAKE_AUDIT_SHA.py", "INDEPENDENT_AUDIT_SHA256.csv"}


def sha256(path):
    h = hashlib.sha256()
    with path.open("rb") as fh:
        for chunk in iter(lambda: fh.read(65536), b""):
            h.update(chunk)
    return h.hexdigest().upper()


rows = []
for p in sorted(HERE.rglob("*")):
    if not p.is_file() or p.name in EXCLUDE:
        continue
    rel = p.relative_to(HERE).as_posix()
    digest = sha256(p)
    rows.append({
        "relative_path": rel,
        "sha256_part1": digest[:32],
        "sha256_part2": digest[32:],
    })

with OUT.open("w", encoding="utf-8", newline="") as fh:
    writer = csv.DictWriter(fh, fieldnames=["relative_path", "sha256_part1", "sha256_part2"])
    writer.writeheader()
    writer.writerows(rows)

print(f"rows={len(rows)}")
for r in rows:
    print(f"{r['relative_path']}: {r['sha256_part1']}...{r['sha256_part2']}")
