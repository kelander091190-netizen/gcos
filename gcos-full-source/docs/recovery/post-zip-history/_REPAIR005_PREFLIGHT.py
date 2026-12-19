"""REPAIR005 execution preflight: verify audit report, source SHA, frozen baseline; save before-baseline."""
import csv
import hashlib
import shutil
from pathlib import Path

PROJECT = Path(r"<AUTHORITY_WORKSPACE>")
AUDIT = PROJECT / "docs/recovery/post-zip-history/GCOS_MVP05_S2_CREDGEN_PIR004_INDEPENDENT_AUDIT_20261130_234212"
PIR004 = PROJECT / "docs/recovery/post-zip-history/GCOS_MVP05_S2_CREDGEN_PIR004_20261130_232100"
OUT = PROJECT / "docs/recovery/post-zip-history/GCOS_MVP05_S2_CREDGEN_W6_HC_REPAIR_005_20261201_001302"
(OUT / "baseline_before_repair005").mkdir(parents=True, exist_ok=True)


def sha(path):
    h = hashlib.sha256()
    with path.open("rb") as fh:
        for chunk in iter(lambda: fh.read(65536), b""):
            h.update(chunk)
    return h.hexdigest().upper()


lines = []
# 1. audit report & findings exist and match audit manifest
audit_manifest = list(csv.DictReader((AUDIT / "INDEPENDENT_AUDIT_SHA256.csv").open(encoding="utf-8-sig")))
a_match = a_mis = 0
for r in audit_manifest:
    p = AUDIT / r["relative_path"]
    if not p.is_file() or sha(p) != r["sha256_part1"] + r["sha256_part2"]:
        a_mis += 1
    else:
        a_match += 1
lines.append(f"AUDIT_MANIFEST|MATCH={a_match}|MISMATCH={a_mis}|rows={len(audit_manifest)}")

report = (AUDIT / "PIR004_INDEPENDENT_AUDIT_REPORT.md").read_text(encoding="utf-8")
lines.append("AUDIT_CONCLUSION|" + ("PRESENT" if "W6 HARD-CRASH WINDOW NOT CLOSED" in report else "MISSING"))

# 2. current source/test SHA vs audit snapshot (identity baseline)
SRC = [
    "scripts/credgen/state.py", "scripts/credgen/credgen.py",
    "scripts/credgen/t08_auth_gate.py", "scripts/credgen/production_adapter.py",
    "tests/credgen/fake_adapter.py", "tests/credgen/test_fencing.py",
    "tests/credgen/test_lock_semantics.py", "tests/credgen/test_recovery_auth_repair.py",
    "tests/credgen/test_commit_persistence_repair.py", "tests/credgen/test_publish_receipt_repair.py",
]
s_ok = 0
for rel in SRC:
    cur = sha(PROJECT / rel)
    snap = sha(AUDIT / "audit_snapshot" / Path(rel).name)
    ok = cur == snap
    s_ok += ok
    lines.append(f"SOURCE_IDENTITY|{'MATCH' if ok else 'MISMATCH'}|{rel}")
lines.append(f"SOURCE_IDENTITY_TOTAL|MATCH={s_ok}/{len(SRC)}")

# 3. PIR004 FINAL_SHA256.csv rows
p_rows = list(csv.DictReader((PIR004 / "FINAL_SHA256.csv").open(encoding="utf-8-sig")))
p_ok = 0
for r in p_rows:
    rel = r["relative_path"]
    p = (PROJECT / rel[len("workspace/"):]) if rel.startswith("workspace/") else (PIR004 / rel)
    ok = p.is_file() and sha(p) == r["sha256_part1"] + r["sha256_part2"]
    p_ok += ok
lines.append(f"PIR004_MANIFEST|MATCH={p_ok}/{len(p_rows)}")

# 4. frozen baseline
frozen = [
    ("docs/recovery/post-zip-history/GCOS_MVP05_S2_CREDENTIAL_FOUNDER_DECISION_PACKAGE_001/GCOS_MVP05_S2_CREDENTIAL_FOUNDER_DECISION_PACKAGE_001.md", "5B4F281008B720457B1AC828F0EFFD8B" + "B8CD8E65DF06605340AC44C3C66D9630"),
    ("docs/recovery/post-zip-history/GCOS_MVP05_S2_CREDENTIAL_FOUNDER_DECISION_PACKAGE_001/GCOS_MVP05_S2_CREDENTIAL_DECISION_SHA256.csv", "33227F8354891CF6CE31FC03390EB9E1" + "23C08A1FD5C184AD702D8D0716A273A7"),
    ("D21_FILE_PROTECTION_AUDIT/gcos_d21_integrity.py", "4F28AA225407010344CAC6DAA2593D57" + "50EEF73CAAA08C4BA60FC2A1179A7369"),
]
f_ok = 0
for rel, exp in frozen:
    ok = sha(PROJECT / rel) == exp
    f_ok += ok
    lines.append(f"FROZEN|{'MATCH' if ok else 'MISMATCH'}|{rel}")
lines.append(f"FROZEN_TOTAL|MATCH={f_ok}/3")

# 5. save before-baseline copies
manifest_rows = []
for rel in SRC:
    src = PROJECT / rel
    dst = OUT / "baseline_before_repair005" / Path(rel).name
    shutil.copy2(src, dst)
    digest = sha(src)
    manifest_rows.append({
        "relative_path": rel,
        "sha256_part1": digest[:32],
        "sha256_part2": digest[32:],
    })

with (OUT / "BASELINE_BEFORE_REPAIR005.csv").open("w", encoding="utf-8", newline="") as fh:
    w = csv.DictWriter(fh, fieldnames=["relative_path", "sha256_part1", "sha256_part2"])
    w.writeheader()
    w.writerows(manifest_rows)

text = "\n".join(lines) + "\n"
(OUT / "PREFLIGHT_SUMMARY.txt").write_text(text, encoding="utf-8")
print(text)
stop = (a_mis > 0 or s_ok != len(SRC) or p_ok != len(p_rows) or f_ok != 3
        or "PRESENT" not in lines[1])
print("GATE=" + ("STOP" if stop else "PASS"))
