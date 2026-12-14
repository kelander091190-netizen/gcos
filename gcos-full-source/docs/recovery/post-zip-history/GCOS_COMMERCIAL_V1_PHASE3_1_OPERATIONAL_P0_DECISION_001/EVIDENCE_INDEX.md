# Phase 3.1 证据索引

任务编号：`GCOS-COMMERCIAL-V1-PHASE3-1-OPERATIONAL-P0-DECISION-001`

工作区：`E:/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127`

核验方式：只读源码阅读与本地 SHA-256 计算。未连接数据库、未执行 SQL、未执行 Migration、未改业务源码、未改 RLS/角色/权限/DEFINER、未创建正式备份包。

## 1. 本目录交付物

| 文件 | 作用 |
|---|---|
| `DECISION_REQUEST.md` | 8 项决策请求，每项含推荐、替代、商业影响、合规/资金风险、数据库影响、冻结影响 |
| `KYB_STATE_MACHINE_AND_PERMISSION_MATRIX.md` | KYB 状态机、业务标签、权限矩阵、函数与 API 设计 |
| `MOCK_REFUND_EVIDENCE_CHAIN_DESIGN.md` | 普通 Mock 订单退款证据链、binding、v2 context、UNKNOWN 核验 |
| `UNIFIED_AUDIT_DESIGN.md` | 统一审计数据模型、DEFINER 函数、筛选/分页、API 契约 |
| `P1_CONSOLIDATED_EVALUATION.md` | 五项 P1 的合并实施评估 |
| `MIGRATION_IMPACT_AND_ROLLBACK.md` | 0027/0028 建议影响、Down 与 Ledger 门禁 |
| `RISK_ANALYSIS.md` | 风险登记、资金/合规专项、实施闸门 |
| `IMPLEMENTATION_SEQUENCE_AND_ACCEPTANCE_TESTS.md` | 建议实施顺序与验收测试矩阵 |
| `FINAL_DELIVERY_REPORT.md` | 最终结论与边界声明 |
| `evidence/PHASE3_1_SOURCE_SHA256_BASELINE.txt` | 本轮引用源码的只读 SHA-256 基线 |

## 2. 上游证据来源

| 来源 | 位置 | 本轮用途 |
|---|---|---|
| Phase 3 最终报告 | `docs/recovery/post-zip-history/GCOS_COMMERCIAL_V1_PHASE3_OPERATIONAL_CLOSURE_001/FINAL_DELIVERY_REPORT.md` | 确认三个 P0、五项 P1 与当前状态 |
| Phase 3 决策请求 | 同目录 `DECISION_REQUEST.md` | 对照 DR-P3-01～06 |
| Phase 3 源码审计 | 同目录 `PHASE3_SOURCE_AUDIT.md` | 对照商户/平台断点 |

## 3. KYB 证据

| 文件与行 | 事实 |
|---|---|
| `infrastructure/db/0026_commercial_v1_operations.sql:80-81` | 当前枚举只有 5 个值 |
| `0026:86-104` | `merchant_review` 表、FORCE RLS、tenant policy |
| `0026:109-117` | 只对迁移时已有租户 seed；app 仅 SELECT |
| `0026:154-185` | 平台 KYB list，cap 100，无 tenant 过滤 |
| `0026:187-259` | decide 白名单、terminal states、审计缺 reasonCode |
| `apps/api/src/auth/auth.service.ts:43-67` | 新租户注册事务无 KYB 行 |
| `apps/api/src/merchant/merchant-operations.service.ts:185-215` | 商户只读状态，无 reason_code |
| `apps/api/src/platform/platform-operations.controller.ts:63-98` | list 固定 100；decide 有 step-up |
| `apps/web/src/app/platform/merchants/[id]/page.tsx:28-32` | 前端用 `find` 定位租户 |

## 4. Mock 退款证据

| 文件与行 | 事实 |
|---|---|
| `apps/web/src/app/checkout/[slug]/[productId]/page.tsx:35` | 默认购买页调用 `createOrder` |
| `apps/web/src/app/pay/[orderNo]/page.tsx:47` | 支付页调用 `mockPay` |
| `apps/api/src/order/order.service.ts:325-349` | 仅写 order/item/access |
| `order.service.ts:390-438` | mockPay 仅 CAS paid + entitlement |
| `apps/api/src/refund/refund.service.ts:105-115` | 权威证据缺失返回 422 |
| `refund.service.ts:367-396` | UNKNOWN 恢复只验证 digest 格式与 generation |
| `infrastructure/db/0025_refund_lifecycle.sql:509-549` | quote 来自 anchor/bridge；journal 取租户最新 |
| `apps/api/src/buyer/buyer-checkout.service.ts:128-142,349-405` | 已有 Quote/Checkout/Trust Anchor/Bridge 权威链路 |
| `apps/api/src/financial-ledger/adapters/order-settlement-ledger.adapter.ts:44-137,139-186` | settlement 验证 quote 并写 financial_event；当前不写 journal |

## 5. 统一审计证据

