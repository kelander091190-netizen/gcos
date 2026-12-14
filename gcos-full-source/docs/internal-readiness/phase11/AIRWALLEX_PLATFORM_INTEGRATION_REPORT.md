# Phase 11 Airwallex Platform Integration Report

任务编号：`GCOS-PHASE11-AIRWALLEX-FIRST-COMMERCIAL-READINESS-001`  
阶段状态：`AIRWALLEX_INTEGRATION: PASS_WITH_GAPS`  
商业发布状态：`COMMERCIAL_RELEASE: NOT_READY`

## 1. 结论摘要

Phase 11 已建立 Airwallex 作为第一 Provider 的**集成基础**，不是生产集成上线：

- 已按 Airwallex 官方开发者文档完成 A1 能力核对，逐项标明“官方明确支持 / 需申请开通 / 当前无法确认”。
- 已在现有 API 内新增 Provider 无关抽象与 Airwallex Adapter；所有能力状态均为 `PENDING_PROVIDER_CONFIRMATION`，无一项被声明为 `ENABLED`。
- 已建立 Provider 无关商户账户、商户级 Provider 绑定、交易绑定快照、Webhook 事件与 Outbox 的持久化骨架（Migration 0036）。
- Webhook 验签、重放保护、事件唯一性、租户解析、事件与 Outbox 同事务、RLS 隔离、append-only 保护均在隔离 PG16 完成验证。
- 无 Sandbox 凭证、无生产凭证、无真实 Provider 调用、无真实商户身份资料提交、无真实资金操作。

## 2. 官方文档核对

详细矩阵见 `AIRWALLEX_OFFICIAL_CAPABILITY_MATRIX.md`。核对范围：

- Platform / Connected Accounts
- Connected Account 创建及关联
- Hosted / Embedded Onboarding（文档显示 Hosted/Embedded 仅 business accounts）
- Verification / Payment Activation / Account Status
- Payments / Refunds / Disputes
- Transfers / Funds Allocation（按官方实际产品名称）
- Payouts / Reconciliation
- Webhooks（`x-timestamp` + `x-signature`，HMAC-SHA256，事件 ID 幂等，顺序不保证）
- API Authentication（Client ID + API key 换 access token，Bearer，scopes）
- Sandbox（独立环境；Connected Account API 沙箱需联系 Sales）

关键边界：

| 项目 | 结论 |
| --- | --- |
| 中国大陆自然人 / 个体工商户 / 有限公司可开户与收款 | `PENDING_PROVIDER_CONFIRMATION` |
| 分账比例、MCC、数字商品/服务、支付方式批准 | `PENDING_PROVIDER_CONFIRMATION` |
| 延迟结算 / 资金暂缓 / 观察期 reserve | `UNVERIFIED_FROM_OFFICIAL_DOCS` |
| 大陆个人银行卡 Payout | `UNVERIFIED_FROM_OFFICIAL_DOCS` |
| Hosted / Embedded Onboarding 对中国大陆主体的适用性 | 不可由 business-only 规则推断 |
| 生产账户、真实资金、真实 KYB 提交 | 本阶段禁止 |

不得从其他国家账户规则推断中国大陆规则。所有法律、监管、跨境资金与 MoR 责任问题均须由 Airwallex 官方商务/合规团队及专业法律顾问确认。

## 3. 已实施源码

### 3.1 Provider 抽象位置

新增模块：`apps/api/src/providers/`

- `provider.types.ts`：ProviderId、Capability、CapabilityStatus、ProviderResult、ProviderEvidence、十类能力端口类型。
- `provider-registry.ts`：最小注册表；禁止自动跨 Provider 路由、禁止失败后切换收款主体；LIVE 环境直接拒绝。
- `merchant-provider-account.service.ts`：Provider 无关商户账户服务；主体类型校验；绑定激活；能力 fail-closed 查询。

### 3.2 Airwallex Adapter

- `adapters/airwallex.capability-matrix.ts`：十项能力全部 `PENDING_PROVIDER_CONFIRMATION`，无任何 `ENABLED`。
- `adapters/airwallex.adapter.ts`：
  - `getMerchantAccount` / `createOnboardingSession` / `getVerificationStatus` / `getPaymentCapability` 均返回明确失败，不伪造成功。
  - `verifyWebhook` 在无 secret 时返回 `NOT_CONFIGURED`；未配置显式本地签名模式时返回 `PENDING_PROVIDER_CONFIRMATION`；只有显式 `AIRWALLEX_WEBHOOK_SIGNING_MODE=TIMESTAMP_PLUS_RAW_LOCAL_TEST` 且具备本地 secret 时才进行 HMAC 校验。
  - 验签事件仍标记为 `authoritative: false`，必须经 retrieve / reconciliation 才能成为权威证据。

