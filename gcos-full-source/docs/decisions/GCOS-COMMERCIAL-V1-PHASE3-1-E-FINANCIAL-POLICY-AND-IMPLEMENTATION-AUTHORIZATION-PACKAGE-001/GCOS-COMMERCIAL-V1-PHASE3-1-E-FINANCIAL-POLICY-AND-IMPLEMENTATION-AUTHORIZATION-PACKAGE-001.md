# GCOS Commercial V1 Phase 3.1 — E 财务政策最终化与实施授权包

任务编号：`GCOS-COMMERCIAL-V1-PHASE3-1-E-FINANCIAL-POLICY-FINALIZATION-AND-IMPLEMENTATION-READINESS-001`

包编号：`GCOS-COMMERCIAL-V1-PHASE3-1-E-FINANCIAL-POLICY-AND-IMPLEMENTATION-AUTHORIZATION-PACKAGE-001`

工作区：`E:/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127`

文档性质：

```text
DOCUMENT ONLY / READ-ONLY SOURCE REVIEW / DESIGN ONLY
NOT AN IMPLEMENTATION AUTHORIZATION
NOT A MIGRATION AUTHORIZATION
NOT A PG16 EXECUTION AUTHORIZATION
```

## 0. 最终结论摘要

```text
DOCUMENTATION: PASS
LEDGER FEASIBILITY: BLOCKED
FOUNDER DESIGN DECISIONS: APPROVED — D-1/D-2/D-3, FORMAL SIGNATURE PENDING
E IMPLEMENTATION READINESS: DESIGN APPROVED / IMPLEMENTATION NOT AUTHORIZED
F/G: DESIGN ONLY
SOURCE IMPLEMENTATION: NOT AUTHORIZED
MIGRATION / PG16 EXECUTION: NOT AUTHORIZED
COMMERCIAL RELEASE: NOT READY
```

本次核查基于当前工作区源码，不以历史报告代替源码。结论如下：

1. 创始人已通过 `GCOS-COMMERCIAL-V1-PHASE3-1-E-FOUNDER-DECISION-001` 批准 D-1/D-2/D-3；FIN 独立页签署栏仍空白，正式签署待补。
2. 当前 Financial Ledger v1 **不能**安全表达 `MOCK_ONLY` Journal。可过账账户全部是真实会计语义，观测账户被数据库约束禁止进入 Journal，Journal 表没有事实模式字段，`journal_type`/`memo` 不是强制隔离属性。
3. 获批准的财务边界不是“为退款生成零费率 Journal”，而是：**在 Ledger v1 中不生成 Journal；采用 `MOCK_ONLY_ORDER_BINDING + FinancialEvent + FinancialObservation` 作为权威退款证据模型**。若未来需要 Journal，必须先另案批准 Ledger v2 事实模式能力。
4. E 阶段设计、Migration 设计、PG16 验收设计和授权矩阵已完成到文档级，设计裁决已登记，但仍须独立实施授权和 POLICY-004 前置正式完整备份；实施状态仍为 `NOT AUTHORIZED`。
5. F、G 仅列依赖，不实施。H Runtime Acceptance 未授权。商业发布状态保持 `NOT READY`。

---

## 1. FIN 政策最终修订文本

正式独立页：`docs/decisions/GCOS-COMMERCIAL-V1-PHASE3-1-EFG-FOUNDER-DECISION-CLOSURE-PACKAGE-001/FIN_P31_ZERO_JOURNAL_01_INDEPENDENT_DECISION.md`

本包采用该页作为 FIN 政策最终修订文本，核心条款如下。

### 1.1 当前状态

```text
FIN-P31-ZERO-JOURNAL-01: APPROVED — REJECT JOURNAL IN LEDGER V1
FORMAL SIGNATURE: PENDING — 以创始人实际签署为准
DR-M1A2-002: REMAINS OPEN
LEDGER_V1_MOCK_ONLY_JOURNAL_FEASIBILITY: BLOCKED
IMPLEMENTATION AUTHORIZATION: NOT GRANTED
```

### 1.2 Journal 业务性质

任何未来 Mock-only Journal 只能表达：

```text
MOCK_ONLY / VERIFIED_MOCK_PAYMENT_EVENT_ONLY
```

