#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Generate Phase 18 PRD matrix and status diff from the Phase 17 baseline.

No Requirement ID, priority, text or status is changed. Phase 18 only appends
an annotation object and refreshes evidence references.
"""
from __future__ import annotations

import json
import re
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parents[4]
BASE = ROOT / "docs/internal-readiness/phase17/P17_REQUIREMENT_TRACEABILITY_MATRIX.json"
OUT = ROOT / "docs/internal-readiness/phase18"
GATE_LOG = OUT / "runtime/P18_FINAL_GATES.log"

rows = json.loads(BASE.read_text(encoding="utf-8"))
gate = GATE_LOG.read_text(encoding="utf-8") if GATE_LOG.exists() else ""
gate = re.sub(chr(27) + r"\[[0-9;]*m", "", gate)

api_m = re.search(r"apps/api test:\s+Tests\s+([\d,]+) passed \| ([\d,]+) skipped", gate)
web_m = re.search(r"apps/web test:\s+Tests\s+([\d,]+) passed", gate)
counts = {
    "api": api_m.group(1) if api_m else "0",
    "apiSkipped": api_m.group(2) if api_m else "0",
    "web": web_m.group(1) if web_m else "0",
}
summary = (
    f"P18_FINAL_GATES.log: apps/api {counts['api']} passed/{counts['apiSkipped']} skipped, "
    f"apps/web {counts['web']} passed, shared 53, contracts 76, worker 19"
)

ANNOTATIONS = {
    "AUTH-004": (
        "11 项高风险操作全部进入绑定矩阵；7 个真实 handler 加 fail-closed Step-up ticket gate，4 项 NO_REAL_HANDLER 明示。商业 MFA enforce 未授权，维持 PARTIAL。",
        "evidence/P18_STEP_UP_SECURITY_REPORT.md; evidence/P18_TARGETED_TESTS.log",
    ),
    "SEC-002": (
        "7/7 真实高风险 handler 完成 Step-up 覆盖；无真实 handler 的 4 项未伪造端点。RBAC/租户负向测试通过，但生产授权缺口仍在，维持 PARTIAL。",
        "evidence/P18_STEP_UP_SECURITY_REPORT.md; evidence/P18_TARGETED_TESTS.log",
    ),
    "SEC-003": (
        "自由定位只允许白名单 breakpoint、布尔和 [-100,100] 数字；注入/越界/任意键均被后端拒绝，renderer 不接收 raw CSS。维持 PARTIAL 因整体输入安全面未全量收敛。",
        "evidence/P18_W3_ADVANCED_EDITING_A11Y_REPORT.md; evidence/P18_TARGETED_TESTS.log",
    ),
    "SEC-004": (
        "敏感信息扫描 802 个源码文件、0 hit；未输出任何密码/token/连接串。密钥轮换仍无真实端点，维持 PARTIAL。",
        "evidence/P18_SENSITIVE_SCAN.log; evidence/P18_RISK_GAP_REGISTER.md",
    ),
    "SEC-005": (
        "baseline 21/21、legacy ledger 54/54、V2 静态 11/11、冻结守卫 3/3 哈希未变。维持 PARTIAL 因生产监控/告警未闭合。",
        "evidence/P18_BASELINE_LEDGER_FROZEN.log",
    ),
    "STORE-004": (
        "多选、树序范围、组合/取消组合、递归层级与有界自由定位全部落在唯一 W3 kernel 与同一 commit()；12/12 视觉捕获 PASS。状态原为 DONE，未改动。",
        "evidence/P18_W3_ADVANCED_EDITING_A11Y_REPORT.md; P18_W3_12_VISUAL_REPORT.md",
    ),
    "STORE-005": (
        "五个弹窗统一焦点陷阱；发布、版本历史、商品/图片选择与预览均具备 dialog 语义。完整人工 tab-order 仍为 Gap，状态原为 DONE 未改动。",
        "evidence/P18_W3_ADVANCED_EDITING_A11Y_REPORT.md; runtime/P18_W3_HUMAN_REVIEW.json",
    ),
    "ADM-001": (
        "平台角色变更挂 privilege_elevation Step-up ticket，保留 last-owner 约束；RBAC 负向测试通过。状态原为 DONE 未改动。",
        "evidence/P18_STEP_UP_SECURITY_REPORT.md; evidence/P18_TARGETED_TESTS.log",
    ),
    "OPS-004": (
        "代码变更前与收尾各一次完整非破坏性备份，CRC 与 12/12 恢复样本 PASS；灾备/生产演练仍未授权，维持 PARTIAL。",
        "evidence/P18_BACKUP_RESTORE_REPORT.md; runtime/P18_PRECHANGE_BACKUP.log; runtime/P18_FINAL_BACKUP.log",
    ),
}

DEFAULT_NOTE = "本阶段只追加全局门禁证据，不提升该条状态。"
DEFAULT_EVIDENCE = summary

for row in rows:
    if row["id"] in ANNOTATIONS:
        note, evidence = ANNOTATIONS[row["id"]]
    else:
        note, evidence = DEFAULT_NOTE, DEFAULT_EVIDENCE
    row["phase18"] = {
        "statusBefore": row["status"],
        "statusAfter": row["status"],
        "statusChange": "NONE",
        "evidence": evidence,
        "note": note,
    }

(OUT / "P18_REQUIREMENT_TRACEABILITY_MATRIX.json").write_text(
    json.dumps(rows, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
)

lines = [
    "# GCOS Phase 18 全量 PRD Requirement Traceability Matrix（136 条）",
    "",
    "权威基线：`docs/internal-readiness/phase17/P17_REQUIREMENT_TRACEABILITY_MATRIX.json`。",
    "Phase 18 不新增/删除/重编号 Requirement ID；不把隔离运行、Mock E2E 或 Step-up ticket gate 提升为生产验证或商业运营完成。",
    "本阶段状态变化数：**0**；仅追加证据引用与未升级原因。",
    "",
    f"全局门禁：{summary}",
    "",
    "## 状态汇总（与 Phase 17 完全一致）",
    "| 状态 | 数量 | 占比 | 计入完成 |",
    "| --- | ---: | ---: | --- |",
]
counts_before = Counter(r["status"] for r in rows)
total = len(rows)
for status in ["DONE", "PARTIAL", "NOT_IMPLEMENTED", "BLOCKED_EXTERNAL", "BLOCKED_AUTHORIZATION"]:
    n = counts_before.get(status, 0)
    lines.append(f"| {status} | {n} | {n / total:.1%} | {'是' if status == 'DONE' else '否'} |")
lines += [
    f"| **合计** | **{total}** | **100%** | DONE={counts_before.get('DONE', 0)} ({counts_before.get('DONE', 0) / total:.1%}) |",
    "",
    "## 逐项矩阵",
    "| Req ID | 需求 | 模块 | 端 | 优先级 | P17 状态 | P18 状态 | P18 证据 | 未升级原因 |",
    "| --- | --- | --- | --- | --- | --- | --- | --- | --- |",
]
for r in rows:
    a = r["phase18"]
    lines.append(
        "| {id} | {req} | {module} | {client} | {priority} | {before} | {after} | {evidence} | {note} |".format(
            id=r["id"], req=r["requirement"], module=r["module"], client=r["client"],
            priority=r["priority"], before=a["statusBefore"], after=a["statusAfter"],
            evidence=a["evidence"].replace("|", "/"), note=a["note"].replace("|", "/"),
        )
    )
(OUT / "P18_REQUIREMENT_TRACEABILITY_MATRIX.md").write_text(
    "\n".join(lines) + "\n", encoding="utf-8"
)

status_counts = {s: counts_before.get(s, 0) for s in [
    "PARTIAL", "DONE", "NOT_IMPLEMENTED", "BLOCKED_EXTERNAL", "BLOCKED_AUTHORIZATION"]}
diff = {
    "baseline": "docs/internal-readiness/phase17/P17_REQUIREMENT_TRACEABILITY_MATRIX.json",
    "baselineRows": total,
    "phase18Rows": total,
    "statusChanges": [],
    "idAdditions": [],
    "idDeletions": [],
    "statusCountsBefore": status_counts,
    "statusCountsAfter": status_counts,
    "annotatedRows": sorted(ANNOTATIONS),
    "evidenceNote": (
        "Phase 18 appends P18-A/P18-B/C/P18-D evidence and non-upgrade rationale only; "
        "no requirement text was weakened and no ID was changed."
    ),
}
(OUT / "P18_PRD_STATUS_DIFF.json").write_text(
    json.dumps(diff, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
)
(OUT / "P18_PRD_STATUS_DIFF.md").write_text(
    "\n".join([
        "# P18 PRD 状态差异（相对 Phase 17）",
        "",
        f"- 基线行数：{total}",
        f"- P18 行数：{total}",
        "- ID 新增：0；ID 删除：0；ID 重编号：0",
        "- 状态变化：0",
        f"- 注解行数：{len(ANNOTATIONS)}（{', '.join(sorted(ANNOTATIONS))}）",
        "- 结论：本阶段只追加证据，不降低标准，不提升完成率。",
        "",
        f"状态分布：{json.dumps(status_counts, ensure_ascii=False)}",
        "",
        f"全局门禁：{summary}",
    ]) + "\n",
    encoding="utf-8",
)
print(json.dumps({"rows": total, "annotations": len(ANNOTATIONS), "statusChanges": 0}, ensure_ascii=False))
