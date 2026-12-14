# Phase32 支付关联 / 履约 / 退款 / 文件交付 只读源码调查

> 调查基线：工作区 `E:/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127`；本报告仅记录源码事实，未执行迁移、未连接生产库、未改动源码。
> 路径均相对工作区根。行号为调查时源码行号。`NOT_FOUND` 表示在授权范围内未找到实现。

---

## 0. 冻结契约 `packages/contracts/src/payment-state-machine.ts`

- SHA-256：`b2eb4b063146dd3f9996a42c51c0bed92aa5587ded42eb09417d71625b09b5d9`
- `PAYMENT_EVENT_TYPES`：`INTENT_CREATED` / `PROVIDER_SUCCEEDED` / `PROVIDER_FAILED` / `TIMEOUT` / `RETRIEVE_RESULT` / `CANCELLED` / `REQUIRES_ACTION` / `BUYER_ACTION_COMPLETED`（后两者仅枚举，reducer 拒绝）`payment-state-machine.ts:22-32`。
- `PaymentState` 来自冻结 `packages/contracts/src/payment.ts:30-47`：`created`、`requires_payment`、`requires_action`、`processing`、`succeeded`、`failed`、`cancelled`、`expired`、`unknown_review`、`needs_review`、`refund_pending`、`refunded`、`partially_refunded`、`disputed`。PAY-SM 实际写入的状态为 `requires_payment/processing/succeeded/failed/cancelled/unknown_review/needs_review`。
- `PaymentReducerState`：`{ state, seenEventIds: Set, seenEventDigests: Record }` `payment-state-machine.ts:96-100`。
- 唯一事实出口：`PaymentTransitionFact.to` `payment-state-machine.ts:102-112`；所有结果共用 `fact`，`stateOf(result) = result.fact.to` `payment-state-machine.ts:498-500`。测试 `T21/T22` 明确断言所有结果 `fact.to` 一致 `packages/contracts/src/payment-state-machine.test.ts`。
- `canonicalEventKey()` `payment-state-machine.ts:173-196`：固定字段顺序、类型前缀/长度编码；不含 `occurred_at`、不含调用方 `from`、不信任外部摘要；含 event id/intent/tenant/type/retrieve_result 与全部 evidence 字段。
- `reducePayment()` `payment-state-machine.ts:436-496`：先按 `seenEventIds` 判重复/冲突，再按 `current.state` 转换，忽略 `event.from`。证据比对 `findEvidenceMismatches()` `payment-state-machine.ts:307-340` 比较金额、币种、结算币种、订单引用、provider 引用、租户；缺证据或非权威视为全字段不匹配；`account_reference` 不比较。
- 关键安全语义：成功仅允许 `processing --PROVIDER_SUCCEEDED--> succeeded` 且证据完全一致，发 `CANDIDATE`（`342-361`）；迟到成功在 `cancelled` 后进入 `needs_review` 且 `NONE`（`366-369`）；`failed` 后成功被拒（`370-371`）；retrieve 只在 `processing/unknown_review` 生效（`374-434`）；`EVENT_ID_CONFLICT` → `needs_review`、`NONE`、`requires_alert` 且不写 seen（`297-305`）。
- 边界注释明确：CANDIDATE 是事实信号，不是发货授权；不生成履约授权、不签名 URL、不写 Order/Delivery/Ledger `payment-state-machine.ts:1-17`。

---

## 1. `apps/api/src/payment-intake/`

### 1.1 `payment-intake.service.ts`

- `PaymentIntakeService.ingest()` `payment-intake.service.ts:54-249`：
  1. `tenantGate.assertTenant(raw.tenant_id)`；
  2. `normalizePaymentEvent(raw)`；
  3. 调 `expectedEvidence.getEvidence(tenantId, paymentIntentId)`，缺失则 `EXPECTED_EVIDENCE_MISSING`（`77-96`），禁止事件自证；
  4. `reducePayment(currentReducerState, normalized.event, expectedEvidence)`（`98-100`）；
  5. 只在非 `DUPLICATE_NOOP` 且非 `REJECTED_ILLEGAL` 时写 `PaymentStateRecord`；
  6. 非重复写 `TransitionAuditRecord`；需要告警时生成 `alert_outbox` 记录，dedupe_key = `tenant:l1Key:reason`；
  7. `store.commitIntake()`；`UNKNOWN` 建 `RECOVER_UNKNOWN` 任务且不做 settlement；`ROLLED_BACK` 不再做 settlement；`DUPLICATE` / `EVENT_ID_CONFLICT` 不做 settlement；
  8. 仅当 `result.kind === 'APPLIED' && fulfillment_signal === 'CANDIDATE' && fact.to === 'succeeded'` 才调 `settlement.markPaidOnce()` `applySettlementIfAuthorized()` `payment-intake.service.ts:298-325`。