并必须明确不代表真实资金到账、不代表真实结算、不代表商户应收款或可提现余额、不代表平台收入、不代表 payout；不启用钱包、余额、费用、佣金或收入确认。所有相关记录必须具有明确且可机器校验的 `MOCK_ONLY` 识别属性。

当前 Ledger v1 缺少该识别属性和账户隔离能力，因此推荐不在 v1 中生成 Journal。

### 1.3 金额规则

- 订单金额来自已消费且经过验证的 Quote 快照。
- 平台费用为 0，policy version 固定。
- 零费率不代表订单金额为 0。
- 不允许自行构造金额、伪造 Journal、digest 或结算事实。
- 不允许把 `financial_event` 简单包装为 Journal。
- digest 必须由 canonical JSON 推导；禁止 `"0"*64`、随机值或任意字符串。

### 1.4 账户语义与可行性

当前账户模型：

| 类型 | 现有账户 | postable | 是否可用于 MOCK_ONLY Journal | 原因 |
|---|---|---:|---|---|
| ASSET / AR | `1200-BUYER-FEE-AR`、`1210-MERCH-COMM-AR` | 是 | 否 | 表达真实应收款 |
| CLEARING | `1300-GCOS-CASH-CLEARING` | 是 | 否 | 表达真实现金清算 |
| REVENUE / CONTRA_REVENUE | `4000-*`、`4100-*` | 是 | 否 | 表达平台收入/冲销收入 |
| Provider 费用 | `2000-*`、`5000-*` 等 | 否 | 否 | 不可过账且真实费用语义 |
| MEMO_OBSERVATION | `9000-*`、`9010-*`、`9020-*` | 否 | 否 | 数据库约束禁止进入 Journal |

结论：当前 v1 无可安全用于 `MOCK_ONLY` Journal 的借贷账户对。推荐方案下无借方/贷方账户，因为不生成 Journal。

### 1.5 退款约束

- Ledger v1 下不生成 Journal；Binding 与 FinancialEvent 一一对应，`journal_id=NULL`。
- 若未来另案批准 Ledger v2，Journal 才与订单 Binding 一一对应，冲正后不得作为有效退款依据。
- 不允许 `tenant_latest_journal`、最近事件或模糊匹配。
- 退款金额和币种必须与权威订单证据一致。
- 沿用 Refund R2 重复退款、累计金额、generation、evidence identity 和 `UNKNOWN` fail-closed 控制。
- Binding、audit、幂等状态必须同事务写入。
- 缺少任何必要证据必须 fail-closed。

### 1.6 保留状态

```text
D1_FIN_REJECT_JOURNAL: APPROVED
D2_MOCK_ONLY_ORDER_BINDING: APPROVED
D3_DR_P31_02_BINDING_CHAIN: APPROVED
FORMAL_SIGNATURE: PENDING
DR-M1A2-002: REMAINS OPEN
REAL_PROVIDER: NOT_AUTHORIZED
REAL_FUNDS: NOT_AUTHORIZED
PRODUCTION_FINANCIAL_OPERATION: NOT_AUTHORIZED
WALLET: NOT_AUTHORIZED
BALANCE: NOT_AUTHORIZED
PAYOUT: NOT_AUTHORIZED
PAY-SM / PAY-EI / LEDGER_V1 / REFUND_R2: FROZEN
FOUNDER_SIGNATURE: NOT_FORGED
```

---

## 2. Ledger v1 技术可行性审查

### 2.1 审查证据

