"""Generate the 5 required audit deliverables from the evidence-based matrix."""
import json, hashlib
from collections import Counter
from pathlib import Path

ROOT = Path(r"<AUTHORITY_WORKSPACE>")
OUT = ROOT / "docs/prd-audit"
matrix = json.loads((OUT / "matrix_136.json").read_text(encoding="utf-8"))

STATUS_NAME = {
    "A": "COMPLETE_AND_ACCEPTED", "B": "IMPLEMENTED_NOT_FULLY_VERIFIED",
    "C": "PARTIALLY_IMPLEMENTED", "D": "MOCK_ONLY", "E": "NOT_IMPLEMENTED",
    "F": "EXTERNALLY_BLOCKED", "G": "DEFERRED",
}
MODULE_NAME = {
    "AUTH":"身份认证与账户安全","TEN":"多租户与团队","ONB":"商户准入","STORE":"店铺与建站",
    "CAT":"商品目录","BUY":"买家结账","ORD":"订单履约","FEE":"费率引擎","PAY":"支付退款",
    "FIN":"财务账本","SUB":"SaaS订阅","USAGE":"资源计量","FILE":"文件存储","NOT":"通知",
    "SUP":"客服支持","CMS":"内容管理","ADM":"平台管理","GEO":"全球化税务","SEC":"安全隐私",
    "OPS":"运维可观测","AN":"分析报表",
}

def esc(s): return str(s).replace("|","\\|").replace("\n"," ")

# ===== Deliverable 1: Full completion matrix =====
lines = [
 "# GCOS PRD 全量功能完成矩阵（GCOS-PRD-FULL-COMPLETION-MATRIX）",
 "",
 "任务：`GCOS-PRD-FULL-SCOPE-TRACEABILITY-AND-REMAINING-WORK-AUDIT-001`",
 "审计基线：`GCOS_BACKUP_20261206_015053`　审计性质：只读",
 "需求来源：`GCOS_Core_Product_Production_PRD_v2.2.md`（SHA-256 `33172ba5...`，对应权威 DOCX `771f4cd7...`）",
 "",
 "状态定义：A=COMPLETE_AND_ACCEPTED｜B=IMPLEMENTED_NOT_FULLY_VERIFIED｜C=PARTIALLY_IMPLEMENTED｜D=MOCK_ONLY｜E=NOT_IMPLEMENTED｜F=EXTERNALLY_BLOCKED｜G=DEFERRED",
 "",
 "> 判定口径：代码存在 ≠ 功能实现 ≠ 模块集成 ≠ 完整验收。接口/页面/表/测试文件存在不直接认定完成；Mock、内存态、Noop、NOT_SUPPORTED 均不认定为真实商业能力；外部依赖阻断（Provider/合同/资金/合规/生产）单独标记 F，不伪装为代码未完成。",
 "",
 "## 一、136 条标准需求逐项矩阵",
 "",
 "| 功能编号 | PRD 来源 | 所属模块 | 优先级 | 当前实现状态 | 代码证据 | 测试证据 | 验收证据 | 未完成原因 | 后续处理建议 |",
 "|---|---|---|---|---|---|---|---|---|---|",
]
for r in matrix:
    src = f"PRD v2.2 L{r['line']} / {MODULE_NAME.get(r['id'].split('-')[0],'')}"
    lines.append("| " + " | ".join([
        r["id"], src, MODULE_NAME.get(r["id"].split("-")[0], ""), r["priority"],
        f"{r['status']} {STATUS_NAME[r['status']]}",
        esc(r["code"]), esc(r["test"]), esc(r["accept"]),
        esc(r["reason"]), esc(r["next"]),
    ]) + " |")