- `recoverUnknownOperations()` `255-276`：重新读取 provider event + audit；无行不视为回滚；从 audit 恢复时仍要求 `audit.to_state === 'succeeded' && fulfillment_signal === 'CANDIDATE'` `327-350`。
- API 路由（同模块 controller）：`POST /internal/payment-events`、`POST /internal/payment-events/worker/tick`、`POST /internal/payment-events/worker/treap`，`x-gcos-internal-token` SHA-256 + `timingSafeEqual` 校验 `payment-internal.controller.ts:15-61`；注释明确无 Provider 签名验证、真实 webhook 不在授权范围。

### 1.2 `payment-event-normalizer.ts`

- `EVENT_ALIASES` `payment-event-normalizer.ts:32-42`；`mapEventType()` `58-68`；`buildEvidence()` 要求 `is_authoritative === true` 且金额为非负安全整数、必填币种/订单引用/provider 引用/租户 `78-105`。
- `normalizePaymentEvent()` `112-161`：`l1Key = provider + ':' + external_event_id`；`digest = sha256(canonicalEventKey(event))`；`event.from` 硬编码 `requires_payment` 且不接收调用方 `from`；summary 含 type/id/amount/currency/order/reference/retrieve_result。
- 字段名事实：使用 `external_event_id`、`l1_key`、`first_digest`、`seen_event_ids`、`seen_event_digests`。`provider_event_id`、`payload_hash`、`payment-intake` 中的 `idempotency_key` 均 **NOT_FOUND**（`idempotency_key` 仅见于 refund 请求路径）。

### 1.3 `payment-worker.ts`

- `PaymentRecoveryWorker.tick()` `payment-worker.ts:24-72`：最多 50 个 due task；`claimTask()` 带 workerId + lease + generation；无 handler → `NO_HANDLER_*` fail；handler 异常 → `failTask()`；成功用 generation 完成；`RECOVER_UNKNOWN` 计入 recovered。
- `tReap()` `74-76`：仅过期租约由 `reapExpiredTasks()` 以新 generation 回收，崩溃 worker 不能完成旧 lease。

### 1.4 `postgres-payment-intake.store.ts`

- 约束常量 `PAY_EI_CONSTRAINTS` `postgres-payment-intake.store.ts:41-50`：`provider_event_inbox_l1_uq`、`provider_event_inbox_pkey`、`event_conflict_first_conflict_uq`、`alert_outbox_dedupe_uq`、`worker_task_pkey`、`payment_state_transition_audit_event_uq`、`payment_operation_pkey`、`operation_control_pkey`。
- `commitIntake()` `312-356`：`BEGIN` → `set_config('app.tenant_id')` → 业务写 → `COMMIT`；COMMIT 结果不可知时 `UNKNOWN`，绝不盲目 rollback；operation 状态在独立事务中 best-effort 镜像。
- `commitIntakeInTransaction()` `726-899`：
  - `SAVEPOINT pay_ei_provider_event_identity` → `INSERT INTO public.provider_event_inbox`；L1/pkey 23505 冲突时回滚到 savepoint，读取首次 digest：相同 → `DUPLICATE`，不同 → `EVENT_ID_CONFLICT` 并写 `event_conflict_record`（`ON CONFLICT ... DO NOTHING`）`733-797`；
  - `INSERT INTO public.payment_state ... ON CONFLICT (tenant_id,payment_intent_id) DO UPDATE` 写 state/seen jsonb `799-819`；
  - `INSERT INTO public.payment_state_transition_audit` 含 from/to/reason/fulfillment_signal `820-843`；
  - `insertAlert()` 写 `public.alert_outbox`，`ON CONFLICT ON CONSTRAINT alert_outbox_dedupe_uq DO NOTHING`，冲突时回读既有行 `901-934`；
  - 写 `payment_operation`、`operation_control`、`operation_attempt`，锁顺序固定 operation_control → operation_attempt `849-896`。
- `updateOperation()` `404-446` 与 `finalizeOperationStatus()` `624-724`：全部带 expected_generation CAS，陈旧 generation → `OPERATION_GENERATION_CONFLICT`。
- 其他表/函数：`public.gcos_pay_ei_get_operation`、`list_unknown_operations`、`list_due_alerts/claim_alert/mark_alert_sent/fail`、`list_due_tasks/claim_task/complete_task/fail_task/reap_expired_tasks` `377-617`。
- 迁移事实 `infrastructure/db/0023_payment_event_intake.sql`：L1 唯一 `(provider, external_event_id)` `59-79`；`payment_state` state CHECK 仅 7 个运行时状态 `104-115`；`payment_state_transition_audit` 按 `(tenant_id, external_event_id, operation_id)` 唯一 `188-211`；`worker_task` 去重索引 `274-278`。

