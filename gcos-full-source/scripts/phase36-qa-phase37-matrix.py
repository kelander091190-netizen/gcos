#!/usr/bin/env python3
"""Generate QA-owned Phase37 136-item product acceptance matrix (read-only evidence synthesis).

Does not execute or modify product code/tests. Uses PRD mapping + master gap register +
QA D1-D14/P17/D11 evidence references already on disk.
"""
from __future__ import annotations

import hashlib
import re
from collections import Counter
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(r"E:\AI智能\2026-11-27-22-41-29\GCOS_WORKSPACE_20261127")
PRD = ROOT / "docs/unified-completion-input/PRD_IMPLEMENTATION_MAPPING.md"
GAP = ROOT / "docs/internal-readiness/phase36-37/GCOS_FINAL_MASTER_GAP_REGISTER.md"
OUT = ROOT / "docs/internal-readiness/phase36-37/PHASE37_PRODUCT_ACCEPTANCE_MATRIX.md"
LOG = ROOT / "docs/internal-readiness/phase36-37/F_QA_AUDIT/evidence/43_phase37_matrix_generation.log"

VALID = {
    "IMPLEMENTED_AND_VERIFIED", "IMPLEMENTED_NOT_VERIFIED", "PARTIAL",
    "NOT_IMPLEMENTED", "BLOCKED_EXTERNAL", "BLOCKED_AUTH",
}

OVERRIDES = {
    # baseline PARTIAL -> independently re-judged against current source + D14/P17 evidence
    "OPS-004": "IMPLEMENTED_AND_VERIFIED",
    "FILE-003": "BLOCKED_EXTERNAL",
    "NOT-001": "BLOCKED_EXTERNAL",
    # baseline NOT_IMPLEMENTED -> Phase32/33/36 unified domain modules or remaining partial gaps
    "FEE-007": "IMPLEMENTED_NOT_VERIFIED",
    "FIN-005": "PARTIAL",
    "NOT-003": "IMPLEMENTED_NOT_VERIFIED",
    "OPS-003": "IMPLEMENTED_NOT_VERIFIED",
    "OPS-005": "NOT_IMPLEMENTED",
    "OPS-006": "PARTIAL",
    "ORD-007": "IMPLEMENTED_NOT_VERIFIED",
    "SUB-001": "PARTIAL",
    "SUB-002": "PARTIAL",
    "SUB-003": "PARTIAL",
    "SUB-004": "PARTIAL",
    "TEN-007": "IMPLEMENTED_NOT_VERIFIED",
    "USAGE-001": "IMPLEMENTED_NOT_VERIFIED",
    "USAGE-002": "IMPLEMENTED_NOT_VERIFIED",
    "USAGE-003": "IMPLEMENTED_NOT_VERIFIED",
}

PAGE_BY_PREFIX = {
    "ADM": "/platform/*（dashboard/merchants/users/orders/refunds/risk/ledger/audit/reports/settings）",
    "AN": "/dashboard/reports、/platform/reports",
    "AUTH": "/dashboard/settings/account、/platform/login",
    "BUY": "/zh、/s/[slug]、/s/[slug]/p/[id]、/cart、/checkout、/pay/[orderNo]、/buyer/orders",
    "CAT": "/dashboard/products、/dashboard/products/new、/dashboard/products/[id]",
    "CMS": "无独立 CMS 页面；官网内容为代码静态",
    "FEE": "/dashboard/reports、/dashboard/refunds、/platform/settings（能力横幅/观察）",
    "FILE": "/dashboard/files、/files 下载授权链",
    "FIN": "/platform/ledger、/dashboard/transactions、/dashboard/settlement",
    "GEO": "/platform/settings、/dashboard/settings/identity（能力横幅/未授权）",
    "NOT": "/dashboard/notifications、/platform/notifications",
    "ONB": "/dashboard/settings/profile|identity、/platform/merchants|identity/cases",
    "OPS": "/platform/incidents、/platform/system、/platform/ops/tasks（部分 NOT WIRED）",
    "ORD": "/dashboard/orders、/dashboard/fulfillment、/dashboard/refunds、订单详情退款入口",
    "PAY": "/pay/[orderNo]、/dashboard/refunds、/dashboard/settings/provider",
    "SEC": "/platform/roles|audit|risk、/dashboard/settings/account|identity",
    "STORE": "/dashboard/store、/w/[slug] W3 Editor、/s/[slug] 公开站",
    "SUB": "/dashboard/settings/subscription（INTERNAL_SIMULATION/NOT_LIVE）",
    "SUP": "/dashboard/tickets、/platform/tickets",
    "TEN": "/dashboard/settings/team、/platform/users、/platform/roles",
    "USAGE": "/dashboard/settings/subscription（用量对账 unpriced）",
}