# Appendix matrix items
appendix = [
    ("PMF-001","附录F.9","平台资金流","A","系统不依 API key 自动打开 Live capability；.env 默认 mock/B path=false","deployment-environment.test.ts","POST_E SEC-05 PARTIAL","配置声明与闸门存在，无真实 Provider 消费","Provider 合同后验证"),
    ("PMF-002","附录F.9","平台资金流","C","financial-ledger 记录交易/费用/结算口径（observation-only）","financial-ledger tests","FINAL SOURCE GATE PASS","每笔交易资金流图在 Mock 范围可重建，真实资金未验证","Provider 授权后验证真实资金图"),
    ("PMF-003","附录F.9","平台资金流","A","无 GCOS 商户钱包/代收代付；dashboard 文案明示","UI 文案 + 安全扫描","POST_E SEC-01 PASS","架构与代码扫描无自营钱包","保持"),
    ("PMF-004","附录F.9","平台资金流","A","ledger total 不标记为 withdrawable（OBSERVED_ONLY, journalId=null）","posting-services.test.ts","SEC-01 PASS","账本为审计性子账","保持"),
    ("PMF-005","附录F.9","平台资金流","F","Provider 未提供字段不推导；无 Provider adapter 提供权威字段","无","POST_E SEC-02 PARTIAL","依赖 Provider 合同字段清单","Provider 合同后实现字段映射"),
    ("PMF-006","附录F.9","平台资金流","F","未确认责任项 capability 保持 disabled","无 registry","POST_E SEC-03 FAIL","无 capability registry","Provider 合同 + 法务确认"),
    ("FX-001~007","附录H.5","四币种FX场景","E","全局 grep fxQuote=0，无 FX Quote/汇率快照实现","无","无","七项 FX 场景均未实现（PRD H 详细规格）","新建 FX 域任务"),
    ("PC-001~007","附录G.5","Payout Center 场景","D","payout 仅在文案/类型出现；identity payout-eligibility 为状态展示","financial-observation.test.ts","SEC-01 PASS（无钱包）","Payout 中心为 Provider 状态展示场景，无真实 payout 且多场景未实现","Provider 合同后实现展示中心"),
    ("DEC-001~008","附录M","创始人默认值","G","PRD 记录为建议默认值/待确认（部分已在决策包批准）","无（决策项）","决策记录","默认值为决策项，非工程功能","按创始人决策登记执行"),
]
lines += ["", "## 二、附录 F–N 规格矩阵（PMF/FX/PC/DEC，共 28 项；按组统计）", "",
          "| 项组 | PRD 来源 | 类别 | 状态 | 代码证据 | 测试证据 | 验收证据 | 未完成原因 | 后续建议 |","|---|---|---|---|---|---|---|---|---|"]
for a in appendix:
    lines.append("| " + " | ".join([esc(x) for x in a]) + " |")

cnt = Counter(r["status"] for r in matrix)
lines += ["", "## 三、状态分布（分母 136 条标准需求）", "",
          "| 状态 | 数量 | 占比 |","|---|---:|---:|"]
for k in "ABCDEFG":
    lines.append(f"| {k} {STATUS_NAME[k]} | {cnt[k]} | {cnt[k]/136*100:.1f}% |")
lines.append(f"| **合计** | **136** | **100%** |")

(OUT/"GCOS-PRD-FULL-COMPLETION-MATRIX.md").write_text("\n".join(lines), encoding="utf-8")
print("MATRIX written", len(lines), "lines")

# ===== Deliverable 3: Completion report with rates =====
A,B,C,D,E,F,G = [cnt[k] for k in "ABCDEFG"]
total = 136
implemented = A+B+C+D            # 有实质代码
accepted = A                      # 完整验收
internal_pending = C+D+E          # 内部可推进（C/D/E 中非纯外部；保守计全部）
ext_blocked = F                   # 纯外部阻断
def pct(n): return f"{n}/{total} = {n/total*100:.1f}%"

report = f"""# GCOS 全项目完成度报告（GCOS-FULL-PROJECT-COMPLETION-REPORT）

任务：`GCOS-PRD-FULL-SCOPE-TRACEABILITY-AND-REMAINING-WORK-AUDIT-001`　审计基线：`GCOS_BACKUP_20261206_015053`　性质：只读

## 0. 结论边界

```text
AUDIT_EXECUTION: PASS
PRD_FULL_SCOPE_COVERED: YES（136 标准需求 + 28 附录矩阵项 + v2.1 补充 MUST 条款）
PRD_FUNCTION_COMPLETION_RATE: {pct(A)}
COMMERCIAL_RELEASE_STATUS: NOT READY
INTERNAL_PLATFORM_COMPLETE_IN_ABSOLUTE_TERMS: NOT CLAIMED
```

历史报告完成结论已按当前基线复核：`GCOS_PLATFORM_FUNCTIONAL_COMPLETENESS_AUDIT_FINAL_REPORT.md`（12-05 早期）中标记 MISSING 的争议/客服/通知/平台用户管理，已被后续 `GCOS_INTERNAL_PLATFORM_COMPLETION_CONSOLIDATED_FINAL_REPORT.md` 与本周 `GCOS_WEBSITE_COMPLETION_QUALITY_REMEDIATION_FINAL_REPORT.md` 改变——本矩阵以当前源码为准，不沿用旧结论。近期 WEBSITE-COMPLETION-QUALITY-REMEDIATION-001 的成果（BUY-009、E 域五语言官网、W2 多页面）已计入，未重复计算。

## 1. 统计口径（分母与计算方式）

- **分母**：PRD v2.2 中带独立需求 ID 的功能条目共 **{total} 条**（AUTH 8 / TEN 7 / ONB 5 / STORE 8 / CAT 9 / BUY 10 / ORD 10 / FEE 7 / PAY 14 / FIN 6 / SUB 4 / USAGE 3 / FILE 7 / NOT 3 / SUP 3 / CMS 3 / ADM 7 / GEO 6 / SEC 7 / OPS 6 / AN 3）。附录 PMF/FX/PC/DEC 28 项与 v2.1 补充 MUST 条款为场景/决策项，单独统计，不并入 {total} 分母，避免口径混淆。
- **PRD 功能项完成率（A）** = A 类 / {total} = {pct(A)}。A 类定义：源码实现 + 模块集成 + 有效测试/验收证据三者齐备。
- **已实现功能比例** = (A+B+C+D) / {total} = {pct(implemented)}。含未完全验证(B)、部分实现(C)、仅 Mock(D)。
- **已验收功能比例** = A / {total} = {pct(accepted)}。严格口径：仅 A 类视为已验收；B/C/D 不计入。
- **未完成内部开发工作比例** = (C+D+E) / {total} = {pct(internal_pending)}。即仍需内部编码/接线/补测才能推进的项（保守计全部 C/D/E，其中部分 C 还叠加外部依赖，另在外部阻断节说明）。
- **外部阻断项目比例** = F / {total} = {pct(ext_blocked)}。仅计纯外部阻断项；另有多个 B/C 类功能的真实闭环同样受 Provider/资金/生产授权阻断（见 §4），为避免重复计数未叠加进 F。

## 2. 状态分布

| 状态 | 含义 | 数量 | 占比 |
|---|---|---:|---:|
""" + "\n".join(f"| {k} | {STATUS_NAME[k]} | {cnt[k]} | {cnt[k]/total*100:.1f}% |" for k in "ABCDEFG") + f"""
| | **合计** | **{total}** | **100%** |

## 3. 分模块完成情况

| 模块 | 总项 | A | B | C | D | E | F | G | 完成率(A/总) |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
"""
for pre, name in MODULE_NAME.items():
    rs = [r for r in matrix if r["id"].startswith(pre+"-")]
    cc = Counter(r["status"] for r in rs)
    n = len(rs)
    lines2 = f"| {pre} {name} | {n} | " + " | ".join(str(cc[k]) for k in "ABCDEFG") + f" | {cc['A']/n*100:.0f}% |"
    report += lines2 + "\n"