### 1.5 `integration/order-settlement.adapter.ts`（源码参考实现）

- `OrderSettlementAdapter.markPaidOnce()` `order-settlement.adapter.ts:21-84`：校验 `checkout_attempt` 的 `id/status='succeeded'/order_no`，锁 `customer_order`，只允许 `pending_payment/payment_failed` → `paid`；并发 CAS 失败后复查并幂等返回 `ALREADY_FULFILLED`。
- `ensureEntitlement()` `86-112`：`order_item.digital_file_id` 必填；`INSERT INTO delivery_entitlement ... ON CONFLICT (order_id) DO NOTHING`。
- `markBridgeFulfilled()` `114-127`：`UPDATE order_fulfillment_bridge SET status='fulfilled' WHERE status IN ('pending','ready')`。
- **生产 DI 实际使用的是另一个实现**：`PaymentIntakeModule` 将 `PAYMENT_SETTLEMENT_PORT` 绑定到 `FINANCIAL_ORDER_SETTLEMENT` `payment-intake.module.ts:41`，后者由 `OrderSettlementLedgerAdapter` 提供 `financial-ledger/financial-ledger.module.ts:35-38`。`OrderSettlementAdapter` 文件存在但未在该 module 装配（装配关系 NOT_FOUND）。
- 生产 `OrderSettlementLedgerAdapter.markPaidOnce()` `financial-ledger/adapters/order-settlement-ledger.adapter.ts:52-209`：同事务写 order CAS、entitlement、bridge、financial_event、两条 observation、`gcos_order_binding_insert_v1`、audit；`readTrustedEvidence()` `211-274` 要求 checkout_attempt succeeded + quote consumed + provider_event_inbox 首摘要存在；`checkAlreadyPaidConsistency()` `281-313` 已付款时校验 order/entitlement/bridge 一致，否则 REJECTED。

### 1.6 `integration/order-expected-evidence.provider.ts`

- `OrderExpectedEvidenceProvider.getEvidence()` `order-expected-evidence.provider.ts:21-59`：非法 ULID 直接返回 null（不发 SQL）；可信证据来自 `checkout_attempt a JOIN customer_order o JOIN quote q`，条件 `a.status='succeeded'` 且 `o.status IN ('pending_payment','payment_failed','paid')`；返回 `amount_minor = o.amount_minor`、`currency = q.pricing_currency`、`transaction_currency = q.transaction_currency`、`order_reference = o.order_no`、`provider_reference = paymentIntentId`、`is_authoritative: true`。
- 订单与支付关联的“意图 id”即本地 `checkout_attempt.id`，不是 Provider payment intent。

### 1.7 `runtime/recovery-orchestrator.ts`

- `RecoveryOrchestrator.runOnce()` `recovery-orchestrator.ts:27-32`：固定顺序 `T_REAP_THEN_TICK_THEN_RELAY`；先回收过期 lease，再跑任务，再 relay alert；外部投递不进入业务事务。

### 1.8 测试覆盖

- `payment-intake.service.test.ts`：10 项，含单次 settlement、重复事件、乱序 TIMEOUT→retrieve、EVENT_ID_CONFLICT、UNKNOWN 恢复、并发重复、跨租户、事件不可自证、非法转换、取消后迟到成功。
- `postgres-payment-intake.store.test.ts`：15 项，含 L1/pkey 冲突、首摘要保留、非 PAY-EI 23505 fail-closed、COMMIT UNKNOWN、锁顺序、generation CAS、tenant GUC、worker/alert 去重。
- `integration/order-settlement.adapter.test.ts`：5 项；`order-expected-evidence.provider.test.ts`：3 项；`runtime/recovery-runtime.test.ts`：7 项；另有 `payment-internal.controller.test.ts`、`payment-event-intake-migrations.static.test.ts`、`alert-outbox-worker.test.ts`、`runtime/runtime-static.test.ts`。
- 冻结 reducer `packages/contracts/src/payment-state-machine.test.ts`：T01–T25，覆盖金额/币种/订单/租户不匹配、权威恢复、重复/冲突、终态、确定性、不可变输入。

---

## 2. `apps/api/src/fulfillment/`（内部服务履约，非数字商品下载）

### 2.1 状态机与类型

