# KYB/KYC Final Architecture — Phase 3.1 Unified Decision Package

任务编号：`GCOS-COMMERCIAL-V1-PHASE3-1-UNIFIED-FOUNDER-DECISION-PACKAGE-001`

状态：`DESIGN ONLY / PENDING FOUNDER DECISION`

## 1. 架构结论

最终架构采用企业主体与自然人主体分离的 Merchant & Identity Verification System。

核心原则：

1. KYB 是企业/商户主体核验，KYC 是自然人身份核验，二者是独立状态机。
2. `merchant_review` 仅保留企业层 KYB 摘要，不得承载任何自然人身份状态。
3. `merchant_profile` 只是店铺基础展示资料，不作为身份事实来源。
4. 一个自然人可以关联多个企业；一个企业可以关联多个自然人。
5. UBO、Director、Legal Representative、Authorized Representative 都是独立 `PersonRelationship`，带角色、范围、有效期和状态。
6. 每次核验是独立 `VerificationCase`；补充、重提、过期、风险暂停和重新核验不覆盖历史。
7. KYC VERIFIED 不自动改变商户运营权限、支付权限、结算权限或提现权限。
8. 身份资料必须独立存储、加密、脱敏、按 case/purpose 授权访问并全量审计。

## 2. 最终对象清单

| 对象 | 中文含义 | 作用 | 不得承担的职责 |
|---|---|---|---|
| `MerchantEntity` | 企业/商户主体 | 表达被 KYB 核验的企业法律主体 | 不直接保存自然人 KYC 状态 |
| `NaturalPerson` | 自然人主体 | 表达负责人、董事、法定代表人、UBO、授权代表、买家等自然人 | 不作为公开商户展示资料 |
| `PersonRelationship` | 人员关系 | 表达自然人与企业的角色、范围、有效期、状态 | 不把多角色合并成一条无差别状态 |
| `UBO` | 最终受益所有人 | 作为 PersonRelationship 的角色之一 | 不自动代表企业整体 KYB 通过 |
| `Director` | 董事 | 作为 PersonRelationship 的角色之一 | 不自动获得支付或运营权限 |
| `Legal Representative` | 法定代表人 | 作为 PersonRelationship 的角色之一 | 不自动代表企业所有授权范围 |
| `Authorized Representative` | 授权代表 | 作为 PersonRelationship 的角色之一，带授权范围与期限 | 关系过期后不得沿用旧核验结果 |
| `VerificationCase` | 核验案件 | 一次 KYB/KYC/UBO/关系核验的独立生命周期 | 不覆盖历史案件 |
| `VerificationEvidence` | 核验证据 | 证据文件引用、摘要、版本、key ref、policy version | 不进入商品 `file_object` |
| `VerificationDecision` | 核验决策 | 记录 APPROVED/VERIFIED/REJECTED/NEEDS_INFO 等结论与依据 | 不直接产生资金权限 |
| `ReviewHistory` | 审核历史 | append-only 审核、补充、重提、复核历史 | 不删除、不静默合并 |
| `IdentityAccessAudit` | 身份访问审计 | 记录 VIEW/DOWNLOAD/EXPORT/VERIFY/DELETE_REQUEST 等访问 | 不写证件号明文、文件内容或密钥 |

## 3. 数据模型

```mermaid
erDiagram
    TENANT ||--o| MERCHANT_ENTITY : owns
    MERCHANT_ENTITY ||--o{ PERSON_RELATIONSHIP : has
    NATURAL_PERSON ||--o{ PERSON_RELATIONSHIP : appears_in
    MERCHANT_ENTITY ||--o{ VERIFICATION_CASE : kyb_cases
    NATURAL_PERSON ||--o{ VERIFICATION_CASE : kyc_cases
    PERSON_RELATIONSHIP ||--o{ VERIFICATION_CASE : relationship_cases
    VERIFICATION_CASE ||--o{ VERIFICATION_EVIDENCE : contains
    VERIFICATION_CASE ||--o{ VERIFICATION_DECISION : decided_by
    VERIFICATION_CASE ||--o{ REVIEW_HISTORY : history
    VERIFICATION_EVIDENCE ||--o{ IDENTITY_ACCESS_AUDIT : accessed_by
    MERCHANT_ENTITY ||--o| MERCHANT_REVIEW_SUMMARY : summarized_by
```

### 3.1 多对多关系规则

- 一个 `NaturalPerson` 可有多个 `PersonRelationship`，分别指向不同 `MerchantEntity`。
- 一个 `MerchantEntity` 可有多个 UBO、董事、法定代表人和授权代表。
- 同一自然人在同一企业担任多个角色时，每个角色是独立关系记录。
- 关系必须包含 `role`、`scope`、`effective_from`、`effective_to`、`status`。
- 关系状态与自然人 KYC 状态分离：自然人已验证不代表每条关系仍有效。
- 企业 KYB 通过不代表所有自然人和关系均已核验。

## 4. 独立状态机

### 4.1 企业 KYB 摘要状态

沿用 DR-P31-01：`merchant_review` 数据库枚举仍保持 0026 五值；对外业务标签为：

```text
NOT_SUBMITTED / SUBMITTED / NEEDS_INFO / RESUBMITTED / APPROVED / REJECTED
```

该状态只表示企业层 KYB 摘要。

### 4.2 自然人 KYC 案件状态

独立状态建议：

```text
NOT_REQUIRED
NOT_SUBMITTED
PENDING
NEEDS_INFO
VERIFIED
REJECTED
EXPIRED
SUSPENDED
WITHDRAWN
```

