# Phase 11 多 Provider 扩展架构设计（C1/C2）

> 性质：设计建议文档。本文只描述目标架构，不代表任何 Provider 合同、能力、endpoint、字段或国家/币种覆盖已获批准。  
> 本次交付范围：仅新增本文档；不修改源码、不修改冻结文件、不创建备份、不执行迁移。  
> 工作区：`E:/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127`  
> 日期：2026-12-07

## 0. 结论摘要

最小侵入方案不是在现有支付系统之外再建一套“统一支付平台”，而是在 `apps/api/src/providers/` 增加一个**薄适配层 + 能力注册表 + 商户级绑定解析器**：

1. 现有 `PAY-SM` 仍是支付状态唯一权威；Provider 事件经适配后进入现有 `payment-intake`，不得新增 `PaymentState`。
2. 现有退款、财务账本、Ops 争议、Reconciliation Case 全部复用；Provider 只提供**证据与事实**，不提供业务状态替代。
3. 统一接口按 10 类能力切片（`Merchant Account / Onboarding / Verification / Payment Capability / Payment / Refund / Dispute / Payout / Webhook / Reconciliation`）定义小端口；Adapter 以 `Partial` 组合实现未支持能力，能力未批准时由 Registry 在调用前 fail-closed。
4. 商户级绑定必须先于交易创建确定并快照到交易；支付失败、超时、Webhook 延迟均不得切换收款主体或 Provider。
5. Airwallex 作为第一个 Adapter；Stripe Connect、Adyen for Platforms、Checkout.com、大陆合规跨境支付机构、第三方 MoR 仅保留扩展位，均默认 `DISABLED`。
6. 本阶段不实施自动跨 Provider 路由，不做跨 Provider 比价、重试、容灾切换或资金归集。

---

## 1. 现有架构综述

### 1.1 已存在且必须复用的抽象

| 现有模块 | 已实现事实 | 对 Provider 设计的约束 | 证据位置 |
|---|---|---|---|
| `packages/contracts` PAY-SM | 冻结 reducer；`PaymentState` 枚举、事件类型、证据结构、`canonicalEventKey` 均已冻结；`CANDIDATE` 只是事实信号 | 不新增状态、不新增 ErrorCode、不让 Provider 直接授权履约 | `packages/contracts/src/payment-state-machine.ts:1-17,22-32,75-97,449-509`；`packages/contracts/src/payment.ts:30-47` |
| `payment-intake` | `RawPaymentEvent.provider` 已是多 Provider 命名空间；事件别名映射到 PAY-SM；L1 身份 `(provider, external_event_id)`；期望证据来自本地可信源 | Provider Adapter 产出 `RawPaymentEvent`，不改 reducer；事件必须验签；金额/币种/订单/租户不一致进入隔离 | `apps/api/src/payment-intake/types.ts:21-40,161-178`；`apps/api/src/payment-intake/payment-event-normalizer.ts:32-42,78-91,106-154`；`apps/api/src/payment-intake/payment-intake.service.ts:54-100` |
| 事件接收端点 | 当前仅内部 token 校验，明确无 Provider 签名验证、无生产密钥 | 真实 Provider Webhook 必须新增独立签名验证入口，不能复用 token-only 入口冒充已验签 | `apps/api/src/payment-intake/payment-internal.controller.ts:12-16,24-35,49-59` |
| `refund` | 独立退款业务状态机；Provider 事实层与业务状态分离；UNKNOWN 恢复 fail-closed | Adapter 只能返回 Provider 退款事实；`SUCCEEDED` 仍需权威证据与原交易绑定 | `apps/api/src/refund/refund.state-machine.ts:7-29`；`apps/api/src/refund/refund.types.ts:26-43,92-130`；`apps/api/src/refund/refund.ports.ts:36-61,89-101`；`apps/api/src/refund/adapters/fail-closed-unknown-recovery-evidence.adapter.ts:5-20` |
| `financial-ledger` / observation | Append-only journal、observation-only 行、Reconciliation Case 已存在；无 spendable balance | Provider 结算/费用/拒付只作为证据进入 observation / reconciliation case，不自动改历史账本 | `apps/api/src/financial-ledger/observation/financial-observation.types.ts:1-25,45-62` |
| `identity` / `onboarding` | KYB/KYC 内部模拟；`provider_onboarding_status` 是 display-only；能力闸门要求 GCOS approved + Provider enabled，但仍不等于真实支付能力 | 新增 Provider 绑定必须引用 GCOS merchant entity，而不是 `app_user`；旧表按租户单键，不承载多 Provider 状态 | `apps/api/src/merchant/onboarding.service.ts:138-199`；`infrastructure/db/0030_auth_onboarding_security.sql:198-215`；`apps/api/src/identity/merchant-entity-binding.ts:5-37` |
| `ops` | 争议 case、证据追加、通知、outbox 均已有独立状态机与服务 | Provider dispute 只做外部事实关联，不替代 GCOS 内部争议状态 | `apps/api/src/ops/ops.ports.ts:19-26`；`apps/api/src/ops/ops.dispute.service.ts:16-24,68-83` |
| 部署环境 | Mock payment 只在明确 development + 显式开关下允许；unknown fail-closed | Provider 能力必须按 `SANDBOX`/`LIVE` 与部署环境双重隔离 | `apps/api/src/common/deployment-environment.ts:1-10,54-77` |

