# Phase36/37 B 组 02 — 状态机设计（收敛确认）

TASK_ID: `GCOS-PHASE36-37-B-STATE-MACHINE-002`
领域: 商户/商品/订单/支付/退款/履约/订阅/平台费用/对账
性质: 收敛确认；复用既有冻结状态机，未新增/未改造任何状态机源码。

## 1. 结论

Phase36 不新建任何状态机。Phase32/33 已建成的 7 套独立状态机全部复用，冻结边界实测未变（见 01 报告 §0）。本轮新增的 `phase36-async-closure.test.ts` 对关键状态边界做了聚焦回归固化，6/6 PASS（日志 `B_PHASE36_ASYNC_CLOSURE_TEST.log`，SHA256 `70edb781…da0b9903`）。

## 2. 七套状态机边界（不可互相覆盖）

| # | 状态机 | 源码 | 权威态出口 | 终态 |
|---|---|---|---|---|
| 1 | 支付 PAY-SM（冻结） | `packages/contracts/src/payment-state-machine.ts` | `result.fact.to`（D1，`stateOf()===fact.to`） | succeeded/failed/cancelled/expired/needs_review 等 |
| 2 | 退款 | `apps/api/src/refund/refund.state-machine.ts` | `assertRefundTransition` + RefundRecord.status | SUCCEEDED/REJECTED/FAILED/CANCELLED |
| 3 | 履约服务订单 | `apps/api/src/fulfillment/fulfillment.state-machine.ts` | `resolveEventTargetState` + isAllowedServiceOrderTransition | COMPLETED/BLOCKED/EXCEPTION/CANCELLED |
| 4 | 订阅 | `apps/api/src/unified/subscription.ts` | `transitionSubscription`/`applyRenewal` | EXPIRED/CANCELED/PAUSED |
| 5 | 争议 | `apps/api/src/ops/ops.dispute.service.ts` | 争议状态机 | close/resolve |
| 6 | 财务观察/对账 | `apps/api/src/financial-ledger/observation/**` | 只读投影，无状态改写 | OBSERVATION_ONLY |
| 7 | 订单履约桥 | `order-settlement.adapter.ts` + `customer_order.status` | `markPaidOnce` CAS | paid |

## 3. 唯一履约出口（硬约束，本轮重点固化）

- 语义：`fulfillment_signal: CANDIDATE` 只是事实信号，**不是发货授权**；唯一可把订单推进到 `paid` 并建立 `delivery_entitlement` 的出口是 `OrderSettlementAdapter.markPaidOnce`（`order-settlement.adapter.ts:21-84`）。
- 门禁条件（`payment-intake.service.ts:298-325`）：必须同时满足 `kind==='APPLIED'` && `fulfillment_signal==='CANDIDATE'` && `fact.to==='succeeded'`。
- 本轮回归断言（新测试 6 项之一）：
  - `INTENT_CREATED` → `processing`，settlement=NOT_ATTEMPTED；
  - `PROVIDER_SUCCEEDED`（证据一致）→ `succeeded`+CANDIDATE，settlement 恰好 1 次；
  - 同 id 重放 → `DUPLICATE_NOOP`，settlement 仍 1 次；
  - 迟到成功/失败（新 id）→ `REJECTED_ILLEGAL`，终态 succeeded 不变，settlement 仍 1 次。
- **禁止第二通道**：源码全局未见 Controller 直接改支付状态、前端提交 success 标支付成功、或绕过 `markPaidOnce` 写 `customer_order.status='paid'` 的路径。`fulfillment.service.ts:24-27` 明确不调用 payment/refund/ledger/settlement。

## 4. 状态边界与并发收敛

- 支付：`reducePayment` 以 `current.state` 为唯一权威，忽略事件自带的 `from`。迟到事件不得覆盖终态；`cancelled` 后迟到成功 → needs_review 隔离（`payment-state-machine.ts:366-369`）。
- 退款：`OCCUPYING_REFUND_STATES` 额度占用、`UNKNOWN→*` 人工恢复仅 PLATFORM（`refund.state-machine.ts:22-33`）；Postgres `pg_advisory_xact_lock` 串行化同一 order item（`postgres-refund.repository.ts:348-390`）。
- 订阅：`applyRenewal` 双层幂等（eventKey + billingPeriodKey），重复事件返回原始 aggregate 不重复授权（`subscription.ts:258-323`）。
- 履约：终态拒绝一切后续转换；仅 `PAID + MOCK_ONLY` 授权订单可开单（`fulfillment.service.ts:110-117`）。

## 5. B-01 跨组（订阅 DB 约束）

订阅领域状态/事件枚举已含新值，但 `0044` 的 CHECK 约束仍限旧 5 态/5 事件，PG 模式写入新状态会被拒。已转 db-lead 新增 Phase36 migration 放宽 CHECK（我只改领域/服务、不改历史迁移）。**在 migration 落地并隔离验证前，PG 模式新状态持久化标记 BLOCKED_ON_MIGRATION，不声称 PASS。**

## 6. 证据

- 冻结哈希：`payment-state-machine.ts=b2eb4b06…b09b5d9`，与基线一致。
- 新的收敛测试：`apps/api/src/payment-intake/phase36-async-closure.test.ts`（SHA256 `1fb87a29…e0dd644`），6/6 PASS。
- 基线：`B_BASELINE_TEST_20261213.log`（SHA256 `788e9a6c…8c0f83`），331 passed/8 skipped。
