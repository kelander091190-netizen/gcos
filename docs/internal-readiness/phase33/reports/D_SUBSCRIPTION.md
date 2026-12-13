# Phase33 D 组报告 — SaaS 订阅、套餐与权益（Subscription & Entitlement）

任务 ID: `GCOS-PHASE33-PAYMENTS-FUNDS-SUBSCRIPTIONS-001`
状态: **实施完成（内存路径 PASS；PG 持久化增量 BLOCKED_ON_MIGRATION）**
领域标注: **INTERNAL_SIMULATION** — 不扣款、不调用 Provider、不开票、不产生货币效果；金额口径未引入。

## 1. 改动文件（仅本组归属）

| 文件 | 改动 |
|---|---|
| `apps/api/src/unified/subscription.ts` | 状态机扩展：新增 `RENEWING`/`PAST_DUE`/`GRACE_PERIOD` 与 8 个事件；新增 `applyRenewal` 幂等纯函数、`applyPlanChange`、`evaluateEntitlement` 新状态判定、`previewPlanChange` 权益差异与超限提示；`transitionSubscription` 增加可选 context（目标套餐/计费周期/到期时间）。原 5 态 5 事件行为与历史数组语义不变。 |
| `apps/api/src/unified/subscription.dto.ts` | `SubscriptionTransitionDto` 事件枚举扩为完整事件集；新增 `SubscriptionRenewalDto`、`PlanChangeDto`。 |
| `apps/api/src/unified/subscription.service.ts` | 新增 `renew()`、`changePlan()`；重复事件在写库前短路返回，不新增审计行；拒绝码映射 422/409。 |
| `apps/api/src/unified/subscription.controller.ts` | 新增 `POST /merchant/subscription/renewals`、`POST /merchant/subscription/plan-change`（OWNER + SETTINGS_MANAGE + CSRF）。 |
| `apps/api/src/unified/postgres-unified.repository.ts` | **仅 subscription 段**：`transition()` 的 UPDATE 同时落盘完整 plan snapshot（UPGRADE/DOWNGRADE 生效所必需）。未触碰 incident/usage 段。 |
| `apps/api/src/unified/subscription-lifecycle.test.ts` | 新增 11 个测试（含任务书要求的 6 类续费场景 + 降级回收 + 服务层幂等）。 |

未改动：冻结三文件、payment 相关、其他组目录、任何 migration、`app.module.ts`、`database.module.ts`、`package.json`、`pnpm-lock.yaml`。`unified.module.ts` 已注册 `SubscriptionController`/`SubscriptionService`，无需总负责人额外接线。

## 2. 状态机与幂等设计

- 合法转换（原五态完全保留）：
  - `ACTIVE --RENEW_START--> RENEWING --RENEW_SUCCEEDED--> ACTIVE`；`RENEWING --RENEW_FAILED--> PAST_DUE`
  - `PAST_DUE --ENTER_GRACE--> GRACE_PERIOD --RESUME_FROM_GRACE--> ACTIVE`
  - `GRACE_PERIOD --SUSPEND--> PAUSED`；`PAST_DUE --RENEW_SUCCEEDED--> ACTIVE`（逾期补缴）；`GRACE_PERIOD --EXPIRE--> EXPIRED`
  - `ACTIVE --UPGRADE/DOWNGRADE--> ACTIVE`（自环但写 history，替换 plan snapshot）
  - 所有新状态可 `CANCEL`；非法跳转一律返回 `null` / `REJECTED`，不写审计。