| 审查项 | 实际源码路径 | 当前事实 |
|---|---|---|
| 结算适配层 | `apps/api/src/financial-ledger/adapters/order-settlement-ledger.adapter.ts` | `markPaidOnce()` 同事务写 order CAS、entitlement、bridge、`financial_event`、POSTED transition、idempotency、audit；不写 Journal |
| 零费率策略 | `apps/api/src/financial-ledger/domain/policy.ts` | `resolveV1PostingPolicy()` 仅返回 `ZERO_FEE_OBSERVATION_ONLY` 或 `NEEDS_REVIEW` |
| 账户模型 | `apps/api/src/financial-ledger/domain/account.ts` | `assertPostableAccount()` 拒绝 `MEMO_OBSERVATION` 与 `postingEnabled=false` |
| Journal 不变量 | `apps/api/src/financial-ledger/domain/journal.ts` | 至少两行、正数金额、借贷相等、账户 postable、币种一致 |
| Posting 服务 | `apps/api/src/financial-ledger/services/financial-ledger-posting.service.ts` | payment 路径明确返回 `OBSERVED_ONLY, journalId: null` |
| Migration 0024 | `infrastructure/db/0024_financial_ledger.sql` | `financial_account_memo_no_posting_chk`；`gcos_financial_post_journal()` 只接受 postable ENABLED 账户；`financial_observation_memo_chk` 要求 observation 账户 `9%` |
| Migration 0025 | `infrastructure/db/0025_refund_lifecycle.sql` | `gcos_refund_load_order_context()` 取 tenant 最新 Journal，未按 order 过滤 |
| Migration 0026 | `infrastructure/db/0026_commercial_v1_operations.sql` | platform journal list 投影 `journalType` 但无 `fact_mode`；未改变 0024/0025 |
| Refund R2 | `apps/api/src/refund/services/refund-ledger-integration.service.ts`、`apps/api/src/refund/refund.service.ts` | 缺 `quoteSnapshot`/合法 `originalJournalId` 时返回 `REFUND_AUTHORITATIVE_EVIDENCE_MISSING` |

### 2.2 强制问题 A–F

| 问题 | 结论 | 依据 |
|---|---|---|
| A. 现有 Ledger 是否可以安全表达 `MOCK_ONLY` Journal？ | **否 / BLOCKED** | 无可过账 Mock-only 账户；Journal 无事实模式；`journal_type`/`memo` 非强制属性 |
| B. 如果可以，最小改动是什么？ | 不适用 | 前提不成立，不得提供“最小改动通过”的误导结论 |
| C. 如果不可以，缺少什么必要能力？ | 缺少 `fact_mode`/`mock_only` 字段、账户级 Mock/Real 隔离、受限 posting 函数、统计排除视图、订单 binding 替代路径 | 0024 表结构、0026 投影、当前 domain 模型 |
| D. 是否需要新账户、新表、新函数或新 Migration？ | 若未来坚持 Journal，需要 Ledger v2 扩展；本任务只允许设计，不允许创建 | 当前最高 Migration 0026；0027/0028 不存在；Registry 不预设编号 |
| E. 是否能在同一事务完成 financial_event、Journal、binding、digest、audit、幂等？ | 技术上可设计，但当前缺少 Mock/Real 隔离，不得实施 Journal 分支 | `ClientSettlementTransaction` 已同事务完成除 Journal/binding 外的关键步骤 |
| F. 是否能确保 Mock-only 不进入真实余额、可提现金额、平台收入、真实结算统计？ | 当前不能；因此禁止生成 Journal | 无强制过滤字段；所有 postable 账户均为真实会计语义 |

### 2.3 最终判定

```text
LEDGER_V1_MOCK_ONLY_JOURNAL_FEASIBILITY: BLOCKED
MOCK_ONLY_JOURNAL_IN_V1: NOT_RECOMMENDED
FORCED_JOURNAL_TO_PASS_REFUND: PROHIBITED
```

---

## 3. 唯一推荐技术方案

### 3.1 创始人已批准的技术方向

```text
DO_NOT_WRITE_0024_JOURNAL_FOR_MOCK_ONLY_FACTS
USE_MOCK_ONLY_ORDER_BINDING_AS_AUTHORITATIVE_REFUND_EVIDENCE
DESIGN_APPROVED / IMPLEMENTATION_NOT_AUTHORIZED
```

推荐模型：

```text
Cart
→ Quote
→ Checkout
→ PaymentIntake
→ FinancialEvent + FinancialObservation
→ MOCK_ONLY_ORDER_BINDING
→ Refund Context V2
```

该模型：

- 明确声明 `fact_mode='MOCK_ONLY'`。
- 不写 `journal`/`journal_line`。
- 不创建假的 AR、Revenue 或 Cash Clearing 分录。
- 退款只读取订单 binding；不读取 tenant 最新 Journal。
- 旧订单无 binding，继续 `REFUND_AUTHORITATIVE_EVIDENCE_MISSING / 422`。
- 与真实 Provider 记录隔离：真实 Provider 不得写入 `MOCK_ONLY_ORDER_BINDING`；若未来支持，必须另案批准带 `fact_mode` 的 Ledger v2。

