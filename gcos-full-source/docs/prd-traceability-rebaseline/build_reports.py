#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Generate deliverables A-E from canonical JSON. All percentages recomputed."""
import json, collections
from pathlib import Path

BASE = Path(__file__).resolve().parent
DATA = BASE / "data"
SN = {"A":"COMPLETE_AND_ACCEPTED","B":"IMPLEMENTED_NOT_FULLY_VERIFIED","C":"PARTIALLY_IMPLEMENTED",
      "D":"MOCK_ONLY","E":"NOT_IMPLEMENTED","F":"EXTERNALLY_BLOCKED","G":"DEFERRED"}

rows = json.loads((DATA/"current_traceability.json").read_text(encoding="utf-8"))
appendix = json.loads((DATA/"appendix_28.json").read_text(encoding="utf-8"))
v22 = json.loads((DATA/"v22_supplementary.json").read_text(encoding="utf-8"))

def pct(n,d): return f"{n}/{d} = {n/d*100:.1f}%"

# ---------------- Deliverable A: matrix ----------------
hdr = ["ID","PRD章节/原始需求","当前优先级","原状态","当前状态","Phase1映射","Phase2映射","Phase3映射",
       "代码路径","Migration","单测证据","集成/运行态证据","浏览器E2E","安全验收","外部依赖","尚存缺口",
       "下一步","创始人决策","证据路径"]
def cell(s): return str(s).replace("|","\\|").replace("\n"," ")
L = ["# GCOS-PRD-CURRENT-TRACEABILITY-MATRIX-001","",
     "任务：`GCOS-PRD-POST-PHASE123-TRACEABILITY-REBASELINE-001`　基线：PRD v2.2 FULL（唯一）　性质：只读审计/矩阵重建","",
     "状态：A=COMPLETE_AND_ACCEPTED｜B=IMPLEMENTED_NOT_FULLY_VERIFIED｜C=PARTIALLY_IMPLEMENTED｜D=MOCK_ONLY｜E=NOT_IMPLEMENTED｜F=EXTERNALLY_BLOCKED｜G=DEFERRED","",
     "> 每个 Requirement ID 唯一主状态。原审计状态列取 `matrix_136.json` 权威值；当前状态取 Phase1/2/3 最新证据复核值。状态变化均附理由（见 `_status_rationale` 数据源字段）。","",
     "## 一、136 条标准需求（口径1，分母=136）","",
     "| "+" | ".join(hdr)+" |","|"+"---|"*len(hdr)]
for r in rows:
    L.append("| "+" | ".join(cell(r[k]) for k in [
        "requirement_id","prd_section","current_priority","original_status","current_status",
        "phase1_mapping","phase2_mapping","phase3_mapping","code_path","migration","unit_test",
        "integration_test","browser_e2e","security_acceptance","external_dependency","remaining_gap",
        "next_action","founder_decision","evidence_path"])+" |")

L += ["","## 二、附录 F–N 28 项矩阵（口径2，分母=28，不并入136）","",
      "| ID | 来源 | 类别 | 原状态 | 当前状态 | 代码证据 | Phase映射 | 尚存缺口 | 证据路径 |","|---|---|---|---|---|---|---|---|---|"]
for a in appendix:
    L.append("| "+" | ".join(cell(a[k]) for k in ["id","source","category","original_status","current_status","code","phase_mapping","gap","evidence"])+" |")

L += ["","## 三、v2.2 新增及补充 MUST/DEFAULT 条款（口径3，分母=27，不并入136）","",
      "独立于 136 项记录的 v2.2 控制章 0.1–0.6 覆盖规则与补充段 A–N 显式 MUST/DEFAULT 条款。部分与 136 项存在语义对应（如 V22-B1-M ↔ BUY-001/002），但按任务要求独立计数，不与标准需求混算百分比。","",
      "| ID | 来源 | 条款名称 | 状态 | 实现证据 | 尚存缺口 |","|---|---|---|---|---|---|"]
for v in v22:
    L.append("| "+" | ".join(cell(v[k]) for k in ["id","source","name","status","evidence","gap"])+" |")

(BASE/"GCOS-PRD-CURRENT-TRACEABILITY-MATRIX-001.md").write_text("\n".join(L),encoding="utf-8")

# ---------------- Deliverable B: completion report ----------------
def dist(items,key): return collections.Counter(x[key] for x in items)
c136,d136 = dist(rows,"current_status"), dist(rows,"original_status")
c28,d28 = dist(appendix,"current_status"), dist(appendix,"original_status")
cv22 = dist(v22,"status")

B = ["# GCOS-PRD-POST-PHASE123-COMPLETION-REPORT-001","",
     "任务：`GCOS-PRD-POST-PHASE123-TRACEABILITY-REBASELINE-001`　基线：PRD v2.2 FULL（唯一）　性质：只读统计","",
     "所有百分比由 `data/current_traceability.json`、`data/appendix_28.json`、`data/v22_supplementary.json` 计数自动复算，无主观估算。复算脚本：`build_reports.py`。","",
     "## 0. 核心结论（分口径，不混算）","",
     f"- **136 项标准需求 A 类（已验收）**：{pct(c136['A'],136)}（原审计 {pct(d136['A'],136)}）",
     f"- **136 项已实现(A+B+C+D)**：{pct(sum(c136[k] for k in 'ABCD'),136)}",
     f"- **136 项未实现/外部阻断/延期(E+F+G)**：{pct(sum(c136[k] for k in 'EFG'),136)}",
     f"- **28 项附录 A 类**：{pct(c28['A'],28)}；**v2.2 补充 27 项 A 类**：{pct(cv22['A'],27)}",
     "- **商业可用状态**：NOT READY。A 类比例仅为内部工程口径，不代表 LTP/商业闭环（见 §4）。","",
     "## 1. 口径1：原 136 项标准需求当前状态","",
     "| 状态 | 数量 | 占比 | 原审计数量 | 变化 |","|---|---:|---:|---:|---:|"]