### 1.2 现状缺口

1. `provider` 目前只是事件字符串，没有“商户绑定哪个 Provider / 哪个 Provider 账户”的权威模型。
2. `provider_onboarding_status` 按 `tenant_id` 单键，无法表达同一商户多 Provider 的历史状态；且明确 display-only，不可直接授权。
3. 没有统一 Webhook 验签、Provider retrieve、能力矩阵与错误边界。
4. Refund unknown recovery 目前是 fail-closed 适配器，说明真实权威 retrieve 契约尚未获批。
5. 现有事件别名偏 Stripe 风格，新增 Provider 需要映射层，但不能污染 PAY-SM。

---

## 2. 设计原则与最小侵入位置

### 2.1 原则

- **复用优先**：支付状态机、退款状态机、账本、订单绑定、Ops 争议、Reconciliation Case 全部复用。
- **能力门控**：能力状态与交易状态分离；能力未启用时不得调用 Provider，更不得伪造响应。
- **契约最小化**：只定义 GCOS 表达业务所需的最小中立字段；Provider 特有字段留在 Adapter 内部。
- **显式绑定**：Provider 由商户级绑定显式确定，交易前快照，交易后不可变。
- **Fail-closed**：未知、缺失、未配置、不支持、验签失败一律拒绝或隔离，不猜测、不回退。
- **无资金托管**：GCOS 不持有商户本金、不生成可提现余额、不做二清或代付。

### 2.2 抽象落点

建议新增 `apps/api/src/providers/`，作为 API 进程内的集成边界：

- 不放进 `packages/contracts`：该包承载冻结 PAY-SM / DTO 契约；Provider 集成包含 IO、密钥、环境、网络与幂等逻辑，不能污染冻结契约。
- 不让 `payment-intake` 直接依赖具体 Provider：Adapter 负责把外部事件转成 `RawPaymentEvent`，`payment-intake` 继续只消费冻结事件。
- 不让 `refund` / `ops` / `financial-ledger` 直接调用 Provider：由 `ProviderResolver` 返回能力端口，业务模块只处理结果事实。
- `ProviderModule` 最终在 `app.module.ts` 注册；本次设计不实施。

---

## 3. 统一轻量接口（建议签名）

以下为 TypeScript 真实接口建议；字段名以 GCOS 中立语义为准，不代表任何 Provider 官方字段名。

### 3.1 能力、环境与错误

```ts
export type ProviderId = 'airwallex' | 'stripe_connect' | 'adyen_for_platforms' |
  'checkout_com' | 'mainland_compliant_cross_border' | 'third_party_mor' | (string & {});

export type ProviderEnvironment = 'SANDBOX' | 'LIVE';

export const PROVIDER_CAPABILITIES = [
  'MERCHANT_ACCOUNT',
  'ONBOARDING',
  'VERIFICATION',
  'PAYMENT_CAPABILITY',
  'PAYMENT',
  'REFUND',
  'DISPUTE',
  'PAYOUT',
  'WEBHOOK',
  'RECONCILIATION',
] as const;
export type ProviderCapability = (typeof PROVIDER_CAPABILITIES)[number];

export type CapabilityStatus =
  | 'ENABLED'
  | 'DISABLED'
  | 'NOT_CONFIGURED'
  | 'UNSUPPORTED_BY_PROVIDER'
  | 'PENDING_PROVIDER_CONFIRMATION'
  | 'RESTRICTED'
  | 'UNKNOWN';

export type ProviderFailureCode =
  | 'NOT_CONFIGURED'
  | 'UNSUPPORTED_BY_PROVIDER'
  | 'PENDING_PROVIDER_CONFIRMATION'
  | 'PROVIDER_RESTRICTED'
  | 'BINDING_MISMATCH'
  | 'EVIDENCE_MISMATCH'
  | 'IDEMPOTENCY_CONFLICT'
  | 'PROVIDER_TIMEOUT_UNKNOWN'
  | 'PROVIDER_ERROR'
  | 'INVALID_ARGUMENT';

export interface ProviderError {
  readonly code: ProviderFailureCode;
  readonly providerId: ProviderId;
  readonly capability: ProviderCapability;
  readonly bindingId?: string;
  readonly providerReference?: string;
  readonly retryable: boolean;
  readonly authoritative: false;
  readonly message: string; // 不写密钥、不写敏感 KYB 原文
}

export type ProviderResult<T> =
  | { readonly ok: true; readonly value: T; readonly evidence: ProviderEvidence }
  | { readonly ok: false; readonly error: ProviderError };

export interface ProviderEvidence {
  readonly providerId: ProviderId;
  readonly bindingId: string;
  readonly source: 'RETRIEVE' | 'WEBHOOK' | 'REPORT';
  readonly externalReference: string;
  readonly payloadSha256: string;
  readonly observedAt: string;
  readonly authoritative: boolean;
}
```