### 3.2 未来 Ledger v2 前置能力（本包不授权）

若创始人坚持 Journal 路径，必须先完成：

```text
V2-FACT-MODE-01: journal/financial_event 增加 fact_mode（MOCK_ONLY / REAL）
V2-ACCOUNT-01: financial_account 增加 mock_only 属性与专用账户白名单
V2-POSTING-01: 新增 post_mock_only_journal()，只接受 MOCK_ONLY 账户对
V2-STATS-01: 所有余额、收入、应收、payout、结算统计必须排除 MOCK_ONLY
V2-BINDING-01: Journal 与 binding 一一对应，binding append-only
V2-ACCEPTANCE-01: 独立 PG16 验收证明 MOCK_ONLY 不泄漏到真实统计
```

这些能力不属于当前 E 包，也不得由本包自动授权。

---

## 4. E 阶段源码实施设计（仅设计）

### 4.1 目标链路

```text
公开购买页
  → Cart
  → Quote
  → POST /buyer/checkout
      → gcos_quote_order_finalize（签名和 intent 白名单不变）
      → checkout_attempt
      → customer_order / order_item / order_access
      → guest_order_trust_anchor
      → order_fulfillment_bridge
  → PaymentIntakeService.ingest
  → OrderSettlementLedgerAdapter.markPaidOnce
      → order CAS paid
      → entitlement
      → bridge fulfilled
      → financial_event + POSTED
      → MOCK_ONLY_ORDER_BINDING
      → audit + idempotency
  → Refund Context V2
```

禁止：

- `createOrder → mockPay` 作为默认可退款路径。
- 旧订单回填 binding 或 financial event。
- 手工插入测试夹具到生产/运行态库。
- `tenant_latest_journal` fallback。
- 篡改 `gcos_quote_order_finalize` 签名或 intent 白名单。
- 修改 PAY-SM / PAY-EI / DR-REF 冻结语义。

### 4.2 计划源码文件变更清单

以下为实施授权后计划变更，本任务未修改：

| 文件 | 计划变更 |
|---|---|
| `apps/api/src/order/public-order.controller.ts` | 默认购买入口从 legacy `createOrder/mockPay` 切换到 Cart→Quote→Checkout 编排；保留明确标记的 legacy 路径 |
| `apps/api/src/order/order.service.ts` | 将 legacy `createOrder`/`mockPay` 标记为 `LEGACY_MOCK_NOT_REFUNDABLE`；不得默认进入退款权威链 |
| `apps/api/src/buyer/buyer.controller.ts` | 复用既有 `POST /buyer/checkout`，不新增绕过 Trust Anchor 的入口 |
| `apps/api/src/buyer/buyer-checkout.service.ts` | 确认 checkout 成功后返回可追踪的 quote/checkout/order IDs |
| `apps/api/src/payment-intake/payment-intake.service.ts` | 向 Settlement 传递支付事件权威引用（`l1_key` / `external_event_id` / digest） |
| `apps/api/src/payment-intake/postgres-payment-intake.store.ts` | 只读取既有 `provider_event_inbox`，不新增 Provider 调用 |
| `apps/api/src/financial-ledger/adapters/order-settlement-ledger.adapter.ts` | 在同事务中写 financial_event、observation、binding、audit、idempotency；不写 Journal |
| `apps/api/src/financial-ledger/ports/settlement-transaction.port.ts` | 增加 binding 写入接口；保持既有冻结函数签名不变 |
| 新增 `apps/api/src/order-binding/order-binding.types.ts` | 定义 `MockOnlyOrderBinding`、`fact_mode`、canonical digest 输入 |
| 新增 `apps/api/src/order-binding/postgres-order-binding.repository.ts` | 调用新 DEFINER 函数读写 binding，禁止底表 DML |
| `apps/api/src/refund/refund.service.ts` | 退款请求读取 binding v2；legacy 仍 422；不得因缺 Journal 伪造凭证 |
| `apps/api/src/refund/refund.types.ts` | `RefundOrderContext` 增加 `evidenceMode`、`bindingId`、`paymentEventRef`；`originalJournalId` 在 v2 路径可为空但不进入旧 posting 分支 |
| `apps/api/src/refund/adapters/postgres-refund.repository.ts` | 改调用 `gcos_refund_load_order_context_v2()`；旧函数保留兼容 |
| `apps/api/src/refund/services/refund-ledger-integration.service.ts` | 对 `MOCK_ONLY_EVIDENCE` 分支走 observation-only 结算证明，不调用 Journal posting |
| `apps/api/src/refund/platform-refund.controller.ts` | 不扩展 `platform:refund:resolve` 权限；F 阶段另案授权 |
| `apps/web/src/lib/order-api.ts` | 前端下单调用权威链路；保留 legacy 不可退款提示 |
| 商户/平台订单与退款页面 | 新订单显示权威证据状态；旧订单显示“不产生可验证结算证据，不支持退款” |

