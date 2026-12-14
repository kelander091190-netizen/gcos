# KYC 范围与身份主体模型（Design Only）

任务编号：`GCOS-COMMERCIAL-V1-PHASE3-1-IDENTITY-VERIFICATION-EXTENSION-001`

文档版本：`REV-R2-20261204`

状态：`DESIGN ONLY / PENDING FOUNDER DECISION`

关联决策：DR-P31-09、DR-P31-10

## 1. 设计目标

定义 GCOS 商户与身份核验体系的 KYC 范围、对象、触发条件、状态模型和关联关系。本文不是实施规格，不授权数据库、源码、Provider 或真实身份资料操作。

核心原则：

1. KYC 是自然人的身份核验；KYB 是企业/商户主体核验。二者不是同一状态字段。
2. 一个自然人可以关联多个企业；一个企业可以关联多个 UBO、董事、法定代表人和授权代表。关系必须独立建模。
3. 买家默认不进行 KYC。只有法律、Provider 合同、风险规则或创始人明确批准的条件触发时才进入 KYC。
4. 所有阈值、辖区清单和法律结论在未取得法律意见前均标记 `LEGAL_OPINION_REQUIRED`，不得自行断言。
5. KYC 通过不等于授权支付、结算、提现或商户运营激活。

## 2. KYC 对象分类

| 对象 | 定义 | 默认范围 | 说明 |
|---|---|---|---|
| 商户自然人负责人 | 代表商户申请、管理账户的自然人 | 通常是首要核验对象 | 不等于企业主体本身；必须绑定 Natural Person |
| 董事 | 企业登记或章程载明的董事 | 按地区/Provider/风险要求 | 需要独立关系记录与核验案件 |
| 法定代表人 | 依法代表企业行事的自然人 | 按法律与 Provider 要求 | 权限最高，需强绑定与持续复核 |
| UBO | 最终受益所有人；通常基于所有权或实际控制判断 | 高风险或触发阈值时必核 | 具体阈值/穿透规则待法律意见确认 |
| 授权代表 | 经企业授权办理特定事项的自然人 | 按授权范围触发 | 授权必须有范围、期限、撤销状态 |
| 其他法定/Provider 要求人员 | 合规负责人、实际控制人、担保人等 | 仅按明确要求触发 | 不得凭空扩张，必须有依据 |
| 买家自然人 | 下单/付款的消费者 | **默认不要求 KYC** | 仅在明确触发条件下进入独立买家 KYC 案件 |

## 3. 适用范围判断原则

### 3.1 地区维度

应按商户注册地、经营地、结算地、买家所在地、Provider 服务覆盖地区分别判断。任一地区规则触发时，只需启用对应最小核验范围，不得默认全量。

状态：具体国家/地区清单 `LEGAL_OPINION_REQUIRED`。

### 3.2 业务类型维度

可能提高核验要求的业务类型包括但不限于：

- 数字内容跨境销售；
- 高价值商品或服务；
- 订阅、预付费或可转让权益；
- 平台代收代付或未来资金处理场景；
- 高风险行业、受限品类。

是否属于高风险类别及对应 KYC 范围：`LEGAL_OPINION_REQUIRED` + `PROVIDER_CONTRACT_REQUIRED`。

### 3.3 风险维度

风险触发因素可包括：

- 主体结构复杂、UBO 不透明；
- 注册地与经营地/结算地不一致；
- 交易模式异常；
- 拒付、退款、争议率异常；
- 平台或 Provider 风控告警；
- 身份资料过期、冲突或疑似伪造。

风险模型本身属于后继设计；本阶段只规定“风险可触发补充核验”，不定义评分、阈值或自动处置。

### 3.4 Provider 维度

不同支付 Provider、身份核验服务商或银行可能要求不同材料与核验级别。GCOS 不得假定当前或未来 Provider 的具体字段、endpoint、能力或合同义务。

状态：`PROVIDER_CONTRACT_REQUIRED`。

### 3.5 买家 KYC 触发原则

买家 KYC 不是默认门槛。只有在以下条件之一成立时才可触发：

1. 法律法规明确要求；
2. Provider 合同明确要求，且该订单/事由落入适用范围；
3. 风控事件命中已批准规则；
4. 特定交易类型经创始人、法务与 Provider 共同确认；
5. 买家主动提交且平台明确说明用途与保留策略。

买家 KYC 必须是独立案件，不能写入商户 KYB 状态，也不能作为默认下单前置条件。

## 4. 主体模型

### 4.1 核心实体

