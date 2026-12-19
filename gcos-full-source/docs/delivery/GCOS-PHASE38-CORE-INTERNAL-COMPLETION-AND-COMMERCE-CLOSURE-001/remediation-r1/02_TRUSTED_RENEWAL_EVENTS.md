# 02 — 可信续费成功事件

## 结论

**TRUSTED_RENEWAL：PASS**  
**PG_PERSISTENCE：PASS**

商户端只能发起 `RENEW_START` 意图，无法提交 `RENEW_SUCCEEDED`、`eventKey`、`billingPeriodKey` 或 `nextExpiresAt`。续费成功事实只能由平台守卫的内部入口提交，并显式携带可信来源与 `factMode: 'INTERNAL_SIMULATION'`。

## 改造点

1. `RenewalIntentDto` 仅接受：
   - `event: 'RENEW_START'`
   - 可选 `reason`
   - 全局 `ValidationPipe({ whitelist: true, forbidNonWhitelisted: true })` 拒绝任何额外字段。
2. 商户路由 `POST /api/v1/merchant/subscription/renewals` 调用 `requestRenewalIntent()`，只写 `RENEW_START` 审计事件。
3. 新增平台守卫路由 `POST /api/v1/internal/saas/subscription/renewal-events`：
   - 使用 `PlatformGuard` + `RequirePlatform('platform:refund:resolve')` + `PLATFORM_OWNER/PLATFORM_ADMIN` 角色检查。
   - 接受 `PAYMENT_CORE_INTERNAL_EVENT`、`OUTBOX_CONSUMER`、`INTERNAL_SIMULATION` 三类来源。
   - 强制 `factMode === 'INTERNAL_SIMULATION'`，当前不宣称真实支付成功。
4. `SubscriptionService.renewFromTrustedEvent()` 复用上一轮已通过的 `applyRenewal()` 与 PostgreSQL 幂等持久化。

## 保持不变的上一轮成果

以下字段与约束未回退、未重写：

- `billing_period_key`
- `applied_renewal_keys`
- `event_key` 与 `UNIQUE(tenant_id, event_key)`
- 续费事务一致性与重放保护

`apps/api/src/unified/postgres-unified.repository.ts` 未修改。

## 验收证据

- `evidence/phase38-r1-e2e.log`
  - 10 可信内部续费事件：PASS
  - 11 商户伪造续费成功：PASS（拒绝且无 `RENEW_SUCCEEDED` 审计）
  - 12 重复可信事件：PASS（仅一条成功审计）
  - 20 未授权平台身份：PASS
- `evidence/pg16_integration.log`
  - 真实 PG16 中创建 → ACTIVE → RENEW_START → 可信续费 → 重新实例化仓库后读取 `billingPeriodKey` 与 `appliedRenewalKeys`：PASS
- `evidence/targeted_regression.log`
  - 上一轮 `subscription-renewal-pg16.integration.test.ts`：PASS

## 边界说明

当前没有接入真实 Payment Core 或真实 outbox 消费者。可信来源枚举预留了内部事件边界，但所有成功事实仍标记为 `INTERNAL_SIMULATION`；不得据此宣称真实支付成功或商业收款闭环。
