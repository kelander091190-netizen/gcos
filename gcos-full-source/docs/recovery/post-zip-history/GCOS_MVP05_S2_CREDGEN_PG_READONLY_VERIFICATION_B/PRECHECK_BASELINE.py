from __future__ import annotations

import csv
import hashlib
import subprocess
from datetime import datetime, timedelta, timezone
from pathlib import Path

WORKSPACE = Path(r"<AUTHORITY_WORKSPACE>")
OUT = WORKSPACE / "docs/recovery/post-zip-history/GCOS_MVP05_S2_CREDGEN_PG_READONLY_VERIFICATION_B"
PIR_FROZEN = WORKSPACE / "docs/recovery/post-zip-history/GCOS_MVP05_S2_CREDGEN_PIR005_AUDIT_20261201_004145/evidence/FROZEN_BASELINE_CHECK_AUDIT.csv"
REPAIR_FINAL = WORKSPACE / "docs/recovery/post-zip-history/GCOS_MVP05_S2_CREDGEN_W6_HC_REPAIR_005_20261201_001302/FINAL_SHA256.csv"
A_STAGE_MANIFEST = WORKSPACE / "docs/recovery/post-zip-history/GCOS_MVP05_S2_CREDGEN_PYTHON_ENV_PREP_001/SHA256SUMS.txt"


def sha256(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest().upper()


def split_hash(value: str) -> tuple[str, str]:
    value = value.upper()
    return value[:32], value[32:]


def git_head() -> tuple[str, str]:
    try:
        proc = subprocess.run(
            ["git", "-C", str(WORKSPACE), "rev-parse", "--verify", "HEAD"],
            capture_output=True,
            text=True,
            check=False,
        )
    except FileNotFoundError:
        return "UNAVAILABLE", "git executable not found"
    if proc.returncode != 0:
        return "UNAVAILABLE", (proc.stderr or proc.stdout).strip().replace("\n", " | ")
    return proc.stdout.strip(), ""


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    now = datetime.now(timezone(timedelta(hours=8))).isoformat(timespec="seconds")

    frozen_rows = []
    with PIR_FROZEN.open("r", encoding="utf-8-sig", newline="") as fh:
        for row in csv.DictReader(fh):
            rel = row["declared_path"]
            path = WORKSPACE / rel
            actual = sha256(path) if path.exists() else "MISSING"
            a1, a2 = split_hash(actual) if len(actual) == 64 else ("MISSING", "MISSING")
            expected = row["expected_part1"].upper() + row["expected_part2"].upper()
            result = "MATCH" if actual == expected else "MISMATCH"
            frozen_rows.append(
                [rel, row["expected_part1"], row["expected_part2"], a1, a2, result]
            )
    with (OUT / "FROZEN_BASELINE_CURRENT_V3.csv").open("w", encoding="utf-8", newline="") as fh:
        writer = csv.writer(fh)
        writer.writerow(["declared_path", "expected_part1", "expected_part2", "actual_part1", "actual_part2", "result"])
        writer.writerows(frozen_rows)

    credgen_rows = []
    with REPAIR_FINAL.open("r", encoding="utf-8-sig", newline="") as fh:
        for row in csv.DictReader(fh):
            rel = row["relative_path"]
            if not rel.startswith(("scripts/credgen/", "tests/credgen/")):
                continue
            path = WORKSPACE / rel
            actual = sha256(path) if path.exists() else "MISSING"
            a1, a2 = split_hash(actual) if len(actual) == 64 else ("MISSING", "MISSING")
            expected = row["sha256_part1"].upper() + row["sha256_part2"].upper()
            result = "MATCH" if actual == expected else "MISMATCH"
            credgen_rows.append([rel, row["sha256_part1"], row["sha256_part2"], a1, a2, result])
    with (OUT / "CREDGEN_FROZEN_CURRENT_V3.csv").open("w", encoding="utf-8", newline="") as fh:
        writer = csv.writer(fh)
        writer.writerow(["relative_path", "expected_part1", "expected_part2", "actual_part1", "actual_part2", "result"])
        writer.writerows(credgen_rows)

    a_rows = []
    for line in A_STAGE_MANIFEST.read_text(encoding="utf-8").splitlines():
        if not line or line.startswith("#"):
            continue
        expected, rel = line.split("  ", 1)
        path = A_STAGE_MANIFEST.parent / rel
        actual = sha256(path) if path.exists() else "MISSING"
        result = "MATCH" if actual.upper() == expected.upper() else "MISMATCH"
        e1, e2 = split_hash(expected)
        a1, a2 = split_hash(actual) if len(actual) == 64 else ("MISSING", "MISSING")
        a_rows.append([rel, e1, e2, a1, a2, result])
    with (OUT / "A_STAGE_MANIFEST_CURRENT_V3.csv").open("w", encoding="utf-8", newline="") as fh:
        writer = csv.writer(fh)
        writer.writerow(["relative_path", "expected_part1", "expected_part2", "actual_part1", "actual_part2", "result"])
        writer.writerows(a_rows)

    head, head_note = git_head()
    frozen_ok = all(r[-1] == "MATCH" for r in frozen_rows)
    credgen_ok = all(r[-1] == "MATCH" for r in credgen_rows)
    a_ok = all(r[-1] == "MATCH" for r in a_rows)
    summary = "\n".join(
        [
            f"EXECUTION_TIME: {now}",
            f"WORKSPACE: {WORKSPACE.as_posix()}",
            f"HEAD: {head}",
            f"HEAD_NOTE: {head_note or 'n/a'}",
            f"FROZEN_BASELINE_CHECK: {sum(r[-1] == 'MATCH' for r in frozen_rows)}/{len(frozen_rows)} {'PASS' if frozen_ok else 'FAIL'}",
            f"CREDGEN_FROZEN_CHECK: {sum(r[-1] == 'MATCH' for r in credgen_rows)}/{len(credgen_rows)} {'PASS' if credgen_ok else 'FAIL'}",
            f"A_STAGE_MANIFEST_CHECK: {sum(r[-1] == 'MATCH' for r in a_rows)}/{len(a_rows)} {'PASS' if a_ok else 'FAIL'}",
            f"OVERALL_PRECHECK: {'PASS' if frozen_ok and credgen_ok and a_ok else 'FAIL'}",
        ]
    ) + "\n"
    (OUT / "PRECHECK_SUMMARY_V3.txt").write_text(summary, encoding="utf-8")
    print(summary, end="")


if __name__ == "__main__":
    main()
