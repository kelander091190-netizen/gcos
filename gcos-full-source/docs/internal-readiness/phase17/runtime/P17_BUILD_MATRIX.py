#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""P17-F: derive the Phase 17 matrix from the authoritative Phase 16 baseline.

No Requirement ID is added, deleted, renumbered or upgraded without full
implementation + evidence. Phase 17 only appends evidence/notes; the status
column is asserted byte-identical to Phase 16.
"""
from __future__ import annotations

import json
from collections import Counter
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[3]
P16 = ROOT / "docs/internal-readiness/phase16/P16_REQUIREMENT_TRACEABILITY_MATRIX.json"
OUT = ROOT / "docs/internal-readiness/phase17"

BASE = "docs/internal-readiness/phase17/"
GATE = "P17_GATE_TEST.log (946 passed/171 skipped), P17_GATE_STATIC.log, P17_GATE_BUILD.log"
E2E = "P17_BROWSER_E2E_SUMMARY.json PASS (buyer 11, merchant 14, platform 16; 0 5xx)"

UPDATES: dict[str, tuple[str, str]] = {
    "AUTH-002": (f"{BASE}evidence/P17_P0_ACCOUNT_SECURITY_REPORT.md; {BASE}runtime/P17_GATE_TEST.log: phase17-security.test.ts 9/9",
                 "Token delivery is now fail-closed (development + explicit literal flag only); production HTTP response never carries a usable token. 生产邮件投递仍未授权，维持 PARTIAL。"),
    "AUTH-004": (f"{BASE}evidence/P17_P0_ACCOUNT_SECURITY_REPORT.md; {BASE}evidence/P17_P1_SECURITY_REPORT.md; phase17-security.test.ts",
                 "MFA 恢复邮件令牌哈希校验、真实角色枚举与 legal_hold_release step-up 声明已修复并有负向测试；商业 enforce 未授权，维持 PARTIAL。"),
    "AUTH-005": (f"{BASE}evidence/P17_P0_ACCOUNT_SECURITY_REPORT.md; phase17-security.test.ts",
                 "密码重置令牌仅在显式开发模拟下本地交付，生产 fail-closed；生产邮件链路未授权，维持 PARTIAL。"),
    "SEC-002": (f"{BASE}evidence/P17_P1_SECURITY_REPORT.md; {BASE}runtime/P17_GATE_TEST.log (RBAC/跨租户负向)",
                "Provider 权威状态服务端覆盖、onboarding 权限位与退款 tenant 校验已修复；Provider 权威回查仍依赖外部，维持 PARTIAL。"),
    "SEC-004": (f"{BASE}evidence/P17_P0_ACCOUNT_SECURITY_REPORT.md; {BASE}evidence/P17_SENSITIVE_SCAN.log",
                "一次性令牌仅存摘要且实例化交付边界，敏感扫描 0 hit；Provider 状态模型仍待外部确认，维持 PARTIAL。"),
    "TEN-004": (f"{BASE}evidence/P17_P1_SECURITY_REPORT.md; phase1-cross-module.test.ts / provider-foundation.test.ts",
                "onboarding 权限位映射到 DB 矩阵已有角色、跨租户负向测试通过；团队细粒度 RBAC 仍未完整，维持 PARTIAL。"),
    "ONB-003": (f"{BASE}evidence/P17_P1_SECURITY_REPORT.md; provider-foundation.test.ts",
                "客户端提交的 Provider 权威状态被服务端覆盖为未验证值；真实 Provider/Sandbox 仍为阻塞项，维持 BLOCKED_EXTERNAL。"),
    "PAY-008": (f"{BASE}evidence/P17_P1_SECURITY_REPORT.md; {BASE}evidence/P17_BROWSER_E2E_SUMMARY.json; refund-legacy-snapshot.test.ts",
                "平台退款 tenant 归属校验、历史退款快照安全降级与三端浏览器 E2E 通过；真实 Provider 退款未授权，维持 PARTIAL。"),
    "ORD-009": (f"{BASE}evidence/P17_BROWSER_E2E_SUMMARY.json; {BASE}evidence/P17_BROWSER_buyer.evidence.json",
                "Buyer 退款入口在真实 Edge 通过浏览器操作验证（Mock/隔离 PG16）；真实 Provider 售后未闭合，维持 PARTIAL。"),
    "ADM-005": (f"{BASE}evidence/P17_BROWSER_platform.evidence.json; {BASE}evidence/P17_MIGRATION_0042.evidence.log",
                "平台 risk/ledger/reconciliation 500 已通过 DEFINER 只读 reader 与退款历史数据兼容修复；运营看板完整度仍 PARTIAL。"),
    "STORE-004": (f"{BASE}evidence/P17_W3_RESPONSIVE_A11Y_REPORT.md; phase17-responsive.test.ts",
                  "props.responsive 已参与唯一 renderer 输出，多断点与键盘/Modal a11y 有回归；多选/组合/自由定位仍 PARTIAL。"),
    "STORE-005": (f"{BASE}evidence/P17_W3_RESPONSIVE_A11Y_REPORT.md; {BASE}evidence/P17_BROWSER_E2E_SUMMARY.json",
                  "保存/预览/公开发布链路在隔离环境经浏览器验证；生产发布未授权，状态不变。"),
    "CMS-001": (f"{BASE}evidence/P17_W3_RESPONSIVE_A11Y_REPORT.md",
                "W3 静态站点视觉与可访问性缺口已补；PRD 0.3 高级 CMS 工作流仍为 P0.5 授权降级，维持 BLOCKED_AUTHORIZATION。"),
    "CMS-002": (f"{BASE}evidence/P17_W3_RESPONSIVE_A11Y_REPORT.md",
                "多语言静态页面回归通过；CMS 高级工作流未授权，维持 BLOCKED_AUTHORIZATION。"),
    "CMS-003": (f"{BASE}evidence/P17_W3_RESPONSIVE_A11Y_REPORT.md",
                "公告/维护页面静态渲染回归通过；CMS 高级工作流未授权，维持 BLOCKED_AUTHORIZATION。"),
    "BUY-001": (E2E, "公开店铺访问在真实 Edge 通过浏览器操作验证；不改变既有 DONE 判定，不扩展到生产验证。"),
    "BUY-003": (E2E, "Cart/Quote/Checkout 与 Mock 支付在隔离环境浏览器 E2E PASS；状态维持 DONE。"),
    "BUY-004": (E2E, "报价与费用主价展示在真实浏览器 E2E 覆盖；状态维持 DONE。"),
    "BUY-007": (E2E, "订单创建与防重复提交在隔离环境浏览器 E2E 覆盖；状态维持 DONE。"),
    "ORD-006": (E2E, "数字权益交付在买家浏览器 E2E 中可见；状态维持 DONE。"),
}
ALL_EVIDENCE = f"{GATE}; {E2E}; {BASE}evidence/P17_BASELINE_LEDGER_FROZEN.log"


def main() -> None:
    baseline = json.loads(P16.read_text(encoding="utf-8"))
    ids = [r["id"] for r in baseline]
    if len(ids) != 136 or len(set(ids)) != 136:
        raise SystemExit("P16 baseline is not 136 unique Requirement IDs")
    rows = []
    for r in baseline:
        row = json.loads(json.dumps(r, ensure_ascii=False))
        before = row["status"]
        if row["id"] in UPDATES:
            evidence, note = UPDATES[row["id"]]
            row["evidence"] = (row.get("evidence") or "无") + "；P17: " + evidence
            row["phase17"] = {"statusBefore": before, "statusAfter": before, "statusChange": "NONE", "evidence": evidence, "note": note}
        else:
            row["phase17"] = {"statusChange": "NONE", "evidence": ALL_EVIDENCE, "note": "本阶段未改变该条状态；全局门禁用以复核未回归。"}
        if row["status"] != before:
            raise SystemExit("status changed: " + row["id"])
        rows.append(row)

    (OUT / "P17_REQUIREMENT_TRACEABILITY_MATRIX.json").write_text(
        json.dumps(rows, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    before_stat = Counter(r["status"] for r in baseline)
    after_stat = Counter(r["status"] for r in rows)
    if before_stat != after_stat:
        raise SystemExit("status counts changed")
    md = []
    md.append("# GCOS Phase 17 全量 PRD Requirement Traceability Matrix（136 条）")
    md.append("")
    md.append("权威基线：`docs/internal-readiness/phase16/P16_REQUIREMENT_TRACEABILITY_MATRIX.json`。")
    md.append("Phase 17 不新增/删除/重编号 Requirement ID；不把隔离运行或 Mock E2E 提升为生产验证或商业运营完成。")
    md.append("本阶段状态变化数：**0**；仅追加证据引用与未升级原因。")
    md.append("")
    md.append("## 状态汇总（与 Phase 16 完全一致）")
    md.append("| 状态 | 数量 | 占比 | 计入完成 |")
    md.append("| --- | ---: | ---: | --- |")
    order = ["DONE", "PARTIAL", "NOT_IMPLEMENTED", "BLOCKED_EXTERNAL", "BLOCKED_AUTHORIZATION", "NOT_VERIFIED"]
    for s in order:
        n = after_stat.get(s, 0)
        md.append(f"| {s} | {n} | {n / len(rows) * 100:.1f}% | {'是' if s == 'DONE' else '否'} |")
    md.append(f"| **合计** | **{len(rows)}** | **100%** | DONE={after_stat.get('DONE', 0)} ({after_stat.get('DONE', 0) / len(rows) * 100:.1f}%) |")
    md.append("")
    md.append("## 逐项矩阵")
    md.append("| Req ID | 需求 | 模块 | 端 | 优先级 | P16 状态 | P17 状态 | 测试/证据（P17 追加） | 未升级原因 |")
    md.append("| --- | --- | --- | --- | --- | --- | --- | --- | --- |")
    def cell(s: object) -> str:
        return str(s or "—").replace("|", "\\|").replace("\n", " ")[:160]
    for r in rows:
        p17 = r["phase17"]
        md.append("| " + " | ".join([
            r["id"], cell(r["requirement"]), cell(r["module"]), str(r["client"]), str(r.get("priority", "")),
            str(p17.get("statusBefore", r["status"])), str(r["status"]), cell(p17["evidence"]), cell(p17["note"]),
        ]) + " |")
    md.append("")
    md.append("## 独立复核口径")
    md.append("- 136 条 ID 与 Phase 16 逐字一致；状态计数逐项一致。")
    md.append("- 任何状态提升都必须同时满足完整源码实现与真实证据；本阶段没有满足升级条件的条目。")
    md.append("- `DONE` 不等于生产验证或商业运营完成；生产/真实 Provider/资金/身份资料仍未授权。")
    (OUT / "P17_REQUIREMENT_TRACEABILITY_MATRIX.md").write_text("\n".join(md) + "\n", encoding="utf-8")

    diff = {
        "baseline": "docs/internal-readiness/phase16/P16_REQUIREMENT_TRACEABILITY_MATRIX.json",
        "baselineRows": len(baseline),
        "phase17Rows": len(rows),
        "statusChanges": [],
        "idAdditions": [],
        "idDeletions": [],
        "statusCountsBefore": dict(before_stat),
        "statusCountsAfter": dict(after_stat),
        "annotatedRows": [rid for rid in UPDATES if rid in ids],
        "evidenceNote": "Phase 17 only appends evidence and non-upgrade rationale; no requirement text was weakened.",
    }
    (OUT / "P17_PRD_STATUS_DIFF.json").write_text(json.dumps(diff, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    dd = ["# P17 PRD 状态变化记录", "", "- 基线：Phase 16 136 条 Requirement ID。", "- 状态变化：**0**（无 DONE/PARTIAL/BLOCKED 互转）。",
          "- ID 增删/重编号：**0**。", f"- 追加 Phase 17 证据与未升级说明：**{len(UPDATES)}** 条。", "",
          "| Req ID | P16 | P17 | 变化 |", "| --- | --- | --- | --- |"]
    for rid in UPDATES:
        if rid in ids:
            dd.append(f"| {rid} | {next(r['status'] for r in baseline if r['id'] == rid)} | {next(r['status'] for r in rows if r['id'] == rid)} | NONE |")
    dd.extend(["", "判定：`PRD_TRACEABILITY: PASS`（矩阵一致、状态未被不当抬升）；完成率维持 51/136 = 37.5%。"])
    (OUT / "P17_PRD_STATUS_DIFF.md").write_text("\n".join(dd) + "\n", encoding="utf-8")
    print(json.dumps({"rows": len(rows), "statusChanges": 0, "annotated": len(UPDATES), "counts": dict(after_stat)}, ensure_ascii=False))


if __name__ == "__main__":
    main()