### 4.3 Binding 字段与不变量

Binding 表（设计名 `public.order_settlement_evidence_binding`）至少包含：

```text
binding_id            CHAR(26) PK
tenant_id             CHAR(26) NOT NULL
order_id              CHAR(26) NOT NULL
order_item_id         CHAR(26) NOT NULL
quote_id              CHAR(26) NOT NULL
checkout_attempt_id   CHAR(26) NOT NULL
payment_event_id      CHAR(26) NOT NULL
payment_event_ref     TEXT NOT NULL
financial_event_id    CHAR(26) NOT NULL
journal_id            CHAR(26) NULL
fact_mode             TEXT NOT NULL CHECK = 'MOCK_ONLY'
evidence_sha256       CHAR(64) NOT NULL
policy_version        INT NOT NULL
amount_minor          BIGINT NOT NULL
currency              CHAR(3) NOT NULL
status                TEXT NOT NULL CHECK = 'ACTIVE'
created_at            TIMESTAMPTZ NOT NULL
```

硬约束：

- `UNIQUE (tenant_id, order_id)`，每个订单最多一条权威 binding。
- 所有 ID 属于同一 tenant。
- quote 状态必须为 `consumed`，`consumed_order_id = order_id`。
- checkout attempt 必须 `status='succeeded'`，`order_id`/`order_no` 与订单一致。
- payment event 必须属于同 tenant 与 payment intent，且 digest 与 intake 记录一致。
- financial event 必须与订单、金额、币种一致。
- `journal_id` 在当前推荐方案下必须为 NULL；若未来 Ledger v2 启用，必须与 journal 一一对应且未冲正。
- `evidence_sha256` 由 canonical JSON 推导，字段顺序固定，不得随机。
- binding append-only；证据作废必须新建后继 binding 并走明确状态机。
- binding、audit、幂等状态必须同事务。
- 任一校验失败 fail-closed。

Canonical digest 输入（设计）：

```text
factMode
tenantId
orderId
orderItemId
quoteId
quoteHash
checkoutAttemptId
paymentEventId
paymentEventRef
financialEventId
journalId
amountMinor
currency
policyVersion
```

---

## 5. E 阶段 Migration 设计（仅设计）

### 5.1 编号规则

当前事实：

- 文件系统最高 Migration：`0026_commercial_v1_operations.sql` / `.down.sql`。
- V2 权威控制 SQL seed 覆盖 0001–0022；0023–0026 后继扩展分别 step_order 25–28。
- `0027*` / `0028*` 不存在。
- 本包不预设编号；实施授权时以 Registry 重新核对结果为准，预期为下一可用编号但不得硬编码。

### 5.2 Up 设计

1. 创建专用 NOLOGIN / NOSUPERUSER / NOBYPASSRLS / NOINHERIT owner 角色（设计名 `gcos_order_binding_owner`）。
2. 创建 `public.order_settlement_evidence_binding`，owner 为上述角色。
3. 启用 RLS：
   - TENANT 路径要求 `tenant_id = public.gcos_tenant_id()`。
   - 平台读取仅允许专用 DEFINER 函数，不向 `gcos_app` 授予底表 SELECT。