### 3.2 Adapter 组合方式

使用“一个 Adapter 对象 + 可选能力小端口”，避免一个巨型接口和过度框架化：

```ts
export interface ProviderAdapterBase {
  readonly providerId: ProviderId;
  readonly environment: ProviderEnvironment;
  getCapabilities(): Readonly<Partial<Record<ProviderCapability, CapabilityDescriptor>>>;
}

export interface CapabilityDescriptor {
  readonly status: CapabilityStatus;
  readonly contractVersion: string;
  readonly supportedCorridors: readonly string[];
  readonly supportedCurrencies: readonly string[];
  readonly supportedPaymentMethods: readonly string[];
  readonly reason?: string;
}

export type ProviderAdapter = ProviderAdapterBase &
  Partial<
    MerchantAccountPort & OnboardingPort & VerificationPort &
    PaymentCapabilityPort & PaymentPort & RefundPort & DisputePort &
    PayoutPort & WebhookPort & ReconciliationPort
  >;
```

Registry 在返回端口前同时检查：Adapter 是否实现该能力、能力声明是否 `ENABLED`、商户绑定是否存在、环境与部署环境是否匹配、corridor/currency/method 是否在批准矩阵内。任一项失败返回 `ProviderError`，业务模块不得直接调用 Adapter。

### 3.3 十类能力端口

