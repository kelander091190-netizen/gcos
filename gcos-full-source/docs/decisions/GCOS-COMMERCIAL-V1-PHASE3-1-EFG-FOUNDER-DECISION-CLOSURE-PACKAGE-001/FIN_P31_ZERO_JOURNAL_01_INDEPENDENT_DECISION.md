# FIN-P31-ZERO-JOURNAL-01 — 独立财务政策决策页

任务编号：`GCOS-COMMERCIAL-V1-PHASE3-1-E-FINANCIAL-POLICY-FINALIZATION-AND-IMPLEMENTATION-READINESS-001`

原决策包任务编号：`GCOS-COMMERCIAL-V1-PHASE3-1-EFG-FOUNDER-DECISION-CLOSURE-PACKAGE-001`

决策编号：`FIN-P31-ZERO-JOURNAL-01`

文档状态：

```text
FOUNDER DECISION: APPROVED — REJECT JOURNAL IN LEDGER V1
FORMAL SIGNATURE: PENDING — 以创始人实际签署为准
SEPARATE FINANCIAL POLICY REQUIRED
DR-M1A2-002: REMAINS OPEN
LEDGER_V1_MOCK_ONLY_JOURNAL_FEASIBILITY: BLOCKED
IMPLEMENTATION AUTHORIZATION: NOT GRANTED
```

本页是独立财务裁决页，不是实施授权页。创始人已在任务 `GCOS-COMMERCIAL-V1-PHASE3-1-E-FOUNDER-DECISION-001` 中批准拒绝 Ledger v1 的 `MOCK_ONLY` Journal；该裁决以创始人实际签署为准。批准 `DR-P31-02` 的退款权威证据链架构不等于关闭 `DR-M1A2-002`、不等于授权费用、收入确认、钱包、余额、payout、真实 Provider 或真实资金。本页未补造任何创始人签署日期、批准记录或签名；签署栏仍为空。

---

## 1. 当前状态与原始证据

| 项目 | 内容 |
|---|---|
| 当前状态 | `APPROVED — REJECT JOURNAL IN LEDGER V1`；正式签署 `PENDING` |
| 原始决策文档 | `docs/decisions/GCOS-COMMERCIAL-V1-PHASE3-1-UNIFIED-FOUNDER-DECISION-PACKAGE-001/FOUNDER_DECISION_MATRIX.md` §3 |
| 详细背景 | `docs/decisions/GCOS-COMMERCIAL-V1-PHASE3-1-UNIFIED-FOUNDER-DECISION-PACKAGE-001/REFUND_EVIDENCE_AND_FINANCIAL_POLICY_DECISION.md` §2–§4 |
| 当前源码基线 | `apps/api/src/financial-ledger/adapters/order-settlement-ledger.adapter.ts`、`apps/api/src/financial-ledger/domain/*`、`apps/api/src/financial-ledger/services/*`、`infrastructure/db/0024_financial_ledger.sql`、`infrastructure/db/0025_refund_lifecycle.sql`、`infrastructure/db/0026_commercial_v1_operations.sql` |
| 技术现状 | v1 支付结算只写 `financial_event`、POSTED 转换和 `financial_observation`；`postPaymentCaptured()` 明确返回 `OBSERVED_ONLY, journalId: null` |
| 关联决策 | `DR-P31-02`（退款权威证据链）、`DR-P31-04`（UNKNOWN 恢复）、`DR-M1A2-002`（费用/佣金/收入确认/结算政策，仍 OPEN） |
| 签署栏 | 裁决语义已由创始人统一裁决消息登记；签署栏仍为空，不补造签名或日期 |

---

## 2. 需要创始人裁决的业务问题

> Mock 零费率订单是否可以在当前 Financial Ledger v1 中产生一条 Journal，并声明该 Journal 仅表达“经过验证的 Mock 支付事件”，而不代表真实资金到账、真实结算、商户应收款、可提现余额、平台收入或 payout？

该问题必须在本次决策中冻结业务边界：