- `SERVICE_ORDER_STATES` `fulfillment.types.ts:8-17`：`NOT_STARTED`、`IN_PROGRESS`、`DELIVERED`、`COMPLETED`、`BLOCKED`、`EXCEPTION`、`CANCELLED`。
- 终态 `TERMINAL_SERVICE_ORDER_STATES` `19-25`：`COMPLETED/BLOCKED/EXCEPTION/CANCELLED`。
- 事件→目标 `EVENT_TARGET_STATE` `27-38`：`CREATED/START/MARK_DELIVERED/COMPLETE/BLOCK/RAISE_EXCEPTION/CANCEL`。
- `isAllowedServiceOrderTransition()` `fulfillment.state-machine.ts:12-24`：正向链 `NOT_STARTED→IN_PROGRESS→DELIVERED→COMPLETED`；非终态可转 `BLOCKED/EXCEPTION/CANCELLED`；终态拒绝一切后续转换。`resolveEventTargetState()` `26-31`。
- 标记 `FULFILLMENT_MARKERS` `fulfillment.types.ts:40-52`：`INTERNAL_ONLY` / `INTERNAL_SIMULATION` / `MOCK_ONLY` / `NO_PAYMENT_CALLS`。所有 view 都带这些标记。
- `TrustedOrderStatus` `fulfillment.types.ts:54-62`：仅 `status='PAID'` 且 `bindingMode='MOCK_ONLY'`，由进程内 seed，不代表真实支付。

### 2.2 服务与仓储

- `FulfillmentService.createProfile/listProfiles()` `fulfillment.service.ts:36-83`，仅 `MERCHANT_OWNER`，内部 service profile。
- `FulfillmentService.createOrder()` `90-141`：要求 `authority.getAuthoritative()` 返回 paid MOCK_ONLY binding，否则 `ORDER_ENTITLEMENT_MISSING(422)`；初始 `NOT_STARTED`；事件 `CREATED` append。
- `FulfillmentService.recordEvent()` `177-215`：状态机校验失败 → `ORDER_STATE_CONFLICT(422)`；先 append event 再 upsert order；Repo port 明示 append-only。
- `FulfillmentRepositoryPort` `fulfillment.repository.ts:13-25`；`InMemoryFulfillmentRepository` `44-104`（event id 重复 → 409）；`InMemoryFulfillmentOrderAuthority` `106-121`（进程内 trusted registry）。
- `PostgresFulfillmentRepository` `postgres-fulfillment.repository.ts:71-204`：表 `public.service_profile`、`public.service_order`、`public.service_order_event`；`upsertOrder ... ON CONFLICT (tenant_id,order_no) DO UPDATE`；`appendEvent ... ON CONFLICT (tenant_id,id) DO NOTHING`，冲突 → 409。注释 `66-70` 明确依赖未执行/未授权的 Migration 0043。
- `readFulfillmentPersistenceMode()` `fulfillment-persistence-mode.ts:13-21`：环境变量 `FULFILLMENT_PERSISTENCE_MODE`，默认 `memory`，非法值 fail-closed；`postgres` 不是默认，不是已授权 cutover。`FulfillmentModule` `fulfillment.module.ts:23-31` 按该模式选择仓储，order authority 永远 in-memory。
- API 路由 `FulfillmentController` `fulfillment.controller.ts:18-152`，`SessionGuard`，前缀 `merchant/fulfillment`：
  - `POST /merchant/fulfillment/service-profiles`
  - `GET /merchant/fulfillment/service-profiles`
  - `POST /merchant/fulfillment/orders`
  - `GET /merchant/fulfillment/orders`
  - `GET /merchant/fulfillment/orders/:orderNo`
  - `GET /merchant/fulfillment/orders/:orderNo/events`
  - `POST /merchant/fulfillment/orders/:orderNo/events`
- 数字商品/服务区分：本模块是“内部服务工单”状态机，不涉及 `digital_file_id`、不做下载授权。数字商品授权在 `delivery_entitlement`（见 §1.5/§4）。`BuyerFulfillmentService.get()` `buyer/buyer-fulfillment.service.ts:77-144` 返回 entitlements，但 `serviceFulfillment: []`、`serviceFulfillmentStatus: 'BLOCKED_MIGRATION_0043'`。
- 测试：`fulfillment.test.ts` 9 项，覆盖正向链、非法跳转、终态、append-only、无 paid MOCK_ONLY binding 拒绝、仅查 authority、租户隔离、角色限制、DI token。

---

## 3. `apps/api/src/refund/`

### 3.1 状态机与类型

