# 普通 Mock 订单退款权威证据链设计（Phase 3.1 待批准）

任务编号：`GCOS-COMMERCIAL-V1-PHASE3-1-OPERATIONAL-P0-DECISION-001`

状态：`PENDING FOUNDER DECISION`。本文只定义拟议设计，不代表已实施；不得据本文伪造凭证或直接改生产数据。

## 1. 问题定义

当前“普通 Mock 订单”指公开购买页实际走的路径：

```text
/apps/web/src/app/checkout/[slug]/[productId]/page.tsx:35
  createOrder(...)
    ↓
/apps/web/src/app/pay/[orderNo]/page.tsx:47
  mockPay(...)
```

源码事实：

- `apps/api/src/order/order.service.ts:325-349`：`createOrder` 只写 `customer_order`、`order_item`、`order_access`。
- `order.service.ts:390-438`：`mockPay` 只 CAS `customer_order.status='paid'` 并确保 `delivery_entitlement`。
- 不调用 Quote、Cart、Checkout Attempt、PaymentIntake、OrderSettlementLedgerAdapter。
- 不产生 `quote`、`checkout_attempt`、`guest_order_trust_anchor`、`order_fulfillment_bridge`、`financial_event`、`journal`。
- `apps/api/src/refund/refund.service.ts:105-115` 因此稳定返回：
  ```text
  REFUND_AUTHORITATIVE_EVIDENCE_MISSING / HTTP 422
  ```
- 这是 Phase 2 批准的 fail-closed 策略，不是简单 bug。

## 2. 设计目标与非目标

### 目标

1. 让**新产生的 Mock 订单**具备可验证、可追溯、订单绑定的支付/结算证据。
2. 让退款只在证据链完整且金额/币种/Quote hash 一致时进入可执行状态。
3. 让 UNKNOWN 恢复不能凭任意 64 位 hex 触发过账或撤权。
4. 不改 PAY-SM、PAY-EI、DR-REF、Financial Ledger 冻结语义；用后继对象和调用链实现。

### 非目标

- 不接真实 Provider、真实资金、真实退款、结算或 Payout。
- 不新增钱包、余额或资金池。
- 不给历史普通 Mock 订单伪造 quote/journal/digest。
- 不复制 R2 测试夹具中的手工 `financial_event` / `journal` 插入作为生产模式。
- 不修改 0024、0025 的已验收 SQL 文本或函数签名。

## 3. 可复用的权威链路

系统已经存在一条更完整的 Buyer 链路：

```text
Cart
  → Quote
  → POST /buyer/checkout
      → gcos_quote_order_finalize（冻结签名，不改）
      → checkout_attempt
      → customer_order / order_item
      → order_access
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

关键源码：

- `apps/api/src/buyer/buyer-checkout.service.ts:128-142`：D-7 生产入口说明，单事务完成 finalize、order item、access、Trust Anchor、bridge、attempt。
- `buyer-checkout.service.ts:349-405`：`gcos_quote_order_finalize` 与 trust anchor/bridge 写入。
- `apps/api/src/financial-ledger/adapters/order-settlement-ledger.adapter.ts:44-137`：支付成功授予时同事务写订单、权益、bridge、financial_event、审计。
- `order-settlement-ledger.adapter.ts:139-186`：从 `checkout_attempt + customer_order + quote` 读取可信证据。
- `order-settlement-ledger.adapter.ts:100-132`：当前 v1 零费率策略只写 `financial_event`，未写 journal。

## 4. 根因

退款要求：

```text
quoteSnapshot.quoteId 为合法 ULID
originalJournalId 为合法 ULID
```

来源：`apps/api/src/refund/refund.service.ts:105-115`。

但当前有两个断点：

1. **普通下单链路没有 Quote 与 Journal**：路径完全不同。
2. **0025 的 journal 选择不按订单绑定**：
   `infrastructure/db/0025_refund_lifecycle.sql:543-549` 取当前租户最新 `reversal_of_journal_id IS NULL` 的 journal。
   即使租户存在其他订单 journal，也可能被错误归到当前订单。

因此只改查询“按订单找 journal”仍不够；必须先让订单产生可绑定的 journal，并保存明确绑定关系。

## 5. 推荐方案 A — 新订单进入权威链路 + 订单绑定证据

### 5.1 前置财务裁决

创始人/财务需明确批准：

> Mock 零费率订单可以在 Financial Ledger v1 中产生一条**仅表达已验证结算事实**的 journal；该 journal 不代表真实资金到账、不代表 payout、不改变 observation-only v1 的其他策略。

若未批准，则只能采用方案 B（维持 fail-closed），不得自行生成 journal。

### 5.2 前端与 API 调用链调整

公开购买页改为：

```text
商品页
  → Cart / Quote 创建
  → Buyer Checkout（POST /buyer/checkout）
  → Mock 支付事件进入 PaymentIntake（内部受控入口）
  → Settlement adapter 完成订单支付与 financial_event/journal
  → 买家订单页