| 文件与行 | 事实 |
|---|---|
| `apps/api/src/platform/platform.service.ts:132-133` | 当前只调用 `gcos_platform_audit_list` |
| `infrastructure/db/0007_platform_admin.sql:69-79,384-398` | 平台审计表与只读函数 |
| `infrastructure/db/0024_financial_ledger.sql:481-498,594-601` | financial_audit_log 与 FORCE RLS |
| `infrastructure/db/0025_refund_lifecycle.sql:338-356` | refund_audit_log |
| `infrastructure/db/0026_commercial_v1_operations.sql:242-250` | KYB decide 审计 payload 缺 reasonCode |

## 6. SHA-256 基线

`evidence/PHASE3_1_SOURCE_SHA256_BASELINE.txt` 记录本轮读取的 18 个关键文件哈希。该清单用于证明本决策包基于当前源码形成，且本轮未改动这些源证据文件。

## 7. 边界核验结论

```text
BUSINESS_SOURCE_CHANGED: NO
MIGRATION_CREATED: NO
MIGRATION_REGISTERED: NO
MIGRATION_EXECUTED: NO
DATABASE_CONNECTED: NO
SQL_EXECUTED: NO
RLS_ROLE_PERMISSION_DEFINER_CHANGED: NO
FROZEN_SEMANTICS_CHANGED: NO
FORMAL_BACKUP_CREATED: NO
REAL_PROVIDER_OR_FUNDS_CONNECTED: NO
PRODUCTION_DEPLOYED: NO
```

---

# 修订 R2 — Identity Verification Extension 证据索引

任务编号：`GCOS-COMMERCIAL-V1-PHASE3-1-IDENTITY-VERIFICATION-EXTENSION-001`

文档版本：`REV-R2-20261204`

状态：`DESIGN ONLY / PENDING FOUNDER DECISION`

## R2-1. 新增设计文件

| 文件 | 用途 |
|---|---|
| `KYC_SCOPE_AND_IDENTITY_MODEL.md` | KYC 对象、适用范围、状态模型、主体与关系数据模型 |
| `KYB_KYC_UNIFIED_ARCHITECTURE.md` | KYB/KYC 统一架构、模块边界、流程与权限隔离 |
| `PROVIDER_AND_LEGAL_RESPONSIBILITY_MATRIX.md` | GCOS、商户、Provider、法务责任边界 |
| `IDENTITY_DATA_SECURITY_AND_RETENTION.md` | 身份资料隔离、加密、权限、审计、保留与删除 |
| `FINAL_DELIVERY_REPORT_IDENTITY_EXTENSION.md` | 身份扩展最终报告 |
| `evidence/DESIGN_EXTENSION_SHA256.txt` | 新增设计文件 SHA-256 manifest |

## R2-2. 修订文件

| 文件 | 修订方式 |
|---|---|
| `DECISION_REQUEST.md` | 追加“修订 R2”与 DR-P31-09～12；原 DR-P31-01～08 原文保留 |
| `IMPLEMENTATION_SEQUENCE_AND_ACCEPTANCE_TESTS.md` | 追加身份体系六阶段顺序与 ID-01～24 测试 |
| `MIGRATION_IMPACT_AND_ROLLBACK.md` | 追加身份域独立 Migration 影响与 Down/fail-closed |
| `RISK_ANALYSIS.md` | 追加 R-P31-19～32 |
| `EVIDENCE_INDEX.md` | 追加本修订章节 |
| `KYB_STATE_MACHINE_AND_PERMISSION_MATRIX.md` | 追加边界检查：`merchant_review` 仅企业摘要，不承载自然人 KYC |
| `UNIFIED_AUDIT_DESIGN.md` | 追加边界检查：未来 `IDENTITY` 来源，仅元数据与摘要 |

## R2-3. 补充源码观察

| 文件与行 | 事实 |
|---|---|
| `infrastructure/db/0003_file_object.sql:19` | `purpose` 仅 `product_cover` / `digital_delivery`，不适合身份文件 |
| `apps/api/src/files/file.service.ts:78-104,162,297` | 商品文件上传、对象读写与 presigned download 链路，不适合身份文件 |
| `apps/api/src/auth/auth.service.ts:43-67` | 注册只创建 tenant/membership/profile/session，不代表身份核验完成 |

## R2-4. 只读源码基线

`evidence/PHASE3_1_SOURCE_SHA256_BASELINE.txt` 为 Phase 3.1 原始只读源码基线。身份扩展设计未修改该文件，也未修改其中任何源码文件。新增设计文件使用独立 `evidence/DESIGN_EXTENSION_SHA256.txt`。

## R2-5. 边界核验结论

```text
IDENTITY_SOURCE_CHANGED: NO
IDENTITY_MIGRATION_CREATED: NO
IDENTITY_MIGRATION_EXECUTED: NO
DATABASE_CONNECTED: NO
SQL_EXECUTED: NO
REAL_IDENTITY_DOCUMENT_UPLOADED: NO
IDV_PROVIDER_CONNECTED: NO
PAYMENT_PROVIDER_CHANGED: NO
FUNDS_OR_PRODUCTION_TOUCHED: NO
FORMAL_FULL_BACKUP_CREATED: NO
```
