# Commercial V1 — 普通 Mock 订单退款策略提案

任务：`GCOS-COMMERCIAL-V1-PHASE2-DECISION-PACKAGE-001` / 任务 B  
性质：只读源码分析与明确推荐  
状态：**RECOMMENDATION: ADOPT POLICY B / PENDING FOUNDER DECISION**  
本文件未连接数据库、未执行 SQL、未改业务源码、未改冻结语义。

---

## 1. 最终推荐

```text
RECOMMENDED POLICY: B — 禁止无权威支付/结算证据的 Mock 订单进入可执行退款
RECOMMENDED SCOPE: 源码错误收敛 + UI 状态呈现 + 负向测试；不写 0026 SQL
REJECTED POLICY: A — no-journal 但仍标记可退款/成功（含 ledger_status=NOT_APPLICABLE）
MIGRATION 0024 / 0025: NOT MODIFIED
PAY-SM / PAY-EI / DR-REF-001~013: NOT MODIFIED
REAL FUNDS / PROVIDER: NOT STARTED
```

推荐理由一句话：**现有系统已经在 DB 层 fail-closed；应把这个 fail-closed 变成稳定、可解释、不可被误认为“退款成功”的业务结果，而不是为缺少权威证据的订单制造成功路径或 Journal。**

---

## 2. 现状链路与两个错误码

### 2.1 请求链路

```text
POST /orders/:orderId/refund-requests 或 POST /merchant/refunds
  → RefundService.requestRefund()                       refund.service.ts:81-175
  → RefundRepositoryPort.cumulativeFor / withOrderItemLock
  → PostgresRefundRepository.getOrderContext()          postgres-refund.repository.ts:276-284
  → gcos_refund_load_order_context()                    0025_refund_lifecycle.sql:454-563
      → quote/fulfillment 上下文                        0025:509-541
      → public.journal 取 TENANT 最新非冲回 journal      0025:543-549
      → originalJournalId / arOutstandingMinor=0        0025:551-561
  → gcos_refund_insert_request()                        0025:570-695
```

### 2.2 `REFUND_ULID_INVALID`

- 定义：`0025_refund_lifecycle.sql:148-158`，`RAISE EXCEPTION ... USING ERRCODE='22023'`。
- 判定：`NULL OR length<>26 OR 不匹配 ULID 正则`（`:154`）。
- 可达点：`orderId`（`:474,589,991`）、`refundId`（`:588,1009`）、`orderItemId`（`:590`）、`productId`（`:591`）、`originalJournalId`（`:601`）。
- 普通 Mock 订单常见触发：非 ULID orderId；或 quote 缺失/quoteId 为空；或无 journal 导致 `originalJournalId=NULL`，JS 水合 `id(...,'originalJournalId')`（`postgres-refund.repository.ts:175`）或 SQL 断言 `:601` 拒绝。
- 是否 fail-closed：**是**，断言发生在幂等回放与 INSERT 之前，不产生 refund 行/状态转换。
- API 现状：`refund.errors.ts:4-15` 与 `common/api-error.ts` 无该码，兜底映射为 `INTERNAL_ERROR`/500（`:45-48`，源码推导，未运行时抓包）。

### 2.3 `FINANCIAL_REVERSAL_JOURNAL_MISSING`

- 定义：`0024_financial_ledger.sql:1189`（`gcos_financial_upsert_reversal_state`）与 `:1235`（`gcos_financial_resolve_reversal_accounts`）。当前退款链可达的是 `:1189`；`:1235` 所在函数未被 posting service 调用（`postgres-ledger.store.ts:181-200` 无调用方）。
- 触发：`SELECT ... FROM public.journal WHERE journal_id = v_journal_id; IF NOT FOUND THEN RAISE ...`，其中 `v_journal_id` 来自退款记录的 `originalJournalId`。
- 到达条件：Mock 成功 → `confirmRefund` → `finalizeSuccess` → `postRefundSucceeded` → v1 零费率 OBSERVED_ONLY（`financial-ledger-posting.service.ts:225-235`）→ `recordObservationAndAdvance`（`:312-340`）→ `upsertReversalState` → 缺 journal 抛错。
- 是否 fail-closed：**业务层是**（不转 `SUCCEEDED`、不撤销 entitlement、generation 停在 4）；**事务层不完全是**——`financial_event`、幂等记录、observation 可能已由前置独立 store 调用写入，源码未见补偿。
- API 现状：同样未在错误码表中，源码推导为 `INTERNAL_ERROR`/500。运行态提交边界为 UNKNOWN。

### 2.4 易混淆状态

