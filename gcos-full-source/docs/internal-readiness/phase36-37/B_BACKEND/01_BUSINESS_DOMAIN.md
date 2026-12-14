# Phase36/37 B 组业务服务现状调查（01_BUSINESS_DOMAIN）

TASK_ID: `GCOS-PHASE36-37-B-BACKEND-DISCOVERY-001`（对应 TaskList #3）
负责人: backend-lead（Backend Domain Architect）
权威工作区: `E:/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127`
调查日期: 2026-12-13
性质: **只读现状调查**；未修改任何源码、Migration、冻结文件、测试或其他组文档。所有结论可追溯到实读源码路径与实测 `sha256sum`。

---

## 0. 冻结边界与硬约束复核（实测）

以 `sha256sum` 实测三份冻结文件，与 `phase33/reports/A_PAYMENT_CORE.md` §1、`phase33/design/00_SHARED_BASELINE.md` 基线逐字节一致：

| 文件 | SHA256（本次实测） | 基线结论 |
|---|---|---|
| `packages/contracts/src/payment-state-machine.ts` | `b2eb4b063146dd3f9996a42c51c0bed92aa5587ded42eb09417d71625b09b5d9` | 未变 ✅ |
| `apps/api/src/auth/session.guard.ts` | `ae4ce7cd4bcafe66d7ce6d83c09a3f26cab921f66c2795a3f40a00bc7034d7de` | 未变 ✅ |
| `apps/api/src/platform/platform.guard.ts` | `1f2cf6c27ef6fe056f58c3d90e1d2c96f6cdf727170be782e8d34a19bcaa2b81` | 未变 ✅ |

关键契约/状态机源码哈希（本次实测）：

| 文件 | SHA256 |
|---|---|
| `packages/contracts/src/payment.ts` | `fda2df1748438add559a8d6991119ad7a5d528c18f7a60c32adced86582e8d09` |
| `packages/contracts/src/webhook.ts` | `0e4a98e207a31ca223c92f9b5fbe57e7958cac36a2d86069eecddf8af03ee722` |
| `apps/api/src/payment-intake/payment-intake.service.ts` | `765f7b0f162d93e8fbb4ee347f4d942eea5c02bc8b7605294348a36aa477dc8d` |
| `apps/api/src/payment-intake/integration/order-settlement.adapter.ts` | `796b53b1f6672518606e2ab09562db7e57f6618f9cafc1a7d2262a7499d821f3` |
| `apps/api/src/payment-intake/payment-worker.ts` | `9e5fbef625dff114b39deadc11409f0da80129aeb588456bd34f48c76ff12ffe` |
| `apps/api/src/payment-intake/alert-outbox.relay.ts` | `cd669156897e576e03b800d25fd8cdf48b3f8fee64b0f40e430d6554378714df` |
| `apps/api/src/refund/refund.state-machine.ts` | `561a5676dd8bd9c0a1b40a63818385d13549c303b957cba66ab65ae3802c15ae` |
| `apps/api/src/refund/refund.service.ts` | `ae7724f777c465d690a6bb79972a9a5b03861ad2d7c76fbfd93847691561cfa5` |
| `apps/api/src/fulfillment/fulfillment.state-machine.ts` | `a5020d5f2afe3d9a1b41ad44c3ac826a4b75e9de2494c781171ec3295cf04196` |
| `apps/api/src/fulfillment/fulfillment.service.ts` | `b2812bd712822558c76757197ee3e05da77e5df6b2b33c540fbde329f129d1bb` |
| `apps/api/src/providers/provider-webhook.service.ts` | `0404da8a6fcb81386645aab8e76acd90b8dc82c9428afd52b648684d84010739` |
| `apps/api/src/financial-ledger/observation/reconciliation-difference.service.ts` | `ba5c5aa735e48f4bec9e872501110407e16c702962f5b29306126044717f7d41` |
| `apps/api/src/fees/fee-policy.ts` | `3513c843f8766a3a28f5f366bb35f0c6614b00c1dfb95cbaacdb1a5ec9a8c5c2` |
| `apps/api/src/unified/subscription.ts` | `179ade9487d6a1ea9e8921b7257c1c44ab86bb1ebc573e7b04c52be6d8b8d2bc` |

证据日志 SHA256（本次实测，历史真实执行记录）：