```text
Tenant（平台账户/租户）
  └── MerchantEntity（企业/商户主体，1:1 或经迁移后 1:1）
        ├── PersonRelationship[]（UBO / Director / LegalRep / AuthorizedRep）
        │     └── NaturalPerson
        ├── VerificationCase[]（KYB case / KYC case / UBO case）
        │     ├── VerificationEvidence[]
        │     ├── VerificationDecision[]
        │     └── ReviewHistory[]
        └── KYB Summary（现有 merchant_review，仅企业层摘要）
```

### 4.2 区分说明

| 概念 | 说明 | 是否可与他人共用状态 |
|---|---|---|
| `Tenant` | GCOS 登录与权限边界 | 否 |
| `MerchantEntity` | 企业/商户法律主体 | 一个企业可关联多个 Tenant 时需法律与产品决策 |
| `NaturalPerson` | 自然人身份主体 | 可关联多个企业，但每次关联是独立 Relationship |
| `PersonRelationship` | 自然人与企业的角色关系 | 必须独立存在，带有效期、权限范围、状态 |
| `VerificationCase` | 一次核验请求/复核 | 每个对象每次核验独立 |
| `VerificationEvidence` | 证据文件与元数据 | 绑定到 case，不直接绑定到 merchant_review |
| `VerificationDecision` | 决策结果 | 与 case、actor、policy version 绑定 |
| `ReviewHistory` | 审核与状态历史 | append-only，不可合并 |

### 4.3 多对多关系处理

- 一个 `NaturalPerson` 可有多个 `PersonRelationship`，分别指向不同 `MerchantEntity`。
- 一个 `MerchantEntity` 可有多个 UBO、董事、法定代表人、授权代表关系。
- 同一自然人在同一企业可同时担任多个角色，但每个角色是独立关系记录。
- 关系的有效性由 `effective_from`、`effective_to`、`status`、`scope` 决定。
- 自然人的 KYC 结果不能自动传播为所有关系通过；每个关系仍需判断是否在核验覆盖范围内。

## 5. 状态模型

### 5.1 企业 KYB 摘要状态

沿用 DR-P31-01 的 `merchant_review` 企业层状态，仅表示企业主体审核摘要：

```text
NOT_SUBMITTED / SUBMITTED / NEEDS_INFO / RESUBMITTED / APPROVED / REJECTED
```

该状态不得承载任何自然人 KYC 结果。

### 5.2 自然人 KYC 案件状态

建议独立于 `merchant_review`：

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
- `EXPIRED` 可由有效期或资料过期触发，必须允许重新提交。
- `SUSPENDED` 用于风控或 Provider 要求暂停，不等于拒绝。
- `WITHDRAWN` 用于商户或自然人撤回授权/资料。

### 5.3 关系状态

```text
ACTIVE
PENDING_VERIFICATION
REJECTED
REVOKED
EXPIRED
```

关系状态与自然人 KYC 状态分离：自然人已验证不代表某条授权代表关系仍有效。

### 5.4 核验案件生命周期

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

审核动作必须写入 ReviewHistory 与统一审计；不得只更新当前状态。

## 6. 数据关系图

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

## 7. 与现有注册流程的边界

现有 `apps/api/src/auth/auth.service.ts:43-67` 在注册事务中创建：

- `app_user`
- `tenant`
- `membership`
- `merchant_profile`
- `app_session`

本设计只规定未来流程边界：

1. 注册成功不等于身份核验完成。
2. 注册事务可创建 KYB 案件/摘要，但不得生成“已验证”结论。
3. 自然人资料与关联关系应在独立流程中提交，且必须有明确用途与同意记录。
4. 身份核验不得复用 `merchant_profile` 作为自然人资料事实来源。

## 8. 禁止事项

- 不把多个自然人的核验状态合并成 `merchant_review` 的一个字段。
- 不把买家默认纳入 KYC。
- 不把 `KYC VERIFIED` 自动映射为支付、结算、提现或商户激活权限。
- 不在本设计阶段上传、传输或处理真实身份证明文件。
- 不假定任何 Provider 的 KYC/KYB 字段、API 或合同义务。

## 9. 创始人待决

- DR-P31-09：是否接受本范围判断原则和“买家默认不 KYC”。
- DR-P31-10：是否接受独立主体/关系/案件/证据模型。
- 各辖区、业务类型、UBO 阈值与 Provider 要求需后续法律与合同意见确认，当前均为 `PENDING LEGAL OPINION` / `PENDING PROVIDER CONTRACT`。