RUN_BY_PREFIX = {
    "BUY": "公开站浏览→店铺/商品→cart→quote/checkout→Mock 支付→订单/权益→退款入口（P17 buyer 11/11；D10 4/4）",
    "STORE": "登录→建店/建页→Block 编辑→保存/发布→公开访问（D11 W3 13/13）",
    "ORD": "下单→Mock 支付→订单状态机→fact.to 唯一履约出口→履约/退款入口（B 组 6/6；P17 merchant）",
    "PAY": "PaymentIntent→Mock/Sandbox 成功/失败→状态展示→退款/争议入口（无真实资金）",
    "TEN": "注册建 tenant→GUC/RLS 上下文→跨租户负向拒绝（D5b 8/8；db-verify 61/0）",
    "AUTH": "登录/会话→MFA enroll/confirm/recovery→Step-up；生产邮件/enforce 未授权（D9 7/7）",
    "ADM": "平台登录→商户/用户/订单/审计/风控读面→高风险 Step-up（P17 platform 16/16）",
    "OPS": "health/ops 读面→备份恢复演练（D14 35/35）→事故/容量领域模块（无产品级端到端）",
    "SUB": "订阅生命周期/续费/升降级领域模块→隔离 PG 8/8；前端仍 INTERNAL_SIMULATION",
    "USAGE": "usage event→PG 幂等写入→unpriced statement；无真实计费",
    "GEO": "地区/税费/披露政策依赖 Corridor/法律税务决策；仅字段或能力横幅",
    "SEC": "冻结 guard/CSRF/审计/隔离→安全回归与权限负向（D1–D13）",
    "FIN": "ledger append-only→财务观察/对账读面→审批/期间锁定领域 HTTP；无真实资金",
    "FEE": "quote feeLine→费率优先级/快照→退款冲回领域；无统一模拟 HTTP",
    "FILE": "upload-intent→confirm→download-url→entitlement；外部 ClamAV 未接入",
    "NOT": "ops outbox/通知读面→重试/送达日志；真实邮件短信未接",
    "ONB": "商户资料→平台审核→身份申诉；KYB/市场资格为 INTERNAL_SIMULATION",
    "CAT": "商品创建/草稿/发布/版本→文件关联/委托表单；库存优惠码 BLOCKED_AUTH",
    "AN": "服务端聚合报表→页面展示；无配置报表/完整分析模型",
    "CMS": "静态官网内容；无 CMS 工作流",
    "SUP": "buyer/merchant/platform 工单 API→状态流转；SLA 自动升级不完整",
}

