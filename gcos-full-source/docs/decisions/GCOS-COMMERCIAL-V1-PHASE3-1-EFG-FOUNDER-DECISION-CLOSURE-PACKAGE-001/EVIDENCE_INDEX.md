# E/F/G 创始人决策闭合包 — 证据索引

任务编号：`GCOS-COMMERCIAL-V1-PHASE3-1-EFG-FOUNDER-DECISION-CLOSURE-PACKAGE-001`

本索引列出本包使用的原始证据与只读核对结果。所有路径均相对 `E:/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127`，除非另注。

---

## 1. 已确认事项证据

| 事项 | 证据路径 / 来源 | 核对结果 |
|---|---|---|
| DR-P31-01 设计方向已确认 | 创始人任务书 `GCOS-COMMERCIAL-V1-PHASE3-1-IDENTITY-AD-SOURCE-IMPLEMENTATION-001`，授权性质 `FOUNDER APPROVED — SOURCE IMPLEMENTATION ONLY`（当前对话历史） | 不重新提问；A-D 源码已完成并审计 |
| A-D 源码实施报告 | `docs/recovery/post-zip-history/GCOS_COMMERCIAL_V1_PHASE3_1_IDENTITY_AD_SOURCE_IMPLEMENTATION_001/SOURCE_IMPLEMENTATION_REPORT.md` | 与源码主体一致 |
| A-D 最终证据审计 | `docs/recovery/post-zip-history/GCOS_COMMERCIAL_V1_PHASE3_1_AD_FINAL_EVIDENCE_AUDIT_AND_EG_READINESS_001/FINAL_EVIDENCE_AUDIT_AND_EG_READINESS.md` | `PASS_WITH_LIMITATIONS`；P0=0；P1=3 |
| DR-P31-09～12 设计方向已批准 | 创始人当前任务书第一节第 2 条 | 按创始人当前指令记为已确认；既有归档中未见单独签署页，本包不补造日期/路径 |
| DR-P31-07 暂缓 | `docs/recovery/post-zip-history/GCOS_COMMERCIAL_V1_PHASE3_1_OPERATIONAL_P0_DECISION_001/DECISION_REQUEST.md` §DR-P31-07 | 保持 DEFERRED |
| D-1/D-2/D-3 统一裁决 | 当前对话创始人消息 `GCOS-COMMERCIAL-V1-PHASE3-1-E-FOUNDER-DECISION-001`；本包 `FOUNDER_DECISION_REGISTRATION_D1_D2_D3.md` | APPROVED（已登记，签署待补）；实施未授权 |
| DR-M1A2-002 OPEN | `docs/decisions/GCOS-COMMERCIAL-V1-PHASE3-1-UNIFIED-FOUNDER-DECISION-PACKAGE-001/FOUNDER_DECISION_MATRIX.md` §3；`REFUND_EVIDENCE_AND_FINANCIAL_POLICY_DECISION.md` §5 | REMAINS OPEN |
| Phase 2 权限矩阵冻结 | `docs/decisions/GCOS-COMMERCIAL-V1-PHASE3-1-UNIFIED-FOUNDER-DECISION-PACKAGE-001/UNIFIED_AUDIT_AND_PERMISSION_DECISION.md` §6；`apps/api/src/platform/commercial-platform.guard.ts` | OWNER/ADMIN；`platform:refund:resolve` 无 alias |

---

## 2. 原待裁决事项证据与当前状态

| 决策 | 证据路径 | 关键内容 |
|---|---|---|
| DR-P31-02 | `GCOS-COMMERCIAL-V1-PHASE3-1-E-FOUNDER-DECISION-001`；`FOUNDER_DECISION_REGISTRATION_D1_D2_D3.md` | D-3 APPROVED：基于 `MOCK_ONLY_ORDER_BINDING` 的新订单退款权威链；无 Journal；旧订单不回填 |
| DR-P31-03 | `docs/recovery/post-zip-history/GCOS_COMMERCIAL_V1_PHASE3_1_OPERATIONAL_P0_DECISION_001/DECISION_REQUEST.md` §DR-P31-03；`docs/decisions/GCOS-COMMERCIAL-V1-PHASE3-1-UNIFIED-FOUNDER-DECISION-PACKAGE-001/UNIFIED_AUDIT_AND_PERMISSION_DECISION.md` | `gcos_platform_audit_unified_list`、四种来源、权限、数据最小化 |
| DR-P31-04 | `DECISION_REQUEST.md` §DR-P31-04；`REFUND_EVIDENCE_AND_FINANCIAL_POLICY_DECISION.md` §6 | binding digest、generation、quote/journal 有效性、失败状态 |
| DR-P31-05 | `DECISION_REQUEST.md` §DR-P31-05；`KYB_STATE_MACHINE_AND_PERMISSION_MATRIX.md` §4.4 | `gcos_platform_merchant_review_get`、精确查询 |
| DR-P31-06 | `DECISION_REQUEST.md` §DR-P31-06 | `decide_v2`、reasonCode、历史不回填 |
| DR-P31-08 | `DECISION_REQUEST.md` §DR-P31-08；`UNIFIED_AUDIT_AND_PERMISSION_DECISION.md` §5 | keyset cursor、服务端筛选 |
| FIN-P31-ZERO-JOURNAL-01 | `GCOS-COMMERCIAL-V1-PHASE3-1-E-FOUNDER-DECISION-001`；`FOUNDER_DECISION_REGISTRATION_D1_D2_D3.md`；本包 `FIN_P31_ZERO_JOURNAL_01_INDEPENDENT_DECISION.md` | D-1 APPROVED：拒绝 Ledger v1 Journal；签署栏仍为空；Ledger v1 不可行结论不变 |
| MOCK_ONLY_ORDER_BINDING | `GCOS-COMMERCIAL-V1-PHASE3-1-E-FOUNDER-DECISION-001`；`FOUNDER_DECISION_REGISTRATION_D1_D2_D3.md` | D-2 APPROVED：替代证据模型；仅 Mock 证据关联，不代表真实资金 |