| 日志 | SHA256 |
|---|---|
| `docs/internal-readiness/phase33/evidence/F_API_TEST_REAL_RUN_20261213.log` | `eb23c42ef0f2a44b83fd9bbf14d1dd4ccc23bbeb79903edebdcc761fa6521324` |
| `docs/internal-readiness/phase33/evidence/F_PG16_UNIFIED_INTEGRATION_8TESTS_20261213T141740Z.log` | `d019f2cbcb2d6b1333b559f3ac3ee1190139696241b272abd045509ee50c30a9` |
| `docs/internal-readiness/phase32/evidence/FINAL_API_TEST.log` | `cd83aa46adf27e8d55969b0930ca8d6e379aea372876d5cf5ca358c39facb41d` |

---

## 1. 业务域全景与状态机设计（现状）

职责范围内共识别 7 套**相互独立**的状态机/状态模型。关键纪律：支付、退款、履约、订阅、争议各自独立，禁止互相覆盖（与 `AGENTS.md` Product invariants、`phase33/PHASE33_PAYMENT_STATE_MACHINE.md` §6 一致）。

### 1.1 支付状态机（PAY-SM，冻结，唯一成功事实出口）
- 源码：`packages/contracts/src/payment-state-machine.ts`（纯 reducer，无 IO/DB/网络/时钟/随机）；`packages/contracts/src/payment.ts`（冻结枚举）。
- 状态 `PAYMENT_STATES`（payment.ts:30-45）：`created / requires_payment / requires_action / processing / succeeded / failed / cancelled / expired / unknown_review / needs_review / refund_pending / refunded / partially_refunded / disputed`。前 10 个由 reducer 驱动；后 4 个退款/争议态仅为冻结词汇，**Phase33 未实现其转换**（payment.ts:15-17 明确 `DR-M1A2-002 remains OPEN`）。
- 事件（`payment-state-machine.ts:22-31`）：`INTENT_CREATED / PROVIDER_SUCCEEDED / PROVIDER_FAILED / TIMEOUT / RETRIEVE_RESULT / CANCELLED / REQUIRES_ACTION / BUYER_ACTION_COMPLETED`（后两者仅枚举，reducer 拒绝）。
- 五种结果 kind（`:142-147`）：`APPLIED / REJECTED_ILLEGAL / EVIDENCE_MISMATCH_QUARANTINE / DUPLICATE_NOOP / EVENT_ID_CONFLICT`。
- **唯一事实出口**：`result.fact.to`（`:102-112` D1）；`stateOf()===fact.to`（`:498-500`）。履约信号 `fulfillment_signal: NONE|CANDIDATE`（`:114`）是**事实信号，不是发货授权**（ADR-004 / M1A2 §7.6；注释 `:9-10`）。
- 幂等/冲突：`seenEventIds` + `canonicalEventKey` 单射编码（`:153-196`）；同 event id 同内容→`DUPLICATE_NOOP`，同 id 不同内容→`EVENT_ID_CONFLICT`→`needs_review`+告警,保留首摘要（`:297-305`, DEC-003-1 方案 A）。
- 证据一致性：`findEvidenceMismatches`（`:307-340`）比对 amount/currency/transaction_currency/order_reference/provider_reference/tenant，缺失≠匹配，非权威视为全字段不可信；`account_reference` 不参与比较。

### 1.2 退款状态机（独立实现，未 import PAY-SM）
- 源码：`apps/api/src/refund/refund.state-machine.ts`、`refund.types.ts`。
- 状态（refund.types.ts:5-17）：`REQUESTED / UNDER_REVIEW / APPROVED / REJECTED / PROCESSING / SUCCEEDED / FAILED / UNKNOWN / CANCELLED`；终态 `SUCCEEDED/REJECTED/FAILED/CANCELLED`（:19-24）。
- 转换表 `REFUND_TRANSITIONS`（state-machine.ts:9-20）冻结；`UNKNOWN→PROCESSING/SUCCEEDED/FAILED` 为 platform-only 人工恢复（`:22-26`）；占用额度态 `APPROVED/PROCESSING/UNKNOWN/SUCCEEDED`（`:28-33`）。
- **三层事实分离**：业务 `RefundStatus` / Provider 事实 `ProviderRefundStatus` / Ledger 事实 `LedgerRefundStatus`（refund.types.ts:26-38），互不替代。退款成功 ≠ 履约资源自动撤销（PHASE33_REFUND_DISPUTE_FLOW.md §5）。