- `NEEDS_REVIEW` 不是第 10 个退款业务状态，只是 `ledgerStatus`（`refund.types.ts:35-43`、`0025:228-231`）。
- `SUBMITTED` 不是业务状态；`/submit` 对应审计 action `'SUBMIT'`（postgres 适配器 `:48-58`），业务状态仍是 `PROCESSING`。
- 9 个业务状态：`REQUESTED / UNDER_REVIEW / APPROVED / PROCESSING / SUCCEEDED / UNKNOWN / FAILED / CANCELLED / REJECTED`（`refund.state-machine.ts`、`refund.types.ts:4-16`）。

---

## 3. 两条路径对比

### 路径 A：有权威支付与 Journal（可退款）

| 维度 | 实际行为 |
|---|---|
| 前置证据 | orderId/buyerRef/quoteId 合法 ULID；`guest_order_trust_anchor` 或 `order_fulfillment_bridge` 提供 quote；`public.journal` 存在 TENANT 非冲回 journal（`0025:509-549`）。 |
| 状态流 | `REQUESTED(1) → UNDER_REVIEW(2) → APPROVED(3) → PROCESSING(4) → SUCCEEDED(5)`；UNKNOWN 只能由平台恢复（`UNKNOWN→PROCESSING/SUCCEEDED/FAILED`）。 |
| 额度 | 服务层 `OCCUPYING_REFUND_STATES` 占用（`refund.state-machine.ts:31-36`）；SQL `gcos_refund_occupancy` + 双重上限（`0025:645-651`）；ledger 层累计 ≤ 本金（`posting service:149-151`）。 |
| 幂等 | 请求键 `refund-request:{tenant}:{orderItem}:{callerKey}`；确认键 `refund-evidence:{tenant}:{refundId}:{providerRef}` 故意不含 digest（`refund.evidence.ts:20-41`）；同键不同 digest → `EVENT_ID_CONFLICT` → `UNKNOWN + ledgerStatus=NEEDS_REVIEW`。 |
| 审计 | `refund_status_transition`、`refund_audit_log`、`financial_audit_log`、DR-REF-013 memo 同事务/受控写入。 |
| 结果展示 | 业务状态 SUCCEEDED；ledgerStatus POSTED（v1 observation-only 也可能是 NEEDS_REVIEW 分支，取决于 posting 结果）；全额成功才撤销 entitlement。 |
| 资金真实性 | 当前仅 Mock Provider；不声称真实资金退款。 |

### 路径 B：无 quoteId / 无 Journal 的普通 Mock 测试订单

| 维度 | 实际行为 |
|---|---|
| 请求阶段 | 通常在 `REFUND_ULID_INVALID` / `REFUND_DB_ROW_INVALID:quote_snapshot_jsonb` / `REFUND_DB_ID_INVALID:originalJournalId` 处拒绝；无 refund 行，generation 不前进。 |
| 强行进入执行阶段 | 若在 in-memory 夹具中绕过 DB 断言，达到 `finalizeSuccess` 后在 `upsertReversalState` 抛 `FINANCIAL_REVERSAL_JOURNAL_MISSING`；业务状态停在 `PROCESSING(4)`、`ledgerStatus=NOT_ATTEMPTED`、entitlement 未撤销。 |
| 额度/幂等 | 无有效累计占用成功；不应产生 POSTED 结果。可能残留 financial_event/idempotency/observation，需测试确认。 |
| 审计 | 只能记录失败审计；不得记录“退款成功”或“已入账”。 |
| 结果展示 | 当前 UI 可能显示原始错误/500；推荐显示“不可退款：缺少权威支付凭证/结算 Journal”。 |
| 资金真实性 | 无权威资金证据，禁止标记为真实资金退款成功。 |

---

## 4. 推荐方案 B 的精确影响

### 4.1 不改的内容

- 不改 9 状态退款状态机、不改 `DR-REF-001~013`。
- 不改 PAY-SM / PAY-EI 冻结语义。
- 不改 `0024` Journal 不可变链与 `0025` 的 `original_journal_id CHAR(26) NOT NULL`。
- 不新增 `ledger_status=NOT_APPLICABLE`。
- 不伪造 `financial_event`、`journal`、`journal_line` 或 provider evidence。
- 不绕过累计额度、请求幂等、evidence digest 冲突、generation CAS。

### 4.2 建议在后续授权源码工作中做的关闭动作