```ts
// 1) Merchant Account：只读优先；创建需单独授权
export interface MerchantAccountPort {
  getMerchantAccount(input: {
    readonly tenantId: string;
    readonly bindingId: string;
  }): Promise<ProviderResult<ProviderMerchantAccount>>;

  createMerchantAccount?(input: {
    readonly tenantId: string;
    readonly merchantEntityId: string;
    readonly bindingId: string;
    readonly accountType: 'FULL';
    readonly countryCode: string;
    readonly idempotencyKey: string;
  }): Promise<ProviderResult<ProviderMerchantAccount>>;
}

export interface ProviderMerchantAccount {
  readonly providerAccountId: string;
  readonly accountType: 'FULL' | 'UNKNOWN';
  readonly countryCode: string | null;
  readonly status: 'ENABLED' | 'PENDING' | 'RESTRICTED' | 'REJECTED' | 'UNKNOWN';
}

// 2) Onboarding：只传 reference / returnUrl，不复制证件原件
export interface OnboardingPort {
  startOnboarding(input: {
    readonly tenantId: string;
    readonly bindingId: string;
    readonly returnUrl?: string;
    readonly idempotencyKey: string;
  }): Promise<ProviderResult<{ readonly onboardingReference: string; readonly expiresAt?: string }>>;

  getOnboardingStatus(input: {
    readonly tenantId: string;
    readonly bindingId: string;
  }): Promise<ProviderResult<ProviderOnboardingState>>;
}

// 3) Verification：GCOS 内部 KYB 与 Provider 权威核验分开
export interface VerificationPort {
  getVerificationStatus(input: {
    readonly tenantId: string;
    readonly bindingId: string;
  }): Promise<ProviderResult<{
    readonly status: 'NOT_STARTED' | 'IN_PROGRESS' | 'ACTION_REQUIRED' |
      'VERIFIED' | 'REJECTED' | 'UNKNOWN';
    readonly requiredActions: readonly string[];
  }>>;
}

// 4) Payment Capability：交易创建前的独立闸门
export interface PaymentCapabilityPort {
  assertPaymentCapability(input: {
    readonly tenantId: string;
    readonly bindingId: string;
    readonly environment: ProviderEnvironment;
    readonly corridor: string;
    readonly currency: string;
    readonly transactionCurrency: string;
    readonly paymentMethod: string;
  }): Promise<ProviderResult<{
    readonly enabled: true;
    readonly limits?: Readonly<Record<string, string>>;
  }>>;
}

// 5) Payment：BigInt 金额；不返回可持久化资金余额
export interface PaymentPort {
  createPayment(input: {
    readonly tenantId: string;
    readonly bindingId: string;
    readonly merchantEntityId: string;
    readonly orderId: string;
    readonly paymentIntentId: string;
    readonly amountMinor: bigint;
    readonly currency: string;
    readonly transactionCurrency: string;
    readonly paymentMethod: string;
    readonly idempotencyKey: string;
    readonly returnUrl?: string;
  }): Promise<ProviderResult<ProviderPaymentIntent>>;

  retrievePayment(input: {
    readonly tenantId: string;
    readonly bindingId: string;
    readonly paymentIntentId: string;
    readonly providerPaymentReference: string;
  }): Promise<ProviderResult<ProviderPaymentSnapshot>>;

  cancelPayment?(input: {
    readonly tenantId: string;
    readonly bindingId: string;
    readonly paymentIntentId: string;
    readonly providerPaymentReference: string;
    readonly idempotencyKey: string;
  }): Promise<ProviderResult<ProviderPaymentSnapshot>>;
}

export interface ProviderPaymentIntent {
  readonly providerPaymentReference: string;
  readonly status: 'PENDING_PROVIDER_CONFIRMATION' | 'ACTION_REQUIRED' |
    'CANCELLED' | 'UNKNOWN';
  readonly ephemeralCheckoutToken?: string; // 只返回前端，不入库、不写日志
}

export interface ProviderPaymentSnapshot {
  readonly providerPaymentReference: string;
  readonly authoritativeStatus: 'PENDING' | 'SUCCEEDED' | 'FAILED' | 'CANCELLED' | 'UNKNOWN';
  readonly amountMinor?: bigint;
  readonly currency?: string;
  readonly transactionCurrency?: string;
  readonly providerReference?: string; // 权威收款/交易引用
}

// 6) Refund：必须绑定原交易与原 Provider
export interface RefundPort {
  createRefund(input: {
    readonly tenantId: string;
    readonly bindingId: string;
    readonly refundId: string;
    readonly orderId: string;
    readonly providerPaymentReference: string;
    readonly amountMinor: bigint;
    readonly currency: string;
    readonly reason: string;
    readonly idempotencyKey: string;
  }): Promise<ProviderResult<{
    readonly providerRefundReference: string;
    readonly status: 'PENDING_PROVIDER_CONFIRMATION' | 'UNKNOWN';
  }>>;

  retrieveRefund(input: {
    readonly tenantId: string;
    readonly bindingId: string;
    readonly refundId: string;
    readonly providerRefundReference: string;
  }): Promise<ProviderResult<{
    readonly providerRefundReference: string;
    readonly authoritativeStatus: 'PENDING' | 'SUCCEEDED' | 'FAILED' | 'UNKNOWN';
    readonly amountMinor?: bigint;
    readonly currency?: string;
    readonly fundSource?: 'MERCHANT_PROCEEDS' | 'PLATFORM_FEE_SOURCE' | 'UNKNOWN';
  }>>;
}

// 7) Dispute：外部争议事实，不替代 Ops 内部 case
export interface DisputePort {
  retrieveDispute(input: {
    readonly tenantId: string;
    readonly bindingId: string;
    readonly providerDisputeReference: string;
  }): Promise<ProviderResult<ProviderDisputeSnapshot>>;

  submitDisputeEvidence?(input: {
    readonly tenantId: string;
    readonly bindingId: string;
    readonly providerDisputeReference: string;
    readonly evidenceReference: string; // 安全引用，不传原件
    readonly idempotencyKey: string;
  }): Promise<ProviderResult<ProviderDisputeSnapshot>>;
}

export interface ProviderDisputeSnapshot {
  readonly providerDisputeReference: string;
  readonly status: 'OPEN' | 'EVIDENCE_REQUESTED' | 'WON' | 'LOST' | 'CANCELLED' | 'UNKNOWN';
  readonly dueAt?: string;
}

// 8) Payout：默认只读；发起需合同与平台批准
export interface PayoutPort {
  getPayoutStatus(input: {
    readonly tenantId: string;
    readonly bindingId: string;
    readonly providerPayoutReference: string;
  }): Promise<ProviderResult<{
    readonly providerPayoutReference: string;
    readonly status: 'PENDING' | 'PAID' | 'FAILED' | 'UNKNOWN';
    readonly amountMinor?: bigint;
    readonly currency?: string;
    readonly observedAt?: string;
  }>>;

  requestPayout?(input: {
    readonly tenantId: string;
    readonly bindingId: string;
    readonly idempotencyKey: string;
  }): Promise<ProviderResult<{ readonly providerPayoutReference: string; readonly status: 'PENDING_PROVIDER_CONFIRMATION' }>>;
}

// 9) Webhook：验签后再进入 payment-intake / refund / ops
export interface WebhookPort {
  verifyWebhook(input: {
    readonly providerId: ProviderId;
    readonly headers: Readonly<Record<string, string | string[] | undefined>>;
    readonly rawBody: Buffer;
    readonly endpointConfigVersion: string;
  }): Promise<ProviderResult<VerifiedProviderEvent>>;
}

export interface VerifiedProviderEvent {
  readonly externalEventId: string;
  readonly eventType: string;         // Adapter 负责映射到 PAY-SM 事件别名
  readonly tenantId?: string;
  readonly paymentIntentId?: string;
  readonly amountMinor?: bigint;
  readonly currency?: string;
  readonly transactionCurrency?: string;
  readonly orderReference?: string;
  readonly providerReference?: string;
  readonly accountReference?: string; // Provider 账户引用，不是 GCOS tenant
  readonly occurredAt?: string;
  readonly authoritative: boolean;    // 仅验签 + 契约确认后为 true
  readonly rawBodySha256: string;
}

// 10) Reconciliation：只提供可核验的 Provider 事实行
export interface ReconciliationPort {
  listSettlementLines(input: {
    readonly tenantId: string;
    readonly bindingId: string;
    readonly from: string;
    readonly to: string;
    readonly cursor?: string;
  }): Promise<ProviderResult<readonly ProviderSettlementLine[]>>;
}

export interface ProviderSettlementLine {
  readonly externalTransactionId: string;
  readonly kind: 'PAYMENT' | 'REFUND' | 'FEE' | 'DISPUTE' | 'PAYOUT' | 'UNKNOWN';
  readonly amountMinor: bigint;
  readonly currency: string;
  readonly occurredAt: string;
  readonly reportSha256: string;
}
```