### 1.3 履约状态机（内部模拟，唯一履约出口）
- 源码：`apps/api/src/fulfillment/fulfillment.state-machine.ts`、`fulfillment.types.ts`、`fulfillment.service.ts`。
- 服务订单状态（fulfillment.types.ts:8-25）：`NOT_STARTED → IN_PROGRESS → DELIVERED → COMPLETED`；任意非终态可转 `BLOCKED/EXCEPTION/CANCELLED`；终态拒绝一切后续转换（state-machine.ts:12-24）。
- 事实标记 `FULFILLMENT_MARKERS`（fulfillment.types.ts:40-52）：`INTERNAL_ONLY / INTERNAL_SIMULATION / MOCK_ONLY / NO_PAYMENT_CALLS`。service 明确"never calls payment, refund, ledger or settlement API"（fulfillment.service.ts:24-27）。
- **唯一履约出口纪律**：`fact.to` 经 `OrderSettlementAdapter.markPaidOnce`（order-settlement.adapter.ts:21-84）驱动订单 `paid` + `delivery_entitlement` + `order_fulfillment_bridge`；该文件明确"single trusted entry that may move an order to paid and create its delivery entitlement"（:8-12）。**未发现第二条"支付成功→履约"通道**。禁止新增第二通道。

### 1.4 订阅状态机（统一域，Phase33 扩展）
- 源码：`apps/api/src/unified/subscription.ts`（sha 见 §0）、`subscription.service.ts`、`subscription.controller.ts`。
- 状态含原五态 + `RENEWING/PAST_DUE/GRACE_PERIOD`（D_SUBSCRIPTION.md §2）；权益判定在服务端（`evaluateEntitlement`）；续费两层幂等（eventKey + billingPeriodKey）。
- 现状标注 `INTERNAL_SIMULATION`，`chargeStatus: NOT_PRICED`，无金额、不扣款。

### 1.5 争议状态机（三方 ops）
- 源码：`apps/api/src/ops/ops.dispute.service.ts`；测试 `ops/tests/dispute-state-machine.test.ts`。争议裁决受状态机约束，前端不模拟裁决结果。
- 端点 `/{buyer,merchant,platform}/ops/disputes` + 平台 close/resolve/under-review/link-tenant/request-evidence（PHASE33_REFUND_DISPUTE_FLOW.md §6）。

### 1.6 财务观察/对账（只读）
- 源码：`apps/api/src/financial-ledger/observation/**`。`FactMode = SIMULATED_MOCK_ONLY|OBSERVATION_ONLY|UNVERIFIED`（financial-observation.types.ts:9）。
- 对账差异服务（reconciliation-difference.service.ts）明确"无写/复核/修正方法"，`factMode: OBSERVATION_ONLY`（:45/:70/:93）；controller 头注释"Never resolves or mutates a difference"（:5）。**账务观察不创造可提现余额**。

### 1.7 Provider Webhook 事实层
- 源码：`apps/api/src/providers/provider-webhook.service.ts`。验签优先（:80），验签失败生成 `rejected:${payloadSha256}` 确定性 id 且不信任未验签载荷（:82-96）；tenant 由验签后的 provider account 服务端解析（:109-134）；事件与 outbox intent 单事务落库；**所有结果 `authoritative: false`**（:37/:94/:124/:155/:166），永不作为资金/payout 权威证据（:42-45）。审计 store 当前默认 InMemory（`auditStore ?? new InMemoryWebhookAuditStore()`，:63）——对应遗留项 CR-02。

---

## 2. API 契约现状

均为内部/受控端点，权限与事实标注如表。控制器路由前缀实测：

| 域 | 控制器 | 路由前缀 | 备注 |
|---|---|---|---|
| 支付内部摄取 | `payment-internal.controller.ts` | `internal/payment-events` | x-gcos-internal-token gate |
| 支付只读查询 | `payment-query.controller.ts` | `internal/payments` | 已在 `payment-intake.module.ts` 注册（controllers 含 PaymentQueryController, PaymentQueryService provider/export 已接线） |
| 退款（平台） | `platform-refund.controller.ts` | `platform/refunds` | PlatformGuard |
| 退款（买家） | `refund-buyer.controller.ts` | `GET buyer/refunds` | BuyerSessionGuard |
| 履约（商户） | `fulfillment.controller.ts` | `merchant/fulfillment` | 经 `FulfillmentModule`→`IdentityModule` 注册（identity.module.ts:35,44） |
| 订阅 | `subscription.controller.ts` | `merchant/subscription` | OWNER + SETTINGS_MANAGE + CSRF；已在 UnifiedModule 注册 |
| Provider Webhook | `provider-webhook.controller.ts` | `provider-webhooks` | 签名验证 |
| 对账差异 | `reconciliation-differences.controller.ts` | 平台只读 | Controller 已存在；C_FINOPS.md §4 指"未接 app.module"——需 Phase36 复核接线 |

