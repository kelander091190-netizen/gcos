# GCOS Phase 3.1 — Identity Verification Extension 最终交付报告

任务编号：`GCOS-COMMERCIAL-V1-PHASE3-1-IDENTITY-VERIFICATION-EXTENSION-001`

文档版本：`REV-R2-20261204`

阶段：`DESIGN ONLY`

最终状态：`DESIGN EXTENSION COMPLETE / PENDING FOUNDER DECISION`

工作区：`E:/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127`

## 1. 最终结论

| 项目 | 状态 |
|---|---|
| 身份核验架构扩展设计 | **COMPLETE** |
| DR-P31-01 至 DR-P31-08 | **原文完整保留** |
| DR-P31-09 至 DR-P31-12 | **新增，PENDING FOUNDER DECISION** |
| KYC 与 KYB 分离 | **DESIGNED** |
| UBO / 董事 / 法定代表人 / 授权代表关系 | **DESIGNED** |
| 身份资料安全与隐私策略 | **DESIGNED / LEGAL OPINION REQUIRED** |
| Provider 与法律责任边界 | **DESIGNED / LEGAL OPINION REQUIRED** |
| 业务源码变更 | **NONE** |
| Migration 创建/注册/执行 | **NONE** |
| 数据库连接/SQL 执行 | **NONE** |
| RLS/角色/权限/DEFINER 变更 | **NONE** |
| 真实 Provider 接入 | **NONE** |
| 真实身份资料处理 | **NONE** |
| 真实资金/生产环境 | **NONE** |
| 正式完整备份包 | **NONE** |
| Commercial V1 Release Readiness | **NOT READY** |
| COMMERCIAL RELEASE STATUS | **NOT READY** |

本任务只完成架构设计、决策请求、风险、实施顺序、Migration 影响与证据索引扩展。不得报告源码实施完成、商业合规闭环完成或身份核验能力上线。

## 2. 新增文件

| 文件 | 用途 |
|---|---|
| `KYC_SCOPE_AND_IDENTITY_MODEL.md` | KYC 对象、适用范围、状态模型、主体与关系模型 |
| `KYB_KYC_UNIFIED_ARCHITECTURE.md` | KYB/KYC 总体架构、模块边界、流程与权限隔离 |
| `PROVIDER_AND_LEGAL_RESPONSIBILITY_MATRIX.md` | GCOS、商户、Provider、法务责任边界 |
| `IDENTITY_DATA_SECURITY_AND_RETENTION.md` | 身份资料隔离、加密、权限、审计、保留与删除 |
| `FINAL_DELIVERY_REPORT_IDENTITY_EXTENSION.md` | 本最终报告 |
| `evidence/DESIGN_EXTENSION_SHA256.txt` | 新增设计文件与修订文件 SHA-256 manifest |

## 3. 修订文件

| 文件 | 修订方式 |
|---|---|
| `DECISION_REQUEST.md` | 追加“修订 R2”与 DR-P31-09～12；原 DR-P31-01～08 未改 |
| `IMPLEMENTATION_SEQUENCE_AND_ACCEPTANCE_TESTS.md` | 追加身份体系六阶段顺序与 ID-01～24 测试 |
| `MIGRATION_IMPACT_AND_ROLLBACK.md` | 追加身份域独立 Migration 影响与 Down/fail-closed |
| `RISK_ANALYSIS.md` | 追加 R-P31-19～32 |
| `EVIDENCE_INDEX.md` | 追加 R2 证据索引与边界结论 |
| `KYB_STATE_MACHINE_AND_PERMISSION_MATRIX.md` | 追加边界检查：`merchant_review` 仅企业摘要 |
| `UNIFIED_AUDIT_DESIGN.md` | 追加边界检查：未来 `IDENTITY` 审计来源 |

## 4. DR-P31-09 至 DR-P31-12 推荐方案

### DR-P31-09 — KYC 核验对象与适用范围

推荐按地区、业务类型、风险等级和 Provider 要求分层触发 KYC。对象包括商户自然人负责人、董事、法定代表人、UBO、授权代表和其他法定/Provider 要求人员。买家默认不进行 KYC，仅在法律、Provider 合同、已批准风控规则或创始人明确批准时触发独立买家 KYC 案件。

替代方案为“全员强制 KYC”或“仅核验负责人”，均因过度收集或覆盖不足不推荐。所有辖区、阈值、UBO 穿透规则和高风险类别均需法律或合同确认。

