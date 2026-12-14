# Refund Evidence and Financial Policy Decision — Phase 3.1 Unified Package

任务编号：`GCOS-COMMERCIAL-V1-PHASE3-1-UNIFIED-FOUNDER-DECISION-PACKAGE-001`

关联决策：`DR-P31-02`、`DR-P31-04`、独立财务政策 `FIN-P31-ZERO-JOURNAL-01`

状态：`PENDING FOUNDER DECISION / SEPARATE FINANCIAL POLICY REQUIRED`

## 1. 决策范围

本文件完整呈现 DR-P31-02 的退款权威证据链方案，并把零费率 Journal 政策单独列为财务决策。

本文件不重开、不关闭 `DR-M1A2-002`。`DR-M1A2-002` 当前仍为：

```text
REMAINS OPEN
```

批准 DR-P31-02 的架构设计，不等于自动批准零费率 Journal，不等于关闭 `DR-M1A2-002`，不等于授权真实资金、真实 Provider 或生产变更。

## 2. 当前权威证据链问题

公开购买页默认链路：

```text
createOrder → mockPay
```

源码事实：

- `createOrder` 只写 `customer_order`、`order_item`、`order_access`。
- `mockPay` 只 CAS 订单为 paid 并确保 `delivery_entitlement`。
- 不调用 Quote、Cart、Checkout Attempt、PaymentIntake、OrderSettlementLedgerAdapter。
- 不产生 `quote`、`checkout_attempt`、`guest_order_trust_anchor`、`order_fulfillment_bridge`、`financial_event`、`journal`。
- `refund.service.ts` 因缺 `quoteSnapshot` 或 `originalJournalId` 稳定返回：
  ```text
  REFUND_AUTHORITATIVE_EVIDENCE_MISSING / HTTP 422
  ```
- 这是 Phase 2 批准的 fail-closed 语义，不是简单 bug。

现有完整权威链路为：

```text
Cart
  → Quote
  → POST /buyer/checkout
      → gcos_quote_order_finalize（签名不改）
      → checkout_attempt
      → customer_order / order_item / order_access
      → guest_order_trust_anchor
      → order_fulfillment_bridge
  → PaymentIntakeService.ingest
  → OrderSettlementLedgerAdapter.markPaidOnce
      → order CAS paid
      → entitlement
      → bridge fulfilled
      → financial_event + POSTED transition
      → audit
```

当前 v1 零费率策略只写 `financial_event`，不产生 journal。

## 3. DR-P31-02 推荐证据链方案

### 3.1 新订单链路

新订单必须进入：

```text
Cart → Quote → Checkout → PaymentIntake → Settlement
```

不得再把 `createOrder → mockPay` 作为默认公开购买路径。

旧路径可保留为明确标记的 legacy mock path，但页面必须显示：

```text
该订单不产生可验证结算证据，不支持退款。
```

### 3.2 订单绑定证据

建议新增订单绑定对象，字段至少包括：

```text
tenant_id
order_id
order_item_id
quote_id
checkout_attempt_id
financial_event_id
journal_id
evidence_sha256
policy_version
created_at
```

约束：

- 唯一约束 `(tenant_id, order_id)`。
- 同一 tenant、quote、checkout attempt、financial event、journal 必须一致。
- `journal.reversal_of_journal_id IS NULL` 才可用于退款上下文。
- `evidence_sha256` 由 canonical JSON 计算，不得随机生成。
- binding 写入后不可更新；证据作废应新建后继记录并走明确状态机。
- 旧订单不回填。

### 3.3 后继退款上下文函数

建议新增：

```text
public.gcos_refund_load_order_context_v2(p_tenant_id TEXT, p_order_id TEXT) RETURNS JSONB
```

规则：

1. 先按 `(tenant_id, order_id)` 读取 binding；无 binding → fail-closed。
2. quote 必须存在、属于同 tenant、状态 consumed，并绑定同一 order/checkout attempt。
3. journal 必须存在、未冲正、与 financial_event 关联，金额币种与 quote 快照一致。
4. `evidence_sha256` 与 binding 一致。
5. 返回退款服务所需字段：quoteSnapshot、originalJournalId、buyerRef、items、entitlementId、arOutstandingMinor、fulfillmentSignal。
6. 任一校验失败不得退化到“租户最新 journal”。

### 3.4 同事务写入

`OrderSettlementLedgerAdapter.markPaidOnce` 在获批财务政策前提下，同事务完成：

1. 读取 checkout_attempt + quote + order 可信证据。
2. CAS 订单为 paid。
3. ensure entitlement。
4. advance bridge。
5. 写 financial_event 与 POSTED。
6. 按批准的零费率策略 post journal。
7. 写 binding。
8. 写审计。
9. finalize idempotency。

任一步失败必须整体回滚，不允许“订单 paid 但 binding 缺失”。