接线状态说明：`app.module.ts` 直接 imports 22+ 业务模块（PaymentIntake/FinancialLedger/Refund/Providers/Fees/Unified 等）；`PaymentQueryController` 已接线（与 A_PAYMENT_CORE.md §5 BLOCKED_INTEGRATION 历史记录不同，说明后续已补接），`FulfillmentModule` 经 IdentityModule 间接注册。对账差异 controller 是否最终注册需以 Phase36 实测为准。

---

## 3. 事件架构与异步闭环现状

### 3.1 摄取→状态→结算链路（payment-intake.service.ts）
`ingest()`（:54-249）流程：TenantGate 校验 → `normalizePaymentEvent` 字段/类型校验 → **ExpectedEvidence 只从可信本地源取**（:77-96，绝不回退事件自带证据，防自证）→ `reducePayment`（冻结 reducer）→ 事务 `commitIntake` → 依 `fact.to==='succeeded' && fulfillment_signal==='CANDIDATE' && kind==='APPLIED'` 调用 `settlement.markPaidOnce`（:298-325）。UNKNOWN 事务结果创建 `RECOVER_UNKNOWN` 任务而非判成功/失败（:173-196）；ROLLED_BACK 不结算（:198-210）。

### 3.2 期望证据来源（order-expected-evidence.provider.ts）
`checkout_attempt`(status=succeeded) JOIN `customer_order` JOIN `quote`，从已提交订单/报价快照读取 amount/currency/order_reference（:32-42）；provider_reference 用本地 opaque intent id。全程 tenant 作用域（`withTenant` RLS）。

### 3.3 Worker / Outbox / 死信 / 崩溃恢复
- `payment-worker.ts`：`PaymentRecoveryWorker.tick()` 用 generation fencing——被 claim 的任务由 generation 栅栏保护，崩溃 worker 无法完成过期租约，只有 `tReap()` 能以新 generation 回收（:1-6/:24-76）。无 handler→`NO_HANDLER_*` failTask。
- `alert-outbox.relay.ts`：告警意图与业务事实同事务持久化；外部投递在事务/锁之外（:46）；投递失败 `maxAttempts??3` 后进入 `DEAD_LETTER`（:55-71）。明确"不声称非幂等通道的 exactly-once"（:6-7）。
- `recovery-orchestrator.ts`：固定顺序 `T_REAP_THEN_TICK_THEN_RELAY`（:27-32），保证栅栏先于 handler、外部投递不混入业务事务。
- BullMQ 现状：仅用于文件扫描队列（`apps/api/src/files/scan-queue.ts`，`new Queue('scan')`），与支付/结算异步闭环**不是同一套机制**；支付闭环用 DB 任务表 + generation fencing，非 BullMQ。

### 3.4 幂等设计小结
- 支付：external_event_id 全局唯一 + canonicalEventKey 内容摘要 + L1 `(provider,external_event_id)`（payment-event-normalizer.ts:4-6/:138-160）。
- 结算：`markPaidOnce` 用 `FOR UPDATE` + 状态 CAS（`status IN ('pending_payment','payment_failed')`）+ `ON CONFLICT (order_id) DO NOTHING`（order-settlement.adapter.ts:38-76/:105-111）。
- 退款：`withOrderItemLock`（Postgres `pg_advisory_xact_lock(hashtext(...))`，postgres-refund.repository.ts:348-390）+ idempotencyKey + generation CAS（refund.service.ts:152/:715-745）。
- 订阅：eventKey + billingPeriodKey 双层（D_SUBSCRIPTION.md §2）。

---

## 4. 实现报告（现状能力矩阵）

| 能力 | 现状 | 证据 |
|---|---|---|
| 支付状态机 | 冻结实现完整，5 类结果，证据校验/幂等/迟到保护齐全 | payment-state-machine.ts（sha §0） |
| 支付异步闭环 | 摄取→结算→发货单出口完整，generation fencing + 死信 + 崩溃恢复 | payment-intake.service.ts / payment-worker.ts / alert-outbox.relay.ts |
| 退款 | 完整独立实现：双层模型、并发额度锁、未知恢复、账本冲销、限流 | refund.service.ts / refund.state-machine.ts |
| 履约 | 内部模拟完整；仅 `PAID + MOCK_ONLY` 授权订单可开单 | fulfillment.service.ts:110-117 |
| 订阅 | Phase33 扩展完成（内存路径 PASS；PG 模式新状态受 0044 CHECK 约束阻塞，需 0052+） | D_SUBSCRIPTION.md §1/§4 |
| 费用 | 版本化规则引擎完成，无硬编码费率，BigInt HALF_UP | fee-policy.ts（sha §0） |
| 对账 | 三方差异只读服务完成，OBSERVATION_ONLY | reconciliation-difference.service.ts |
| Provider 验签 | 验签/租户解析/审计完整，全链路 authoritative:false | provider-webhook.service.ts |
| 平台费用/履约 | 见 fees / fulfillment；未发现钱包或二清实现（符合 AGENTS.md invariant 6/7） | 源码全局未见 wallet/payout 可提现实现 |

