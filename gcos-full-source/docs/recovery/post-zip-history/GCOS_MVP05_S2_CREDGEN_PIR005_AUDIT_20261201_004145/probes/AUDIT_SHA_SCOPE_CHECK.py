from __future__ import annotations

import csv
import hashlib
import re
from pathlib import Path

AUDIT = Path(__file__).resolve().parents[1]
WS = Path(r"<AUTHORITY_WORKSPACE>")
REPAIR = WS / "docs/recovery/post-zip-history/GCOS_MVP05_S2_CREDGEN_W6_HC_REPAIR_005_20261201_001302"
PIR004 = WS / "docs/recovery/post-zip-history/GCOS_MVP05_S2_CREDGEN_PIR004_INDEPENDENT_AUDIT_20261130_234212"
BEFORE = REPAIR / "baseline_before_repair005"


def sha(p: Path) -> str:
    return hashlib.sha256(p.read_bytes()).hexdigest().upper()


def parts(value: str) -> tuple[str, str]:
    return value[:32], value[32:]


def read_rows(path: Path) -> list[dict[str, str]]:
    with path.open(newline="", encoding="utf-8") as f:
        return list(csv.DictReader(f))


def write_rows(path: Path, rows: list[dict[str, str]]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=list(rows[0].keys()))
        w.writeheader()
        w.writerows(rows)


def check(rows: list[dict[str, str]], resolver, out_path: Path) -> tuple[int, int]:
    out: list[dict[str, str]] = []
    ok = 0
    for row in rows:
        rel = row["relative_path"]
        a, b = parts(row["sha256_part1"] + row["sha256_part2"])
        expected = a + b
        try:
            p = resolver(rel)
            actual = sha(p)
            result = "MATCH" if actual == expected else "MISMATCH"
            shown = str(p)
        except Exception as exc:
            actual = ""
            result = "ERROR:" + type(exc).__name__
            shown = "UNRESOLVED:" + rel
        if result == "MATCH":
            ok += 1
        aa, ab = parts(actual)
        out.append({
            "declared_path": rel,
            "resolved_path": shown,
            "expected_part1": a,
            "expected_part2": b,
            "actual_part1": aa,
            "actual_part2": ab,
            "result": result,
        })
    write_rows(out_path, out)
    return ok, len(out)


def resolve_final(rel: str) -> Path:
    if rel.startswith("scripts/") or rel.startswith("tests/"):
        return WS / rel
    if rel.startswith("docs/..."):
        return REPAIR / Path(rel).name
    return REPAIR / rel


def resolve_baseline(rel: str) -> Path:
    return BEFORE / Path(rel).name


def strip_suffix(rel: str) -> str:
    return re.sub(r" \((BEFORE|AFTER)\)$", "", rel)


def resolve_before_after(rel: str) -> Path:
    clean = strip_suffix(rel)
    if rel.endswith(" (BEFORE)"):
        return BEFORE / Path(clean).name
    return WS / clean


def resolve_pir004(rel: str) -> Path:
    if rel.startswith("audit_snapshot/"):
        return PIR004 / "audit_snapshot" / Path(rel).name
    return PIR004 / rel


final_rows = read_rows(REPAIR / "FINAL_SHA256.csv")
baseline_rows = read_rows(REPAIR / "BASELINE_BEFORE_REPAIR005.csv")
before_after_rows = read_rows(REPAIR / "BEFORE_AFTER_SHA256.csv")
pir_rows = read_rows(PIR004 / "INDEPENDENT_AUDIT_SHA256.csv")

summary: list[dict[str, str]] = []
for name, rows, resolver in [
    ("FINAL_SHA256.csv", final_rows, resolve_final),
    ("BASELINE_BEFORE_REPAIR005.csv", baseline_rows, resolve_baseline),
    ("BEFORE_AFTER_SHA256.csv", before_after_rows, resolve_before_after),
    ("PIR004_INDEPENDENT_AUDIT_SHA256.csv", pir_rows, resolve_pir004),
]:
    ok, total = check(rows, resolver, AUDIT / "evidence" / (name.replace(".csv", "_CHECK.csv")))
    summary.append({"manifest": name, "ok": str(ok), "total": str(total), "result": "PASS" if ok == total else "FAIL"})

frozen_text = (REPAIR / "FROZEN_BASELINE_CHECK.txt").read_text(encoding="utf-8")
frozen_rows: list[dict[str, str]] = []
for line in frozen_text.splitlines():
    m = re.match(r"^- (.+): MATCH ([0-9A-F]{32}) \+ ([0-9A-F]{32})$", line.strip())
    if not m:
        continue
    rel, a, b = m.groups()
    p = WS / rel
    actual = sha(p)
    result = "MATCH" if actual == a + b else "MISMATCH"
    aa, ab = parts(actual)
    frozen_rows.append({
        "declared_path": rel,
        "expected_part1": a,
        "expected_part2": b,
        "actual_part1": aa,
        "actual_part2": ab,
        "result": result,
    })
write_rows(AUDIT / "evidence" / "FROZEN_BASELINE_CHECK_AUDIT.csv", frozen_rows)
summary.append({
    "manifest": "FROZEN_BASELINE_CHECK.txt",
    "ok": str(sum(r["result"] == "MATCH" for r in frozen_rows)),
    "total": str(len(frozen_rows)),
    "result": "PASS" if all(r["result"] == "MATCH" for r in frozen_rows) else "FAIL",
})
write_rows(AUDIT / "evidence" / "SHA_SCOPE_SUMMARY.csv", summary)

print("SUMMARY")
for row in summary:
    print(row["manifest"], row["ok"], row["total"], row["result"])
