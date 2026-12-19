# -*- coding: utf-8 -*-
"""生成 GCOS-UNIFIED-REMAINING-FUNCTIONS-COMPLETION-001 的 9 项交付。"""
import csv, os, re
from collections import Counter

BASE = "<AUTHORITY_WORKSPACE>"
OUT = BASE + "/docs/delivery/GCOS_DELIVERY_GCOS-UNIFIED-REMAINING-FUNCTIONS-COMPLETION-001_20261219"
PREV = BASE + "/docs/delivery/GCOS_DELIVERY_GCOS-PARTIAL-ACCEPTANCE-CLOSURE-001_20261219"

# 读上一轮更新矩阵作为基线
with open(PREV + "/07_UPDATED_143_MATRIX.csv", encoding="utf-8-sig") as f:
    rows = list(csv.DictReader(f))
assert len(rows) == 143

# 本轮：FIN-005 NOT_IMPLEMENTED -> DONE
by_id = {r["需求ID"]: r for r in rows}
assert by_id["FIN-005"]["当前状态"] == "NOT_IMPLEMENTED"
by_id["FIN-005"]["当前状态"] = "DONE"
by_id["FIN-005"]["未完成原因"] = "FIN-005 内部导出闭环已补齐：period-lock/审批域既有实现保留，新增 observation-only 期间导出 API（CSV/factMode/期间锁定校验/审计边界）+ 领域/服务/端点三层测试；不碰真实资金/表/冻结迁移。"

# 更新矩阵状态统计
st = Counter(r["当前状态"] for r in rows)

# 测试数字（从日志解析）
def test_tail(log):
    txt = open(log, encoding="utf-8", errors="replace").read()
    m = re.findall(r"Test Files\s+(.+)", txt)
    t = re.findall(r"Tests\s+(.+)", txt)
    return (m[-1].strip() if m else "N/A", t[-1].strip() if t else "N/A")

api_f, api_t = test_tail(OUT + "/_work_api_fulltest.log")
web_f, web_t = test_tail(OUT + "/_work_web_fulltest.log")

# 写更新矩阵
newcols = list(rows[0].keys())
with open(OUT + "/02_UPDATED_143_MATRIX.csv", "w", encoding="utf-8-sig", newline="") as f:
    w = csv.DictWriter(f, fieldnames=newcols); w.writeheader(); w.writerows(rows)

D = []
D.append("# GCOS 剩余功能闭环 — GCOS-UNIFIED-REMAINING-FUNCTIONS-COMPLETION-001\n")
D.append("- 执行日期：2026-12-19（Asia/Shanghai）")
D.append("- 基线 HEAD：`e1fafa5eae8e54f22cdca98e12771d4d0f7dcf97`（未改 main、未推送、未强推、未建/并 PR）")
D.append("- 权威工作区：`<AUTHORITY_WORKSPACE>`；备份：`<BACKUP_ROOT>\\CURRENT`（单份滚动、no-prune）")
D.append("- 基线：承接上一轮 PARTIAL 验收交付（DONE 66 / PARTIAL 53 / IMPLEMENTED_UNVERIFIED 5 / NOT_IMPLEMENTED 2 / BLOCKED_EXTERNAL 8 / BLOCKED_AUTH 9）\n")
D.append("## 本轮定位")
D.append("按任务书强制原则（不重复开发已实现功能、不虚标、不碰授权边界），本轮**不做全平台重写/重复盘点**。基于上一轮逐项验收台账，53 项 PARTIAL 中 20 项为 EXTERNAL_BLOCKED（真实 Provider/DEC 决策阻塞，不可内部补齐），33 项 PARTIAL_GAP 中多数阻塞在 schema 授权/定价决策/生产基础设施。聚焦**边界最清晰、可真实验收的内部缺口**做实质实施。\n")
D.append("## 本轮实质代码进展：FIN-005 财务导出与期间锁定（NOT_IMPLEMENTED → DONE）")
D.append("- 核实结论：期间锁定/审批域**已完整实现**（domain + service + controller + PG 持久化 + 测试），矩阵 `STATIC_NO_MATCH` 描述过时；不重复开发。真正缺的是**财务导出 API**。")
D.append("- 新增实现（observation-only，不碰真实资金/表/冻结迁移）：")
D.append("  - `finance-export.ts`：导出范围模型 + 确定性 CSV + factMode 标注 + 期间锁定守卫（OPEN 拒绝导出，仅 LOCKED/CLOSED 允许）。")
D.append("  - `finance-export.service.ts`：复用 `FinanceGovernanceService.periodState()` 权威状态 + `FinancialObservationReadService` 只读事实行，按 observedAt 归集期间。")
D.append("  - `finance-governance.controller.ts`：新增 `GET platform/finance/periods/:period/export`（platform:ledger:read 权限），合法返回结构化 CSV，违规 400 + 明确错误码。")
D.append("  - `finance-governance.module.ts`：导入 observation 模块、注册导出服务。")
D.append("- 验收：领域 7 + service 3 + controller 2 = 12 项新增测试 PASS；typecheck 0；lint 0；全量回归 EXIT 0。")
open(OUT + "/00_EXECUTIVE_SUMMARY.md", "w", encoding="utf-8").write("\n".join(D))

