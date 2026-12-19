"""Build REPAIR005 before/after SHA and final SHA manifests (split hashes)."""
import csv
import hashlib
from pathlib import Path

HERE = Path(__file__).resolve().parent
PROJECT = HERE.parents[3]


def sha(p: Path) -> str:
    h = hashlib.sha256()
    with p.open("rb") as fh:
        for chunk in iter(lambda: fh.read(65536), b""):
            h.update(chunk)
    return h.hexdigest().upper()


def split_rows(items):
    return [{
        "relative_path": rel,
        "sha256_part1": digest[:32],
        "sha256_part2": digest[32:],
    } for rel, digest in items]


def write_csv(name, rows):
    path = HERE / name
    with path.open("w", encoding="utf-8", newline="") as fh:
        w = csv.DictWriter(fh, fieldnames=["relative_path", "sha256_part1", "sha256_part2"])
        w.writeheader()
        w.writerows(rows)
    print(f"{name}: {len(rows)} rows")


MODIFIED = [
    "scripts/credgen/state.py",
    "scripts/credgen/credgen.py",
]
NEW = [
    "tests/credgen/hardcrash_worker.py",
    "tests/credgen/test_independent_process_hard_crash.py",
]
UNCHANGED = [
    "scripts/credgen/t08_auth_gate.py",
    "scripts/credgen/production_adapter.py",
    "tests/credgen/fake_adapter.py",
    "tests/credgen/test_fencing.py",
    "tests/credgen/test_lock_semantics.py",
    "tests/credgen/test_recovery_auth_repair.py",
    "tests/credgen/test_commit_persistence_repair.py",
    "tests/credgen/test_publish_receipt_repair.py",
]

# before/after for modified files
before = []
for rel in MODIFIED:
    base = HERE / "baseline_before_repair005" / Path(rel).name
    before.append((rel + " (BEFORE)", sha(base)))
for rel in MODIFIED + NEW:
    before.append((rel + " (AFTER)", sha(PROJECT / rel)))
write_csv("BEFORE_AFTER_SHA256.csv", split_rows(before))

# final manifest: all source/test files + key evidence files
final = []
for rel in MODIFIED + NEW + UNCHANGED:
    final.append((rel, sha(PROJECT / rel)))
evidence = [
    "REPAIR005_REPORT.md", "STATE_TRANSITION_MATRIX.md",
    "INDEPENDENT_HARDCRASH_TEST_REPORT.md", "A16_A21_SEC14_NO_REGRESSION.md",
    "FROZEN_BASELINE_CHECK.txt", "PREFLIGHT_SUMMARY.txt",
    "FULL_TEST_RUN_REPAIR005.log", "REPAIR005_FULL_DIFF_V2.diff",
    "BASELINE_BEFORE_REPAIR005.csv",
]
for rel in evidence:
    p = HERE / rel
    if p.is_file():
        final.append(("docs/.../" + rel, sha(p)))
write_csv("FINAL_SHA256.csv", split_rows(final))

# unchanged verification
unchanged_rows = []
for rel in UNCHANGED:
    ok = sha(PROJECT / rel) == sha(HERE / "baseline_before_repair005" / Path(rel).name)
    unchanged_rows.append({
        "relative_path": rel,
        "status": "UNCHANGED" if ok else "CHANGED",
        "sha256_part1": sha(PROJECT / rel)[:32],
        "sha256_part2": sha(PROJECT / rel)[32:],
    })
p = HERE / "UNCHANGED_FILES_CHECK.csv"
with p.open("w", encoding="utf-8", newline="") as fh:
    w = csv.DictWriter(fh, fieldnames=["relative_path", "status", "sha256_part1", "sha256_part2"])
    w.writeheader()
    w.writerows(unchanged_rows)
print(f"UNCHANGED_FILES_CHECK.csv: {sum(r['status']=='UNCHANGED' for r in unchanged_rows)}/{len(unchanged_rows)}")