- 不启用钱包、余额、费用、佣金、收入确认或真实结算。
- 不关闭 `DR-M1A2-002`。
- 不授权真实 Provider、真实资金或生产财务操作。
- 不修改 PAY-SM / PAY-EI / Ledger v1 / Refund R2 既有冻结语义。
- 不得为了让退款通过而伪造 Journal、digest 或结算事实。

---

## 3. 财务语义补充条款（强制条款）

### 3.1 Journal 的业务性质

若未来批准生成任何与 Mock 支付事件相关的 Journal，其业务性质必须被严格限定为：

```text
MOCK_ONLY / VERIFIED_MOCK_PAYMENT_EVENT_ONLY
```

并且必须同时明确：

| 禁止语义 | 必须说明 |
|---|---|
| 真实资金到账 | Journal 不代表真实 Provider 资金到账，不代表银行入账，不代表清算资金可得 |
| 真实结算 | Journal 不代表真实结算完成，不代表 Provider settlement 文件已核验 |
| 商户应收款 / 可提现余额 | Journal 不代表商户应收款，不产生商户可提现金额，不进入 payout 计算 |
| 平台收入 | Journal 不代表平台收入；平台费用为 0 且费用政策未批准 |
| payout | Journal 不触发、不支持、不授权任何 payout |
| 钱包 / 余额 / 费用 / 佣金 / 收入确认 | 全部不启用；`DR-M1A2-002` 继续 OPEN |
| MOCK_ONLY 识别属性 | 所有相关记录必须具有明确、可机器校验的 `MOCK_ONLY` 识别属性；不能只靠 memo、注释或人工约定 |

当前结论：**现有 Ledger v1 没有 `MOCK_ONLY` 事实模式字段，也没有账户级 Mock/Real 隔离属性，因此不能安全承载上述语义。**

### 3.2 金额规则

若未来在获批的 Ledger 扩展中实现 Mock-only Journal：

1. 订单金额必须来自已消费且经过验证的 Quote 快照。
2. 平台费用必须为 0，policy version 固定。
3. 零费率不代表订单金额为 0；订单金额仍为 consumed Quote 的 `buyerPayableTotalMinor` 或退款语境下的 `productAmountMinor`，以权威上下文为准。
4. 不允许自行构造金额、伪造 Journal、伪造 digest、伪造结算事实。
5. 不允许把 `financial_event` 简单包装为 Journal。
6. 不允许使用 `"0"*64`、随机 digest 或任何非 canonical JSON 推导的 digest。

当前源码证据：

- `apps/api/src/financial-ledger/adapters/order-settlement-ledger.adapter.ts` 从 `checkout_attempt + customer_order + quote` 读取可信快照，并校验 `q.status='consumed'` 与 `q.consumed_order_id=o.id`。
- `apps/api/src/financial-ledger/domain/policy.ts` 的 `resolveV1PostingPolicy()` 仅在费用为 0 且 policy version 匹配时返回 `ZERO_FEE_OBSERVATION_ONLY`。
- 该策略的语义是 observation-only，不是 Journal 授权。

### 3.3 Journal 账户语义

必须基于当前账户模型给出明确结论。当前 `0024_financial_ledger.sql` 与 `apps/api/src/financial-ledger/domain/account.ts` 显示：

| 账户类别 | 现有账户示例 | postable | 业务语义 | 是否可用于 MOCK_ONLY Journal |
|---|---|---:|---|---|
| 真实 ASSET / AR | `1200-BUYER-FEE-AR`、`1210-MERCH-COMM-AR` | 是 | 应收 / 收入相关真实会计语义 | 否；会声称真实应收款 |
| 真实 CLEARING | `1300-GCOS-CASH-CLEARING` | 是 | 现金清算 | 否；会声称真实资金清算 |
| 真实 REVENUE / CONTRA_REVENUE | `4000-*`、`4100-*` | 是 | 平台收入 / 冲销收入 | 否；会声称收入确认 |
| Provider 费用 AP / EXPENSE | `2000-*`、`5000-*` 等 | 否 | 真实 Provider 费用语义 | 否；且不可过账 |
| MEMO_OBSERVATION | `9000-*`、`9010-*`、`9020-*` | 否 | observation-only | 否；数据库约束禁止进入 `journal_line` |

