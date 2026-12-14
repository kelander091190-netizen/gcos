# GCOS Phase 3.1 — Unified Founder Decision Package 最终交付报告

任务编号：`GCOS-COMMERCIAL-V1-PHASE3-1-UNIFIED-FOUNDER-DECISION-PACKAGE-001`

任务类型：决策文件整合、架构审查、实施授权准备

阶段：`DESIGN / FOUNDER DECISION PREPARATION`

工作区：`E:/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127`

最终状态：`DECISION PACKAGE COMPLETE / PENDING FOUNDER DECISION`

## 1. 最终结论

本任务已将 Phase 3.1 原始 `DR-P31-01` 至 `DR-P31-08` 与 REV-R2 身份核验扩展 `DR-P31-09` 至 `DR-P31-12` 整合为统一创始人审批包。

本包没有重新实施任何源码、Migration、数据库、权限、Provider、真实身份资料或真实资金工作。

全部 12 项决策均为推荐裁决，均保持：

```text
PENDING FOUNDER DECISION
```

独立财务政策 `FIN-P31-ZERO-JOURNAL-01` 同样保持 `PENDING FOUNDER DECISION`。`DR-M1A2-002` 仍为 `OPEN`。

## 2. 新建文件与实际路径

新建目录：

```text
docs/decisions/GCOS-COMMERCIAL-V1-PHASE3-1-UNIFIED-FOUNDER-DECISION-PACKAGE-001/
```

新建文件：

| 文件 | 实际路径（相对工作区） | 用途 |
|---|---|---|
| `UNIFIED_FOUNDER_DECISION_REQUEST.md` | `docs/decisions/GCOS-COMMERCIAL-V1-PHASE3-1-UNIFIED-FOUNDER-DECISION-PACKAGE-001/UNIFIED_FOUNDER_DECISION_REQUEST.md` | 12 项决策完整审批文本 |
| `FOUNDER_DECISION_MATRIX.md` | `docs/decisions/GCOS-COMMERCIAL-V1-PHASE3-1-UNIFIED-FOUNDER-DECISION-PACKAGE-001/FOUNDER_DECISION_MATRIX.md` | 12 项决策矩阵、分类和签署栏 |
| `KYB_KYC_FINAL_ARCHITECTURE.md` | `docs/decisions/GCOS-COMMERCIAL-V1-PHASE3-1-UNIFIED-FOUNDER-DECISION-PACKAGE-001/KYB_KYC_FINAL_ARCHITECTURE.md` | KYB/KYC 最终架构与权限边界 |
| `REFUND_EVIDENCE_AND_FINANCIAL_POLICY_DECISION.md` | `docs/decisions/GCOS-COMMERCIAL-V1-PHASE3-1-UNIFIED-FOUNDER-DECISION-PACKAGE-001/REFUND_EVIDENCE_AND_FINANCIAL_POLICY_DECISION.md` | 退款证据链与零费率 Journal 独立财务决策 |
| `UNIFIED_AUDIT_AND_PERMISSION_DECISION.md` | `docs/decisions/GCOS-COMMERCIAL-V1-PHASE3-1-UNIFIED-FOUNDER-DECISION-PACKAGE-001/UNIFIED_AUDIT_AND_PERMISSION_DECISION.md` | 统一审计、权限和数据最小化边界 |
| `IMPLEMENTATION_AUTHORIZATION_MATRIX.md` | `docs/decisions/GCOS-COMMERCIAL-V1-PHASE3-1-UNIFIED-FOUNDER-DECISION-PACKAGE-001/IMPLEMENTATION_AUTHORIZATION_MATRIX.md` | A–H 后续实施授权矩阵 |
| `EVIDENCE_INDEX.md` | `docs/decisions/GCOS-COMMERCIAL-V1-PHASE3-1-UNIFIED-FOUNDER-DECISION-PACKAGE-001/EVIDENCE_INDEX.md` | 输入文件、SHA、边界与冲突核对证据 |
| `FINAL_DELIVERY_REPORT.md` | `docs/decisions/GCOS-COMMERCIAL-V1-PHASE3-1-UNIFIED-FOUNDER-DECISION-PACKAGE-001/FINAL_DELIVERY_REPORT.md` | 本最终报告 |
| `evidence/UNIFIED_DECISION_PACKAGE_SHA256.txt` | `docs/decisions/GCOS-COMMERCIAL-V1-PHASE3-1-UNIFIED-FOUNDER-DECISION-PACKAGE-001/evidence/UNIFIED_DECISION_PACKAGE_SHA256.txt` | 本包新增文档 SHA-256 manifest |