## 4. 独立财务政策：FIN-P31-ZERO-JOURNAL-01

### 4.1 必须单独裁决的事项

创始人/财务需明确批准或拒绝：

> Mock 零费率订单是否可以在 Financial Ledger v1 中产生一条仅表达“已验证结算事实”的 journal；该 journal 不代表真实资金到账、不代表 payout、不改变 observation-only v1 的其他策略。

本事项当前状态：

```text
FIN-P31-ZERO-JOURNAL-01: PENDING FOUNDER DECISION
```

### 4.2 未批准时的系统行为

若未批准：

- 不生成 journal。
- 新订单即使走权威 Cart→Quote→Checkout 链路，也不得伪造 journal 以满足退款。
- 退款保持 fail-closed。
- 可采用 DR-P31-02 方案 B：明确显示不可退款。
- 不得把 financial_event 包装成 journal。
- 不得使用 `"0"*64` 或随机 digest。

### 4.3 批准后的约束

若批准：

- journal 金额来自 consumed Quote 的已验证快照。
- 费用为 0，policy version 固定。
- journal 与 financial_event、checkout_attempt、quote、order_id 同事务绑定。
- 不新增钱包、余额、payout、真实 Provider 或真实资金。
- 不关闭 `DR-M1A2-002`。
- 不改 Financial Ledger 冻结语义。

## 5. DR-M1A2-002 约束

当前事实：

- `packages/contracts/src/payment.ts` 与 M1-A.2 契约声明不实现退款事件或费用政策。
- `payment-state-machine.ts` 退款事件 UNSUPPORTED。
- 退款独立通道通过 ADR 批准复用 PAY-008，但不修改 M1-A.2、不关闭 `DR-M1A2-002`。
- v1 强制零费用 observation-only。

本决策包保持：

```text
DR-M1A2-002: REMAINS OPEN
```

退款财务处理不得突破该约束。任何费用、佣金、收入确认或结算政策都必须另案批准。

## 6. DR-P31-04 — UNKNOWN 恢复核验

当前 `resolveUnknown` 只验证 digest 格式和 generation。推荐改为：

1. 当前操作者具备 `platform:refund:resolve`，且仅 OWNER/ADMIN，专用位无 alias。
2. refund 状态为 UNKNOWN，expectedGeneration 匹配。
3. 输入 `evidenceSha256` 等于该 refund 对应 binding 的 digest。
4. binding 的 quote/journal 仍有效且 journal 未冲正。
5. 写 `refund_audit_log`，包含 reasonCode 和 evidence digest。

失败时：

- 不改状态为 SUCCEEDED。
- 不调用 ledger 过账。
- 不撤销 entitlement。
- 推荐保持 `UNKNOWN`；若选择 `NEEDS_REVIEW`，必须先确认 DR-REF 白名单支持。

## 7. 冻结语义

不得修改：

- `packages/contracts/src/payment-state-machine.ts`。
- `payment.ts` / `webhook.ts` / `amount.ts`。
- `gcos_quote_order_finalize` 签名与 intent 白名单。
- 0001–0026 历史 Migration 与权威 V2 控制 SQL。
- 0024 Financial Ledger、0025 Refund Lifecycle 文件文本与函数签名。
- Phase 2 `platform:refund:resolve` 仅 OWNER/ADMIN 权限矩阵。
- `fact.to` 唯一权威出口、DUPLICATE/CONFLICT/UNKNOWN 语义。
- DR-REF 已批准状态机。

通过后继表、后继函数和调用链实现。

## 8. 禁止事项

```text
NO_HISTORICAL_BACKFILL: REQUIRED
NO_FAKE_JOURNAL: REQUIRED
NO_FAKE_DIGEST: REQUIRED
NO_TENANT_LATEST_JOURNAL_FALLBACK: REQUIRED
NO_REAL_PROVIDER: REQUIRED
NO_REAL_FUNDS: REQUIRED
NO_PAYOUT: REQUIRED
NO_FROZEN_SEMANTICS_CHANGE: REQUIRED
```

## 9. 回滚与 fail-closed

- 应用先关闭新购买/退款入口。
- 存在由 binding 支持的退款记录时，Down fail-closed，不删除 binding。
- 已写 financial_event / journal 不自动删除或冲正，除非另有财务批准。
- binding 缺失、journal 冲正、quote 金额不一致、跨租户、跨订单均 fail-closed。
- 重复退款、同 key 不同内容、累计超额保持 Refund R2 既有控制。

## 10. 创始人签署栏

```text
DR-P31-02（退款权威证据链设计）：____________________
FIN-P31-ZERO-JOURNAL-01（独立零费率 Journal 财务政策）：____________________
DR-P31-04（UNKNOWN 权威证据核验）：____________________
DR-M1A2-002 是否维持 OPEN：____________________

签署人：____________________
签署日期：____________________
```

空白表示 `PENDING FOUNDER DECISION`。