- `REFUND_STATES` `refund.types.ts:5-17`：`REQUESTED/UNDER_REVIEW/APPROVED/REJECTED/PROCESSING/SUCCEEDED/FAILED/UNKNOWN/CANCELLED`；终态 `19-24`：`SUCCEEDED/REJECTED/FAILED/CANCELLED`。
- 独立业务状态机 `REFUND_TRANSITIONS` `refund.state-machine.ts:9-20`：REQUESTED→UNDER_REVIEW/REJECTED/CANCELLED；UNDER_REVIEW→APPROVED/REJECTED；APPROVED→PROCESSING/CANCELLED；PROCESSING→SUCCEEDED/FAILED/UNKNOWN；UNKNOWN→PROCESSING/SUCCEEDED/FAILED；其余终态无出边。
- `MANUAL_ONLY_TRANSITIONS` `22-26`：UNKNOWN 的三种恢复仅 PLATFORM；`assertRefundTransition()` `43-57` 校验 actor。
- `OCCUPYING_REFUND_STATES` `28-33`：`APPROVED/PROCESSING/UNKNOWN/SUCCEEDED` 占用可退额度；`REJECTED/FAILED/CANCELLED` 释放。
- 独立声明“不 import PAY-SM、不新增 PaymentState 退款转换” `refund.state-machine.ts:1-8`。
- 三层 fact 分离：`ProviderRefundStatus` `refund.types.ts:26-28`、`LedgerRefundStatus` `30-38`、`RefundRecord.isMockRefund: true` `86-125`。

### 3.2 `refund.service.ts` 关键方法

- `requestRefund()` `refund.service.ts:91-230`：金额必须 `>0n`；买家人选/订单归属校验；仅 `orderStatus === 'paid'` 且 `fulfillmentSignal !== 'CANDIDATE'` 可申请；币种必须等于订单币种；必须有权威 quote/binding 或 legacy journal 证据，否则 `REFUND_AUTHORITATIVE_EVIDENCE_MISSING(422)`，写前失败；请求幂等 key = `refund-request:tenant:orderItem:callerKey`；在 `withOrderItemLock` 内查重；同 key 不同 amount/currency/reason → `REFUND_STATE_CONFLICT`；累计退款不得超过 order item 总额与 `quoteSnapshot.productAmountMinor`。
- `startReview/decide/reject` `232-271`：无 `REQUESTED→APPROVED` 直通；APPROVED 前重新计算累计额度；generation CAS。
- `submitRefund()/executeMockRefund()/confirmRefund()` `273-416`：调用 `MockRefundPort`；DUPLICATE 直接返回且不改状态；evidence idem key = `refund-evidence:tenant:refundId:providerRefundReference`；同 key 同 digest 回放；首次 digest 不同 → `UNKNOWN + ledgerStatus NEEDS_REVIEW + EVENT_ID_CONFLICT`，不重复入账；FAILED/UNKNOWN/CONFLICT/非法结果分别落 FAILED/UNKNOWN。
- `resolveUnknown()` `426-481`：order item 锁内重读；binding 必须 MOCK_ONLY/ACTIVE/journal=null，且 tenant/order/item/orderNo/evidenceMode/bindingId/digest/paymentEventRef/financialEventId/quoteId/hash/currency/amount/累计金额全部一致，重新计算 `mockOrderBindingDigest`；再取权威 evidence（`FailClosed...`）；digest、status、ref 不一致均 deny；成功后不设置 providerFundSource（明确不能把 mock binding 当资金事实）。
- `finalizeSuccess()` `754-823`：先 ledger posting；冲突/UNKNOWN/特定 reason → `UNKNOWN+NEEDS_REVIEW`；over-limit/rejected → FAILED；成功后仅当 `amountMinor === context.amountMinor` 且累计 ≥ `productAmountMinor` 才 `revokeAllForFullRefund()` 并置 `isFullRefund=true`。
- `cancelRefund()` `483-496`：仅 REQUESTED/APPROVED 且买家本人。
- 可退款金额：`cumulativeFor()` `510-518`；`RefundLedgerIntegrationService.computeCumulativeRefundMinor()` / `computeRefundableMinor()` / `isFullRefund()` `services/refund-ledger-integration.service.ts:43-73`，全部服务端从持久化记录计算。
- `refund.evidence.ts`：`sha256Hex/assertEvidenceDigest` `6-18`；`refundEvidenceIdempotencyKey()` 注释明确“不把 digest 拼进 key”，避免不同 digest 绕过冲突检测 `20-33`；`refundRequestIdempotencyKey()` `35-41`；`createRefundAudit()` `43-68`。
- `refund-unknown-evidence.ts`：`AuthoritativeUnknownRecoveryEvidence`、`UnknownRecoveryEvidenceResult`、`UnknownRecoveryBindingSnapshot` `10-53`，明确“不描述 Provider API 合同/不主张真实资金移动”。
- 真实资金隔离：`MockRefundAdapter` `adapters/mock-refund.adapter.ts:4-72` 只按 scenario 生成 MOCK-RF-... 与 SHA-256，不调 Provider/不动资金；生产 `RefundModule` `refund.module.ts:49-61` 绑定 `FailClosedUnknownRecoveryEvidenceAdapter`（`adapters/fail-closed-unknown-recovery-evidence.adapter.ts:13-20` 永远返回 UNAVAILABLE）；因此 UNKNOWN 恢复在全部分支前被拒绝。注意：`MockRefundAdapter.executeMockRefund` 仍会产生 mock SUCCESS 并触发 ledger observation / entitlement revocation 业务副作用，但 `isMockRefund=true`，不写真实资金流水。

