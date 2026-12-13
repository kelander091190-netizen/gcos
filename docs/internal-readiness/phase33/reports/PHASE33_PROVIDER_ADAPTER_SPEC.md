# PHASE33 Provider Adapter 规范

TASK_ID: `GCOS-PHASE33-PAYMENTS-FUNDS-SUBSCRIPTIONS-001`
实读源码: `apps/api/src/providers/provider.types.ts`（229 行）、`provider-registry.ts`、`adapters/airwallex.adapter.ts`、`provider-webhook.service.ts`

## 1. 设计目标

业务模块只依赖 GCOS 支付抽象，不直接依赖任何 Provider SDK 或专有数据结构。Provider 原始错误/响应不暴露给浏览器，只返回安全的诊断引用 + 统一内部错误码。

## 2. 统一接口（实读）

`ProviderAdapter = ProviderAdapterBase & Partial<MerchantAccountPort & OnboardingPort & VerificationPort & PaymentCapabilityPort & WebhookPort & PayoutPort & ReconciliationPort>`。
- `ProviderAdapterBase`: providerId / environment / getCapabilities()。
- 能力 Ports: MerchantAccount / Onboarding / Verification / PaymentCapability / Webhook / Payout / Reconciliation。
- Phase33 由 B 组补充支付创建/查询、退款请求/查询等 Adapter 能力（Mock/Sandbox）。

## 3. 能力声明（CapabilityDescriptor）

现有字段：status / contractVersion / supportedCorridors / supportedCurrencies / supportedPaymentMethods。
Phase33 B 组扩展覆盖：支持国家、商户主体类型、平台模式、Connected Account、分账、退款、部分退款、争议通知、对账文件、自动结算、环境与启用状态。

能力状态 `CapabilityStatus`: ENABLED / DISABLED / NOT_CONFIGURED / UNSUPPORTED_BY_PROVIDER / PENDING_PROVIDER_CONFIRMATION / RESTRICTED / UNKNOWN。
纪律：能力值必须源于 Provider 配置与真实资料；未确认的一律 PENDING_PROVIDER_CONFIRMATION / DISABLED，禁止凭空 ENABLED。

## 4. 错误分类（ProviderFailureCode）

NOT_CONFIGURED / UNSUPPORTED_BY_PROVIDER / PENDING_PROVIDER_CONFIRMATION / PROVIDER_RESTRICTED / BINDING_MISMATCH / EVIDENCE_MISMATCH / IDEMPOTENCY_CONFLICT / PROVIDER_TIMEOUT_UNKNOWN / PROVIDER_ERROR / INVALID_ARGUMENT。
映射覆盖：网络超时、暂不可用、参数非法、账户未配置、交易拒绝、风险拦截、认证失败、限流、状态未知、退款不支持、币种/地区不支持。
`ProviderError.authoritative: false`（内部错误不冒充权威事实）；`ProviderEvidence` 带 payloadSha256 / source(RETRIEVE|WEBHOOK|REPORT) / authoritative。

## 5. Resolver 选择逻辑

`ProviderRegistry.resolveForCapability(tenantId, providerId, capability)`:
1. getAdapter：未注册 → UNSUPPORTED_BY_PROVIDER；`environment === 'LIVE'` → NOT_CONFIGURED（LIVE 一律拒绝）。
2. 能力 descriptor 缺失 → UNSUPPORTED；status !== ENABLED → PENDING_PROVIDER_CONFIRMATION / PROVIDER_RESTRICTED。
3. 必须在 tenant 有 ACTIVE binding 且 providerId/environment 匹配，否则 BINDING_MISMATCH。
Resolver 给出选择依据与失败原因，无自动 fallback。

## 6. Webhook 处理

`POST /provider-webhooks` → WebhookService → 验签（VerifiedProviderEvent 含 providerEventId / eventType / providerAccountId / payloadSha256 / sequenceHint / observedAt）→ 重放/去重 → 业务引用校验 → PaymentEventNormalizer → 冻结 PAY-SM → Outbox → Worker。
纪律：Provider Webhook 不得直接改订单/订阅/履约；同一事件重复到达不重复记账；迟到事件不覆盖终态。

## 7. 当前 Provider 实施策略

- Airwallex 等真实 Provider：保留抽象，LIVE 默认 DISABLED，能力 PENDING_PROVIDER_CONFIRMATION，禁止标为已接通或已完成资金分账。
- Phase33 新增 Mock/Sandbox Adapter：`environment: 'SANDBOX'`、`mode: 'MOCK'`、`authoritative: false`，所有产物带 NOT_LIVE 标注。
- 未来真实接入所需配置、能力、合规确认事项记入 `PHASE33_GAP_REGISTER.md`。