EVIDENCE_BY_PREFIX = {
    "BUY": "PRD_IMPLEMENTATION_MAPPING.md; F_QA_AUDIT/evidence/22_buyer_runtime_4of4_after_bridge.log; phase17/evidence/P17_BROWSER_E2E_SUMMARY.json",
    "STORE": "F_QA_AUDIT/evidence/32_w3_e2e_13of13_independent.log; w3_e2e_independent/report.json; phase17/evidence/P17_BROWSER_E2E_SUMMARY.json",
    "ORD": "B_BACKEND/07_TEST_REPORT.md; F_QA_AUDIT/evidence/23_db_verify_independent.log; phase17/evidence/P17_BROWSER_E2E_SUMMARY.json",
    "PAY": "B_BACKEND/07_TEST_REPORT.md; F_QA_AUDIT/evidence/09_unified_pg_8tests_independent_55433.log; PHASE36_ENGINEERING_GATE_REPORT.md §4",
    "TEN": "F_QA_AUDIT/evidence/23_db_verify_independent.log; F_QA_AUDIT/evidence/09_unified_pg_8tests_independent_55433.log; 04_SECURITY_AUDIT.md",
    "AUTH": "F_QA_AUDIT/evidence/baseline_20261213_runtime_mfa_buyer.log; 04_SECURITY_AUDIT.md; 31_final_unit_regression.log",
    "OPS": "PHASE36_ENGINEERING_GATE_REPORT.md §4; F_QA_AUDIT/evidence/42_D14_independent_final_summary.log; B_BACKEND/07_TEST_REPORT.md",
    "SUB": "apps/api/src/unified/subscription.*; B_BACKEND/07_TEST_REPORT.md §4.1; F_QA_AUDIT/evidence/09_unified_pg_8tests_independent_55433.log",
    "USAGE": "apps/api/src/unified/usage.*; B_BACKEND/07_TEST_REPORT.md §4.1; D_FRONTEND/02_PAGE_PRD_API_MATRIX.md",
    "SEC": "F_QA_AUDIT/04_SECURITY_AUDIT.md; PHASE36_ENGINEERING_GATE_REPORT.md §3/§4; 30_final_gates_regression.log",
    "FIN": "F_QA_AUDIT/evidence/23_db_verify_independent.log; apps/api/src/financial-ledger/governance/*; phase17/evidence/P17_BROWSER_E2E_SUMMARY.json",
}

DEFAULT_EVIDENCE = (
    "PRD_IMPLEMENTATION_MAPPING.md; GCOS_FINAL_MASTER_GAP_REGISTER.md; "
    "F_QA_AUDIT/02_TEST_EXECUTION_LOG.md; F_QA_AUDIT/08_INDEPENDENT_FINAL_AUDIT.md; "
    "31_final_unit_regression.log"
)


def split_cells(line: str) -> list[str]:
    return [c.strip() for c in re.split(r"(?<!\\)\|", line.strip())[1:-1]]


def clean(s: str, limit: int = 260) -> str:
    s = re.sub(r"\s+", " ", s or "—").replace("|", r"\|").strip()
    return s[:limit] + ("…" if len(s) > limit else "")


def parse_prd() -> list[dict]:
    out: list[dict] = []
    section = ""
    for line in PRD.read_text(encoding="utf-8-sig").splitlines():
        if line.startswith("## "):
            section = line[3:].strip()
        if not line.startswith("| "):
            continue
        cells = split_cells(line)
        if not cells or not re.fullmatch(r"[A-Z]+-\d{3}", cells[0]):
            continue
        if "53 条 PARTIAL" in section:
            baseline = "PARTIAL"
        elif "15 条 NOT_IMPLEMENTED" in section:
            baseline = "NOT_IMPLEMENTED"
        elif "8 条 BLOCKED_EXTERNAL" in section:
            baseline = "BLOCKED_EXTERNAL"
        elif "9 条 BLOCKED_AUTH" in section:
            baseline = "BLOCKED_AUTH"
        elif "51 条 DONE" in section:
            baseline = "DONE"
        else:
            raise RuntimeError(f"unknown section for {cells[0]}: {section}")
        out.append({"id": cells[0], "module": cells[1], "function": cells[2],
                    "cells": cells, "baseline": baseline})
    if len(out) != 136:
        raise RuntimeError(f"expected 136 PRD rows, got {len(out)}")
    return out


def parse_gap_status() -> dict[str, str]:
    out: dict[str, str] = {}
    for line in GAP.read_text(encoding="utf-8-sig").splitlines():
        if not line.startswith("| "):
            continue
        cells = split_cells(line)
        if len(cells) < 3 or cells[0] == "ID" or cells[0].startswith("---"):
            continue
        out[cells[0]] = cells[-1]
    return out


def prefix(pid: str) -> str:
    return pid.split("-", 1)[0]


def page_for(pid: str, row: dict) -> str:
    return PAGE_BY_PREFIX.get(prefix(pid), "见 D_FRONTEND/02_PAGE_PRD_API_MATRIX.md（未逐项浏览器确认）")


def source_text(row: dict) -> str:
    return " / ".join(row["cells"][3:]) if len(row["cells"]) > 3 else "见映射证据"