### 3.3 持久化

- `PostgresRefundRepository` `adapters/postgres-refund.repository.ts:333-656`：所有写经 Migration 0025 SECURITY DEFINER 函数，固定 search_path；`withTenant()` 绑定 `app.tenant_id`；`withOrderItemLock()` 用 `pg_advisory_xact_lock(hashtext(tenant:orderItem))` 覆盖整个 request/insert 临界区；`AsyncLocalStorage` 复用同事务 client。
- 关键函数：读取 `gcos_refund_load_order_context_v2`、`gcos_refund_resolve_order_tenant`、`gcos_refund_get`、`gcos_refund_list_by_tenant`、`gcos_refund_list_refunds_by_buyer`；写入 `gcos_refund_insert_request(_v2)`、`gcos_refund_transition`、`gcos_refund_update_metadata`、`gcos_refund_record_evidence`、`gcos_refund_get_first_evidence`、`gcos_refund_find_evidence`、`gcos_refund_get_by_request_idem`、`gcos_refund_get_audits`。
- `appendAudit()` / `indexEvidenceIdempotency()` 是刻意 no-op `449-453`、`650-655`，避免重复审计/重复证据绑定。
- 表（Migration 0025）：`refund_allowed_transition`、`refund_request`、`refund_status_transition`、`refund_evidence_identity`、`entitlement_revoke_task`、`refund_audit_log`；唯一约束 `(tenant_id, order_item_id, idempotency_key)`、`(tenant_id, provider_refund_reference)`、`(refund_id, provider_refund_reference)`、`UNIQUE(refund_id)` on revoke task。
- `PostgresEntitlementRevocationAdapter.revokeAllForFullRefund()` `adapters/postgres-entitlement-revocation.adapter.ts:35-99`：`gcos_refund_ensure_revoke_task` / claim / finish，generation CAS；DONE/DEAD_LETTER 幂等返回。

### 3.4 API 路由

- 买家 `RefundBuyerController` `refund-buyer.controller.ts:33-162`：
  - `POST /orders/:orderId/refund-requests`（202，BuyerSession+CSRF+RateLimit，`Idempotency-Key` 必填）
  - `POST /buyer/orders/:orderNo/refund-requests`（202，同上，服务端解析 orderNo）
  - `GET /buyer/refunds/:refundId`
  - `POST /buyer/refunds/:refundId/cancel`
- 平台 `PlatformRefundController` `platform-refund.controller.ts:24-201`，`PlatformGuard + CommercialPlatformGuard` + 权限/step-up：
  - `GET /platform/refunds`（tenantId 必须在可见 merchant 集合内）
  - `GET /platform/refunds/:refundId/result`
  - `POST /platform/refunds/:refundId/review`
  - `POST /platform/refunds/:refundId/decision`
  - `POST /platform/refunds/:refundId/submit`
  - `POST /platform/refunds/:refundId/resolve-unknown`

### 3.5 测试覆盖

`refund/tests/`：`refund-flow.test.ts` 18 项（全额/部分退款、累计占用、证据冲突、UNKNOWN 隔离、回放、revoke）；`refund-unknown-containment.test.ts` 15 项（fail-closed、binding/evidence 全维校验、顺序化恢复）；`refund-ledger-integration.test.ts` 6 项；`refund-state-machine.test.ts` 4 项；`refund-evidence.test.ts` 4 项；`refund-policy-b.test.ts` 7 项；`refund-controller.test.ts` 4 项；`refund-legacy-snapshot.test.ts` 6 项。

---

## 4. `apps/api/src/files/` 数字文件与下载

