# GCOS 剩余功能闭环 — GCOS-UNIFIED-REMAINING-FUNCTIONS-COMPLETION-001

- 执行日期：2026-12-19（Asia/Shanghai）
- 基线 HEAD：`e1fafa5eae8e54f22cdca98e12771d4d0f7dcf97`（未改 main、未推送、未强推、未建/并 PR）
- 权威工作区：`<AUTHORITY_WORKSPACE>`；备份：`<BACKUP_ROOT>\CURRENT`（单份滚动、no-prune）
- 基线：承接上一轮 PARTIAL 验收交付（DONE 66 / PARTIAL 53 / IMPLEMENTED_UNVERIFIED 5 / NOT_IMPLEMENTED 2 / BLOCKED_EXTERNAL 8 / BLOCKED_AUTH 9）

## 本轮定位

按任务书强制原则（不重复开发已实现功能、不虚标、不碰授权边界），本轮**不做全平台重写/重复盘点**。基于上一轮逐项验收台账，53 项 PARTIAL 中 20 项为 EXTERNAL_BLOCKED（真实 Provider/DEC 决策阻塞，不可内部补齐），33 项 PARTIAL_GAP 中多数阻塞在 schema 授权/定价决策/生产基础设施。聚焦**边界最清晰、可真实验收的内部缺口**做实质实施。

## 本轮实质代码进展：FIN-005 财务导出与期间锁定（NOT_IMPLEMENTED → DONE）

- 核实结论：期间锁定/审批域**已完整实现**（domain + service + controller + PG 持久化 + 测试），矩阵 `STATIC_NO_MATCH` 描述过时；不重复开发。真正缺的是**财务导出 API**。
- 新增实现（observation-only，不碰真实资金/表/冻结迁移）：
  - `finance-export.ts`：导出范围模型 + 确定性 CSV + factMode 标注 + 期间锁定守卫（OPEN 拒绝导出，仅 LOCKED/CLOSED 允许）。
  - `finance-export.service.ts`：复用 `FinanceGovernanceService.periodState()` 权威状态 + `FinancialObservationReadService` 只读事实行，按 observedAt 归集期间。
  - `finance-governance.controller.ts`：新增 `GET platform/finance/periods/:period/export`（platform:ledger:read 权限），合法返回结构化 CSV，违规 400 + 明确错误码。
  - `finance-governance.module.ts`：导入 observation 模块、注册导出服务。
- 验收：领域 7 + service 3 + controller 2 = 12 项新增测试 PASS；typecheck 0；lint 0；全量回归 EXIT 0。