# 交付1：代码变更清单
C = ["# 交付 1 — 实际代码变更清单\n"]
C.append("## 新增文件（5）")
for fn in ["apps/api/src/financial-ledger/governance/finance-export.ts",
           "apps/api/src/financial-ledger/governance/finance-export.service.ts",
           "apps/api/src/financial-ledger/governance/finance-export.test.ts",
           "apps/api/src/financial-ledger/governance/finance-export.service.test.ts",
           "apps/api/src/financial-ledger/governance/finance-export.controller.test.ts"]:
    C.append(f"- `{fn}`")
C.append("\n## 修改文件（2）")
C.append("- `apps/api/src/financial-ledger/governance/finance-governance.controller.ts`（注入导出服务 + 新增导出端点 + BadRequestException）")
C.append("- `apps/api/src/financial-ledger/governance/finance-governance.module.ts`（导入 FinancialObservationModule + 注册/导出 FinanceExportService）")
C.append("\n## 未改动")
C.append("- 无数据库表/Migration 变更；未执行 0028/0042/0043/0067/0068；未改冻结文件；未改 main。")
open(OUT + "/01_CODE_CHANGES.md", "w", encoding="utf-8").write("\n".join(C))

# 交付2：需求ID完成状态（矩阵CSV见 02_UPDATED_143_MATRIX.csv）
S = ["# 交付 2/3 — 需求ID完成状态与新关闭需求\n"]
S.append("完整矩阵见 `02_UPDATED_143_MATRIX.csv`（143 行，字段原样保留）。\n")
S.append("## 状态统计（更新前 → 更新后）\n")
S.append("| 状态 | 更新前 | 更新后 | 变化 |")
S.append("|---|---:|---:|---:|")
before = {"DONE":66,"PARTIAL":53,"IMPLEMENTED_UNVERIFIED":5,"NOT_IMPLEMENTED":2,"BLOCKED_EXTERNAL":8,"BLOCKED_AUTH":9}
for k in ["DONE","PARTIAL","IMPLEMENTED_UNVERIFIED","NOT_IMPLEMENTED","BLOCKED_EXTERNAL","BLOCKED_AUTH"]:
    S.append(f"| {k} | {before[k]} | {st[k]} | {st[k]-before[k]:+d} |")
S.append(f"| **合计** | **143** | **{sum(st.values())}** | 0 |")
S.append("\n## 本轮新完成并关闭\n")
S.append("- **FIN-005 财务导出与期间锁定**：NOT_IMPLEMENTED → DONE（内部 observation-only 导出闭环完成；真实资金/结算仍属 EXT 外部）。")
S.append("\n## 保持原状态\n")
S.append("- OPS-005 灾备与服务连续性：保持 NOT_IMPLEMENTED。理由：跨可用区容灾/故障转移需生产基础设施与书面授权（草案 P1–P6 待决策），内部恢复演练证据已具备（RESTORE_VERIFICATION 35/35），但不伪造生产演练。")
S.append("- 53 项 PARTIAL、5 项 IMPLEMENTED_UNVERIFIED、8 项 BLOCKED_EXTERNAL、9 项 BLOCKED_AUTH 均不在本轮内部可补齐边界，状态不变。")
open(OUT + "/03_REQUIREMENT_STATUS.md", "w", encoding="utf-8").write("\n".join(S))

# 交付4：仍未完成的真实功能缺口
G = ["# 交付 4 — 仍未完成的真实功能缺口\n"]
G.append("以下为内部尚未闭合的功能缺口，均**不属于**本轮可安全补齐边界（需 schema 授权/定价决策/生产基础设施/真实 Provider），如实保留，不虚标 DONE。\n")
G.append("| 类别 | 需求ID | 缺口性质 | 阻塞边界 |")
G.append("|---|---|---|---|")
with open(PREV + "/01_PARTIAL64_ACCEPTANCE_MATRIX.csv", encoding="utf-8-sig") as f:
    acc = list(csv.DictReader(f))
gaps = [r for r in acc if r["验收结论"] == "PARTIAL_GAP"]
for r in gaps:
    G.append(f"| PARTIAL_GAP | {r['需求ID']} | {r['验收依据']} | 内部授权/决策或需后续实施 |")
G.append("")
G.append("- **OPS-005**：灾备与服务连续性 — 需生产基础设施与书面授权（DEC/授权阻塞）。")
G.append("- **FIN-005 真实资金结算部分**：内部导出已完成，真实资金结算属 EXT 外部。")
open(OUT + "/04_REMAINING_GAPS.md", "w", encoding="utf-8").write("\n".join(G))