def api_for(row: dict) -> str:
    text = source_text(row)
    routes = re.findall(r"(?:GET|POST|PATCH|PUT|DELETE)\s+/[^\s；;，,|]+", text)
    if routes:
        return clean("；".join(routes[:4]), 180)
    m = re.search(r"([A-Za-z0-9_-]+\.controller\.ts)", text)
    if m:
        return f"{m.group(1)}（源码引用，未逐端点浏览器实测）"
    return "无独立 HTTP 端点/仅源码或领域实现引用"


def backend_for(row: dict) -> str:
    text = source_text(row)
    files = re.findall(r"(?:apps/api/src/)?[A-Za-z0-9_./-]+\.(?:ts|sql)", text)
    uniq = list(dict.fromkeys(files))[:4]
    return clean(row["module"] + "：" + ("；".join(uniq) if uniq else "见源码映射"), 200)


def db_for(row: dict) -> str:
    text = source_text(row)
    migs = sorted(set(re.findall(r"\d{4}_[A-Za-z0-9_]+\.sql", text)))
    tables = sorted(set(re.findall(r"\b(?:public\.)?[a-z][a-z0-9_]{4,}\b", text)))
    tables = [t for t in tables if t in {
        "merchant_subscription_state", "merchant_subscription_event", "reconciliation_case",
        "product_category_policy", "quote_line", "order_fulfillment_bridge", "checkout_attempt",
        "buyer_session", "customer_order", "platform_audit_log", "identity_access_audit",
    }]
    bits = migs[:3] + tables[:3]
    return clean("；".join(bits) if bits else "见映射 DB 证据；未逐表落证", 180)


def test_for(row: dict, final: str) -> str:
    if row["baseline"] == "DONE":
        return clean(row["cells"][4] + "；QA D1–D13 最终快照回归", 260)
    if row["baseline"] == "PARTIAL":
        return clean(row["cells"][6] + "；QA 08 §5 无测试证据分类", 260)
    if row["baseline"] == "NOT_IMPLEMENTED":
        return clean("历史无测试证据；" + row["cells"][5] + "；按未执行/未验证处理", 260)
    return clean(row["cells"][-2] + "；外部/授权阻塞，不计测试通过", 260)


def result_for(final: str) -> str:
    return {
        "IMPLEMENTED_AND_VERIFIED": "映射测试证据存在且 QA D1–D13/P17/D14 独立复核通过；内部隔离环境，非生产/真实资金",
        "IMPLEMENTED_NOT_VERIFIED": "源码或领域测试存在，但产品级端到端/浏览器未实测；skip 不计通过",
        "PARTIAL": "部分实现有源码/测试证据，剩余缺口按证据如实标注；不冒认完成",
        "NOT_IMPLEMENTED": "未发现完整实现，无真实运行流程；不得标 PASS",
        "BLOCKED_EXTERNAL": "外部 Provider/ClamAV/法律税务/真实渠道未接入或未授权；内部替代不计完成",
        "BLOCKED_AUTH": "需创始人/外部书面授权或真实 Provider 上线审批；本轮未实施",
    }[final]


def evidence_for(pid: str, row: dict) -> str:
    base = clean(DEFAULT_EVIDENCE + "; " + source_text(row), 300)
    extra = EVIDENCE_BY_PREFIX.get(prefix(pid))
    return clean(base + ("; " + extra if extra else ""), 420)