4. 创建 immutability trigger：UPDATE/DELETE 抛 `ORDER_BINDING_IMMUTABLE`。
5. 创建 DEFINER 函数：
   - `gcos_order_binding_insert_v1(p_payload JSONB) RETURNS JSONB`：同事务插入 binding；验证所有引用和 digest。
   - `gcos_order_binding_get_v1(p_tenant_id TEXT, p_order_id TEXT) RETURNS JSONB`：租户内读取。
   - `gcos_refund_load_order_context_v2(p_tenant_id TEXT, p_order_id TEXT) RETURNS JSONB`：binding 优先；无 binding 返回 NULL；不得 fallback。
   - `gcos_order_binding_verify_v1(p_token_hash TEXT, p_tenant_id TEXT, p_order_id TEXT, p_evidence_sha256 TEXT) RETURNS JSONB`：供 F 阶段使用，权限 `platform:refund:resolve`。
6. 精确 GRANT/REVOKE：
   - `gcos_app` 仅获得必要函数 EXECUTE。
   - 不向 PUBLIC 授权。
   - 不给底表 SELECT/UPDATE/DELETE。
7. 不改 0024/0025/0026 文件文本、函数签名、RLS、trigger 或 immutability guard。

### 5.3 Down 设计

- fail-closed：若存在 ACTIVE binding 或引用 binding 的退款记录，Down 拒绝执行。
- 空表状态允许删除新函数、trigger、表和专用 owner 角色。
- 不删除 `financial_event`、`financial_observation`、`journal`、`refund_request` 或历史审计。
- Down 后退款 v2 路径必须不可用，旧路径仍保持 422 fail-closed。

---

## 6. PG16 隔离测试方案

### 6.1 必须验证

| 类别 | 测试 |
|---|---|
| Migration | Up 后结构/RLS/owner/ACL/DEFINER/trigger；Down fail-closed 与空表 Down |
| 正向 | Cart→Quote→Checkout→PaymentIntake→Settlement→binding→refund context 全链路可追踪 |
| Binding | 唯一 `(tenant_id, order_id)`；不可更新；跨 tenant 拒绝；缺字段拒绝 |
| Quote | 非 consumed、跨 tenant、consumed_order_id 不一致 fail-closed |
| Checkout | 非 succeeded、跨 tenant、order 不一致、quote 不一致 fail-closed |
| Payment event | 跨 tenant、payment intent 不一致、digest 不一致、CONFLICT/UNKNOWN 不得作为权威事实 |
| FinancialEvent | 金额、币种、policy version、digest 不一致 fail-closed |
| Journal | 当前推荐方案下 `journal_id=NULL`；不得写 journal；不得使用 tenant 最新 journal |
| Digest | canonical JSON 重算一致；改动任一字段后 verify 失败 |
| 退款 | 新订单按 binding 可进入退款；旧订单 `REFUND_AUTHORITATIVE_EVIDENCE_MISSING / 422` |
| 累计退款 | 沿用 R2：重复退款、同 key 不同内容、累计超额、generation conflict |
| 冲正 | 若未来 Ledger v2 启用，冲正 Journal 不得作为退款依据；当前 v1 不适用但必须断言未误用 |
| 幂等 | 同事务 binding+audit+idempotency；失败整体回滚；无 order paid 但 binding 缺失 |
| 权限 | `platform:refund:resolve` 无 alias；SUPPORT/VIEWER 拒绝；app 无底表 SELECT |
| 数据最小化 | 不输出真实身份资料、文件内容、原始 URL、token、密钥、支付凭证原文 |
| 冻结 SHA | 0001–0026、V2 控制 SQL、PAY-SM/PAY-EI/DR-REF、FROZEN 59 等按当前清单 PASS |
| SKIPPED | 不计 PASS；按实际状态分项报告 |

### 6.2 完整验收矩阵

```text
E_SOURCE_CLOSURE: PASS
E_MIGRATION_UP_DOWN: PASS
E_PG16_RUNTIME_ACCEPTANCE: PASS
NEW_ORDER_AUTHORITATIVE_BINDING: 100% 可追踪
LEGACY_ORDER_REFUND: 422 REFUND_AUTHORITATIVE_EVIDENCE_MISSING
NO_HISTORICAL_BACKFILL: VERIFIED
NO_TENANT_LATEST_JOURNAL_FALLBACK: VERIFIED
NO_FAKE_JOURNAL_OR_DIGEST: VERIFIED
NO_JOURNAL_WRITTEN_IN_V1: VERIFIED
SAME_TRANSACTION_BINDING_AUDIT_IDEMPOTENCY: VERIFIED
FROZEN_SHA: PASS
SKIPPED: NOT_COUNTED_AS_PASS
```