修订文件：无。本任务没有修改 Phase 3.1 原始决策文件和 REV-R2 身份扩展文件；这些文件仍保留在其原目录。

## 3. 12 项决策推荐裁决摘要

| 编号 | 推荐裁决 | 当前状态 |
|---|---|---|
| DR-P31-01 | 接受 KYB 自助提交、补充和重提设计；保留 0026 枚举 | PENDING FOUNDER DECISION |
| DR-P31-02 | 接受权威退款证据链设计；零费率 Journal 单独裁决 | PENDING FOUNDER DECISION |
| DR-P31-03 | 接受统一平台审计只读投影 | PENDING FOUNDER DECISION |
| DR-P31-04 | 接受 UNKNOWN 恢复必须验证权威证据 | PENDING FOUNDER DECISION |
| DR-P31-05 | 接受 KYB 按 Tenant 精确查询 | PENDING FOUNDER DECISION |
| DR-P31-06 | 接受新审计 reasonCode 方案，不回填历史 | PENDING FOUNDER DECISION |
| DR-P31-07 | 暂缓商户订单处置入口 | PENDING FOUNDER DECISION |
| DR-P31-08 | 接受统一审计筛选与 keyset cursor 分页 | PENDING FOUNDER DECISION |
| DR-P31-09 | 接受分层 KYC、买家默认不 KYC | PENDING FOUNDER DECISION |
| DR-P31-10 | 接受企业、自然人、关系、案件和证据独立建模 | PENDING FOUNDER DECISION |
| DR-P31-11 | 接受独立身份资料安全域 | PENDING FOUNDER DECISION |
| DR-P31-12 | 接受身份核验与运营、支付、结算、提现授权分离 | PENDING FOUNDER DECISION |

## 4. 财务政策单独决策

| 事项 | 结论 |
|---|---|
| `FIN-P31-ZERO-JOURNAL-01` | Mock 零费率订单是否生成仅表达已验证结算事实的 journal，必须独立批准；当前 PENDING FOUNDER DECISION |
| `DR-M1A2-002` | 仍为 OPEN；本包不重开、不关闭 |
| 批准 DR-P31-02 的后果 | 只接受证据链架构方向，不等于批准零费率 Journal 财务政策 |
| 旧订单 | 不回填、不伪造历史 quote/journal/digest |
| 新订单 | 必须走 Cart → Quote → Checkout → PaymentIntake → Settlement 权威链路 |
| 冻结语义 | PAY-SM、PAY-EI、Financial Ledger、Refund R2 不变 |

## 5. KYB/KYC 最终架构摘要

- `MerchantEntity` 表达企业主体；`NaturalPerson` 表达自然人主体。
- `PersonRelationship` 独立表达 UBO、Director、Legal Representative、Authorized Representative 的角色、范围、有效期和状态。
- 一个自然人可关联多个企业；一个企业可关联多个自然人；同一自然人同企业多角色时每角色独立关系记录。
- KYB 企业摘要与 KYC 自然人案件是独立状态机。
- `merchant_review` 仅保留企业层 KYB 摘要，不承载自然人身份状态。
- `VerificationCase`、`VerificationEvidence`、`VerificationDecision`、`ReviewHistory`、`IdentityAccessAudit` 组成完整身份核验与审计链。
- KYC VERIFIED 不自动改变 `tenant.status`，不自动授权支付、结算或提现。

## 6. 身份资料安全及责任边界

- 身份文件不得复用 `file_object` 的 `product_cover` / `digital_delivery` 体系。
- 身份文件不进入商品 presigned download 流程。
- 使用独立 bucket/prefix、独立密钥、独立元数据、独立访问控制和访问审计。
- 默认脱敏；完整查看按 case/purpose 授权；批量导出默认禁用。
- 必须记录 SHA-256、object version、size、content type、key ref、policy version。
- `VIEW` / `DOWNLOAD` / `EXPORT` / `VERIFY` / `DELETE_REQUEST` 全量审计。
- 保留期限、删除例外、跨境传输均为 `LEGAL_OPINION_REQUIRED`。
- Provider 字段、endpoint、能力、国家覆盖范围和责任边界均为 `PROVIDER_CONTRACT_REQUIRED`。
- 身份核验 Provider 与 Payment Provider 必须分别处理。
- KYB/KYC 通过不自动授予资金处理、结算或提现权限。

## 7. 后续实施授权矩阵

后续阶段已拆分为：

| 阶段 | 内容 |
|---|---|
| A | KYB 自助提交、补充及重提 |
| B | KYB/KYC 身份主体与关联关系模型 |
| C | 身份核验案件、决策和历史 |
| D | 身份资料独立存储与访问审计 |
| E | Mock 退款权威证据链 |
| F | UNKNOWN 退款恢复验证 |
| G | 平台统一审计 |
| H | 隔离 PG16 Runtime Acceptance |