### 3.4 ProviderResolver：绑定解析与能力门控

```ts
export interface CapabilityPortMap {
  MERCHANT_ACCOUNT: MerchantAccountPort;
  ONBOARDING: OnboardingPort;
  VERIFICATION: VerificationPort;
  PAYMENT_CAPABILITY: PaymentCapabilityPort;
  PAYMENT: PaymentPort;
  REFUND: RefundPort;
  DISPUTE: DisputePort;
  PAYOUT: PayoutPort;
  WEBHOOK: WebhookPort;
  RECONCILIATION: ReconciliationPort;
}

export interface ProviderResolution<C extends ProviderCapability> {
  readonly ok: true;
  readonly providerId: ProviderId;
  readonly bindingId: string;
  readonly providerAccountId: string;
  readonly environment: ProviderEnvironment;
  readonly port: CapabilityPortMap[C]; // 类型化的小端口
}

export interface ProviderResolver {
  resolveForNewTransaction(input: {
    readonly tenantId: string;
    readonly merchantEntityId: string;
    readonly capability: 'PAYMENT';
    readonly corridor: string;
    readonly currency: string;
    readonly transactionCurrency: string;
    readonly paymentMethod: string;
  }): Promise<ProviderResolution<'PAYMENT'> | ProviderError>;

  resolveForExistingTransaction(input: {
    readonly tenantId: string;
    readonly orderId: string;
    readonly paymentIntentId: string;
    readonly capability: ProviderCapability;
    readonly expectedBindingId?: string;
  }): Promise<ProviderResolution<ProviderCapability> | ProviderError>;
}
```

`resolveForNewTransaction` 是唯一允许“选择”Provider 的入口；`resolveForExistingTransaction` 只读取交易快照并校验一致性，不具备选择能力。

### 3.5 与现有冻结模块的转换契约

1. **Payment**  
   `VerifiedProviderEvent` → Adapter 映射 → `RawPaymentEvent` → `normalizePaymentEvent()` → `reducePayment()` → `SettlementPort.markPaidOnce()`。  
   `amountMinor: bigint` 转 PAY-SM `number` 前必须通过 `validateAmountMinor()`；超限、缺失、非权威一律拒绝或隔离，不截断。

2. **Refund**  
   `retrieveRefund` / 退款 Webhook 只产生 `ProviderRefundStatus` 与 `fundSource` 事实；`REFUND_STATES` 转换仍由 `refund.state-machine.ts` 决定。`UNKNOWN` 只允许人工平台恢复，且恢复证据必须来自原绑定 Provider 的权威 retrieve。

3. **Ops Dispute**  
   Provider dispute reference 存为外部关联字段；GCOS 内部 `DisputeStatus`、证据追加与裁决不变。

4. **Ledger / Reconciliation**  
   Provider settlement / fee / payout 行进入 observation 与 reconciliation case；不自动 post journal，不修改历史账本。

---

## 4. 模块放置建议

```text
apps/api/src/
├── providers/
│   ├── provider.ids.ts                 # ProviderId、环境、常量；无密钥
│   ├── provider.capabilities.ts        # 能力枚举、状态、描述
│   ├── provider.errors.ts              # ProviderError 与 GCOS 错误码映射
│   ├── provider.types.ts               # 中立 DTO / Result / Evidence
│   ├── provider.ports.ts               # 十类小端口
│   ├── provider.resolver.ts            # 绑定解析 + 能力门控；无自动路由
│   ├── provider.module.ts              # 注册 Registry / Adapter
│   ├── webhooks/
│   │   └── provider-webhook.controller.ts # 独立签名验证入口（设计建议）
│   └── adapters/
│       ├── airwallex/
│       │   ├── airwallex.adapter.ts
│       │   ├── airwallex.capability-matrix.ts
│       │   ├── airwallex.webhook-verifier.ts
│       │   ├── airwallex.mapper.ts
│       │   └── airwallex.config.ts      # 仅引用密钥名，不含密钥值
│       └── README.md                    # 新增 Provider 的实现清单（后续）
├── payment-intake/                      # 保持冻结语义，不直接依赖 Adapter
├── refund/                              # 保持冻结语义
├── financial-ledger/                    # 保持 observation-only
└── ops/                                 # 保持内部争议状态机
```

说明：

- `provider-webhook.controller.ts` 是新增入口建议，独立于现有 `/internal/payment-events`；后者保留 token-only / Mock 语义，不伪装为真实 Provider 签名验证。
- `airwallex.capability-matrix.ts` 只能填入已获合同确认的 corridor / currency / method / capability；未确认项写 `UNSUPPORTED_BY_PROVIDER` 或 `PENDING_PROVIDER_CONFIRMATION`，不得猜测。
- Adapter 配置从环境变量 / 密钥管理读取；仓库、文档、日志只出现配置键名。
- 该目录本次不创建，仅作为实施授权后的落点建议。

---

## 5. 数据模型要点

