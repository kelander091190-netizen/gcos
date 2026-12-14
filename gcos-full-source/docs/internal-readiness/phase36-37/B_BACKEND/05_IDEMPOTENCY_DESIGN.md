# Phase36/37 B 组 05 — 幂等设计（收敛确认）

TASK_ID: `GCOS-PHASE36-37-B-IDEMPOTENCY-005`
性质: 收敛确认；复用既有幂等机制，未改实现。

## 1. 支付摄取幂等（冻结 PAY-SM + intake 双层）

- L1 身份：`(provider, external_event_id)` 全局唯一（`payment-event-normalizer.ts:157`）。
- L2 内容摘要：`canonicalEventKey` 单射编码（类型标记+长度前缀，区分 undefined/null/布尔/整数/字符串，不依赖属性遍历顺序），SHA256 摘要（`payment-event-normalizer.ts:138-139`）。
- reducer 判定（`payment-state-machine.ts:443-448`）：同 event id 同摘要 → `DUPLICATE_NOOP`（不重复记账）；同 id 不同内容 → `EVENT_ID_CONFLICT` → needs_review + 告警，保留首摘要。
- 本轮回归：同 id 重放 settlement 仍 1 次（新测试 #2 PASS）。

## 2. 结算幂等（唯一履约出口）

- `markPaidOnce`（`order-settlement.adapter.ts`）：
  - `SELECT ... FOR UPDATE` 锁订单；
  - `UPDATE customer_order SET status='paid' WHERE status IN ('pending_payment','payment_failed')` 状态 CAS；
  - `delivery_entitlement ... ON CONFLICT (order_id) DO NOTHING`；
  - 并发 CAS 失败者重查为 paid → `ALREADY_FULFILLED`，不二次 UPDATE、不二次建单。
- 现有断言（`order-settlement.adapter.test.ts`）：idoneous on already paid、lost CAS reconcile、reject cancelled、binding mismatch fail-closed 全 PASS。

## 3. 退款幂等与并发额度

- idempotencyKey 唯一：`Same idempotency key, different request` 拒绝（`refund.service.ts:150-162`）。
- `pg_advisory_xact_lock(hashtext(order_item_id))` 串行化同一商品行（`postgres-refund.repository.ts:348-390`）。
- generation CAS：期望 generation 不符 → `REFUND_STATE_CONFLICT`（`refund.service.ts:715-716`）。
- 额度纪律：`累计已确认退款 + 当前占用 <= 可退款金额`，占用态见 `OCCUPYING_REFUND_STATES`。

## 4. 订阅幂等

- `applyRenewal`（`subscription.ts:258-323`）：Layer1 eventKey 已消费 → `DUPLICATE_EVENT`；Layer2 同 billingPeriodKey → `DUPLICATE_PERIOD`，旧周期 → `STALE_PERIOD`；重复事件返回原始 aggregate，history/expiresAt/权益均不变。
- 内存路径完整；PG 模式已由现存迁移 `0053_phase33_subscription_lifecycle.sql` 完全覆盖（db-lead 2026-12-13 回执，无需新增 Phase36 migration）：8 状态（含 RENEWING/PAST_DUE/GRACE_PERIOD）、14 事件（含全部 8 个新续费/改套餐事件）、`billing_period_key TEXT`、`applied_renewal_keys JSONB NOT NULL DEFAULT '[]'`、`UNIQUE(tenant_id,event_key)`（`:121-163`），与 `applyRenewal` 双层幂等字段吻合。db-lead 隔离 PG16 §12b 逐值验证 3 状态 + 8 事件 PASS。交叉引用 `A_DATABASE/08_B01_SUBSCRIPTION_AND_D10_SUPPORT.md`；`0053` 复核 SHA256=`29e3ae1f…14176f`（全值见 §8）。本报告不重复造第二套约束。

## 5. 告警 Outbox 幂等

- dedupe_key 去重入队（`enqueueAlert` 返回既有 alert，快照计数不变，测试 `alert-outbox-worker.test.ts` "deduplicates alert enqueue" PASS）。
- 明确边界：dedupe 只防重复入队，不声称非幂等外部通道 exactly-once（`alert-outbox.relay.ts:6-7`）。

## 6. Webhook 审计幂等语义（B-02，已纠正转 db-lead）

- 业务事件去重：`insertWebhookEvent` 用 `(providerId, providerEventId)` 唯一键，重复返回 `duplicate=true` + `DUPLICATE_SUPPRESSED`。
- 审计不按该键去重：append-only，每次尝试一条（含验签失败、重放、迟到）；PG adapter 用独立 audit_id 或 (eventId,status,observedAt) 组合区分，**不可**在 (providerId,providerEventId) 加 UNIQUE（否则破坏重放审计）。

## 7. 订单幂等

- `checkout-attempt.unit.test.ts` / `order-idempotency.unit.test.ts`：重复 key 重放同一订单，无第二次 INSERT、无重签 URL。

## 8. 证据

- 新增回归：`phase36-async-closure.test.ts`（SHA256 `1fb87a29…e0dd644`），6/6 PASS。
- 基线：`B_BASELINE_TEST_20261213.log`（SHA256 `788e9a6c…8c0f83`），覆盖 payment-intake(84)/refund(全组)/unified(subscription 11)/alert-outbox(5)/provider-webhook-security(4) 等 331 passed。
- 跨组只读复核 SHA256（2026-12-13，全值）：
  - `infrastructure/db/0053_phase33_subscription_lifecycle.sql` = `29e3ae1feb22a49de425dfe3122733ec28186c48e7f99f9535307d961419176f`
  - `infrastructure/db/0054_phase36_webhook_audit.sql` = `9c867174fe34d93a45b4297ed8a2a242c904b638072a983da740b693fc4ccb80`
  - `apps/api/src/providers/provider-webhook.service.ts` = `0404da8a6fcb81386645aab8e76acd90b8dc82c9428afd52b648684d84010739`
  - `apps/api/src/providers/providers.module.ts` = `b1117d068b4521d013f197442ca13215965e6fee1911cf68c751be359d1929de`