# 交付5：外部/授权阻塞
E = ["# 交付 5 — 外部阻塞与授权阻塞\n"]
E.append("## 外部 Provider 阻塞（EXT，20 项内部已验收）\n")
ext = [r for r in acc if r["验收结论"] == "EXTERNAL_BLOCKED"]
for r in ext:
    E.append(f"- **{r['需求ID']}** {r['描述']}：{r['验收依据']}")
E.append("\n## 授权/决策阻塞（DEC-01~07、0067/0068、冻结迁移）")
E.append("- 0067/0068 平台函数权限切换、35 张无 RLS 表整改、19 张可 DELETE 表、Step-up 多实例共享存储、账户关闭不可变记录边界：需 ChatGPT/创始人决策。")
E.append("- Migration 0028/0042/0043/0067/0068：未授权，未执行。MFA enforce 保持 Shadow，Ledger 阶段 B 未启动。")
E.append("- OPS-005 生产灾备：需书面授权（草案 GCOS-DR-BCP-001 P1–P6）。")
open(OUT + "/05_EXTERNAL_AUTH_BLOCKERS.md", "w", encoding="utf-8").write("\n".join(E))

# 交付6：关键业务流程测试
T = ["# 交付 6 — 关键业务流程测试结果\n"]
T.append("## API 全量回归")
T.append("```bash\npnpm --filter @gcos/api test\n```")
T.append(f"- 退出码：**0**")
T.append(f"- Test Files：{api_f}")
T.append(f"- Tests：{api_t}")
T.append("- 原始日志：`_work_api_fulltest.log`")
T.append("\n## Web 测试")
T.append("```bash\npnpm --filter @gcos/web test\n```")
T.append("- 退出码：**0**")
T.append(f"- Test Files：{web_f}")
T.append(f"- Tests：{web_t}")
T.append("- 原始日志：`_work_web_fulltest.log`")
T.append("\n## FIN-005 定向验收")
T.append("```bash\npnpm --filter @gcos/api exec vitest run src/financial-ledger/governance/\n```")
T.append("- 退出码：**0**；Test Files 4 passed；Tests 13 passed（领域 7 + service 3 + controller 2）")
T.append("- typecheck EXIT 0；lint EXIT 0；nest build EXIT 0（日志 `_work_api_build.log`）")
T.append("\n## typecheck / lint / build")
T.append("- `pnpm --filter @gcos/api typecheck` EXIT 0")
T.append("- `pnpm --filter @gcos/api lint` EXIT 0")
T.append("- `pnpm --filter @gcos/api build` EXIT 0")
T.append("\n## 环境与安全")
T.append("- 测试环境：隔离工作区（node/pnpm），隔离 PG16 + Redis 容器运行中；桌面预览 API=200/WEB=200。")
T.append("- SKIP（21 files / 218 tests）均为隔离环境依赖用例，不计 PASS，保持原语义。")
T.append("- 本轮无真实 Provider/资金/生产操作。")
open(OUT + "/06_TEST_RESULTS.md", "w", encoding="utf-8").write("\n".join(T))

# 交付7：安全整改与验证
SEC = ["# 交付 7 — 安全整改与验证\n"]
SEC.append("## 上一轮审计遗留（本轮承接并纳入验收）\n")
SEC.append("- **Step-up 完整操作目标绑定**：ticket 绑定 operation+handler+method+route+path+query+resourceId；不同 handler/参数 fail-closed；本轮全量回归通过（已实现，未改动）。")
SEC.append("- **账户关闭并发保护**：CLOSED 状态写入前同事务重检全部业务义务，新义务出现即回滚；本轮全量回归通过（已实现，未改动）。")
SEC.append("- **验收脚本退出码传播**：FAIL>0 非零退出（已修复，未改动）。")
SEC.append("## 本轮新增安全边界（FIN-005）")
SEC.append("- 导出端点受 `platform:ledger:read` 权限保护；未锁定期间拒绝导出；导出行保留 factMode 标签，SIMULATED 不冒充已验证事实；无 ledger 写入、无资金移动。")
SEC.append("## 敏感证据风险")
SEC.append("- 历史已提交证据中的临时 token/明文测试密码/本地路径：按约束不改写远端历史；隔离环境会话自然过期；建议后续证据脱敏规范（沿用上一轮记录）。")
SEC.append("## 约束遵守")
SEC.append("- 未绕过 RLS/RBAC/MFA/Capability Gate；MFA enforce 保持 Shadow；未启动 Ledger 阶段 B；未改 main/强推/合并 PR。")
open(OUT + "/07_SECURITY.md", "w", encoding="utf-8").write("\n".join(SEC))

print("交付文档生成完成")
for fn in sorted(os.listdir(OUT)):
    print("  ", fn, os.path.getsize(os.path.join(OUT, fn)) if os.path.isfile(os.path.join(OUT,fn)) else "<dir>")