以下为后续迁移设计要点，建议新 migration 编号从 `0036_provider_binding.sql` 起，且单独申请执行授权；不修改 `0001`–`0035` 与冻结 ledger registry。

| 新表 / 现有表 | 关键字段与约束 | 目的 |
|---|---|---|
| `provider_registry`（新） | `provider_id`, `environment`, `contract_version`, `capability_matrix_version`, `status`, `updated_by`, `updated_at`；主键 `(provider_id, environment)`；平台管理，无 tenant_id | 声明 Provider 与合同能力版本；不存密钥 |
| `merchant_provider_binding`（新） | `binding_id`, `tenant_id`, `gcos_merchant_entity_id`, `provider_id`, `provider_account_id`, `account_type`, `status(DRAFT/ACTIVE/SUSPENDED/RETIRED)`, `effective_at`, `approved_by`, `evidence_sha256`, `version`；部分唯一索引保证一租户一 `ACTIVE`；唯一 `(provider_id, provider_account_id)` | 商户级显式绑定；Provider 账户必须链接 GCOS merchant entity，而非登录用户 |
| `provider_onboarding_state`（新） | `binding_id`, `status`, `status_source`, `provider_reference`, `required_actions`, `observed_at`, `evidence_sha256`；主键 `(binding_id, observed_at/version)` 或保留 HEAD + append-only history | 替代旧 `provider_onboarding_status` 的多 Provider 表达；旧表继续 display-only，不改结构 |
| `provider_capability_grant`（新） | `binding_id`, `capability`, `environment`, `status`, `contract_version`, `policy_version`, `approved_by`, `evidence_ref`；唯一 `(binding_id, capability, environment)`；默认 deny | ONB-003 闸门与 Provider 能力矩阵合并；`ENABLED` 需 GCOS 审批 + Provider 确认 + 合同版本有效 |
| `provider_transaction_binding`（新，append-only） | `id`, `tenant_id`, `order_id`, `payment_intent_id`, `binding_id`, `provider_id`, `provider_account_id`, `provider_payment_reference`, `created_at`；`order_id/payment_intent_id` 唯一 | 交易创建前快照收款主体；退款/拒付/结算只能回查此绑定 |
| `provider_webhook_receipt`（新，append-only） | `provider_id`, `external_event_id`, `endpoint_config_version`, `signature_result`, `raw_body_sha256`, `verified_event_digest`, `received_at_ms`；与 `provider_event_inbox.l1_key` 关联 | 验签与原始 body 摘要留痕；不存 body 明文、密钥或敏感资料 |
| `provider_external_reference_index`（新） | `provider_id`, `binding_id`, `external_reference`, `kind(PAYMENT/REFUND/DISPUTE/PAYOUT/SETTLEMENT)`；唯一 `(provider_id, binding_id, kind, external_reference)` | 防止不同 Provider 外部 ID 碰撞后串账、串退款 |
| `provider_reconciliation_line`（新，append-only） | `provider_id`, `binding_id`, `statement_period`, `external_transaction_id`, `kind`, `amount_minor`, `currency`, `fee_minor`, `report_sha256`, `observed_at` | 三方对账证据；不写可提现余额 |
| `provider_event_inbox` / `payment_operation` / `payment_state`（现有 0023） | 继续按 `(provider, external_event_id)` L1 身份；不改结构与语义 | 复用 PAY-EI 幂等、冲突隔离与 UNKNOWN 恢复 |
| `provider_onboarding_status`（现有 0030） | 只读兼容展示；不新增 provider 维度、不改表 | 避免破坏冻结/历史语义 |
| `reconciliation_case`（现有） | 新增 case 时把 `sourceEventId` / reason 中带上 `provider_id + binding_id` 命名空间 | 不同 Provider 差异不混淆 |

安全约束：所有租户表 `ENABLE ROW LEVEL SECURITY` + `FORCE`；外部引用按 `(provider_id, binding_id, external_reference)` 命名空间隔离；append-only 表无 UPDATE/DELETE 授权；KYB/KYC 原件优先 Provider-hosted，GCOS 只存 reference / 摘要 / 状态；禁止把 API Key、Secret、Webhook Secret、银行资料、证件原文写入表、日志或本文。

---

## 6. 状态与错误边界

### 6.1 能力状态不是交易状态

| 状态 | 含义 | 允许行为 | 禁止行为 |
|---|---|---|---|
| `ENABLED` | 合同、商户绑定、Provider 账户、环境、corridor/currency/method 均已确认 | 在该绑定范围内调用小端口 | 跨绑定、跨 Provider、跨商户复用 |
| `DISABLED` | GCOS 未启用，或平台/创始人未批准 | 展示“未启用” | 调用 Provider、启用 Live、声称成功 |
| `NOT_CONFIGURED` | 无绑定、无账户引用、无端点配置或密钥配置 | 返回 fail-closed 错误，引导配置 | 自动选择其他 Provider、Mock 冒充 Live |
| `UNSUPPORTED_BY_PROVIDER` | Provider 合同/能力矩阵不支持该能力、corridor、币种或支付方式 | 关闭该路径新交易，保留售后 | 猜测 endpoint、伪造字段、隐式换通道 |
| `PENDING_PROVIDER_CONFIRMATION` | 请求已发出或事件已收到，但 Provider 权威确认未完成 | 保持 PENDING / PROCESSING / UNKNOWN；可安排 retrieve | 履约、退款成功、payout 完成、可提现余额、写入成功 journal |
| `RESTRICTED` | Provider 账户被限制或 RFI 未完成 | 停止新交易；保留订单与售后证据 | GCOS 单方解除限制 |
| `UNKNOWN` | 信息不足、验签失败、retrieve 无结论 | fail-closed、隔离、人工升级 | 当作成功或失败终态 |