现有约束证据：

- `0024_financial_ledger.sql` 的 `financial_account_memo_no_posting_chk` 强制 `MEMO_OBSERVATION => posting_enabled=false`。
- `0024_financial_ledger.sql` 的 `gcos_financial_post_journal()` 只接受 `status='ENABLED' AND posting_enabled=TRUE` 的账户。
- `apps/api/src/financial-ledger/domain/journal.ts` 的 `assertJournalBalanced()` 要求至少两行、正数金额、借方=贷方、账户必须 postable。
- `0024_financial_ledger.sql` 的 `gcos_financial_record_observation()` 和 `financial_observation_memo_chk` 要求 observation 账户以 `9` 开头。
- `journal`、`journal_line`、`financial_event` 均无 `fact_mode`、`mock_only` 或等价字段；`journal_type` 与 `memo` 是自由文本，不是强制隔离属性。

逐项回答：

1. **借方账户是什么？** 推荐方案下无借方账户，因为不生成 Journal。当前任何可过账借方账户都会表达真实 AR、真实清算或真实费用语义，不能安全承载 `MOCK_ONLY`。
2. **贷方账户是什么？** 推荐方案下无贷方账户，因为不生成 Journal。当前任何可过账贷方账户都会表达真实收入、真实负债或真实清算语义，不能安全承载 `MOCK_ONLY`。
3. **两个账户各自代表什么业务含义？** 推荐方案不创建借贷两行；替代证据以 `financial_event + financial_observation + MOCK_ONLY_ORDER_BINDING` 表示“已验证 Mock 支付事件”，不进入双重记账分录。
4. **是否会进入真实财务余额或财务报表？** 推荐方案不写 `journal`/`journal_line`，因此不进入任何基于 Journal 的余额、收入、应收、清算或报表统计。
5. **如何保证 Mock-only 记录与真实 Provider 记录隔离？** 通过新的 `MOCK_ONLY_ORDER_BINDING` 作为唯一权威退款入口，记录显式 `fact_mode='MOCK_ONLY'`、`evidence_sha256`、source IDs 与 policy version；退款上下文只接受 binding，不接受最新 journal / 最近事件 / 模糊匹配。真实 Provider 事件不得写入该 binding，除非未来另案批准带 `fact_mode` 的 Ledger 扩展。
6. **是否满足现有双重记账及不可变性约束？** 不写 Journal 即不强行把 Mock 事实伪装成平衡分录；`financial_event` 与 `financial_observation` 已有 immutability trigger；binding 的后继 Migration 必须 append-only、唯一 `(tenant_id, order_id)`、不可更新。
7. **不得随意创建账户或绕过不变量。** 本决策不允许为通过退款校验而随手新增可过账账户，也不允许绕过 `assertJournalBalanced()`、`gcos_financial_post_journal()` 或 immutability guard。

结论：**现有账户模型不能安全表达 `MOCK_ONLY` Journal。**

### 3.4 退款约束

若创始人未来另案批准 Ledger v2 扩展并正式授权 Journal 实施，则 Journal 与退款必须满足：

1. Journal 与订单 Binding 一一对应；Binding 唯一键 `(tenant_id, order_id)`。
2. Journal 已冲正或存在任何 reversal journal 时，不得作为有效退款依据。
3. 不允许使用 `tenant_latest_journal`、最近事件、最近 journal 或任何模糊匹配补齐证据。
4. 退款金额和币种必须与权威订单证据、Quote 快照和 binding 完全一致。
5. 继续沿用 Refund R2 的重复退款、累计金额、generation、evidence identity 与 `UNKNOWN` fail-closed 控制。
6. 同事务写入 binding、audit、幂等状态；任一步失败整体回滚。
7. 缺少任何必要证据时 fail-closed，不得自动生成成功、不得自动冲正、不得自动撤销 entitlement。