| 财务政策最终化 | `docs/decisions/GCOS-COMMERCIAL-V1-PHASE3-1-E-FINANCIAL-POLICY-AND-IMPLEMENTATION-AUTHORIZATION-PACKAGE-001/` | 当前源码核查、唯一推荐方案、E/F/G 依赖、授权矩阵；不授权实施 |

---

## 3. 当前源码能力证据

| 能力 | 源码路径 | 只读核对结果 |
|---|---|---|
| 默认购买链路 | `apps/api/src/order/order.service.ts` | `createOrder` 与 `mockPay` 存在；未发现 Quote/Checkout/PaymentIntake/Settlement 调用，符合“需 E 阶段修复”的现状 |
| 退款权威证据 fail-closed | `apps/api/src/refund/refund.service.ts` | 缺 `quoteSnapshot` / `originalJournalId` 时返回 `REFUND_AUTHORITATIVE_EVIDENCE_MISSING` |
| UNKNOWN 恢复 | `apps/api/src/refund/refund.service.ts:367-396`、`platform-refund.controller.ts:151-174` | 已有权限与 generation/digest 格式校验；无 binding 权威核验 |
| 平台审计 | `apps/api/src/platform/platform.service.ts:133` | 仍调用 `gcos_platform_audit_list`，无统一投影 |
| 平台权限 | `apps/api/src/platform/commercial-platform.guard.ts` | Phase 2 权限矩阵无 alias 扩展 |
| A-D 身份源码 | `apps/api/src/identity/` | 源码完成；P1 见 A-D 最终证据审计 |

---

## 4. Migration Registry 证据

| 项目 | 路径 | 核对结果 |
|---|---|---|
| V2 权威控制 | `infrastructure/db/postgres_migration_ledger_control_v2.sql` | seed 覆盖 0001–0022，48 行 |
| 0023 扩展 | `docs/recovery/post-zip-history/GCOS_MVP05_PAYMENT_EVENT_PERSISTENCE_PG16_RUNTIME_VALIDATION_001/0023_REGISTRY_EXTENSION_V2.sql` | step_order 25 |
| 0024 扩展 | `docs/recovery/post-zip-history/GCOS_MVP05_FINANCIAL_LEDGER_PG16_RUNTIME_VALIDATION_001/0024_REGISTRY_EXTENSION_V2.sql` | step_order 26 |
| 0025 扩展 | `docs/recovery/post-zip-history/GCOS_MVP05_REFUND_LIFECYCLE_R2_PG16_PERSISTENCE_AND_RUNTIME_001/0025_REGISTRY_EXTENSION_V2.sql` | step_order 27 |
| 0026 扩展 | `docs/recovery/post-zip-history/GCOS_COMMERCIAL_V1_PHASE2_IMPLEMENTATION_001/0026_REGISTRY_EXTENSION_V2.sql` | step_order 28；当前最高 |
| 文件系统 | `infrastructure/db/0026_commercial_v1_operations.sql` / `.down.sql` | 最高 Migration 为 0026；`0027*` / `0028*` 不存在 |

结论：本包不预设 E/F/G 的 Migration 编号；授权实施阶段必须重新核对 Registry。

---

## 5. 备份与边界证据

| 项目 | 证据 | 结论 |
|---|---|---|
| 当前正式备份 | `I:/GCOS/_backup_system/CURRENT.json` | `GCOS_BACKUP_20261204_062739` |
| A-D 实施后备份 | `I:/GCOS/GCOS_BACKUP_20261204_062739/GCOS_BACKUP_REPORT.md` | BACKUP PASS，SHA/CRC PASS，恢复抽样 12/12 |
| POLICY-004 | `docs/recovery/post-zip-history/GCOS_INFRA_DUAL_AREA_BACKUP_POLICY_004/GCOS-INFRA-DUAL-AREA-BACKUP-POLICY-004.md` | 普通文档在当前工作区更新，不创建新完整备份包 |
| 本包 SHA-256 清单 | `SHA256_MANIFEST.txt` | 覆盖本包全部决策文档；不含清单自身 |

---

## 6. 本包操作边界

```text
READ_ONLY_REVIEW: YES
FOUNDER_DECISION_REGISTERED: YES — D-1/D-2/D-3, signature pending
DECISION_DOCUMENTS_CREATED: YES
BUSINESS_SOURCE_CHANGED: NO
MIGRATION_CREATED: NO
MIGRATION_REGISTERED: NO
MIGRATION_EXECUTED: NO
SQL_EXECUTED: NO
DATABASE_CONNECTED: NO
RLS_ROLE_PERMISSION_DEFINER_CHANGED: NO
REAL_IDV_PROVIDER_CONNECTED: NO
REAL_PAYMENT_PROVIDER_CONNECTED: NO
REAL_IDENTITY_DOCUMENT_PROCESSED: NO
REAL_FUNDS_TOUCHED: NO
PRODUCTION_DEPLOYED: NO
FORMAL_FULL_BACKUP_CREATED: NO
HISTORICAL_DECISION_EVIDENCE_OVERWRITTEN: NO
```