- `FileService.createUploadIntent()` `file.service.ts:84-139`：按 purpose 限制 MIME；object key = `tenants/{tenant}/incoming/{fileId}/attempt-1.{ext}`；写 `file_object` 状态 `pending/pending`；返回 15 分钟 presigned PUT。
- `FileService.confirmUpload()` `146-241`：HEAD 校验存在/VersionId/size/content-type；读取精确版本计算 SHA-256；更新为 `status='quarantined', scan_status='pending'`；入队扫描；SHA-256 仅完整性，不是杀毒结论。
- `FileService.rescan()` `250-327`：仅 `quarantined/blocked/failed`；新 upload attempt + 新 immutable key；从最后已验证 final/incoming 精确版本读 bytes；重置为 quarantined/pending 并入队。
- `FileService.getDownloadUrl()` `334-368`（商户/内部路径）：SQL 要求 `file_object.status='available' AND scan_status='clean' AND final_object_key/final_version_id IS NOT NULL` 且存在非 archived product 关联 cover/digital file；签名 GetObject 精确 VersionId，TTL 15 分钟，经 `presignDownload()`。
- `presignDownload()` `presign.ts:33-49`：生产必须配置 `FILE_DOWNLOAD_PUBLIC_ENDPOINT`，否则 `FILE_DOWNLOAD_PUBLIC_ENDPOINT_REQUIRED` fail-closed；避免内部 MinIO endpoint 泄漏。
- `ScanQueueService` `scan-queue.ts:31-73`：BullMQ，仅入队；jobId = deterministic idempotency key，attempts 3、指数退避；不接收公网扫描结果；lazyConnect + error listener。
- `FileController` `file.controller.ts:10-69`，`SessionGuard`，前缀 `files`：`POST /files/upload-intent`、`POST /files/:id/confirm`、`GET /files`、`GET /files/:id`、`GET /files/:id/download-url`（额外 `RequireHighRiskStepUp('identity_document_access')`）、`POST /files/:id/rescan`。
- 买家下载是独立授权路径：`POST /orders/:orderNo/download-url` `order/public-order.controller.ts:117-135` → `OrderService.getBuyerDownload()` `order/order.service.ts:715-781`：要求有效 credential、order paid、`delivery_entitlement.status='active'`、entitlement.file_id == order_item.digital_file_id、file `available/clean` + final_sha256/key/version 齐全，再 `presignDownload()` TTL 15 分钟。
- 测试：`file.service.test.ts` 15 项（真实 ClamAV clean/EICAR、感染/失败/扫描中不可下载、回调幂等、伪造/旧版本拒绝、跨租户、无产品关联、final bytes/version、skipped 非 clean）；`clamav-timeout.test.ts` 2 项；`presign.test.ts` 2 项；`rescan-version.test.ts` 2 项；`scan-queue.test.ts` 3 项。

---

## 5. 特别回答（证据结论）

### A. 支付事件去重、乱序、PAY-SM 复用与 fact.to 出口

- 去重不是 `provider_event_id/payload_hash/idempotency_key`（均 NOT_FOUND）。两层身份：L1 `provider:external_event_id` `payment-event-normalizer.ts:157`；L2 `sha256(canonicalEventKey(event))` `payment-event-normalizer.ts:138-139`。reducer 先按 `seenEventIds` 比较 `seenEventDigests[id]` 与新 key：相同 → `DUPLICATE_NOOP`，不同 → `EVENT_ID_CONFLICT → needs_review`，保留首次 digest `payment-state-machine.ts:443-448`、`297-305`。DB 层 `provider_event_inbox` L1 唯一 + first_digest 不可变，savepoint + 23505 分类处理 `postgres-payment-intake.store.ts:733-797`；`payment_state_transition_audit` 与 `alert_outbox` 也有唯一约束。
- 乱序：以 `current.state` 为唯一权威，`event.from` 被忽略；TIMEOUT→`unknown_review`，retrieve 权威 succeeded/failed/needs_review 才推进；迟到成功在 cancelled/failed 后被隔离或拒绝，不会产生 CANDIDATE `payment-state-machine.ts:342-434`；集成测试直接覆盖“TIMEOUT then authoritative retrieve recovery”与“late success after cancellation”。
- 复用冻结 PAY-SM：是。`PaymentIntakeService` 只 import `reducePayment/stateOf`，不重新定义状态 `payment-intake.service.ts:13-18`；冻结文件 hash 见 §0。
- `fact.to` 是唯一出口：PAY-EI 用它构造 audit.to_state `payment-intake.service.ts:123-127`、返回 paymentState `217/230/243`；settlement 授权条件显式 `result.fact.to !== 'succeeded'` 则不调用 `markPaidOnce()` `305-309`；恢复路径用 `audit.to_state === 'succeeded'` `332`。

### B. Order 与支付关联表结构、金额/币种不匹配拒绝