**硬边界符合性**：未发现真实 Provider LIVE 调用、真实扣款/退款/结算/提现、钱包或二清实现。所有资金相关产出标注 `authoritative:false / NOT_LIVE / INTERNAL_SIMULATION / OBSERVATION_ONLY / MOCK_ONLY`。

---

## 5. 测试报告（引用历史真实执行，未重跑、未改断言）

- Phase33 支付核心定向：`pnpm --filter @gcos/api exec vitest run src/payment-intake` → 13 files / 84 passed / 0 failed / 0 skipped（A_PAYMENT_CORE.md §3.2）。
- Phase33 全量 API 真实运行日志：`F_API_TEST_REAL_RUN_20261213.log`（sha §0）。
- Phase33 PG16 统一集成 8 测试：`F_PG16_UNIFIED_INTEGRATION_8TESTS_20261213T141740Z.log` → 8/8 PASS（sha §0；对应 CR-10 ALREADY_RESOLVED）。
- Phase33 订阅：unified 4 passed/1 skipped files、50 passed/8 skipped tests；subscription-lifecycle 11 passed（D_SUBSCRIPTION.md §3）。
- Phase33 FinOps：fees 23 passed、对账差异 5 passed、兼容回归 41 passed（C_FINOPS.md §3）。
- Phase32 API 基线：`FINAL_API_TEST.log`（sha §0）。
- 本次调查为只读，未执行测试、未声称新 PASS。

---

## 6. 遗留缺口与 Phase36 待办（发现即登记，未越界修复）

| ID | 缺口 | 分类 | 证据 |
|---|---|---|---|
| B-01 | 订阅 PG 模式新状态被 0044 CHECK 约束拒绝；事件级续费幂等跨重启不持久（需 0052+ migration） | FIX（跨组，需 db-lead） | D_SUBSCRIPTION.md §4.1/§4.2；CR-14 |
| B-02 | Provider Webhook 审计 store 默认 InMemory，未 PG 持久化 | FIX_IN_PHASE36 | provider-webhook.service.ts:63；CR-02 |
| B-03 | 对账差异 controller 是否注册到 app.module 待实测确认 | VERIFY | C_FINOPS.md §4；app.module.ts 无 ReconciliationDifferences 直接引用 |
| B-04 | PAY-SM 退款/争议 4 态（refund_pending/refunded/partially_refunded/disputed）词汇存在但转换未实现 | BLOCKED_SCOPE（冻结不可改） | payment.ts:15-17；DR-M1A2-002 OPEN |
| B-05 | 真实 Provider LIVE / 真实资金 / 生产 DB / 在线 cutover | BLOCKED_EXTERNAL + BLOCKED_AUTH | AGENTS.md invariant；PHASE33_GAP_REGISTER GAP-EXT-02/03 |
| B-06 | 支付查询控制器 tenant_id 取 query 参数，生产应由 auth guard 注入（TenantGate 已服务端兜底） | FIX（可选硬化） | A_PAYMENT_CORE.md §5 BLOCKED_AUTH |

---

## 7. 结论与交接

1. B 组业务域**现有实现完整度较高**：支付状态机、结算单出口、退款、履约、费用、对账、验签均有真实源码与测试证据，且冻结边界本次实测未变。
2. 关键不变量已内建：`fact.to` 唯一履约出口（无第二通道）、四套状态互不覆盖、账务只读无余额、全链路非权威标注。
3. 本次为只读调查，未改任何文件（除本报告与新建目录）。
4. **Task #9 状态**：TaskList 显示 #9 被 `[#1, #3]` 阻塞。#3 完成后 #1（team-lead 全项目基线）仍为 pending，故 #9 **尚未解除阻塞**。按交接要求向 team-lead 汇报并等待，不擅自进入实施。
5. 跨组需求：B-01 订阅 migration 约束需 db-lead 配合；B-03 接线复核需 team-lead 确认归属。