### DR-P31-10 — KYB/KYC 关联数据模型

推荐独立建模：`MerchantEntity`、`NaturalPerson`、`PersonRelationship`、`VerificationCase`、`VerificationEvidence`、`VerificationDecision`、`ReviewHistory`。一个自然人可关联多个企业，一个企业可有多个 UBO/董事/法定代表人/授权代表；每个角色是独立关系记录。

不得把多个自然人状态塞入 `merchant_review` 单字段，也不得以 `merchant_profile` 作为身份事实来源。

### DR-P31-11 — 身份资料安全与隐私控制

推荐独立 bucket/prefix、独立密钥、独立元数据表、独立访问控制与访问审计。身份文件不得进入 `file_object` 的 `product_cover` / `digital_delivery` 体系，不得进入 presigned 商品下载链路。

默认脱敏、case/purpose 授权、SHA-256 与 object version 必填、批量导出默认禁用、删除进入受控流程。保留期限、删除例外和跨境传输均为 `LEGAL_OPINION_REQUIRED`。

### DR-P31-12 — KYB/KYC 与 Provider、运营及资金权限边界

推荐明确：GCOS 负责平台内资料管理、审核、风险处置、访问控制和审计；商户和自然人负责资料真实性；身份核验 Provider 与支付 Provider 的职责必须由合同、法律意见和技术评估确认。

明确不得自动发生：

- KYB 通过不自动激活商户；
- KYC 通过不自动授权支付；
- KYB/KYC 通过不自动授权资金处理、结算或提现；
- Provider 批准与正式合同权限仍是独立门槛。

## 5. KYB/KYC 统一架构图

```mermaid
flowchart TD
    A[商户注册] --> B[Tenant / Membership / MerchantProfile]
    B --> C[MerchantEntity 企业主体]
    C --> D{适用范围策略}
    D -->|KYB 必核| E[KYB VerificationCase]
    D -->|需自然人核验| F[NaturalPerson + PersonRelationship]
    F --> G[KYC VerificationCase]
    E --> H[企业证据]
    G --> I[自然人证据]
    H --> J[平台审核 / 未来 Provider 结果]
    I --> J
    J --> K{Decision}
    K -->|NEEDS_INFO| L[补充 / 重提 / 新 case]
    L --> J
    K -->|APPROVED / VERIFIED| M[身份决策与审计]
    M --> N[运营权限仍由 tenant.status 控制]
    M --> O[支付/结算/提现仍由独立门槛控制]
```

## 6. 企业、自然人、UBO 与授权代表关系

```mermaid
erDiagram
    TENANT ||--o| MERCHANT_ENTITY : owns
    MERCHANT_ENTITY ||--o{ PERSON_RELATIONSHIP : has
    NATURAL_PERSON ||--o{ PERSON_RELATIONSHIP : appears_in
    MERCHANT_ENTITY ||--o{ VERIFICATION_CASE : kyb_cases
    NATURAL_PERSON ||--o{ VERIFICATION_CASE : kyc_cases
    VERIFICATION_CASE ||--o{ VERIFICATION_EVIDENCE : contains
    VERIFICATION_CASE ||--o{ VERIFICATION_DECISION : decided_by
    VERIFICATION_CASE ||--o{ REVIEW_HISTORY : history
    MERCHANT_ENTITY ||--o| MERCHANT_REVIEW_SUMMARY : summarized_by
```

关键结论：

- 企业主体与自然人主体分离；
- `merchant_review` 仅为企业层 KYB 摘要；
- UBO、董事、法定代表人、授权代表均为独立 Relationship；
- 同一自然人可服务多个企业；
- 每次核验独立为 Case，历史不覆盖。

## 7. 身份资料安全与隐私方案摘要

1. 独立身份资料存储，不复用商品文件系统。
2. 传输与静态加密，应用层信封加密，记录 key ref。
3. SHA-256、object version、size、content type、policy version 必填。
4. 默认脱敏，完整查看按 case/purpose 授权。
5. `VIEW` / `DOWNLOAD` / `EXPORT` / `VERIFY` / `DELETE_REQUEST` 全量访问审计。
6. 统一审计未来新增 `IDENTITY` 来源，但只记录元数据与摘要。
7. 批量导出默认禁用；跨境传输需法律依据。
8. 保留期限、删除例外、数据主体权利待法律意见确认。