### 6.2 三个指定语义

- `NOT_CONFIGURED`：**配置/绑定缺失**，不是 Provider 拒绝，也不是交易失败终态。用于阻止调用，不得触发“换一个 Provider 试试”。
- `UNSUPPORTED_BY_PROVIDER`：**能力不存在或未获批**。必须来自合同/能力矩阵或明确 Provider 事实；不得由 GCOS 根据经验推断。不得用其他 Provider 能力补齐。
- `PENDING_PROVIDER_CONFIRMATION`：**等待权威确认**。可对应 PAY-SM `processing` / `unknown_review`、Refund `PROCESSING` / `UNKNOWN`、Payout `PENDING`；绝不对应 `succeeded` / `SUCCEEDED` / `PAID` 或履约授权。

### 6.3 禁止伪造成功响应

1. Adapter 只有在 Webhook 签名验证通过、或权威 retrieve 返回确认时，才可设置 `authoritative: true`。
2. GCOS 服务端从订单 / Quote / Binding 生成期望证据；不接受事件自带金额、币种、订单号自证。
3. 证据不一致进入 PAY-SM `EVIDENCE_MISMATCH_QUARANTINE` / `needs_review`，不写成功 journal，不撤销权益。
4. `createPayment` 返回的是 `PENDING_PROVIDER_CONFIRMATION` 与 provider reference；成功状态只能由后续权威事件/retrieve 产生。
5. Mock / Sandbox 结果不能写 Live 财务统计；`isMockRefund`、factMode 等标记语义保持不变。
6. Webhook 重复、乱序、冲突沿用 L1 身份与首次摘要；不覆盖历史事实。

---

## 7. 路由规则

本阶段只有**显式绑定**，没有自动跨 Provider 路由。

1. **新交易前确定 Provider**  
   `resolveForNewTransaction` 校验：商户实体已绑定 `ACTIVE` binding → 该 binding 的 `PAYMENT` capability 为 `ENABLED` → corridor/currency/method/environment 在批准矩阵 → Provider 账户属于同一 GCOS merchant entity。通过后立即把 `binding_id / provider_id / provider_account_id` 快照到 `provider_transaction_binding`，再调用 Provider。

2. **交易中不可变**  
   Refund、Dispute、Payout、Reconciliation 只能通过 `resolveForExistingTransaction` 读取原交易绑定；如果传入或推导的 binding 与快照不一致，返回 `BINDING_MISMATCH` / `NOT_CONFIGURED`。

3. **失败不换主体**  
   支付失败、超时、3DS/action required、Webhook 延迟、账户 restricted 都保留原 Provider 与原收款账户引用；状态按冻结状态机进入 `failed` / `unknown_review` / `needs_review` / 售后流程。不得因失败改由另一个 Provider 或另一商户账户收款。

4. **改绑只影响新交易**  
   商户可以在显式审批后更换 `ACTIVE` binding；`effective_at` 之后的**新**订单使用新 binding，历史订单、退款、拒付、结算仍使用原 binding 快照。

5. **不合并资金事实**  
   不同 Provider 或不同 binding 的余额、退款、拒付、payout、结算报表不按商户聚合为“可提现余额”；外部引用统一加 `(provider_id, binding_id)` 命名空间；财务 observation 的 `sourceEventId` 也带该命名空间。

6. **不自动路由的边界**  
   不根据成功率、费率、延迟、国家覆盖自动选择 Provider；不做 fallback / load balancing / 跨 Provider 重试。未来如要实现，必须另行创始人/合规决策与新设计。

---

## 8. Airwallex 与后续 Provider 扩展步骤

### 8.1 Airwallex 作为第一个实现

Airwallex 仅作为**第一个 Adapter 候选**，且必须先取得正式合同、签约主体、产品名、corridor、能力矩阵、费用/退款/拒付/payout/settlement 条款。公开资料中“Payments for Platforms / Connected Accounts / Payment Intents / FundsSplit / Transfers / Payouts / onboarding verification”等能力组合不等于 GCOS 已获批任何 Live 能力；不得把公开产品名写成单一官方 API。

实现范围建议按只读到写入逐步开放：

1. 注册 `provider_registry` 与 capability matrix，全部 `DISABLED`。
2. 完成 Webhook 验签与 retrieve 客户端；事件映射到现有 PAY-SM 别名；无映射事件拒绝并记录。
3. 完成 Merchant Account 只读、`getOnboardingStatus`、`getVerificationStatus`、`assertPaymentCapability`。
4. Sandbox 下完成 Payment create/retrieve、Refund retrieve、Payout status、Reconciliation line 读取。
5. 三方对账 shadow run 通过后，才申请 LIVE capability grant。
6. 任何写操作（退款发起、dispute evidence、payout request、费用分配）都需单独授权与幂等契约。