- 无单一“payment_order”表：本地 `checkout_attempt.id` 作为 `payment_intent_id`；可信证据通过 `checkout_attempt → customer_order → quote` join 取得 `order-expected-evidence.provider.ts:32-42`；settlement 再 join `provider_event_inbox` 验证首摘要 `order-settlement-ledger.adapter.ts:235-252`；另有 `order_settlement_evidence_binding`（Migration 0027）记录 mock binding、`provider_transaction_binding`（Migration 0036）为 append-only Provider 选择快照（本阶段未接入 payment-intake）。
- 金额/币种不匹配：事件侧 `buildEvidence()` 要求权威字段齐备；`findEvidenceMismatches()` 比较 `amount_minor/currency/transaction_currency/order_reference/provider_reference/tenant`，任一不匹配 → `EVIDENCE_MISMATCH_QUARANTINE`，`fact.to='unknown_review'`，`fulfillment_signal='NONE'`，`requires_alert=true` `payment-state-machine.ts:271-285,307-340`；`EXPECTED_EVIDENCE_MISSING` 在事件进入 reducer 前拒绝 `payment-intake.service.ts:84-96`。生产 settlement 只从可信 join 取 quote snapshot 并校验 `validateQuoteSnapshot` + `resolveV1PostingPolicy`，不接收事件自带金额。
- DDL：`customer_order.amount_minor/pricing_currency`、`order_item.amount_minor/pricing_currency` 有 CHECK（0006）；`provider_event_inbox.first_digest` 64 hex CHECK（0023）。

### C. Fulfillment 状态机、数字/服务区分、授权与持久化

- 状态机见 §2.1；数字商品与服务是两条不同路径：服务履约 = merchant internal service_order（7 态）；数字商品 = `order_item.digital_file_id → delivery_entitlement(active/revoked)`，由 settlement 在付款 CAS 同事务创建（0006 DDL、order-settlement ledger adapter `418-439`）。
- Digital Entitlement / 下载授权：存在 `delivery_entitlement`，`UNIQUE(order_id)` 幂等；退款全退时经 `entitlement_revoke_task` 撤销；买家下载另有 `getBuyerDownload()` 授权路径。不存在“服务履约触发下载”的路径。
- 持久化：默认 `memory`（环境变量默认 + module factory）；`PostgresFulfillmentRepository` 存在但依赖未授权/未执行 Migration 0043，不是默认 cutover；order authority 始终 in-memory trusted registry。

### D. Refund 状态机、可退金额、部分退款与资金隔离

- 9 态状态机见 §3.1；可退金额 = min(order item 总额, quote.productAmountMinor) − 占用态累计（APPROVED/PROCESSING/UNKNOWN/SUCCEEDED），请求与批准时均重算 `refund.service.ts:167-174,258-265`；`computeRefundableMinor()` 服务端计算 `refund-ledger-integration.service.ts:56-60`。
- 部分退款：支持，同 key/同 orderItem 重复请求回放；只有全额且累计达 principal 才 revoke 全部 entitlement。金额预留：占用态计入累计，失败/拒绝/取消释放（无独立 reservation 表；通过状态与 order-item advisory lock 实现）。
- 事件重复防护：request idem key、evidence idem key（不含 digest）、first-digest map、generation CAS、advisory xact lock、DB 唯一约束、同 digest 回放、异 digest → UNKNOWN/NEEDS_REVIEW。
- 真实资金退款：隔离。`MockRefundAdapter` 仅 mock；生产 evidence adapter fail-closed；`providerFundSource` 在 UNKNOWN 恢复中不写；settlement/refund 无 Provider Live API 调用；真实资金 refund 实现 **NOT_FOUND**。

### E. 数字商品下载链路

- 后端授权：买家 `POST /orders/:orderNo/download-url` 先解析访问凭证，再校验 paid + active entitlement + file snapshot + clean/available + final version；商户路径 `GET /files/:id/download-url` 只校验 product 关联 + clean/available + final version，不校验 entitlement（这是不同权限域）。
- 扫描状态检查：有；未扫描/扫描中/感染/失败/skipped/blocked 均不可下载；`final_object_key/final_version_id/final_sha256` 必填；文件扫描回调需匹配 attempt/version，旧 job 不可覆盖新版本（测试覆盖）。
- 短时私有 URL：有；`presignDownload()` 使用 GetObjectCommand + 精确 VersionId，TTL 15 秒×60 = 900 秒 `file.service.ts:26`；生产强制 `FILE_DOWNLOAD_PUBLIC_ENDPOINT`，否则 fail-closed。

---

## 6. 明确 NOT_FOUND / 风险提示

1. `provider_event_id`、`payload_hash`、payment-intake 中的 `idempotency_key`：**NOT_FOUND**；实际为 `external_event_id` + `l1_key` + `first_digest`。
2. 真实 Provider webhook 签名验证 / Provider Live API / 真实资金退款：**NOT_FOUND**（源码注释明确不在授权范围）。
3. `OrderSettlementAdapter`（payment-intake/integration）在当前 DI 中未被装配；生产 binding 指向 `OrderSettlementLedgerAdapter`。
4. `FULFILLMENT_PERSISTENCE_MODE=postgres` 依赖 Migration 0043；本阶段默认 memory，且 buyer fulfillment view 标 `BLOCKED_MIGRATION_0043`。
5. 服务履约与支付关联仅接受进程内 `MOCK_ONLY` trusted status，不读取真实支付事实。