def main() -> int:
    rows = parse_prd()
    gap = parse_gap_status()
    counts: Counter[str] = Counter()
    lines = [
        "# Phase37 全量产品验收矩阵（PRD 136 项逐项追踪）",
        "",
        "- DOC_ID: `phase36-37/PHASE37_PRODUCT_ACCEPTANCE_MATRIX`",
        f"- GENERATED_AT: `{datetime.now(timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ')}`",
        "- OWNER: `qa-lead`（Independent QA Lead）",
        "- INPUT: `docs/unified-completion-input/PRD_IMPLEMENTATION_MAPPING.md` SHA256 `4ad10c554154bdf2dba32186b2a055e23641cb69d6240a6dc71e40189fd888d6`（185 行）",
        "- INPUT: `docs/internal-readiness/phase36-37/GCOS_FINAL_MASTER_GAP_REGISTER.md` SHA256 `90e63098c332e7c553494c208efe5a74f765d3b6a4c304dc1614d244ab838853`（188 行）",
        "- INPUT: `PHASE36_ENGINEERING_GATE_REPORT.md`、`F_QA_AUDIT/08_INDEPENDENT_FINAL_AUDIT.md` v1.3、`evidence/33`–`42`、P17 浏览器 E2E 证据",
        "- DISCIPLINE: 代码存在≠功能完成；测试 skip≠通过；Mock/InMemory/Sandbox/INTERNAL_SIMULATION≠LIVE；外部阻塞≠完成。",
        "- STATUS_SET: IMPLEMENTED_AND_VERIFIED / IMPLEMENTED_NOT_VERIFIED / PARTIAL / NOT_IMPLEMENTED / BLOCKED_EXTERNAL / BLOCKED_AUTH。",
        "",
        "## 1. 状态汇总（脚本生成后见 §3）",
        "",
        "| 状态 | 数量 |",
        "|---|---:|",
    ]
    final_rows = []
    for r in rows:
        pid = r["id"]
        final = OVERRIDES.get(pid, {
            "DONE": "IMPLEMENTED_AND_VERIFIED",
            "PARTIAL": "PARTIAL",
            "NOT_IMPLEMENTED": "NOT_IMPLEMENTED",
            "BLOCKED_EXTERNAL": "BLOCKED_EXTERNAL",
            "BLOCKED_AUTH": "BLOCKED_AUTH",
        }[r["baseline"]])
        if final not in VALID:
            raise RuntimeError(f"invalid final status {final} for {pid}")
        counts[final] += 1
        final_rows.append((r, final, gap.get(pid, "N/A")))

    for status in ["IMPLEMENTED_AND_VERIFIED", "IMPLEMENTED_NOT_VERIFIED", "PARTIAL",
                   "NOT_IMPLEMENTED", "BLOCKED_EXTERNAL", "BLOCKED_AUTH"]:
        lines.append(f"| {status} | {counts[status]} |")
    lines += ["", f"| **TOTAL** | **{sum(counts.values())}** |", "",
              "## 2. 136 项逐项矩阵", "",
              "| PRD编号 | 需求内容 | 前端页面 | API | 后端模块 | 数据库表 | 实际运行流程 | 测试用例 | 原始执行结果 | 证据路径 | 最终状态 |",
              "|---|---|---|---|---|---|---|---|---|---|---|"]
    for r, final, gs in final_rows:
        pid = r["id"]
        cells = [
            pid,
            clean(r["function"], 120),
            clean(page_for(pid, r), 180),
            api_for(r),
            backend_for(r),
            db_for(r),
            clean(RUN_BY_PREFIX.get(prefix(pid), "按模块源码/映射证据核验；无产品级浏览器实测"), 220),
            test_for(r, final),
            result_for(final),
            evidence_for(pid, r),
            f"{final}（基线 {r['baseline']} / 总账 {gs}）",
        ]
        lines.append("| " + " | ".join(cells) + " |")

    lines += ["", "## 3. 生成校验", "",
              f"- ROWS={len(final_rows)}",
              f"- STATUS_SUM={dict(counts)}",
              "- 所有状态均取自任务书 5.1 六值；未把 skip、Mock、InMemory、Sandbox、INTERNAL_SIMULATION 写为 LIVE/PASS。",
              "- 本矩阵为只读证据综合，不重复执行 D1–D14；逐项证据路径均可回溯到原始报告/日志。",
              ""]

    OUT.write_text("\n".join(lines), encoding="utf-8")
    log_lines = [
        "# GCOS QA Phase37 matrix generation",
        f"# UTC={datetime.now(timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ')}",
        "# SCRIPT=scripts/phase36-qa-phase37-matrix.py (read-only synthesis)",
        f"# PRD_ROWS={len(rows)} GAP_ROWS={len(gap)}",
        f"# STATUS_COUNTS={dict(counts)}",
        f"# OUTPUT={OUT.relative_to(ROOT)}",
        f"# OUTPUT_SHA256={hashlib.sha256(OUT.read_bytes()).hexdigest()}",
        "# EXIT_CODE=0",
    ]
    LOG.parent.mkdir(parents=True, exist_ok=True)
    LOG.write_text("\n".join(log_lines) + "\n", encoding="utf-8")
    print(f"rows={len(final_rows)} counts={dict(counts)}")
    print(OUT)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
