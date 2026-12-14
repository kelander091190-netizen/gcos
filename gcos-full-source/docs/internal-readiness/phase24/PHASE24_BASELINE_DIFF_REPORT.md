# Phase 24 基线差异报告

任务：`GCOS-PHASE24-COMMERCIAL-CLOSURE-AND-PERSISTENCE-001` · 第二节

## 基线来源

- 唯一权威源码：`E:/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127`
- 对照备份：`I:/GCOS/GCOS_BACKUP_20261209_173051/source_code`（Phase21B+22 收尾完整备份，早于 Phase23/24）
- Phase23 未建立新的完整代码备份，因此本差异表是“前置完整备份 → 当前工作区”的累计差异；Phase23 继承项与 Phase24 新增项在下文分开标注。

## 累计源码差异

共 19 个源码文件不同（排除 `dist`、`node_modules`、`.next`、coverage）：

| 状态 | 文件 | 累计增删 | 归属 |
| --- | --- | --- | --- |
| MODIFIED | `apps/api/src/app.module.ts` | +2 / -0 | Phase24 |
| MODIFIED | `apps/api/src/buyer/buyer-fulfillment.service.ts` | +100 / -17 | Phase24 |
| MODIFIED | `apps/api/src/buyer/buyer-order-resolver.service.ts` | +28 / -20 | Phase24 |
| MODIFIED | `apps/api/src/buyer/guest-order-trust-anchor.service.ts` | +47 / -2 | Phase24 |
| MODIFIED | `apps/api/src/buyer/phase20-buyer-services.test.ts` | +123 / -64 | Phase24 |
| MODIFIED | `apps/api/src/merchant/merchant-team.controller.ts` | +6 / -6 | Phase24 |
| MODIFIED | `apps/api/src/merchant/merchant-team.service.ts` | +252 / -69 | Phase24（含 lint 修复） |
| MODIFIED | `apps/api/src/platform/platform-audit-query.service.ts` | +40 / -5 | Phase23 继承 |
| MODIFIED | `apps/api/src/platform/platform-audit-risk.test.ts` | +16 / -0 | Phase23 继承 |
| MODIFIED | `apps/api/src/platform/platform.controller.ts` | +4 / -0 | Phase23 继承 |
| NEW | `apps/api/src/website/import-registered-template.dto.test.ts` | +27 / -0 | Phase23 继承 |
| MODIFIED | `apps/api/src/website/template.service.ts` | +71 / -0 | Phase23 继承 + Phase24 `get()` |
| MODIFIED | `apps/api/src/website/website.controller.ts` | +20 / -0 | Phase23 继承 + Phase24 detail 路由 |
| MODIFIED | `apps/api/src/website/website.dto.ts` | +8 / -4 | Phase23 继承 |
| NEW | `apps/api/src/financial-ledger/governance/finance-governance.controller.ts` | +142 / -0 | Phase24 |
| NEW | `apps/api/src/financial-ledger/governance/finance-governance.dto.ts` | +26 / -0 | Phase24 |
| NEW | `apps/api/src/financial-ledger/governance/finance-governance.module.ts` | +17 / -0 | Phase24 |
| NEW | `apps/api/src/financial-ledger/governance/finance-governance.service.test.ts` | +74 / -0 | Phase24 |
| NEW | `apps/api/src/financial-ledger/governance/finance-governance.service.ts` | +254 / -0 | Phase24（含 lint/typecheck 修复） |

## 未变更的关键基线

- 三项冻结文件 SHA-256 未变，详见 `PHASE24_FROZEN_HASH_REPORT.md`。
- PRD 矩阵 SHA-256 未变。
- Migration 0028 / 0042 / 0043 文件未修改、未执行、未登记。
- 未发现历史 ZIP 覆盖当前代码的证据。
- 未修改生产配置、Provider 配置、真实资金或真实身份资料。

## 说明

本阶段没有建立新备份。任务书明确“不得把新增备份设为本阶段开发前置条件”；历史备份 `GCOS_BACKUP_20261209_173051` 与 `GCOS_BACKUP_20261209_153815` 均未被清理、移动或覆盖。