report += f"""
## 4. 外部阻断的真实范围（不得伪装为代码未完成）

纯 F 类（{ext_blocked} 项）：PAY-006 Webhook 验签、PAY-009 拒付、PAY-013 真实 Provider 上线。

以下 B/C 类的**真实商业闭环**同样受外部条件阻断，但内部骨架已实现，故未标 F（避免重复计数）：
- PAY-001/002/004/005/010/011/012：Mock/Sandbox 完整，Live 收款受 Provider 合同阻断；
- PAY-008 / FEE-006：退款源码+隔离 PG16 通过，真实退款受 Provider 资金链阻断；
- FIN-001~004：不可变账本 observation-only，真实收入确认与三方对账需 Provider settlement 报告；
- NOT-001/002：内部 outbox + Noop sink，真实邮件/短信未接；
- ONB-003 / SEC-004：Provider onboarding 状态与能力模型为内部模拟；
- GEO-001/003/004/005：corridor 国家/税务/价格政策待创始人决策 + 法务意见。

## 5. 距离完整 PRD 与商业化上线的差距

1. **功能维度**：{total} 项中 A 类 {A} 项（{A/total*100:.1f}%）；仍有 {E} 项完全未实现（含 AUTH-002/004/005 账户安全、SUB 全系订阅、USAGE 计量、GEO 政策域、CMS 高级工作流等）。
2. **验收维度**：{total-A} 项（{(total-A)/total*100:.1f}%）尚无 A 级完整验收；大量实现停留在源码/离线测试层。
3. **商业化维度**：即使全部内部功能完成，M0 corridor 决策、Provider 合同、KYC/KYB 合规、LTP 真交易证明、Commercial Pilot Exit 五项硬 Gate 仍未启动（PRD 0.4/0.5、附录 M）。
4. **治理维度**：F-35（0023–0027 未入权威 V2 registry）、F-36（DEFINER 基线 27/30 过期）、`GCOS_M0_BASELINE_MANIFEST.md` 缺失仍 BLOCKED。

## 6. 统计可复核性

所有判定逐条列于 `GCOS-PRD-FULL-COMPLETION-MATRIX.md`，每条含 PRD 行号、代码证据路径、测试证据、验收证据与未完成原因；证据脚本 `docs/prd-audit/scan_evidence.py`、`build_matrix.py`、`gen_deliverables.py` 保留，可复核。百分比均由 matrix_136.json 计数计算，无主观估算。
"""
(OUT/"GCOS-FULL-PROJECT-COMPLETION-REPORT.md").write_text(report, encoding="utf-8")
print("REPORT written", len(report.splitlines()), "lines")
print("RATES", "A",pct(A),"impl",pct(implemented),"accept",pct(accepted),"pending",pct(internal_pending),"ext",pct(ext_blocked))
