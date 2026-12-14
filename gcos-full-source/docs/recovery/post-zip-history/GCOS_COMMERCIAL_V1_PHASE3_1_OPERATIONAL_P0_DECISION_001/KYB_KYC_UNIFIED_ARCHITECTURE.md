# KYB/KYC 统一架构（Design Only）

任务编号：`GCOS-COMMERCIAL-V1-PHASE3-1-IDENTITY-VERIFICATION-EXTENSION-001`

文档版本：`REV-R2-20261204`

状态：`DESIGN ONLY / PENDING FOUNDER DECISION`

关联决策：DR-P31-09、DR-P31-10、DR-P31-11、DR-P31-12

## 1. 架构目标

建立 Merchant & Identity Verification System，覆盖：

- KYB：企业/商户主体核验；
- KYC：自然人身份核验；
- UBO、董事、法定代表人、授权代表等关联人员；
- 证据文件、安全访问、审计和生命周期；
- 地区/业务/风险/Provider 适用范围；
- 与运营、支付、结算、提现权限的明确边界。

非目标：

- 不等于真实 Provider 接入；
- 不等于法律合规闭环；
- 不等于资金能力授权；
- 不修改现有 PAY-SM、PAY-EI、Financial Ledger、Refund Lifecycle 冻结语义。

## 2. 分层架构

```text
┌──────────────────────────────────────────────────────────────┐
│ L6 平台运营与审计层                                           │
│ 身份审核队列 / 风险处置 / 统一审计 / 只读投影 / 申诉与复核       │
├──────────────────────────────────────────────────────────────┤
│ L5 策略与权限边界层                                           │
│ 适用范围策略 / KYB/KYC 要求 / Provider 要求 / 权限拒绝门        │
├──────────────────────────────────────────────────────────────┤
│ L4 核验决策层                                                 │
│ VerificationCase / Decision / ReviewHistory / 人工审核          │
├──────────────────────────────────────────────────────────────┤
│ L3 证据与文件层                                               │
│ 身份文件隔离存储 / 加密 / 摘要 / 版本 / 访问审计                │
├──────────────────────────────────────────────────────────────┤
│ L2 主体与关系层                                               │
│ MerchantEntity / NaturalPerson / UBO / Director / LegalRep /   │
│ AuthorizedRep / PersonRelationship                             │
├──────────────────────────────────────────────────────────────┤
│ L1 账户与租户层                                               │
│ Tenant / app_user / membership / merchant_profile / platform   │
└──────────────────────────────────────────────────────────────┘
```

### 2.1 L1 账户与租户层

- 继续以 `Tenant` 作为 GCOS 租户与权限边界。
- `merchant_profile` 只作为店铺展示/基础联系资料，不作为身份核验事实来源。
- 注册不等于 KYB/KYC 通过。

### 2.2 L2 主体与关系层

- 企业主体与自然人主体分离。
- 关系记录表达角色、范围、有效期、状态。
- 自然人可关联多个企业；企业可有多个自然人角色。

### 2.3 L3 证据与文件层

- 身份文件不得进入普通商品文件存储与交付体系。
- 仅保存必要证据元数据与受控引用；文件内容在独立隔离存储。
- 所有访问必须审计。

### 2.4 L4 核验决策层

- 每个核验对象有独立 VerificationCase。
- 决策与 policy version、actor、reason、evidence digest 绑定。
- ReviewHistory append-only。

### 2.5 L5 策略与权限边界层

- 根据地区、业务类型、风险、Provider 要求决定适用范围。
- 输出“要求/不要求/需补充/拒绝”策略结论，不直接给资金权限。
- 所有未知规则 fail-closed：要求人工审核，不自动授予。

### 2.6 L6 平台运营与审计层

- 平台审核按权限与 step-up 执行。
- 统一审计新增 `IDENTITY` 来源，覆盖身份资料访问、决策和处置。
- 操作审计与业务状态写入同事务或可证明一致。

## 3. 总体业务流程

```mermaid
flowchart TD
    A[商户注册] --> B[创建 Tenant / Membership / MerchantProfile]
    B --> C[建立 MerchantEntity 主体记录]
    C --> D{适用范围策略判断}
    D -->|KYB 必核| E[创建 KYB VerificationCase]
    D -->|需要自然人核验| F[创建 NaturalPerson 与 PersonRelationship]
    F --> G[创建 KYC VerificationCase]
    E --> H[提交企业证据]
    G --> I[提交自然人证据]
    H --> J[平台审核 / 外部核验结果录入]
    I --> J
    J --> K{决策}
    K -->|NEEDS_INFO| L[补充资料 / 重新提交]
    L --> J
    K -->|APPROVED| M[记录 KYB/KYC 决策摘要]
    K -->|REJECTED| N[拒绝 / 风险处置]
    M --> O[运营权限仍由 tenant.status 控制]
    M --> P[支付/结算/提现权限仍由独立门槛控制]
```

## 4. 与现有模块的关系

