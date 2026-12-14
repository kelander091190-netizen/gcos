# Phase 11 Merchant Account and Eligibility Model

任务编号：`GCOS-PHASE11-AIRWALLEX-FIRST-COMMERCIAL-READINESS-001`

## 1. 目标与边界

本模型建立 Provider 无关的商户账户状态，使 GCOS 不依赖 Airwallex 专有数据结构，同时避免将 GCOS 内部审核误当作 Provider 授权。

严格边界：

- GCOS 内部审核通过 ≠ Airwallex 已批准收款。
- Provider onboarding 状态是观察值，不是资金或履约授权。
- Payment Activation、Payout Eligibility、Settlement Eligible 是三种不同语义。
- 不建立 GCOS 钱包、不托管商户本金、不自行二次清算。
- 未获 Airwallex 官方确认的主体类型一律 `PENDING_PROVIDER_CONFIRMATION` 或受限状态。

## 2. 持久化模型

来源：`infrastructure/db/0036_phase11_provider_foundation.sql`

### 2.1 `provider_merchant_account`

| 字段 | 语义 |
| --- | --- |
| `tenant_id` | GCOS 租户 ULID，主键，FORCE RLS |
| `gcos_merchant_id` | GCOS 商户实体 ID，与登录用户不混用 |
| `provider_id` | Phase 11 仅允许 `airwallex` |
| `provider_account_id` | Provider Connected Account / 平台商户账户引用 |
| `legal_entity_type` | 经营主体类型枚举 |
| `country_code` | ISO 3166-1 alpha-2 |
| `onboarding_status` | GCOS 侧看到的开户流程状态 |
| `verification_status` | Provider 身份/业务审核状态 |
| `payment_activation_status` | Provider 收款能力状态 |
| `payout_eligibility_status` | Provider Payout 资格状态 |
| `restricted_capability` | 受限能力说明，不授予能力 |
| `provider_last_verified_at` | Provider 最近权威核验时间 |
| `provider_status_source` | 状态来源，区分 INTERNAL / PROVIDER / UNVERIFIED |
| `status_reason` | 状态原因，禁止写密钥或原始 KYB 数据 |

唯一索引：`(provider_id, provider_account_id)`。  
权限：gcos_app `SELECT/INSERT/UPDATE`，无 DELETE，FORCE RLS。

### 2.2 `merchant_provider_binding`

- 每租户最多一个 `ACTIVE` binding（partial unique index）。
- 交易创建前必须解析 ACTIVE binding 并快照到 `provider_transaction_binding`。
- 支付失败、超时、restricted 不得触发自动切换 Provider 或收款主体。
- LIVE 环境绑定在 Phase 11 被服务层明确拒绝。

### 2.3 `provider_transaction_binding`

- append-only 交易绑定快照。
- 退款、拒付、结算、对账必须回查原交易绑定。
- 不得按商户跨 Provider 合并资金记录。

## 3. 主体类型

第一阶段统一结构支持：

| 枚举 | 含义 | Phase 11 状态 |
| --- | --- | --- |
| `MAINLAND_CHINA_NATURAL_PERSON` | 中国大陆自然人 | `PENDING_PROVIDER_CONFIRMATION` |
| `MAINLAND_CHINA_INDIVIDUAL_BUSINESS` | 中国大陆个体工商户 | `PENDING_PROVIDER_CONFIRMATION` |
| `MAINLAND_CHINA_COMPANY` | 中国大陆有限公司 | 仍需 Airwallex 确认具体能力 |
| `HONG_KONG_OR_OTHER_COMPANY` | 香港或其他地区公司 | 需按地区与 Provider 能力确认 |
| `OTHER_PROVIDER_APPROVED_LOCAL_ENTITY` | 其他 Provider 允许的当地经营主体 | 预留扩展 |

服务层 `MerchantProviderAccountService.upsertAccount()` 对非 `MAINLAND_CHINA_COMPANY` 自动补充 `statusReason = PENDING_PROVIDER_CONFIRMATION: entity eligibility not confirmed by Airwallex`。这不代表有限公司已获批；有限公司同样受 Provider 审核、MCC、数字商品政策和 corridor 限制。

## 4. 状态分离

### 4.1 GCOS 内部 onboarding

保留 0030 的 `merchant_onboarding.status`：`draft / submitted / under_review / more_info / approved / rejected / suspended / appeal`。  
该状态仅代表 GCOS 内部审核，不授予收款能力。

### 4.2 Provider onboarding / verification

`provider_merchant_account.onboarding_status` 与 `verification_status` 只有在 Provider 权威事件或 retrieve 证据到达后才可更新。Phase 11 Adapter 未获 Sandbox 凭证，因此默认：

```text
onboarding = PENDING_PROVIDER_CONFIRMATION
verification = UNKNOWN
payment_activation = NOT_CONFIGURED
payout_eligibility = NOT_CONFIGURED
```

### 4.3 Payment Activation

`payment_activation_status` 仅接受 Provider 确认的收款能力状态。`NOT_CONFIGURED / PENDING_PROVIDER_CONFIRMATION / RESTRICTED / DISABLED / UNKNOWN` 均不得进入可支付授权路径。

### 4.4 Payout Eligibility

`payout_eligibility_status` 仅表达 Provider Payout 资格，不等于 GCOS 可提现余额。大陆个人银行卡 Payout 未获官方确认，不得承诺。

## 5. Provider 状态同步规则

1. Webhook 必须先验签；无 secret 时 `NOT_CONFIGURED`，未确认签名串时 `PENDING_PROVIDER_CONFIRMATION`。
2. 事件 tenant 由 `gcos_provider_account_tenant()` 从已绑定 Provider 账户解析，不信任请求体或浏览器输入。
3. `provider_webhook_event` 以 `(provider_id, provider_event_id)` 唯一去重。
4. 事件与 Outbox 在 postgres 模式同一事务提交。
5. Webhook 事件本身 `authoritative: false`；不得单凭事件跳过 Provider retrieve / reconciliation。
6. 未知 Provider 账户拒绝处理，不落原始 payload。
7. 乱序事件保留 `sequence_hint`，但不按到达顺序推进终态。

## 6. 已验证行为

- `provider-foundation.test.ts`：主体类型校验、默认 PENDING、LIVE 拒绝、能力 fail-closed。
- `P11_A_MIGRATION_36_SAFETY.evidence.json`：表结构、RLS、唯一约束、append-only、权限与 Down/Up 生命周期。
- `P11_A_POSTGRES_PROVIDER_STORE.evidence.json`：gcos_app 真实 tenant 上下文写入、租户解析、Webhook+Outbox 同事务、重放去重、跨租户隔离、append-only 触发器。

## 7. 未解决问题

见 `PHASE11_OPEN_ITEMS_AND_EXTERNAL_CONFIRMATIONS.md`。核心是 Airwallex 对中国大陆主体、数字商品、分账、延迟结算、大陆个人卡 Payout 的官方商务/合规确认。