说明：

- `NOT_REQUIRED` 是策略判断结果，不代表已核验。
- `VERIFIED` 只在证据、决策、policy version 和有效期均有效时成立。
- `EXPIRED` 可由有效期或资料过期触发，必须允许重新核验。
- `SUSPENDED` 用于风险或 Provider 要求暂停，不等于拒绝。
- `WITHDRAWN` 用于自然人撤回授权或资料。

### 4.3 关系状态

```text
ACTIVE
PENDING_VERIFICATION
REJECTED
REVOKED
EXPIRED
```

### 4.4 核验案件生命周期

```text
策略判断
  → CASE_CREATED
  → EVIDENCE_SUBMITTED
  → AUTO_OR_MANUAL_REVIEW
  → DECISION_RECORDED
  → ACTIVE / NEEDS_INFO / REJECTED
  → REVIEW_DUE / EXPIRED / SUSPENDED
  → REVERIFICATION / WITHDRAWN
```

所有状态变化必须写 `ReviewHistory` 和统一审计 `IDENTITY` 来源。

## 5. 分层架构

```text
L6 平台运营与审计层
   身份审核队列 / 风险处置 / 统一审计 / IDENTITY 来源 / 复核

L5 策略与权限边界层
   地区 / 业务 / 风险 / Provider 要求 / 权限拒绝门

L4 核验决策层
   VerificationCase / VerificationDecision / ReviewHistory

L3 证据与文件层
   VerificationEvidence / 独立身份存储 / 加密 / 摘要 / 访问审计

L2 主体与关系层
   MerchantEntity / NaturalPerson / PersonRelationship / UBO / Director / LegalRep / AuthorizedRep

L1 账户与租户层
   Tenant / app_user / membership / merchant_profile / platform permissions
```

## 6. 与现有模块边界

| 现有模块 | 允许关系 | 禁止事项 |
|---|---|---|
| `merchant_review` | 企业层 KYB 摘要 | 不承载自然人 KYC 状态 |
| `merchant_profile` | 店铺基础展示资料 | 不作为身份事实来源 |
| `file_object` / MinIO 商品文件 | 商品封面和数字交付 | 不存身份文件，不进入 presigned download |
| `platform_audit_log` / `financial_audit_log` / `refund_audit_log` | 既有审计来源 | 不写证件号明文或身份文件内容 |
| `tenant.status` | 商户运营状态权威 | 不由 KYB/KYC 通过自动改变 |
| Phase 2 权限矩阵 | 既有平台权限基础 | 不因身份核验新增资金权限 |

## 7. 权限与资金边界

| 核验结果 | 允许产生的内部事实 | 不得自动产生 |
|---|---|---|
| KYB APPROVED | 企业主体核验摘要通过 | `tenant.status=active`、店铺自动发布、自动收款 |
| KYC VERIFIED | 自然人身份核验通过 | 支付授权、结算授权、提现权限 |
| UBO VERIFIED | UBO 关系证据有效 | 企业整体 KYB 自动通过 |
| Director / LegalRep / AuthorizedRep VERIFIED | 对应角色关系核验通过 | 企业其他关系或资金权限 |
| Provider APPROVED | Provider 侧准入事实（未来） | GCOS 内部资金权限自动开启 |
| 平台风险解除 | 风险处置状态变化 | 订单退款自动放行、资金自动释放 |

当前系统没有提现/Payout 能力。任何未来能力必须独立授权，不得借身份核验扩展引入。

## 8. 身份资料安全要点

- 身份文件使用独立 bucket/prefix、独立密钥、独立元数据、独立访问控制和访问审计。
- 不复用 `file_object.purpose='product_cover' | 'digital_delivery'` 体系。
- 不生成公开或长期 presigned URL。
- `sha256`、`object_version_id`、`size`、`content_type`、`key_ref`、`policy_version` 必填。
- 默认脱敏，完整查看按 case/purpose/权限授权。
- `VIEW` / `DOWNLOAD` / `EXPORT` / `VERIFY` / `DELETE_REQUEST` 全量写入 `IdentityAccessAudit`。
- 批量导出默认禁用。
- 保留期限、删除例外和跨境传输均为 `LEGAL_OPINION_REQUIRED`。

## 9. fail-closed 规则

- 适用范围无法判断：进入人工复核，不自动放行。
- 证据摘要缺失或不一致：case 不得通过。
- 关系有效期缺失：关系不得视为有效。
- Provider 结果不可信：不得写 VERIFIED。
- 身份资料访问无明确 purpose：拒绝访问并审计。
- 身份文件存储未隔离：不得上线。
- KYC/KYB 通过结果不得触发资金权限。

## 10. 边界确认

```text
BUSINESS_SOURCE_CHANGED: NO
MIGRATION_CREATED: NO
MIGRATION_REGISTERED: NO
MIGRATION_EXECUTED: NO
DATABASE_CONNECTED: NO
SQL_EXECUTED: NO
ROLE_PERMISSION_DEFINER_CHANGED: NO
PHASE2_PERMISSION_MATRIX_CHANGED: NO
REAL_IDENTITY_DOCUMENT_PROCESSED: NO
IDV_PROVIDER_CONNECTED: NO
PAYMENT_PROVIDER_CHANGED: NO
REAL_FUNDS_TOUCHED: NO
FORMAL_FULL_BACKUP_CREATED: NO
```

最终状态：`DESIGN ONLY / PENDING FOUNDER DECISION`
