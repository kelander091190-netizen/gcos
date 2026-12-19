from __future__ import annotations

import csv
import difflib
import hashlib
from pathlib import Path

AUDIT = Path(__file__).resolve().parents[1]
WS = Path(r"<AUTHORITY_WORKSPACE>")
REPAIR = WS / "docs/recovery/post-zip-history/GCOS_MVP05_S2_CREDGEN_W6_HC_REPAIR_005_20261201_001302"
BEFORE = REPAIR / "baseline_before_repair005"


def sha(p: Path) -> str:
    return hashlib.sha256(p.read_bytes()).hexdigest().upper()


def split(value: str) -> tuple[str, str]:
    return value[:32], value[32:]


names = [
    "state.py",
    "credgen.py",
    "t08_auth_gate.py",
    "production_adapter.py",
    "fake_adapter.py",
    "test_fencing.py",
    "test_lock_semantics.py",
    "test_recovery_auth_repair.py",
    "test_commit_persistence_repair.py",
    "test_publish_receipt_repair.py",
]
new_names = ["hardcrash_worker.py", "test_independent_process_hard_crash.py"]

rows: list[dict[str, str]] = []
diffs: list[str] = []
for name in names:
    before = BEFORE / name
    rel = ("scripts/credgen/" if name in ("state.py", "credgen.py", "t08_auth_gate.py", "production_adapter.py") else "tests/credgen/") + name
    after = WS / rel
    bh, ah = sha(before), sha(after)
    status = "UNCHANGED" if bh == ah else "CHANGED"
    a, b = split(bh)
    c, d = split(ah)
    rows.append({"file": rel, "status": status, "before_p1": a, "before_p2": b, "after_p1": c, "after_p2": d})
    if status == "CHANGED":
        left = before.read_text(encoding="utf-8").splitlines(keepends=True)
        right = after.read_text(encoding="utf-8").splitlines(keepends=True)
        diffs.append("=== " + rel + " ===")
        diffs.extend(difflib.unified_diff(left, right, fromfile="BEFORE/" + name, tofile="AFTER/" + rel))

for name in new_names:
    rel = ("tests/credgen/" if name.startswith("test_") or name == "hardcrash_worker.py" else "scripts/credgen/") + name
    p = WS / rel
    h = sha(p)
    c, d = split(h)
    rows.append({"file": rel, "status": "NEW", "before_p1": "", "before_p2": "", "after_p1": c, "after_p2": d})

with (AUDIT / "evidence" / "DIFF_SCOPE_SUMMARY.csv").open("w", newline="", encoding="utf-8") as f:
    w = csv.DictWriter(f, fieldnames=list(rows[0].keys()))
    w.writeheader()
    w.writerows(rows)

(AUDIT / "evidence" / "AUDIT_DIFF_current_vs_before.diff").write_text("\n".join(diffs) + "\n", encoding="utf-8")

changed = sorted(r["file"] for r in rows if r["status"] == "CHANGED")
unchanged = sorted(r["file"] for r in rows if r["status"] == "UNCHANGED")
new = sorted(r["file"] for r in rows if r["status"] == "NEW")
print("CHANGED", len(changed), changed)
print("UNCHANGED", len(unchanged))
print("NEW", len(new), new)
print("EXPECTED_SCOPE", "PASS" if changed == ["scripts/credgen/credgen.py", "scripts/credgen/state.py"] and len(unchanged) == 8 and len(new) == 2 else "FAIL")