| 现有模块 | 关系 | 不得做的事 |
|---|---|---|
| `merchant_review`（0026） | 企业层 KYB 摘要 | 不得塞入自然人 KYC 状态 |
| `merchant_profile` | 店铺基础资料 | 不得作为身份事实来源 |
| `file_object` / MinIO 商品文件 | 数字商品交付 | 不得存身份证件 |
| `platform_audit_log` / `financial_audit_log` / `refund_audit_log` | 审计来源 | 不得直接写明文身份资料 |
| `platform:*` 权限 | 平台操作权限基础 | 不得因 KYC 通过自动新增资金权限 |
| Payment / Ledger / Refund | 独立业务域 | 不得改冻结语义 |

现有 `infrastructure/db/0003_file_object.sql:19` 的 `purpose` 仅允许 `product_cover` / `digital_delivery`；`apps/api/src/files/file.service.ts` 面向商品文件上传、扫描与下载。身份文件不得复用该体系。

## 5. 模块边界（拟议）

### 5.1 Identity Subject Module

负责：

- MerchantEntity；
- NaturalPerson；
- PersonRelationship；
- 关系有效期与角色范围。

不负责：

- 文件存储；
- 审核决策；
- 资金权限。

### 5.2 Verification Case Module

负责：

- Case 创建、状态、重新提交；
- Decision 与 ReviewHistory；
- policy version 绑定。

不负责：

- 判断 Provider 合同条款；
- 自动发放支付或结算权限。

### 5.3 Identity Evidence Module

负责：

- 证据文件元数据；
- 摘要、版本、完整性；
- 受控访问接口；
- 访问审计。

不负责：

- 商品交付；
- 公开下载；
- 明文日志。

### 5.4 Identity Policy Module

负责：

- 地区/业务/风险/Provider 适用范围输入；
- 触发 KYB/KYC/UBO/董事/授权代表核验；
- 输出 required / not_required / needs_review。

不负责：

- 最终法律结论；
- Provider 合同解释。

### 5.5 Platform Identity Review Module

负责：

- 平台审核队列；
- 审核权限与 step-up；
- reason code；
- 风险处置建议。

不负责：

- 资金操作；
- 订单履约；
- 自动激活商户。

### 5.6 Provider Adapter Module（未来）

仅在创始人、法务和 Provider 合同批准后实现。当前只定义边界：

- 不假定字段；
- 不假定 endpoint；
- 不假定能力；
- 不上传真实身份资料；
- 不把 Provider 结果直接映射为 GCOS 权限。

## 6. 决策输出边界

| 核验结果 | 自动授予 | 不得自动授予 |
|---|---|---|
| KYB APPROVED | 企业层核验摘要通过 | `tenant.status=active`、店铺发布、收款 |
| KYC VERIFIED | 自然人身份核验通过 | 支付授权、结算授权、提现权限 |
| UBO VERIFIED | UBO 关系证据完整 | 企业整体 KYB 通过 |
| Provider APPROVED | Provider 侧准入事实（未来） | GCOS 内部资金权限自动开启 |
| 平台风险解除 | 风险处置状态变化 | 订单退款自动放行、资金自动释放 |

## 7. 审计设计

统一审计函数未来应新增 `IDENTITY` 来源，事件至少包括：

- `IDENTITY_SUBJECT_CREATED`
- `IDENTITY_RELATIONSHIP_CREATED`
- `IDENTITY_EVIDENCE_UPLOADED`
- `IDENTITY_EVIDENCE_VIEWED`
- `IDENTITY_EVIDENCE_EXPORTED`
- `IDENTITY_CASE_DECIDED`
- `IDENTITY_CASE_REOPENED`
- `IDENTITY_REVIEW_HISTORY_APPENDED`

审计只记录元数据与摘要，不记录证件号明文、文件明文、token 或密钥。

## 8. 失败与 fail-closed 规则

- 适用范围无法判断：标记 `needs_review`，不自动放行。
- 证据摘要缺失或不一致：案件不得通过。
- 关系有效期缺失：关系不得视为有效。
- Provider 结果不可信：不得写入 VERIFIED。
- 身份资料访问无明确 purpose：拒绝访问并审计。
- 身份文件存储未隔离：不得上线。

## 9. 后继 Migration 评估

本架构可能需要独立 Migration，不应假定一个 Migration 完成全部能力：

1. 主体与关系表；
2. 核验案件表；
3. 证据元数据表；
4. 决策与复核历史表；
5. 身份访问审计读取函数；
6. 与统一审计函数的来源扩展。

详细影响见 `MIGRATION_IMPACT_AND_ROLLBACK.md` 修订 R2 章节。

## 10. 冻结边界确认

本架构不修改：

- 0001–0026 历史 Migration；
- PAY-SM、PAY-EI、DR-REF；
- Financial Ledger 与 Refund Lifecycle 冻结语义；
- Phase 2 权限矩阵；
- `merchant_review` 企业摘要语义；
- 商品文件存储与交付链路。

最终状态：`DESIGN ONLY / PENDING FOUNDER DECISION`。
