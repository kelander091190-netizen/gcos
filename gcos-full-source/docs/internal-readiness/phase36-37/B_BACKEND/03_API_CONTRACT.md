# Phase36/37 B 组 03 — API 契约（现状确认 + 接线核验）

TASK_ID: `GCOS-PHASE36-37-B-API-CONTRACT-003`
性质: 只读核验；未改任何 Controller / Module。

## 1. 契约清单（实读 @Controller 前缀）

| 域 | Controller | 路由前缀 | 权限门禁 | 事实标注 |
|---|---|---|---|---|
| 支付事件摄取 | `payment-internal.controller.ts` | `internal/payment-events` | x-gcos-internal-token（timingSafeEqual） | authoritative=false |
| 支付只读查询 | `payment-query.controller.ts` | `internal/payments` | x-gcos-internal-token + TenantGate | 只读投影 |
| 恢复运行 | `recovery-runtime.controller.ts` | `POST internal/payment-events/worker/run-once`（bounded pass） | token gate | NOOP 外部 IO |
| 退款（平台） | `platform-refund.controller.ts` | `platform/refunds` | PlatformGuard | MOCK_ONLY |
| 退款（买家） | `refund-buyer.controller.ts` | `GET buyer/refunds` | BuyerSessionGuard | factMode=MOCK_ONLY, monetaryEffect=NONE |
| 履约（商户） | `fulfillment.controller.ts` | `merchant/fulfillment` | MERCHANT_OWNER + TenantGate | INTERNAL_ONLY/MOCK_ONLY |
| 订阅 | `subscription.controller.ts` | `merchant/subscription` | OWNER + SETTINGS_MANAGE + CSRF | INTERNAL_SIMULATION |
| Provider Webhook | `provider-webhook.controller.ts` | `provider-webhooks` | 验签 + 租户解析 | authoritative=false |
| 对账差异（只读） | `reconciliation-differences.controller.ts` | 平台只读路由 | PlatformGuard + platform:ledger:read | OBSERVATION_ONLY |

## 2. 接线实测结论

- **B-03 已解决（ALREADY_RESOLVED）**：`ReconciliationDifferencesController` 已在 `apps/api/src/financial-ledger/observation/financial-observation.module.ts:27` 注册；`FinancialObservationModule` 已在 `apps/api/src/app.module.ts:31` 导入。无需补齐，无需改 financial-ledger 模块。
- `PaymentQueryController` 已在 `payment-intake.module.ts` 的 controllers 与 providers/exports 完整接线（与 Phase33 A 组报告的历史 BLOCKED_INTEGRATION 记录不同，说明后续已补接）。
- `FulfillmentModule` 经 `IdentityModule`（identity.module.ts:35,44）间接注册，非缺口。
- 恢复运行控制器在 `RecoveryRuntimeModule`，已由 app.module 导入（app.module.ts:30）。

## 3. 权限与租户隔离

- 多租户授权服务端执行：支付摄取 `tenantGate.assertTenant(raw.tenant_id)`（`payment-intake.service.ts:55`）先行；期望证据 `withTenant` RLS 作用域内读取（`order-expected-evidence.provider.ts:24`）；结算 CAS 带 tenant_id（`order-settlement.adapter.ts:38-60`）。
- Webhook 租户从验签后的 providerAccountId 服务端解析，不信任未验签载荷（`provider-webhook.service.ts:109-134`）。
- 退款/订阅/履约均带角色门禁。

## 4. 错误处理口径（fail-closed）

- 支付摄取拒绝码：`INVALID_EVENT_FIELD / UNMAPPED_EVENT_TYPE / INVALID_AMOUNT_MINOR / EVIDENCE_NOT_AUTHORITATIVE / EXPECTED_EVIDENCE_MISSING` 等，全部返回 `REJECTED`，不落库、不结算。
- 结算失败返回 `REJECTED`（catch 全吞），绝不误报 FULFILLED（`order-settlement.adapter.ts:78-83`）。
- Webhook：验签失败 400，未配置 403，租户未解析 403；均写审计（`authoritative=false`）。
- 对账差异：任何路径不 resolve/mutate，只读。

## 5. 跨组接线复核（已完成，2026-12-13 只读复核）

- B-02：`PROVIDER_WEBHOOK_AUDIT_STORE` 的 PG 接线由 db-lead 直接在 `providers.module.ts:35-46` 落地，backend 不碰该 DI factory，仅做只读复核。复核确认：
  - DI factory `inject: [DATABASE_POOL]`，`readWebhookAuditPersistenceMode()==='postgres'` 时 `new PostgresWebhookAuditStore(pool)`，否则 `new InMemoryWebhookAuditStore()`；**默认 memory，postgres 为显式 opt-in，无自动切换、无 dual write**。
  - `webhook-audit-persistence-mode.ts:18-26`：仅接受 `memory|postgres`，未知值 `throw WEBHOOK_AUDIT_PERSISTENCE_MODE_INVALID` fail-closed；与 `PROVIDER_ACCOUNT_PERSISTENCE_MODE` 相互独立。
  - 复核对象 SHA256：`providers.module.ts`=`b1117d06…51d1929de`；`postgres-webhook-audit.store.ts`=`ff8de961…0ffbd056`；`webhook-audit-persistence-mode.ts`=`fcfe647a…25e2ffb44a`。
- 结论：接线契约与我在 §4、04/05 报告给出的写入点/幂等契约一致，无第二审计通道，`authoritative=false` 保持。切 PG 仍需在线 cutover 授权，本轮不切换。

## 6. 证据

- 路由前缀：`grep @Controller` 实测（详见 §1）。
- 接线：`app.module.ts:31`、`financial-observation.module.ts:27`、`payment-intake.module.ts` controllers/providers/exports 实测。
- 权限门禁测试：`payment-query.controller.test.ts`(3)、`recovery-runtime.test.ts`(7)、`provider-webhook-security.test.ts`(4) 全 PASS，见 `B_BASELINE_TEST_20261213.log`（SHA256 `788e9a6c…8c0f83`）。
