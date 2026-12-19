#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Deliverable C (phase mapping) and D (remaining work register) from canonical JSON."""
import json, collections
from pathlib import Path
BASE=Path(__file__).resolve().parent; DATA=BASE/"data"
rows=json.loads((DATA/"current_traceability.json").read_text(encoding="utf-8"))
appendix=json.loads((DATA/"appendix_28.json").read_text(encoding="utf-8"))
v22=json.loads((DATA/"v22_supplementary.json").read_text(encoding="utf-8"))
SN={"A":"COMPLETE_AND_ACCEPTED","B":"IMPLEMENTED_NOT_FULLY_VERIFIED","C":"PARTIALLY_IMPLEMENTED",
    "D":"MOCK_ONLY","E":"NOT_IMPLEMENTED","F":"EXTERNALLY_BLOCKED","G":"DEFERRED"}
def c(s): return str(s).replace("|","\\|").replace("\n"," ")

# ---------- C: phase mapping report ----------
C=["# GCOS-PHASE123-REQUIREMENT-MAPPING-REPORT-001","",
   "任务：`GCOS-PRD-POST-PHASE123-TRACEABILITY-REBASELINE-001`　基线：PRD v2.2 FULL　性质：只读映射","",
   "## 0. 三阶段成果回映射总览","",
   "| 阶段 | 任务编号 | 覆盖需求 | 本阶段状态推进 | 关键证据 |","|---|---|---|---|---|",
   "| Phase 1 | GCOS-INTERNAL-PLATFORM-COMPLETION-PHASE-1-IMPLEMENTATION-001 | AUTH-001~008, ONB-001~005, SEC-001~007 (20项) | AUTH-001 C→A; AUTH-002/004/005 E→B; AUTH-007/ONB-001/003/005 C→B; ONB-004 C→B(未接线) | 25文件变更; 0030 FILE CREATION ONLY; API 735 PASS; 官方nest build当时受环境ETIMEDOUT阻断(隔离tsc PASS) |",
   "| Phase 2 | GCOS-INTERNAL-PLATFORM-COMPLETION-PHASE-2-IMPLEMENTATION-001 | ONB-004接线, FIN-003/006, NOT-002/0031, AUTH-004调查, 官方build修复, 0030 PG16 | ONB-004 B→A(服务端接线); FIN-003/006 adapter接线; NOT-002 0031 FILE CREATION; 官方nest build EXIT0; 0030 PG16 Up/Down/Up PASS | 27文件变更; ONB-004 14 tests; 对账5 tests; outbox 13 tests; API 763 PASS |",
   "| Phase 3 | GCOS-INTERNAL-PLATFORM-COMPLETION-PHASE-3-RUNTIME-INTEGRATION-001 | 交易链路13项运行态, ONB-004, FIN-003/006, NOT-002/0031, 浏览器E2E, API干净构建 | ONB-004 A运行态确认; FIN-003/006 Tenant scope运行态(Platform BLOCKED); NOT-002 B→C(API enqueue未完成); rate-limit冷启动bug修复 | 6源码/迁移变更; 专用库gcos_phase3_runtime_integration_001; HTTP+PG16; Edge 6场景; 全量typecheck/lint/test/build PASS |","",
   "**映射纪律**：Phase 报告中的\"完成\"按其原文严格解释——Phase1 官方 build 曾受环境阻断（隔离 tsc PASS 不冒充官方 build）；Phase2 才修复官方 nest build；Phase3 完成从空目录的官方干净构建。不得把 Phase 工作包数量直接加到原 A 类数量。","",
   "## 1. Phase 1 成果逐项映射（20 项）","",
   "| ID | 原状态 | P1后状态 | 当前状态 | 映射证据 | 是否重复覆盖 |","|---|---|---|---|---|---|"]
p1map={r["requirement_id"]:r for r in rows}
phase1_ids=["AUTH-001","AUTH-002","AUTH-003","AUTH-004","AUTH-005","AUTH-006","AUTH-007","AUTH-008",
            "ONB-001","ONB-002","ONB-003","ONB-004","ONB-005","SEC-001","SEC-002","SEC-003","SEC-004","SEC-005","SEC-006","SEC-007"]
p1post={"AUTH-001":"A","AUTH-002":"B","AUTH-003":"B","AUTH-004":"B","AUTH-005":"B","AUTH-006":"C","AUTH-007":"B","AUTH-008":"E",
        "ONB-001":"B","ONB-002":"B","ONB-003":"B","ONB-004":"B","ONB-005":"B",
        "SEC-001":"B","SEC-002":"B","SEC-003":"B","SEC-004":"B","SEC-005":"B","SEC-006":"B","SEC-007":"B"}
for rid in phase1_ids:
    r=p1map[rid]
    overlap="Phase2/3再接线或验收(非重复开发)" if rid in ("ONB-004","AUTH-004","SEC-002") else "无"
    C.append(f"| {rid} | {r['original_status']} | {p1post[rid]} | {r['current_status']} | {c(r['phase1_mapping'])} | {overlap} |")