### 3.3 商户账户与绑定

- `adapters/in-memory-provider-binding.store.ts`：默认隔离内存态。
- `adapters/postgres-provider-binding.store.ts`：可选 PG16 持久化；默认不启用。
- `merchant-provider-account.controller.ts`：商户账户 upsert/get、绑定 get/activate、capabilities 查询。
- `provider-webhook.controller.ts`：Provider 回调入口，依赖 rawBody 做签名验证。
- `main.ts` 开启 `rawBody: true`；不改变全局鉴权/冻结守卫。

### 3.4 Migration 0036

`infrastructure/db/0036_phase11_provider_foundation.sql` 新增：

- `provider_merchant_account`：Provider 无关商户账户状态；四状态分离（GCOS onboarding、Provider verification、payment activation、payout eligibility）。
- `merchant_provider_binding`：商户级显式 Provider 绑定；每租户仅一个 ACTIVE。
- `provider_transaction_binding`：append-only 交易绑定快照；退款/拒付/payout/对账只能回查原绑定。
- `provider_webhook_event`：append-only、事件 ID 幂等、租户隔离。
- `gcos_provider_account_tenant()`：SECURITY DEFINER 租户解析，Webhook 不信任客户端提供的 tenant_id。
- Webhook 事件与 `ops_outbox_entry` 在同一事务写入（postgres 模式）。

所有新表均有真实 tenant_id 并启用 FORCE RLS；append-only 表无 UPDATE/DELETE 授权；`gcos_app` 仍 `rolsuper=false, rolbypassrls=false`。

## 4. 验证证据

| 项目 | 证据 | 结果 |
| --- | --- | --- |
| 能力矩阵无 ENABLED | `provider-foundation.test.ts` | PASS |
| Adapter 端口失败关闭 | `provider-foundation.test.ts` | PASS |
| Webhook 无 secret / 未确认签名串时拒绝 | `provider-foundation.test.ts` | PASS |
| 显式本地签名模式验签 + 重放去重 | `provider-foundation.test.ts` | PASS |
| LIVE 绑定拒绝、未知主体拒绝 | `provider-foundation.test.ts` | PASS |
| 0036 Up→Down→Up | `P11_A_MIGRATION_36_SAFETY.evidence.json` | PASS |
| 0036 权限/RLS/唯一约束/append-only | `P11_A_MIGRATION_36_SAFETY.evidence.json` | PASS |
| gcos_app 真实租户上下文写入 | `P11_A_POSTGRES_PROVIDER_STORE.evidence.json` | PASS |
| Webhook + Outbox 同事务 | `P11_A_POSTGRES_PROVIDER_STORE.evidence.json` | PASS |
| 事件重放不重复写 Outbox | `P11_A_POSTGRES_PROVIDER_STORE.evidence.json` | PASS |
| 跨租户 RLS 读取为 0 | `P11_A_POSTGRES_PROVIDER_STORE.evidence.json` | PASS |
| append-only 触发器阻止 UPDATE | `P11_A_POSTGRES_PROVIDER_STORE.evidence.json` | PASS |

## 5. Sandbox 结论

`AIRWALLEX_SANDBOX: NOT_EXECUTED_NO_CREDENTIALS`

本阶段未提供 Airwallex Sandbox Client ID / API key / webhook secret；官方文档显示 Connected Account API 沙箱需联系 Sales。因此未执行：

- Provider 身份认证
- Connected Account 创建
- 开户流程
- 状态同步
- 真实 Provider Webhook 验签
- 异常事件 / 失败恢复

已改为完成官方文档核对、Adapter、Mock Contract Test 与内部隔离 PG16 测试，不阻塞其他工作流。

## 6. 边界声明

- 未连接 Airwallex 生产 API。
- 未创建真实商户账户。
- 未提交真实身份/KYB 资料。
- 未触碰真实资金、退款、结算或 Payout。
- 未修改 PAY-SM、Checkout、Refund、FeeLine、Financial Ledger 冻结语义。
- 未改变 GCOS 不做 MoR、不托管商户本金、不建钱包、不自行二次清算的商业边界。