```

旧 `createOrder → mockPay` 路径：

- 可保留为明确标记的 legacy mock path；
- 但页面必须显示“该订单不产生可验证结算证据，不支持退款”；
- 不得再作为默认公开购买路径。

### 5.3 订单绑定证据表（建议 Migration 0028）

编号仅为建议，实际必须按 Migration Ledger 的下一个合法序号确认。

```sql
CREATE TABLE IF NOT EXISTS public.refund_settlement_evidence_binding (
  tenant_id           CHAR(26) NOT NULL,
  order_id            CHAR(26) NOT NULL,
  order_item_id       CHAR(26),
  quote_id            CHAR(26) NOT NULL,
  checkout_attempt_id CHAR(26) NOT NULL,
  financial_event_id  CHAR(26) NOT NULL,
  journal_id          CHAR(26) NOT NULL,
  evidence_sha256     CHAR(64) NOT NULL,
  policy_version      INT NOT NULL DEFAULT 1,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, order_id)
);
```

约束与边界：

- `journal_id` 关联 `public.journal(journal_id)`；
- `financial_event_id` 关联 `public.financial_event(event_id)`；
- tenant 必须一致；
- `journal.reversal_of_journal_id IS NULL`；
- `evidence_sha256` 由 quote hash、order id、checkout attempt、external event、journal digest 的 canonical JSON 计算；
- 只写权威链路产生的新订单，旧订单不回填。

### 5.4 同事务写入要求

`OrderSettlementLedgerAdapter.markPaidOnce` 在同事务中完成：

1. 读取 `checkout_attempt + quote + order` 可信证据；
2. CAS 订单为 paid；
3. ensure entitlement；
4. advance bridge；
5. 写 financial_event 与 POSTED；
6. 按批准的零费率策略 post journal；
7. 写 binding；
8. 写 audit；
9. finalize idempotency。

任何一步失败必须整体回滚，不能出现“订单已 paid 但 binding 缺失”。

### 5.5 后继退款上下文读取函数

不改 0025 的 `gcos_refund_load_order_context(TEXT, TEXT)`，新增：

```sql
public.gcos_refund_load_order_context_v2(
  p_tenant_id TEXT,
  p_order_id  TEXT
) RETURNS JSONB
```

规则：

1. 先按 `(tenant_id, order_id)` 读取 binding；无 binding → fail-closed。
2. quote 必须存在、属于同 tenant、状态 consumed，并绑定同一 order/checkout attempt。
3. journal 必须存在、未冲正、与 financial_event 关联，金额币种与 quote 快照一致。
4. `evidence_sha256` 与 binding 一致。
5. 返回当前退款服务需要的字段：
   - `quoteSnapshot`
   - `originalJournalId`
   - `buyerRef`
   - `items`
   - `entitlementId`
   - `arOutstandingMinor`
   - `fulfillmentSignal`
6. 任一校验失败返回明确错误或空上下文，禁止退化到“租户最新 journal”。

退款 repository adapter 改为调用 v2；0025 原函数保留兼容。

## 6. UNKNOWN 恢复证据核验（并入 P1）

当前 `apps/api/src/refund/refund.service.ts:367-396` 只验证 digest 格式：

```text
assertEvidenceDigestSafe → /^[a-f0-9]{64}$/
```

拟新增：

```sql
public.gcos_refund_verify_evidence(
  p_token_hash     TEXT,
  p_refund_id      CHAR(26),
  p_evidence_sha256 CHAR(64)
) RETURNS JSONB
```

校验：

- 平台 actor 具备 `platform:refund:resolve`（仅 OWNER/ADMIN，专用位，无 alias）；
- refund 存在且状态为 `UNKNOWN`；
- `expectedGeneration` 在应用层匹配；
- refund 的 `(tenant_id, order_id)` 存在 binding；
- 输入 digest 等于 binding.evidence_sha256；
- binding journal 未冲正；
- 写入 `refund_audit_log` 核验结果。

失败时：

- 不改状态为 SUCCEEDED；
- 不调用 ledger 过账；
- 不撤销 entitlement；
- 推荐保持 `UNKNOWN` 并写失败审计；若选择 `NEEDS_REVIEW`，需确认 DR-REF 白名单已支持。

## 7. 错误与页面语义

| 场景 | 结果 |
|---|---|
| 旧普通 Mock 订单申请退款 | 422 `REFUND_AUTHORITATIVE_EVIDENCE_MISSING`，页面显示不可退款原因 |
| 新权威订单缺 binding | fail-closed，不允许退款 |
| binding journal 已冲正 | fail-closed，进入人工核验 |
| quote 金额与 order 不一致 | fail-closed，写冲突审计 |
| 重复退款同 idempotency key | 幂等返回原记录 |
| 同 key 不同金额/币种/原因 | `REFUND_STATE_CONFLICT` |
| 累计退款超过订单金额或主金额 | `REFUND_NOT_ALLOWED` |
| UNKNOWN 任意 64hex | `REFUND_EVIDENCE_BINDING_MISMATCH`，状态保持 UNKNOWN |

## 8. 数据完整性不变量

1. 一个订单最多一条有效 binding。
2. 一条 binding 只能指向一个 quote、一个 checkout attempt、一个 financial_event、一个 journal。
3. binding 写入后不可更新；如证据作废，应新建后继 binding 并通过状态机处理，不覆盖历史。
4. journal 一旦冲正，binding 不再可用于新退款执行。
5. 退款累计金额不得超过订单金额和 quote 主金额。
6. 所有失败必须留下审计，但不能制造成功凭证。

## 9. 冻结边界确认

不修改：

- PAY-SM（`packages/contracts/src/payment-state-machine.ts`）。
- PAY-EI 的 `fact.to` 唯一权威出口、DUPLICATE/CONFLICT/UNKNOWN 语义。
- `gcos_quote_order_finalize` 签名与 intent 白名单。
- 0001–0026 历史 Migration、权威 V2 控制 SQL。
- 0024 Financial Ledger 与 0025 Refund Lifecycle 文本。
- Phase 2 `platform:refund:resolve` 仅 OWNER/ADMIN 的权限矩阵。

通过后继表、后继函数和调用链实现；需创始人批准 DR-P31-02 与 DR-P31-04。