| 层 | 变更点 | 目的 |
|---|---|---|
| 源码 | `refund.service.ts:81-175` 在上下文校验后增加“权威证据门禁”：quoteId 与 originalJournalId 必须为合法 ULID 且 journal 存在；否则抛 `RefundDomainError`。 | 把 SQL raw exception 提前为稳定业务错误，零写入。 |
| 错误码 | `common/api-error.ts`、`refund.errors.ts:4-15,32-48` 新增 `REFUND_AUTHORITATIVE_EVIDENCE_MISSING`（422）；识别原始 pg 错误 `REFUND_ULID_INVALID` / `FINANCIAL_REVERSAL_JOURNAL_MISSING` 并映射为稳定 422，不向客户端暴露 SQL 细节。 | 避免 500 `INTERNAL_ERROR`，对外语义一致。 |
| Ledger 集成 | `refund-ledger-integration.service.ts:92-114` 增加证据前置校验；`financial-ledger-posting.service.ts:293-340` 在 `upsertReversalState` 前防御性检查，或把 SQL 异常转成 `PostingResult`。 | 防止状态停在 PROCESSING 且留下半写事件。 |
| UI | `apps/web/src/app/dashboard/refunds/page.tsx`：区分业务状态与 ledgerStatus，显示“不可退款：缺少权威支付凭证/结算 Journal”；`apps/web/src/app/platform/refunds/page.tsx`：缺证据时禁用 submit/resolve，保留 step-up。 | 防止误读为已退款/成功。 |
| 测试 | 新增负向用例：非 ULID orderId、quoteId=null、无 journal；断言无 refund_request、无 journal/financial_event/observation、无 revoke、累计额与幂等不变、generation 不前进。 | 关闭 Phase 1 报告 `:191` 的 BLOCKED。 |
| DB | 不写 0026 SQL；若未来需要下沉门禁，只能在获授权的 0026 加只读 DEFINER 校验函数，不改 0025。 | 保持冻结边界。 |
| 残留修正 | 记录并修复 `isFullRefund=true` 在 PG `update_metadata`（`0025:810-825`）未持久化、而 in-memory 会保留的差异（UNKNOWN，需 PG16 验证）。 | 避免全额判定展示不一致。 |

### 4.3 风险与缓释

| 风险 | 缓释 |
|---|---|
| 历史 Mock 订单无法退款，运营侧可能认为“功能缺失” | UI 明示原因与关闭条件：必须先用权威结算事件补齐 journal；不提供伪造入口。 |
| 原始异常已产生半写 financial_event/observation | 负向测试断言残留；若存在，后续工作包在获授权范围内设计补偿或隔离标记，不在本决策包内实现。 |
| 用户把 ledgerStatus=NEEDS_REVIEW 误认为退款业务状态 | UI 与 API 分离字段命名，文档明确 9 业务状态。 |

---

## 5. 为什么拒绝方案 A

1. 方案 A 要新增 `ledger_status=NOT_APPLICABLE`，但 `refund.types.ts:35-43` 与 `0025:228-231` CHECK 均无该值，必须改冻结迁移，扩大变更面。
2. 无 journal 意味着没有权威 `financial_event`/`journal`；允许“退款成功”会等价于把无权威资金证据标为成功，违反本任务原则。
3. `0024:912-1030` 的 journal posting 要求 source event 与冲回目标存在、`journal_digest` 合法；补造会破坏不可变账本链。
4. 方案 B 不触碰累计额度、幂等、generation、DR-REF 决策与冻结语义，是本轮唯一不扩大授权范围的路径。

---

## 6. 验收标准（供 Phase 2 WP-4）

```text
MOCK_REFUND_POLICY_B: PASS WHEN
- 非 ULID / 无 quoteId / 无 journal 请求均返回稳定 422，非 500 INTERNAL_ERROR；
- 无 refund_request 行、无 SUCCEEDED 状态、无 entitlement revoke；
- 无伪造 journal/financial_event/observation；
- 累计额度、请求幂等、evidence digest、generation 均未产生成功副作用；
- UI 明确显示“不可退款：缺少权威支付凭证/结算 Journal”；
- 有权威 quote+journal 的 Mock 订单仍按 9 状态机完成 R2 已验收路径；
- 0024 / 0025 / PAY-SM / PAY-EI / DR-REF 文件 SHA 不变。
```

---

## 7. UNKNOWN（不得推测为 PASS）

1. 未连库，两个错误的真实 HTTP 响应码/响应体、事务提交边界未运行时验证。
2. `MIGRATION_0026_AUTHORIZATION_REQUEST.md:100-112` 的 M26-D A/B 尚无创始人裁决记录。
3. 工作区未找到 `GCOS-COMMERCIAL-V1-PHASE2-DECISION-PACKAGE-001` 同名实体文件；任务输入以本次用户消息为准。
4. `0025:543-549` 的 journal 选择是 tenant 内最新非冲回 journal、未按 orderId 关联；跨订单错配风险未验证。
5. `isFullRefund` 是否在 PG 实际落库未验证。
6. `FINANCIAL_REVERSAL_JOURNAL_MISSING` 路径的 financial_event/idempotency/observation 是否最终提交、是否有补偿，仅有源码推导，无运行态证据。
7. 当前测试夹具全部使用合法 ULID 与存在 journal；无 quoteId/无 journal 的生产 PG 端到端行为没有测试证据。
