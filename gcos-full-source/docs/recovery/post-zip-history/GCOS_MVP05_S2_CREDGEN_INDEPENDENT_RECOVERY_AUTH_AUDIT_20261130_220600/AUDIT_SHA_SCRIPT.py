"""独立审计 SHA 重算脚本：只读业务文件，只写本审计目录证据。"""

from __future__ import annotations

import csv
import hashlib
import pathlib

AUDIT = pathlib.Path(__file__).resolve().parent
ROOT = AUDIT.parents[3]
SOURCE_CSV = ROOT / "docs/recovery/post-zip-history/GCOS_MVP05_S2_CREDGEN_RECOVERY_AUTH_REPAIR_20261130_213200/GCOS_MVP05_S2_CREDGEN_RECOVERY_AUTH_SHA256.csv"
OUT_CSV = AUDIT / "GCOS_MVP05_S2_CREDGEN_INDEPENDENT_RECOVERY_AUTH_SHA256_V2.csv"
FROZEN_OUT = AUDIT / "FROZEN_BASELINE_CHECK_V2.txt"


def sha256(path: pathlib.Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def split(value: str) -> tuple[str, str]:
    return value[:32].upper(), value[32:].upper()


def main() -> None:
    rows = []
    mismatch = 0
    with SOURCE_CSV.open("r", encoding="utf-8-sig", newline="") as handle:
        for item in csv.DictReader(handle):
            rel = item["relative_path"]
            path = ROOT / rel
            expected = (item["sha256_part1"] + item["sha256_part2"]).upper()
            actual = sha256(path).upper()
            a1, a2 = split(actual)
            e1, e2 = split(expected)
            result = "MATCH" if actual == expected else "MISMATCH"
            if result == "MISMATCH":
                mismatch += 1
            rows.append((rel, e1, e2, a1, a2, result))
    with OUT_CSV.open("w", encoding="utf-8", newline="") as handle:
        writer = csv.writer(handle, lineterminator="\n")
        writer.writerow(("relative_path", "expected_part1", "expected_part2", "actual_part1", "actual_part2", "result"))
        writer.writerows(rows)

    frozen = (
        (
            "D-21~D-24 主决策包",
            "docs/recovery/post-zip-history/GCOS_MVP05_S2_CREDENTIAL_FOUNDER_DECISION_PACKAGE_001/GCOS_MVP05_S2_CREDENTIAL_FOUNDER_DECISION_PACKAGE_001.md",
            "5B4F281008B720457B1AC828F0EFFD8B",
            "B8CD8E65DF06605340AC44C3C66D9630",
        ),
        (
            "DL-01",
            "docs/recovery/post-zip-history/GCOS_MVP05_S2_CREDENTIAL_FOUNDER_DECISION_PACKAGE_001/GCOS_MVP05_S2_CREDENTIAL_DECISION_SHA256.csv",
            "33227F8354891CF6CE31FC03390EB9E1",
            "23C08A1FD5C184AD702D8D0716A273A7",
        ),
        (
            "D-21 保护脚本",
            "D21_FILE_PROTECTION_AUDIT/gcos_d21_integrity.py",
            "4F28AA225407010344CAC6DAA2593D57",
            "50EEF73CAAA08C4BA60FC2A1179A7369",
        ),
    )
    lines = [
        "# 冻结文件完整性核对结果（独立审计）",
        "",
        "口径：实际读取文件并重算 SHA-256；哈希按 32+32 分段记录。",
        "",
    ]
    for label, rel, e1, e2 in frozen:
        actual = sha256(ROOT / rel).upper()
        a1, a2 = split(actual)
        result = "MATCH" if actual == (e1 + e2) else "MISMATCH"
        lines.extend([
            f"- {label}: `{rel}`",
            f"  - 期望：`{e1}` + `{e2}`",
            f"  - 实际：`{a1}` + `{a2}`",
            f"  - 结果：{result}",
            "",
        ])
    lines.append(f"结论：修复 SHA 清单共 {len(rows)} 行；MISMATCH={mismatch}。")
    FROZEN_OUT.write_text("\n".join(lines) + "\n", encoding="utf-8")
    print(f"REPAIR_SHA_ROWS={len(rows)} MISMATCH={mismatch}")
    print("FROZEN_CHECK_WRITTEN=" + str(FROZEN_OUT))


if __name__ == "__main__":
    main()