---

## 7. F/G 阶段依赖关系（仅设计）

### 7.1 F — UNKNOWN Refund Recovery

F 必须依赖 E binding，且本包不授权实施。

恢复时核对：

```text
platform:refund:resolve（OWNER/ADMIN，专用位无 alias）
refund.status === UNKNOWN
expectedGeneration 匹配
输入 evidenceSha256 === order binding digest
binding fact_mode === MOCK_ONLY
quote 存在、同 tenant、consumed
payment event 与 checkout/order 一致
financial event 与金额币种一致
journal 状态（当前 v1 应为 NOT_APPLICABLE_NO_JOURNAL；未来 v2 必须未冲正）
金额和币种一致
审计写 reasonCode 与 evidence digest
```

失败时：

```text
KEEP_STATUS: UNKNOWN
NO_AUTO_SUCCESS: REQUIRED
NO_AUTO_REVERSAL: REQUIRED
NO_ENTITLEMENT_REVOCATION: REQUIRED
NO_FAKE_EVIDENCE: REQUIRED
```

不改 PAY-SM / PAY-EI / DR-REF 冻结语义；不扩 DR-REF 状态白名单。

### 7.2 G — Unified Platform Audit

维持既有方案：

```text
SOURCES: PLATFORM / FINANCIAL / REFUND / KYB
IDENTITY: NOT_ENABLED
PERMISSION: platform:audit:read（Phase 2 冻结矩阵）
FUNCTION: gcos_platform_audit_unified_list(...)
CURSOR: (created_at, audit_id, source)
LIMIT: 1..500，超限 fail-closed
```

不得：

- 向 `gcos_app` 授予审计底表 SELECT。
- 新增权限 alias。
- 改 0007/0024/0025/0026 函数签名。
- 提前启用 IDENTITY 来源。
- 输出证件号、出生日期、文件内容、原始 URL、token、密钥或支付凭证原文。

---

## 8. SHA 与冻结文件保护方案

已核对的最新边界证据：

- A-D 最终证据审计：`AD_SHA256.txt` 23/23 OK；`AD_SOURCE_BOUNDARY.log` frozen_checked=132、frozen_pass=132、failures=0。
- Phase 3 最终报告：`PHASE3_SHA256.txt` files 100 / ok 100 / fail 0 / unexpected 0；`PHASE3_FROZEN_BOUNDARY.log` checked=123、pass=123、intentional=13、no_path=1、failures=0。
- 当前备份：`I:/GCOS/_backup_system/CURRENT.json` 指向 `GCOS_BACKUP_20261204_062739`。
- 当前备份报告：SHA PASS、CRC PASS、恢复抽样 12/12 PASS。
- 当前包不创建新正式完整备份，不更新 CURRENT，不删除旧备份。

实施阶段必须：

1. POLICY-004 前置正式完整备份通过后才允许源码变更。
2. 变更前锁定冻结清单 SHA；变更后逐项复核。
3. 不得修改 0001–0026、V2 权威控制 SQL。
4. 不得修改 `packages/contracts/src/payment.ts`、`webhook.ts`、`amount.ts`、`payment-state-machine.ts`。
5. 不得修改 `gcos_quote_order_finalize` 签名或 intent 白名单。
6. 不得修改 PAY-SM / PAY-EI / DR-REF 冻结语义。
7. SKIPPED / PENDING / UNKNOWN 不得写入 PASS。

---

## 9. 实施顺序与依赖

```text
0. 创始人已登记 D-1 FIN-P31-ZERO-JOURNAL-01：REJECT JOURNAL IN LEDGER V1
1. 创始人已登记 D-2/D-3：采用 MOCK_ONLY_ORDER_BINDING 替代证据模型与新订单退款权威链
2. 创始人逐项授权 E 源码（仍未授权）
3. POLICY-004 前置正式完整备份（仅实施阶段）
4. Registry 重新确认下一 Migration 编号
5. 创始人逐项授权 E Migration / 隔离 PG16（仍未授权）
6. E 源码实施
7. E Migration Up/Down 与 PG16 验收
8. F 依赖 E binding，另案授权
9. G 独立裁决和授权，不因 E PASS 自动启动
10. H Runtime Acceptance 分阶段独立授权
```