## 8. Provider 与 GCOS 责任矩阵摘要

| 事项 | 主责 |
|---|---|
| 企业/自然人资料真实性 | 商户与自然人 |
| 平台资料管理、审核、风险处置 | GCOS |
| 身份文件真伪验证（未来） | IDV Provider，合同确认后 |
| 支付准入与交易监控（未来） | Payment Provider，合同确认后 |
| 法律义务范围与阈值 | 法务意见，当前未取得 |
| 资金处理、结算、提现权限 | 独立 Provider/法律/创始人门槛，不由身份核验自动授予 |

所有 Provider 字段、endpoint、能力和合同义务均为 `PROVIDER_CONTRACT_REQUIRED`，本阶段不作假设。

## 9. Migration 影响与回滚建议

身份体系不应合并为一个 Migration。建议按风险拆分为：

1. 企业主体与自然人主体；
2. UBO/董事/法定代表人/授权代表关系；
3. VerificationCase / Decision / ReviewHistory；
4. VerificationEvidence 元数据；
5. IdentityAccessAudit 与统一审计 `IDENTITY` 来源；
6. Provider 配置元数据（合同后）。

Down 策略：

- 应用先停止身份流程；
- 有未完成或已决策案件时 fail-closed；
- 不删除审计与复核历史，除非法律与创始人明确批准；
- 文件内容删除受保留策略约束；
- 不修改或冲正 Financial Ledger / Refund 记录。

当前 0027/0028 及任何身份 Migration 均未创建、注册或执行。

## 10. 尚需创始人决定

- DR-P31-09：是否接受分层适用范围与买家默认不 KYC。
- DR-P31-10：是否接受独立主体/关系/案件/证据模型。
- DR-P31-11：是否接受独立身份资料域与不复用商品文件系统。
- DR-P31-12：是否接受身份核验通过不自动授予运营、支付、结算或提现权限。

另需：

- 法律意见：适用范围、保留期限、跨境传输、UBO 阈值、买家 KYC 义务；
- Provider 合同：字段、API、能力、责任边界；
- 创始人批准后才可进入实施阶段。

## 11. 操作边界确认

```text
BUSINESS_SOURCE_CHANGED: NO
IDENTITY_SOURCE_CHANGED: NO
MIGRATION_CREATED: NO
MIGRATION_REGISTERED: NO
MIGRATION_EXECUTED: NO
DATABASE_CONNECTED: NO
SQL_EXECUTED: NO
RLS_CHANGED: NO
ROLE_PERMISSION_DEFINER_CHANGED: NO
PAYMENT_OR_SETTLEMENT_CHANGED: NO
REAL_IDV_PROVIDER_CONNECTED: NO
REAL_PAYMENT_PROVIDER_CONNECTED: NO
REAL_IDENTITY_DOCUMENT_PROCESSED: NO
REAL_FUNDS_TOUCHED: NO
PRODUCTION_DEPLOYED: NO
FORMAL_FULL_BACKUP_CREATED: NO
```

## 12. 新增设计文件 SHA-256

| 文件 | SHA-256 |
|---|---|
| `KYC_SCOPE_AND_IDENTITY_MODEL.md` | `262078366f17b81026075feb9fdda657fc2a1f09a614732681ad8c3569daaf8a` |
| `KYB_KYC_UNIFIED_ARCHITECTURE.md` | `f0fb8d40e237ec40eeed0fb95b89b6e0f8badcb9ced1b511a659f93facee7d1f` |
| `PROVIDER_AND_LEGAL_RESPONSIBILITY_MATRIX.md` | `6a37a020b5be3707f0990057d43a709bcd50602ccc9e9011fe75cf9e42c1458e` |
| `IDENTITY_DATA_SECURITY_AND_RETENTION.md` | `b7cc8abb253c694d50ffc1aa67c2e20d9c1ad26d62fd8dd721c2a087bcec9b40` |

本报告自身 SHA-256 与修订文件 SHA-256 见 `evidence/DESIGN_EXTENSION_SHA256.txt`。

## 13. 最终状态

```text
DESIGN EXTENSION COMPLETE / PENDING FOUNDER DECISION
IMPLEMENTATION: NOT_STARTED
LEGAL_COMPLIANCE_CLOSURE: NOT_CLAIMED
COMMERCIAL RELEASE STATUS: NOT READY
```