C += ["","## 2. Phase 2 成果逐项映射","","| ID | 当前状态 | 映射内容 | 证据充分性 |","|---|---|---|---|"]
for rid in ["ONB-004","FIN-003","FIN-006","NOT-002","ADM-004","AUTH-004"]:
    r=p1map[rid]
    suff="充分(Phase3已补运行态)" if rid in ("ONB-004",) else ("部分(Platform/API侧仍缺)" if rid in ("FIN-003","FIN-006","NOT-002") else "不足(仍是缺口)")
    C.append(f"| {rid} | {r['current_status']} | {c(r['phase2_mapping'])} | {suff} |")
C += ["","## 3. Phase 3 成果逐项映射（运行态/E2E/构建）","",
      "Phase 3 的 8 项完成成果按任务书要求直接映射，不重新列为待实施：","",
      "| # | Phase3 成果 | 映射到的 Requirement ID | 证据层级 |","|---|---|---|---|",
      "| 1 | Cart→Quote→Checkout→Order→Fulfillment HTTP+PG16 | BUY-003~008, ORD-001/002/008, FEE-001~005 | 真实HTTP+PG16 |",
      "| 2 | ONB-004 类别闸门 HTTP+PG16 | ONB-004, CAT-001/002 | 真实HTTP+PG16 |",
      "| 3 | Reconciliation Tenant Scope | FIN-003, FIN-006 | PG16(Platform BLOCKED) |",
      "| 4 | Migration 0031 Up/Down/Up | NOT-002(0031部分) | PG16 |",
      "| 5 | Outbox Worker 跨进程 | NOT-002(Worker侧) | 真实PG16独立进程 |",
      "| 6 | Edge 浏览器 E2E 六场景 | AUTH-003, STORE-002, BUY-001, ADM-001 | 真实浏览器 |",
      "| 7 | API 官方干净构建 | 全局工程基线(非单需求) | 空目录nest build EXIT0 |",
      "| 8 | 全量 typecheck/lint/test/build | 全局工程基线 | 全量CI |","",
      "## 4. Phase 3 保留的未完成项（不得误标完成）","",
      "| 未完成项 | 关联 ID | 当前状态 |","|---|---|---|",
      "| Refund→Order→Entitlement→Ledger 新数据端到端 | PAY-008, FEE-006 | B |",
      "| Reconciliation Platform Scope(缺可登录平台财务角色) | FIN-003, FIN-006 | B |",
      "| API→PG Outbox enqueue(API侧in-memory) | NOT-002 | C |",
      "| restricted 存量交易政策需创始人裁决 | ONB-004(备注) | 保持A但附决策项 |",
      "| ops_outbox_entry 未启用 RLS/FORCE RLS | NOT-002(备注) | C |",
      "| 公开店铺商品类别缺纵深防御过滤 | ONB-004(备注) | 改进项 |",
      "| AUTH-004 强制 MFA 策略待决策 | AUTH-004 | B |",
      "| AUTH-008 数据导出/账户关闭/法定保留 | AUTH-008 | E |",
      "| F35/F36/Registry/SUB/USAGE 未做 | 对应ID | 原状态保持 |",
      "| 真实 Provider/资金/KYC/生产 | PAY-006/013, GEO-001/003/004/005 等 | F/E |","",
      "## 5. 重复覆盖与证据不足判定","",
      "- **重复覆盖（非重复开发）**：ONB-004 被 Phase1(骨架B)/Phase2(接线A)/Phase3(运行态A确认) 三阶段连续映射，属同一需求的递进证据链，不是三个独立完成项。",
      "- **证据不足**：Phase1 官方 API build 未通过（ETIMEDOUT 环境阻断），不得冒充 Phase1 通过；以 Phase2 修复 + Phase3 干净构建为准。",
      "- **未混淆**：所有隔离 PG16 运行态均标注为隔离环境，未声明生产验证；浏览器 E2E 标注为 Mock 层，非 LTP。"]
(BASE/"GCOS-PHASE123-REQUIREMENT-MAPPING-REPORT-001.md").write_text("\n".join(C),encoding="utf-8")

# ---------- D: remaining work register ----------
def risk(st,pr):
    if st in ("E","F") and str(pr).startswith("P0"): return "高"
    if st in ("C","D") and str(pr).startswith("P0"): return "高"
    if st=="B": return "中"
    if st in ("E","F","C","D"): return "中"
    return "低"
def ext_dependency(r):
    st=r["current_status"]; rid=r["requirement_id"]
    if st=="F": return "是(外部Provider/法律/税务/合同)"
    if rid in ("PAY-008","FEE-006","PAY-006","PAY-013","NOT-001","AUTH-002","AUTH-005","ONB-003"): return "是(真实Provider/邮件/资金)"
    if r["founder_decision"].startswith("是"): return "决策依赖(创始人)"
    return "否"