每个阶段均列明允许源码范围、预计 Migration 范围、数据库授权、测试范围、禁止事项、验收证据和是否需单独创始人授权。

本任务只制作授权矩阵，不执行任何阶段。

## 8. 法律与 Provider 待确认事项

仍需法律意见：

- 适用法域与监管身份。
- KYC/KYB 强制范围与阈值。
- UBO 定义和穿透规则。
- 买家 KYC 义务。
- 身份资料保留期限。
- 删除例外与数据主体权利。
- 跨境传输机制。
- `DR-M1A2-002` 费用、佣金、收入确认和结算政策最终裁定。

仍需 Provider 合同或技术确认：

- 身份核验 Provider 是否存在及字段、API、能力、覆盖范围。
- 支付 Provider 对 KYB/KYC 材料的要求。
- Provider 结果与 GCOS 内部决策的责任边界。
- Provider 数据保留、传输和删除义务。
- 不得虚构任何 endpoint、字段、能力或合同结论。

## 9. SHA-256 验证结果

输入基线校验：

```text
DESIGN_EXTENSION_SHA256: 12/12 OK
PHASE3_1_SOURCE_SHA256_BASELINE: 18/18 OK
```

本包新增文档 manifest：

```text
UNIFIED_DECISION_PACKAGE_SHA256: 8/8 OK
```

manifest 路径：

```text
docs/decisions/GCOS-COMMERCIAL-V1-PHASE3-1-UNIFIED-FOUNDER-DECISION-PACKAGE-001/evidence/UNIFIED_DECISION_PACKAGE_SHA256.txt
```

## 10. 冻结边界检查结果

```text
DR-P31-01_TO_08_PRESERVED: YES
DR-P31-09_TO_12_INCLUDED: YES
ALL_DECISIONS_PENDING: YES
KYB_KYC_SEPARATION: YES
MERCHANT_REVIEW_ENTERPRISE_SUMMARY_ONLY: YES
IDENTITY_DOCUMENTS_ISOLATED: YES
ZERO_JOURNAL_FINANCE_DECISION_SEPARATE: YES
DR_M1A2_002: OPEN
PHASE2_PERMISSION_MATRIX_CHANGED: NO
PAY_SM_CHANGED: NO
PAY_EI_CHANGED: NO
FINANCIAL_LEDGER_FROZEN_SEMANTICS_CHANGED: NO
REFUND_R2_FROZEN_SEMANTICS_CHANGED: NO
MIGRATION_NUMBERS_CONFIRMED: NO
MIGRATION_NUMBERS_STATUS: PENDING REGISTRY VERIFICATION
```

## 11. 操作边界确认

```text
BUSINESS_SOURCE_CHANGED: NO
MIGRATION_CREATED: NO
MIGRATION_REGISTERED: NO
MIGRATION_EXECUTED: NO
DATABASE_CONNECTED: NO
SQL_EXECUTED: NO
RLS_ROLE_PERMISSION_DEFINER_CHANGED: NO
REAL_PROVIDER_CONNECTED: NO
REAL_IDENTITY_DOCUMENT_PROCESSED: NO
REAL_FUNDS_TOUCHED: NO
PRODUCTION_DEPLOYED: NO
FORMAL_FULL_BACKUP_CREATED: NO
```

## 12. 当前离真正商业运营还缺少的关键事项

- 创始人逐项签署 DR-P31-01 至 DR-P31-12。
- 创始人单独裁决 `FIN-P31-ZERO-JOURNAL-01`，并明确 `DR-M1A2-002` 是否继续 OPEN。
- 法律意见闭合 KYC/KYB 范围、UBO、买家 KYC、保留期限、删除例外和跨境传输。
- Provider 合同、API 能力、责任边界和安全评估。
- 每个实施阶段取得单独实施授权。
- POLICY-004 前置正式完整备份门禁。
- 后继 Migration 编号经 Migration Ledger / Registry 确认。
- 隔离 PG16 Runtime Acceptance。
- 真实支付 Provider、真实资金、退款、结算和 Payout 的独立授权。
- 生产数据库、Redis、邮件、云部署和 S6–S8 业务阶段。

## 13. 最终状态

```text
DECISION PACKAGE COMPLETE / PENDING FOUNDER DECISION
IMPLEMENTATION: NOT_STARTED
COMMERCIAL V1 RELEASE READINESS: NOT READY
COMMERCIAL RELEASE STATUS: NOT READY
```