### 8.2 其他 Provider 扩展步骤

| 步骤 | 必做事项 | 禁止事项 |
|---|---|---|
| 1. 合同与合规 | 确认签约实体、产品名、平台模式、merchant of record 边界、corridor、KYB/KYC、费用、退款、dispute、reserve、payout、报表、数据处理 | 用公开文档代替合同；把 API Key 当能力证明 |
| 2. 能力矩阵 | 填写 `PROVIDER_CAPABILITIES` 每项状态；未确认写 `UNSUPPORTED_BY_PROVIDER` 或 `PENDING_PROVIDER_CONFIRMATION` | 凭经验声称支持某国/币种/支付方式 |
| 3. Adapter | 实现实际批准的小端口；Provider 特有字段留在 Adapter；映射事件到现有冻结语义 | 新增 PaymentState、改退款状态机、把 Provider 状态直接当 GCOS 状态 |
| 4. Webhook / retrieve | 独立验签、原始 body 摘要、幂等、乱序、冲突、超时 UNKNOWN 恢复 | 复用 token-only 入口冒充验签；无权威证据写成功 |
| 5. 绑定与授权 | 商户显式绑定；capability grant 默认 deny；环境隔离 | 自动选择、自动切换、跨商户复用账户 |
| 6. 验证 | Sandbox 合同测试、负向测试、租户隔离、fail-closed、对账 shadow run | 未执行测试声称通过；Sandbox 数据写 Live 统计 |
| 7. 上线/回滚 | 逐 capability 灰度；回滚=禁用 capability/binding，历史交易保留原绑定 | 回滚时改历史绑定或伪造状态 |

对 Stripe Connect、Adyen for Platforms、Checkout.com：按上述流程重复，均为扩展位，默认 `DISABLED`。  
对大陆合规跨境支付机构：需先确认跨境收结汇、商户准入、资金归属与结算牌照边界，不推定与 Airwallex 账户模型一致。  
对第三方 MoR：与当前“商户为商品/服务卖方、GCOS 不做 MoR”的冻结边界存在法律角色差异，必须单独创始人/法务决策；本设计不提供 MoR 实施路径。

---

## 9. 冻结边界声明

本设计明确不改变以下冻结语义：

1. **PAY-SM 冻结**：`packages/contracts/src/payment.ts` / `payment-state-machine.ts` / `amount.ts` / `webhook.ts` 不修改；不新增 `PaymentState`、不新增 ErrorCode、不改 reducer、`CANDIDATE` 仍非履约授权。
2. **支付/退款语义冻结**：支付成功以权威事件/retrieve + 证据一致为前提；退款业务状态机、UNKNOWN 人工恢复、累计退款与冲回限制保持现有语义；Provider 事实层不替代业务状态。
3. **GCOS 不做 MoR**：商户为商品/服务卖方，商户 Full Connected Account 承接本金；GCOS 只收经合同批准的平台费证据，不先收全款再内部结算。
4. **不托管本金不可改**：禁止 GCOS 内部可充值钱包、内部转账、自行代付、可提现余额、跨商户垫付或从其他商户资金补负余额；Payout 只展示/发起 Provider 事实。
5. **不虚构 Provider 事实**：不写死 endpoint、字段、国家覆盖、费率、reserve、payout 时效；未确认一律 `OPEN_DECISION` / `DISABLED` / `UNSUPPORTED_BY_PROVIDER`。
6. **安全边界**：多租户服务端授权；敏感资料最小化；签名验证与金额/币种/账户一致性检查；财务 append-only；更正用 reversal/adjustment。
7. **本次交付边界**：本文为唯一新增文件；没有改源码、冻结文件、迁移、权限、RLS、DEFINER、备份或 Provider 配置；任何实施都需后续实施授权、测试与人工验收。

---

## 10. 设计层验收清单

- [ ] 10 类能力均能落到小端口或显式 `UNSUPPORTED_BY_PROVIDER`。
- [ ] `resolveForNewTransaction` 是新交易唯一 Provider 选择入口；`resolveForExistingTransaction` 无选择能力。
- [ ] 支付失败/超时/restricted 不触发 Provider 切换或收款主体变更。
- [ ] `NOT_CONFIGURED` / `UNSUPPORTED_BY_PROVIDER` / `PENDING_PROVIDER_CONFIRMATION` 均 fail-closed，且不能映射为成功状态。
- [ ] 所有外部引用按 `(provider_id, binding_id, external_reference)` 隔离。
- [ ] Provider 事件进入 `payment-intake` 前必须验签；证据来自本地期望值。
- [ ] Refund / Dispute / Payout / Reconciliation 均回查原交易绑定。
- [ ] 未获合同条款的 capability 默认 `DISABLED`，Airwallex 亦不例外。
- [ ] 文档未包含任何真实密钥、证件原文、银行账户或伪造 Provider endpoint。