def stage_rec(r):
    st=r["current_status"]; pr=str(r["current_priority"])
    if st=="B": return "运行态/集成验收补齐(把B推进到A)"
    if st=="C": return "功能缺口补齐+接线"
    if st=="E" and pr.startswith("P0"): return "P0新建域(需先决策)"
    if st=="E": return "P1/P2排期"
    if st=="F": return "外部Gate解除后实施"
    if st=="D": return "Mock升级或保持降级"
    if st=="G": return "按创始人决策排期"
    return "保持"
def parallel(r):
    st=r["current_status"]
    if st=="B": return "可与同类需求的隔离PG16验证批次并行"
    if st=="E": return "独立域可并行(需各自授权)"
    if st=="F": return "受外部Gate串行, 内部准备可并行"
    return "视依赖"

D=["# GCOS-REMAINING-WORK-AND-DEPENDENCY-REGISTER-001","",
   "任务：`GCOS-PRD-POST-PHASE123-TRACEABILITY-REBASELINE-001`　基线：PRD v2.2 FULL　性质：只读清单","",
   "从矩阵自动抽取所有当前状态非 A 的需求（B/C/D/E/F/G），以及附带的明确缺口/决策项。每项含风险等级、前置依赖、创始人决策标记、外部阻断、推荐阶段、可并行事项、验收标准。","",
   "## 0. 剩余工作统计（口径1，136 项）",""]
cc=collections.Counter(r["current_status"] for r in rows)
D += [f"- B IMPLEMENTED_NOT_FULLY_VERIFIED：{cc['B']} 项（实现有, 缺完整运行态/集成/验收）",
      f"- C PARTIALLY_IMPLEMENTED：{cc['C']} 项（明确功能缺口）",
      f"- D MOCK_ONLY：{cc['D']} 项（仅模拟）",
      f"- E NOT_IMPLEMENTED：{cc['E']} 项（未实现）",
      f"- F EXTERNALLY_BLOCKED：{cc['F']} 项（外部依赖）",
      f"- G DEFERRED：{cc['G']} 项（正式延期）",
      "- 合计非A项：136-52=84 项（含已延期G与纯外部阻断F, 不等于\"待开发量\"）。","",
      "## 1. 逐项剩余工作清单","",
      "| Requirement ID | 优先级 | 当前状态 | 缺口 | 风险 | 前置依赖 | 创始人决策 | 外部阻断 | 推荐阶段 | 可并行 | 验收标准 |","|---|---|---|---|---|---|---|---|---|---|---|"]
for r in rows:
    if r["current_status"]=="A" and not r["founder_decision"].startswith("是"):
        continue
    accept=f"使 {r['requirement_id']} 达到 A: {c(r['next_action'])[:80]}"
    # For status-changed IDs, the original-audit reason is stale; use the new Phase rationale.
    gap_text = r["_status_rationale"] if r["original_status"]!=r["current_status"] else r["remaining_gap"]
    D.append("| "+" | ".join(c(x) for x in [
        r["requirement_id"],r["current_priority"],f"{r['current_status']} {SN[r['current_status']]}",
        gap_text,risk(r["current_status"],r["current_priority"]),r["external_dependency"],
        r["founder_decision"],ext_dependency(r),stage_rec(r),parallel(r),accept])+" |")

D += ["","## 2. 专项缺口（来自 Phase3 报告, 需登记但不改需求状态）","",
      "| 缺口 | 关联 ID | 责任边界 | 是否需创始人决策 |","|---|---|---|---|",
      "| restricted 存量交易政策 | ONB-004 | 产品政策(PRD未定义restricted具体行为) | 是(需裁决是否允许存量成交) |",
      "| ops_outbox_entry 未启用 RLS/FORCE RLS | NOT-002 | 工程(0031可加RLS) | 否(但需迁移授权) |",
      "| 公开店铺商品类别纵深防御过滤 | ONB-004/CAT | 工程(发布闸门有效, DB篡改无二次过滤) | 否 |",
      "| API→PG Outbox enqueue 接线 | NOT-002 | 工程(同步port改async) | 是(任务书禁止擅自接线) |",
      "| 平台财务可登录角色缺失 | FIN-003/006 | 环境配置(非代码缺陷) | 否(需授权配置) |",
      "| 旧dist保留GCOS_CASH_CLEARING分支 | P0-A遗留 | 已归档dist无启动入口引用(R1已对齐正式dist) | 否(已关闭L-01) |","",
      "## 3. 风险分级说明","",
      "- **高**：P0 且状态 C/D/E/F，直接影响核心交易、安全、资金或数据可靠性。",
      "- **中**：P0 的 B 类（实现有但验收不足），或非 P0 的 C/D/E/F。",
      "- **低**：G 延期项或已有 A 但附带决策备注的项。",
      "- 外部阻断 F 与创始人决策项不因内部开发推进而自动降级风险。"]
(BASE/"GCOS-REMAINING-WORK-AND-DEPENDENCY-REGISTER-001.md").write_text("\n".join(D),encoding="utf-8")
print("C/D written. Remaining register rows (non-A + decision):",sum(1 for r in rows if r["current_status"]!="A" or r["founder_decision"].startswith("是")))