依赖：

```text
E 的设计裁决已满足：D-1 + D-2 + D-3；实施仍依赖独立授权 + POLICY-004 前置备份
F 依赖 E binding + DR-P31-04 + DR-REF 白名单确认
G 依赖 DR-P31-03/06/08 + 权限矩阵冻结确认
H 不得跨阶段借用 PASS
```

---

## 10. 所需分项创始人授权清单

未勾选即未授权；不得自动扩展。

| 授权项 | 是否授权 | 说明 |
|---|---|---|
| FIN 政策：当前 v1 不生成 Journal | 未授权 / 待裁决 | 推荐 DEFER / REJECT |
| `MOCK_ONLY_ORDER_BINDING` 替代证据模型 | 未授权 / 待裁决 | 若拒绝，E 保持 BLOCKED，退款仍 422 |
| Ledger v2 事实模式能力 | 未授权 / 未设计实施 | 仅在坚持 Journal 时需要另案 |
| E 源码实施 | 未授权 | 见第 4 节文件清单 |
| E Migration 创建/注册 | 未授权 | 编号由 Registry 核实 |
| E 隔离 PG16 执行 | 未授权 | 仅限独立隔离库 |
| F 源码 / Migration / PG16 | 未授权 | 仅设计 |
| G 源码 / Migration / PG16 | 未授权 | 仅设计 |
| H Runtime Acceptance | 未授权 | 分阶段独立验收 |
| 真实 Provider / 真实资金 / 生产部署 | 禁止 | 不在任何当前授权范围内 |

---

## 11. 回滚与风险

### 11.1 回滚

- 应用先关闭新购买/退款入口。
- Down fail-closed：存在 ACTIVE binding 或关联退款时拒绝删除。
- 不删除 `financial_event`、`financial_observation`、`journal`、`refund_request` 或历史审计。
- 不自动冲正任何已有记录。
- 回滚后新订单权威链不可用；旧订单仍 422。

### 11.2 主要风险

| 风险 | 缓解 |
|---|---|
| 被误以为零费率 Journal 可安全表达 Mock 事实 | FIN 页与本包明确 `BLOCKED`；不写 Journal |
| 为通过退款校验伪造凭证 | canonical digest、binding 唯一、immutability、fail-closed |
| 使用 tenant 最新 Journal | 退款 context v2 只读 binding；负向测试覆盖 |
| 旧订单误开放退款 | legacy 路径显式不可退款；无 binding 422 |
| Mock 事实进入真实统计 | 当前不写 Journal；未来 Ledger v2 必须有统计隔离 |
| 权限扩张 | 沿用冻结矩阵；无 alias；无底表 SELECT |
| 未授权实施 | 本包文档级；逐项授权清单空白 |

---

## 12. 创始人签署栏

```text
FIN-P31-ZERO-JOURNAL-01：APPROVED / REJECTED / DEFERRED / 修改后批准：____________
  若修改后批准，请写明：__________________________________________________

DR-P31-02 是否采用 MOCK_ONLY_ORDER_BINDING 替代证据模型：是 / 否 / 修改后批准：____________

Ledger v2 事实模式能力是否另案启动：是 / 否 / 暂缓：____________

E 源码授权：____________  E Migration / PG16 授权：____________
F 源码授权：____________  F Migration / PG16 授权：____________
G 源码授权：____________  G Migration / PG16 授权：____________
H Runtime Acceptance 授权：____________

确认 DR-M1A2-002 继续 OPEN：是 / 否（若否需另案决策）：____________

签署人：____________________
签署日期：____________________
```

空白表示未裁决、未授权。

---

## 13. 最终状态

```text
DOCUMENTATION: PASS
LEDGER FEASIBILITY: BLOCKED
E IMPLEMENTATION READINESS: BLOCKED
F/G: DESIGN ONLY
SOURCE IMPLEMENTATION: NOT AUTHORIZED
MIGRATION / PG16 EXECUTION: NOT AUTHORIZED
COMMERCIAL RELEASE: NOT READY
```
