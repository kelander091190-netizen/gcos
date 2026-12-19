"""PIR004 independent audit - recompute every SHA from source, do not trust repair report."""
import csv
import hashlib
from pathlib import Path

PROJECT = Path(r"<AUTHORITY_WORKSPACE>")
PIR = PROJECT / "docs/recovery/post-zip-history/GCOS_MVP05_S2_CREDGEN_PIR004_20261130_232100"
MANIFEST = PIR / "FINAL_SHA256.csv"
OUT = Path(__file__).parent / "INDEPENDENT_SHA_CHECK.txt"


def sha256(path):
    h = hashlib.sha256()
    with path.open("rb") as fh:
        for chunk in iter(lambda: fh.read(65536), b""):
            h.update(chunk)
    return h.hexdigest().upper()


def resolve(rel):
    if rel.startswith("workspace/"):
        return PROJECT / rel[len("workspace/"):]
    if rel.startswith("baseline_before_pir_repair/"):
        return PIR / rel
    return PIR / rel


lines = []
rows = list(csv.DictReader(MANIFEST.open(encoding="utf-8-sig", newline="")))
match = mismatch = 0
for row in rows:
    rel = row["relative_path"]
    expected = row["sha256_part1"] + row["sha256_part2"]
    path = resolve(rel)
    if not path.is_file():
        lines.append(f"MISMATCH|{rel}|MISSING")
        mismatch += 1
        continue
    actual = sha256(path)
    verdict = "MATCH" if actual == expected else "MISMATCH"
    lines.append(f"{verdict}|{rel}|{actual}")
    if verdict == "MATCH":
        match += 1
    else:
        mismatch += 1

lines.append(f"TOTAL|rows={len(rows)}|MATCH={match}|MISMATCH={mismatch}")
text = "\n".join(lines) + "\n"
OUT.write_text(text, encoding="utf-8")
print(text)