当前源码风险证据：

- `0025_refund_lifecycle.sql` 的 `gcos_refund_load_order_context()` 在选择 `v_journal_id` 时没有按 `order_id` 过滤，而是 `ORDER BY j.posted_at DESC, j.journal_id DESC LIMIT 1`。这是 `NO_TENANT_LATEST_JOURNAL_FALLBACK` 要禁止的路径。
- `apps/api/src/refund/services/refund-ledger-integration.service.ts` 只有在 `originalJournalId` 是合法 ULID 时才允许进入 ledger posting；否则返回 `REFUND_AUTHORITATIVE_EVIDENCE_MISSING`。
- `apps/api/src/refund/refund.service.ts` 在请求退款时检查 `quoteSnapshot` 与 `originalJournalId`，缺失时返回 422。

### 3.5 明确保留的决策状态

本次修订不改变以下状态：

```text
FIN-P31-ZERO-JOURNAL-01: APPROVED — REJECT JOURNAL IN LEDGER V1
DR-M1A2-002: REMAINS OPEN
REAL_PROVIDER: NOT_AUTHORIZED
REAL_FUNDS: NOT_AUTHORIZED
PRODUCTION_FINANCIAL_OPERATION: NOT_AUTHORIZED
WALLET: NOT_AUTHORIZED
BALANCE: NOT_AUTHORIZED
PAYOUT: NOT_AUTHORIZED
PAY-SM: FROZEN
PAY-EI: FROZEN
LEDGER_V1: FROZEN
REFUND_R2: FROZEN
FOUNDER_SIGNATURE: PENDING — NOT_FORGED
IMPLEMENTATION_AUTHORIZATION: NOT_GRANTED
```

决策页仍明确区分：

- `FOUNDER DECISION: APPROVED`：创始人已登记 D-1 裁决，以实际签署为准。
- `FORMAL SIGNATURE: PENDING`：签署栏仍为空，不补造签名或日期。
- `IMPLEMENTATION AUTHORIZATION: NOT GRANTED`：批准财务政策不等于授权源码、Migration、SQL、DB 写入或 PG16。
- 其他历史已批准事项不因本页扩大范围。

---

## 4. Ledger v1 技术可行性结论

| 项 | 结论 | 源码证据 |
|---|---|---|
| A. 现有 Ledger 是否可以安全表达 `MOCK_ONLY` Journal？ | **否 / BLOCKED** | `journal`/`journal_line`/`financial_event` 无 `fact_mode`；`MEMO_OBSERVATION` 不可 postable；所有 postable 账户均为真实会计语义 |
| B. 如果可以，最小改动是什么？ | 不适用 | 现有 v1 不满足前提，不能给“最小改动即通过”的结论 |
| C. 如果不可以，缺少什么必要能力？ | 缺少事实模式字段、账户级 Mock/Real 属性、受限 posting 函数、统计隔离视图/函数、退款 binding 替代路径 | `0024_financial_ledger.sql`、`domain/account.ts`、`domain/journal.ts`、`0026` platform journal list |
| D. 是否需要新账户、新表、新函数或新 Migration？ | 若未来坚持 Journal：需要一套 Ledger v2 扩展，至少包含事实模式、账户隔离、受限 posting、统计排除、binding；本任务只允许设计，不允许创建 | 当前最高 Migration 仍为 0026；Registry seed 到 0022，后继扩展到 0026；0027/0028 不存在 |
| E. 是否能在同一事务完成 financial_event、Journal、order binding、evidence_sha256、audit、幂等？ | 技术上可设计同事务，但在缺少 Mock/Real 隔离能力时不得实施 | `OrderSettlementLedgerAdapter.ClientSettlementTransaction` 已在同一 `PoolClient` 完成 order CAS、entitlement、bridge、financial_event、transition、idempotency、audit |
| F. 是否能确保 Mock-only 不进入真实余额、可提现金额、平台收入、真实结算统计？ | 当前不能；因此不得生成 Journal | 无 `fact_mode`、无统计隔离；`journal_type` 与 `memo` 非强制过滤条件 |