- 权益判定（后端最终判定）：`TRIALING/ACTIVE` 正常；`RENEWING` 允许但标 `accessSource=RENEWAL_PENDING`；`GRACE_PERIOD` 允许但标 `GRACE_PERIOD`；`PAST_DUE` 直接 denied（code `PAST_DUE`）；`PAUSED/EXPIRED/CANCELED` 维持原 `INACTIVE_SUBSCRIPTION`/`EXPIRED_SUBSCRIPTION`。前端隐藏不能替代该判定。
- 续费幂等两层：① `eventKey` 已消费 → `DUPLICATE_EVENT`；② 同 `billingPeriodKey` 或旧周期 → `DUPLICATE_PERIOD`/`STALE_PERIOD`；并以 `expiresAt` 覆盖作为 PG 无新列时的兜底。重复事件返回**原始 aggregate 引用**，history/expiresAt/权益均不变。
- `previewPlanChange` 新增 `gainedEntitlements`、`overLimitMetrics`（目标额度低于当前额度的指标）与 `direction`；`applyPlanChange` 在服务端重算并把目标 snapshot 落为当前 plan，从而真实回收降级丢失的权益。

## 3. 测试（真实执行）

命令：`pnpm --filter @gcos/api exec vitest run src/unified`

结果（exit 0）：
```
Test Files  4 passed | 1 skipped (5)
     Tests  50 passed | 8 skipped (58)
```
其中 `subscription-lifecycle.test.ts` 11 passed；`unified-domain.test.ts` 15 passed（原有 5 态断言全部继续通过）；`unified-persistence.test.ts` 20 passed；`unified-postgres.integration.test.ts` 8 skipped（无隔离 PG 实例，未伪造 PASS）。未运行全量 typecheck/build（按任务纪律）。

## 4. 接口需求（交总负责人 / 其他组）

1. **F 组（DB）— BLOCKED_ON_MIGRATION**：`0044_subscription_usage_and_incident.sql` 的 CHECK 约束仍把 `state` 限为 5 态、`event/from_state/to_state` 限为 `CREATE/ACTIVATE/PAUSE/RESUME/CANCEL/EXPIRE` 与 5 态。PG 模式下新状态/事件会被约束拒绝。需新增 Phase33 migration（`0052+`）放宽这些约束。**未改写历史 migration。**
2. **F 组（DB）**：为持久化续费幂等元数据，建议新增列 `billing_period_key TEXT`、`applied_renewal_keys JSONB NOT NULL DEFAULT '[]'`，并在 event 表增加唯一 `(tenant_id, event_key)`（或将 eventKey 存列）。当前内存模式完整幂等；PG 模式仅靠 `expiresAt` 兜底，事件级幂等跨重启不持久。
3. **E 组（前端）**：`apps/web/src/lib/api-endpoints.ts` 需补两个 operationId：`merchantSubscriptionRenewal`、`merchantSubscriptionPlanChange`。我未越界修改该文件。
4. **D→A（登记，不自建）**：真实续费扣款必须复用 Payment Core，由 `fact.to` 驱动发出 `RENEW_SUCCEEDED/RENEW_FAILED` 事件；本组只消费事件、不创建第二套支付状态机。当前 `chargeStatus: NOT_PRICED`，无金额字段。

## 5. BLOCKED / 未做

- PG 模式新状态持久化：见 §4.1，标记 `BLOCKED_ON_MIGRATION`，未声称 PASS。
- PG 模式事件级续费幂等跨重启：见 §4.2，未声称 PASS。
- 隔离 PG16 集成验证未执行（8 skipped），如实保留。
- 未接入真实 Provider / 真实资金 / 生产 DB；LIVE 一律拒绝，保持 `INTERNAL_SIMULATION`。

## 6. 回滚方案

按组回滚，均为纯增量、无历史数据改写：
1. 删除 `apps/api/src/unified/subscription-lifecycle.test.ts`。
2. 还原 `subscription.ts` / `subscription.dto.ts` / `subscription.service.ts` / `subscription.controller.ts` 至 Phase32 版本（新事件/端点消失，原 5 态行为不变）。
3. 还原 `postgres-unified.repository.ts` 中 `transition()` 的 UPDATE 语句（恢复仅更新 `state/expires_at`）；若已执行 §4.1 migration，按 F 组 down 脚本撤销约束变更。
4. 回滚后重跑 `pnpm --filter @gcos/api exec vitest run src/unified` 确认原有 50−11=39 项通过。