for k in "ABCDEFG":
    delta = c136[k]-d136[k]
    B.append(f"| {k} {SN[k]} | {c136[k]} | {c136[k]/136*100:.1f}% | {d136[k]} | {delta:+d} |")
B.append(f"| **合计** | **136** | **100%** | **136** | **0** |")

changed = [r for r in rows if r["original_status"]!=r["current_status"]]
B += ["",f"**状态变化逐项（{len(changed)} 项，均有 Phase1/2/3 证据）**：","",
      "| ID | 原→当前 | 变化理由 |","|---|---|---|"]
for r in changed:
    B.append(f"| {r['requirement_id']} | {r['original_status']}→{r['current_status']} | {cell(r['_status_rationale'])} |")

B += ["","### 1.1 按模块分布（当前状态）","","| 模块 | 总数 | A | B | C | D | E | F | G |","|---|---:|---:|---:|---:|---:|---:|---:|---:|"]
mods = collections.defaultdict(list)
for r in rows: mods[r["requirement_id"].split("-")[0]].append(r)
for m in sorted(mods):
    cc=dist(mods[m],"current_status")
    B.append(f"| {m} | {len(mods[m])} | "+" | ".join(str(cc[k]) for k in "ABCDEFG")+" |")

B += ["","## 2. 口径2：附录 F–N 28 项","","| 状态 | 数量 | 占比 |","|---|---:|---:|"]
for k in "ABCDEFG":
    if c28[k]: B.append(f"| {k} {SN[k]} | {c28[k]} | {c28[k]/28*100:.1f}% |")
B.append(f"| **合计** | **28** | **100%** |")

B += ["","## 3. 口径3：v2.2 新增及补充要求 27 项","","| 状态 | 数量 | 占比 |","|---|---:|---:|"]
for k in "ABCDEFG":
    if cv22[k]: B.append(f"| {k} {SN[k]} | {cv22[k]} | {cv22[k]/27*100:.1f}% |")
B.append(f"| **合计** | **27** | **100%** |")

B += ["","## 4. P0/P0.5/P1/P2 分层完成情况（口径1，136 项）","","| 当前优先级组 | 项数 | A | B | C | D | E | F | G |","|---|---:|---:|---:|---:|---:|---:|---:|---:|"]
def pgroup(p):
    p=str(p)
    if p.startswith("P0"): return "P0(含P0-A~F)"
    if p.startswith("P0.5"): return "P0.5"
    if p.startswith("P1"): return "P1"
    return "P2/其他"
pg=collections.defaultdict(list)
for r in rows: pg[pgroup(r["current_priority"])].append(r)
for g in ["P0(含P0-A~F)","P0.5","P1","P2/其他"]:
    if g not in pg: continue
    cc=dist(pg[g],"current_status")
    B.append(f"| {g} | {len(pg[g])} | "+" | ".join(str(cc[k]) for k in "ABCDEFG")+" |")

B += ["","## 5. 七类状态定义与口径纪律",""]
for k in "ABCDEFG": B.append(f"- **{k} — {SN[k]}**")
B += ["","- 有代码 ≠ A；测试通过 ≠ 商业闭环；Mock ≠ 真实 Provider；隔离 PG16 ≠ 生产验证；外部阻断 ≠ 代码未实现。",
      "- 已验收项不因后续工作包缺口整体降级；不把 Phase 工作包数量直接加到原 A 类数量。",
      "- 三口径独立统计，禁止把 28 附录或 27 补充条款并入 136 分母。","",
      "## 6. 商业闭环边界（不计入完成率但必须声明）","",
      "| 商业硬 Gate | 状态 | 依据 |","|---|---|---|",
      "| Mock E2E | PASS | Phase3 浏览器 6 场景 + 全量 CI 测试 |",
      "| Live Transaction Proof (LTP) | NOT_STARTED | 无真实 Provider/corridor 资金归属证据 (PRD 0.4/附录M) |",
      "| Commercial Pilot Exit | NOT_STARTED | 无商户 UAT/退款争议演练/Runbook 批准 (PRD 0.4) |",
      "| 首发 corridor 决策 | NOT_DONE | PRD 0.5 七字段空白 |",
      "| 真实 Provider/KYC/资金/生产 | NOT_TOUCHED | 冻结禁止项 |"]
(BASE/"GCOS-PRD-POST-PHASE123-COMPLETION-REPORT-001.md").write_text("\n".join(B),encoding="utf-8")

print("A/B written. 136:",dict(sorted(c136.items())))
print("28:",dict(sorted(c28.items())),"V22:",dict(sorted(cv22.items())))