**最终可行性判定：**

```text
LEDGER_V1_MOCK_ONLY_JOURNAL_FEASIBILITY: BLOCKED
MOCK_ONLY_JOURNAL_IN_V1: NOT_RECOMMENDED
FORCED_JOURNAL_TO_PASS_REFUND: PROHIBITED
```

---

## 5. 唯一推荐裁决

**创始人裁决：REJECT JOURNAL IN LEDGER V1（以实际签署为准）。**

当前唯一获批准的财务边界是：

```text
不修改 0024 Journal 语义；
不在 0024 journal / journal_line 中写入 Mock-only Journal；
不新增随手创建的“假账户”；
采用 MOCK_ONLY_ORDER_BINDING + FinancialEvent + FinancialObservation 作为权威退款证据模型。
```

该方案的业务含义：

- 明确声明 `MOCK_ONLY`。
- 以已验证 Quote、Checkout Attempt、Payment Event、FinancialEvent 和 canonical digest 组成订单级 binding。
- 退款只读取 binding，不读取 `tenant_latest_journal`。
- 旧订单无 binding，仍返回 `REFUND_AUTHORITATIVE_EVIDENCE_MISSING / 422`。
- 不生成 Journal，也不声称具备真实结算或财务过账能力。

如果创始人坚持必须在当前退款能力中使用 Journal，则必须先另案批准并完成 Ledger v2 能力：

```text
fact_mode / mock_only 字段
账户级 Mock/Real 隔离属性
受限 post_mock_journal 函数
统计与报表排除视图
Binding 与 Journal 一一对应的不可变约束
```

在这些能力完成并通过独立 PG16 验收前，不得生成 Journal。

---

## 6. 不批准 Journal 时的系统行为

```text
FIN_POLICY_APPROVED_REJECT_JOURNAL:
  NO_JOURNAL: REQUIRED
  NO_FAKE_FINANCIAL_EVENT_AS_JOURNAL: REQUIRED
  NO_RANDOM_DIGEST: REQUIRED
  NO_BACKFILL: REQUIRED
  REFUND: FAIL_CLOSED_WITHOUT_AUTHORITATIVE_BINDING
  LEGACY_ORDER: NOT_REFUNDABLE_WITH_EXPLICIT_NOTICE
  NEW_ORDER_WITH_BINDING: DESIGN_APPROVED / IMPLEMENTATION_NOT_AUTHORIZED
```

不得为了让退款通过而伪造 journal、digest 或结算事实。

---

## 7. 是否需要独立实施授权

是。即使批准本页的推荐裁决，也仍需：

1. `DR-P31-02` 设计裁决；
2. 替代证据模型或未来 Ledger v2 的明确财务政策裁决；
3. E 源码实施授权；
4. E Migration / 隔离 PG16 授权；
5. H Runtime Acceptance 授权；
6. POLICY-004 前置正式完整备份。

不得自动扩展到 F、G、真实 Provider、真实资金、真实身份资料或生产部署。

---

## 8. 创始人签署栏

创始人统一裁决消息 `GCOS-COMMERCIAL-V1-PHASE3-1-E-FOUNDER-DECISION-001` 已登记 D-1：`APPROVED — REJECT JOURNAL IN LEDGER V1`。以下签署栏仍为空，最终以创始人实际签署为准；本页不补造签名或日期。

```text
裁决：APPROVED（REJECT JOURNAL IN LEDGER V1）— 已登记，签署待补

若修改后批准，请写明修改点：
____________________________________________________________________

确认 DR-M1A2-002 继续 OPEN：是（创始人 D-1 保留事项）

确认当前 Ledger v1 不生成 Mock-only Journal：是（创始人 D-1 裁决）

签署人：____________________
签署日期：____________________
```

签署栏为空表示 `FORMAL SIGNATURE: PENDING`；不表示政策仍待裁决。
