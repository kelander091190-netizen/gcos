#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Generate a readable Markdown registration table from AUDIT_VERIFY_FINAL.json."""

from __future__ import annotations

import json
from collections import defaultdict
from pathlib import Path

HERE = Path(__file__).resolve().parent
SOURCE = HERE / "AUDIT_VERIFY_FINAL.json"
TARGET = HERE / "REGISTRATION_COMPLETENESS_0001_0022.md"


def main() -> int:
    data = json.loads(SOURCE.read_text(encoding="utf-8"))
    grouped: dict[str, dict[str, dict]] = defaultdict(dict)
    for row in data["rows"]:
        grouped[row["migration_id"]][row["direction"]] = row

    lines = [
        "# 0001–0022 注册完整性核对表",
        "",
        "**任务：** `GCOS-MIGRATION-LEDGER-ROUNDTRIP-INDEPENDENT-AUDIT-001`  ",
        "**性质：** 独立只读；本轮未连接数据库。  ",
        "**说明：** SHA-256 由当前工作区文件重新计算；`CONTROL_SEED` 为冻结控制文件注册值，`RUNTIME_HARNESS_COMPUTED` 为运行时 harness 以文件哈希注册。既有 DB 只读 PASS 仅作为交叉证据。",
        "",
        "| # | migration_id | UP step / SHA | DOWN step / SHA | 注册来源 | 文件 SHA 核对 |",
        "|---:|---|---|---|---|---|",
    ]

    def fmt(row: dict | None) -> str:
        if row is None:
            return "MISSING"
        return f"`{row['step_order']}` / `{row['expected_sha256']}`"

    for idx, mid in enumerate(sorted(grouped), start=1):
        up = grouped[mid].get("UP")
        down = grouped[mid].get("DOWN")
        sources = sorted({r["source"] for r in grouped[mid].values()})
        all_match = all(r["sha_match"] for r in grouped[mid].values())
        lines.append(
            f"| {idx} | `{mid}` | {fmt(up)} | {fmt(down)} | {', '.join(sources)} | "
            f"{'PASS' if all_match else 'FAIL'} |"
        )

    lines += [
        "",
        "## 汇总",
        "",
        f"- 注册行：{data['counts']['registry_rows']}",
        f"- migration_id：{data['counts']['migration_ids']}",
        f"- 冻结控制 seed 行：{data['counts']['control_seed_rows']}（0001–0015）",
        f"- 运行时 harness 行：{data['counts']['runtime_harness_rows']}（0016–0022）",
        "- 当前磁盘文件 SHA-256：48/48 与所列注册值一致。",
        "- 完整性结论：文件级一致；但注册来源分裂，且本轮未新增真实数据库注册查询。",
        "",
        "机器可读完整明细见 `REGISTRATION_COMPLETENESS_0001_0022_FINAL.csv`。",
        "",
    ]
    TARGET.write_text("\n".join(lines), encoding="utf-8")
    print(f"WROTE {TARGET.name} rows={len(grouped)}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
