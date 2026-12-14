# GCOS MVP-05 财务 Ledger 最终设计

任务编号：`GCOS-MVP05-FINANCIAL-LEDGER-DESIGN-FINALIZATION-002`  
唯一基础：`GCOS-MVP05-FINANCIAL-LEDGER-FOUNDATION-001`  
文档状态：FINAL DESIGN COMPLETE / SOURCE NOT IMPLEMENTED / DATABASE NOT VERIFIED  
边界：本文件是 BASE-001 的最终收敛版，不创建新架构，不修改冻结支付/订单设计。

---

## 0. 最终结论

GCOS 财务 Ledger 是**审计性子账**，用于记录：

1. Quote / FeeCalculator 冻结的交易经济金额。
2. Provider 实际资金事件及其引用与摘要。
3. GCOS 合同费用收入、冲回、调整与对账差异。

它不是钱包、托管账户、银行账户、电子货币账户或商户可提现余额账。商户商品本金只允许作为 `MEMO_OBSERVATION` 记录，不进入 GCOS 资产、负债或收入分录，不形成商户可提现余额。

订单 `paid` 只代表业务支付状态，不代表财务入账完成，也不代表收入确认完成。

---

## 1. 范围、基线与冻结边界

### 1.1 唯一基础

本设计只继承并细化以下 BASE-001 文件：

- `FINANCIAL_LEDGER_DESIGN.md`
- `BUSINESS_POSTING_MATRIX.md`
- `SOURCE_IMPLEMENTATION_PLAN.md`
- `MIGRATION_DRAFT_0024_FINANCIAL_LEDGER.sql`
- `MIGRATION_DRAFT_0024_FINANCIAL_LEDGER.down.sql`
- `RISK_AND_DECISION_REQUESTS.md`

原始文件保留，不覆盖、不删除。

### 1.2 不可改变项

- PAY-SM 冻结 reducer、payment.ts、webhook.ts、amount.ts、order.service.ts 的冻结语义。
- `fact.to` 是唯一权威状态出口。
- `CANDIDATE` 是履约候选事实，不是无条件履约授权。
- DEC-003-1：同一 `external_event_id` 不同内容进入 `needs_review`，首次摘要不可变，不履约。
- PAY-EI FIX-012：UNKNOWN 必须新连接/新事务权威核验。
- 0001–0023 Migration、V2 Ledger 控制文件与历史基线。
- 真实 Provider、真实资金、退款与结算的授权边界。

---

## 2. 金额基数与一致性校验

### 2.1 唯一财务金额基数

`QuoteFinancialSnapshot` 是唯一财务金额基数：

```text
P0 = product_amount_minor
B0 = buyer_platform_fee_minor
M0 = merchant_commission_minor
T0 = buyer_payable_total_minor
N0 = merchant_net_amount_minor
pricing_currency
transaction_currency
fee_policy_version
quote_hash
```

冻结快照必须满足：

```text
P0 + B0 = T0
P0 - M0 = N0
pricing_currency = transaction_currency
```

任何客户端金额、订单展示金额、Provider 事件金额、结算报表金额均不得单独作为入账基数。

### 2.2 一致性校验

| 校验项 | 规则 | 失败处理 |
|---|---|---|
| Quote / Order / Attempt 绑定 | checkout attempt、order、quote tenant 一致，attempt 状态 succeeded。 | `EVIDENCE_MISMATCH` / `NEEDS_REVIEW` |
| 金额 | trusted expected evidence.amount = `T0`。 | 不记账、不履约 |
| 币种 | expected evidence.currency = `transaction_currency`。 | 不记账、不履约 |
| Provider captured | Provider 金额与 expected evidence 一致；gross/fee/net 分解必须来自 Finance 批准的映射，不得用差额推算收入。 | `NEEDS_REVIEW` |
| Settlement currency | 可与 transaction currency 不同，但只能写 observation + FX evidence，不跨币种净额。 | `NEEDS_REVIEW` |
| Refund | 累计退款不得超过 `P0`；费用冲回按累计目标算法。 | `REVERSAL_LIMIT_EXCEEDED` / `NEEDS_REVIEW` |
| 摘要 | 同键同摘要 DUPLICATE_NOOP；同键不同摘要 CONFLICT，首次摘要不可变。 | 不记账、不履约 |

---

## 3. Chart of Accounts 最终边界

账户体系沿用 BASE-001。关键账户：

| 编码 | 用途 | 限制 |
|---|---|---|
| `1200-BUYER-FEE-AR` | 买家平台服务费应收 | 只有在应收未清偿时才可贷记冲回。 |
| `1210-MERCH-COMM-AR` | 商户抽成应收 | 只有在应收未清偿时才可贷记冲回。 |
| `1300-GCOS-CASH-CLEARING` | GCOS 自有费用资金清算 | 只记录 GCOS 自有费用实际收款/退款，不记录商户本金。 |
| `2000-PROVIDER-FEE-AP` | Provider 费用应付/应计 | 仅在 Finance 政策命中时启用。 |
| `4000/4010` | 买家服务费 / 商户抽成收入 | 收入确认必须满足合同履约义务与 Finance policy。 |
| `4100/4110` | 收入冲回 | 只冲回已确认收入，按原分录和资金事实确定对方科目。 |
| `5000/5010/5020/5030` | Provider 费用 | v1 不启用，只 observation。 |
| `9000/9010/9020` | memo observation | 禁止进入 `journal_line`。 |

### 3.1 应收清偿状态

必须为每个原始费用 journal 维护以下可审计状态：

```text
original_journal_id
currency
B0 / M0
ar_settled_amount
ar_outstanding = original_fee_amount - ar_settled_amount
cash_collected_amount
provider_settlement_reference
```

`ar_settled_amount` 只能由 Provider 权威收款事实增加，不能由订单 `paid` 增加。

冲回时：

```text
if ar_outstanding >= delta:
    credit original AR
else:
    do not credit original AR
    post against cash clearing / provider settlement receivable according to Provider fact
```

若 `ar_outstanding` 未知，fail closed。

---

## 4. 事件、凭证与分录模型

沿用 BASE-001 分层：

```text
Quote / FeeCalculator / Order / PAY-SM / PAY-EI / Provider Report
        → financial_event
        → financial_event_state_transition
        → journal
        → journal_line
        → balance projection / reconciliation / audit
```

核心不变量：

- `financial_event` 不可变，只记录 `recorded_state`。
- 当前状态通过 append-only `financial_event_state_transition` 推导。
- `journal` 与 `journal_line` append-only，更正通过 reversal / adjustment。
- 每条 journal 按单一币种借贷平衡，不跨币种净额。
- `journal_line.amount_minor > 0`，禁止负数和零金额行。
- `MEMO_OBSERVATION` 账户禁止进入 `journal_line`。

---

## 5. 平台级幂等与冲突

幂等唯一键统一使用：

```text
(idempotency_scope, COALESCE(tenant_id, ''), idempotency_key)
```

禁止依赖 PostgreSQL 对多个 NULL 不去重的默认行为。

- 同键同摘要：`DUPLICATE_NOOP`，返回首次 journal。
- 同键不同摘要：`FINANCIAL_IDEMPOTENCY_CONFLICT`，`NEEDS_REVIEW`，保留首次摘要，告警，不记账。
- 冲突不自动恢复、不自动履约、不改变 Provider 事实。
- 平台事件 tenant 为 NULL，但通过 `COALESCE(tenant_id, '')` 参与唯一索引。

---

## 6. 收入确认边界

### 6.1 基本原则

收入确认不得仅凭订单 `paid` 推导。必须同时满足：

1. Provider 权威支付事实存在且通过一致性校验。
2. GCOS 对应履约义务已完成或按政策确认。
3. Finance 批准的账户映射政策唯一命中。
4. 收入金额来自 Quote 冻结快照。
5. 税务处理已由 Finance 政策界定。

### 6.2 v1 政策

初始 `account_mapping_policy v1` 为零费用与 observation-only：

- `B0 = 0` 且 `M0 = 0`：无费用收入 journal。
- 商户本金、Provider settlement、payout、refund、dispute、reserve、negative balance：只 observation。
- Provider fee：只 observation。
- Tax：DISABLED。
- `B0` 或 `M0 > 0`：v1 不命中，进入 `NEEDS_REVIEW`。

### 6.3 真实收入启用条件

真实平台收入、商户抽成、SaaS、资源费、税务或 Provider fee expense 启用前，必须提供：

- 合同或商业条款引用。
- 收入确认时点。
- 履约义务说明。
- 费用承担方与费率版本。
- 税务处理边界。
- maker-checker 审批与生效时间。

若存在订阅、资源用量、售后支持等未履行义务，应递延至 `SAAS_AR` / `RESOURCE_AR` 或对应 contract liability，不得在 payment capture 时一次性确认。

---

## 7. 退款记账方向

退款分录必须同时考虑：

1. 原始分录。
2. 原应收是否已由 Provider 事实清偿。
3. Provider 是否已实际退款。
4. 退款从商户 proceeds 还是 GCOS 自有资金扣回。
5. 退款是否仅为 observation。

### 7.1 六种必须区分的状态

| 状态 | 账务处理 |
|---|---|
| 原始应收尚未收取 | 冲回原应收：Dr contra revenue / Cr `1200` 或 `1210`。 |
| 原应收已通过 Provider 事实收取 | 不得再贷记原 AR；按资金事实 Cr `1300-GCOS-CASH-CLEARING` 或对应 Provider settlement receivable。 |
| Provider 已经实际退款 | 允许生成冲回 journal，前提是退款成功事实可信且累计目标计算通过。 |
| Provider 退款尚未确认 | 不生成冲回 journal，只写 refund attempt / observation。 |
| Provider 从商户 proceeds 扣回 | 商户本金只写 `9000-MERCHANT-PROCEEDS-OBS`；若扣回中含 GCOS 费用，按费用归属拆分处理。 |
| Provider 从 GCOS 自有资金扣回 | GCOS 费用部分 Dr contra revenue / Cr `1300`；退款手续费按政策 Dr `5010` / Cr `1300` 或 `2000`。 |

### 7.2 禁止事项

- 禁止在原 AR 已清偿后无条件贷记原 AR。
- 禁止用退款 API 200 / pending 作为退款成功事实。
- 禁止把商户本金退款计入 GCOS 收入冲回。
- 禁止在原 journal 上 UPDATE/DELETE。
- 禁止累计退款超过原费用金额。

---

## 8. 累计退款计算

采用累计目标算法：

```text
round_half_up(n, d) = (2*n + d) // (2*d)

if P0 = 0 and (B0 > 0 or M0 > 0): NEEDS_REVIEW

rB_target = min(B0, round_half_up(B0 * Rcum, P0))
rM_target = min(M0, round_half_up(M0 * Rcum, P0))
deltaB = rB_target - rB_prev
deltaM = rM_target - rM_prev
```

累计舍入残差：

```text
rounding_delta_scaled_B = rB_target * P0 - B0 * Rcum
rounding_delta_scaled_M = rM_target * P0 - M0 * Rcum
```

因为每次以累计目标减去已累计值，`sum(delta)` 恒等于目标，不产生逐次舍入漂移。

- `Rcum > P0` 或目标超限：`REVERSAL_LIMIT_EXCEEDED`。
- `delta < 0`：Provider 累计状态回退/乱序，`NEEDS_REVIEW`。
- 统一锁序：`financial_idempotency → financial_reversal_state → financial_event → journal`。
- `financial_reversal_state` 行锁保证并发退款不重复冲回。

---

## 9. 租户隔离、Owner 与 DEFINER

- `gcos_financial_owner`：`NOLOGIN / NOSUPERUSER / NOCREATEDB / NOCREATEROLE / NOREPLICATION / NOBYPASSRLS`。
- 所有新增财务表、序列、函数由该 owner 持有。
- 所有含租户数据表 `ENABLE + FORCE ROW LEVEL SECURITY`。
- 租户策略：`owner_scope = 'TENANT' AND tenant_id = gcos_tenant_id()`。
- 平台行通过 `gcos_financial_platform_visible()` + DEFINER 访问。
- 不允许 `BYPASSRLS`。
- 所有 DEFINER 固定 `search_path = pg_catalog, public, pg_temp`，对象 `public.` 限定，`PUBLIC REVOKE`，最小 GRANT EXECUTE。
- `gcos_app` 无财务不可变表直接 DML，无平台配置直接读取。

---

## 10. 对账与失败恢复

三方对账来源：

1. GCOS 内部 financial_event + journal。
2. Provider API / Webhook。
3. Provider settlement report。

差异进入 `reconciliation_case`，未审批不得自动 adjust。

失败恢复沿用 PAY-EI：

- `NOT_STARTED` / `IN_PROGRESS` / `CONFIRMED_COMMITTED` / `CONFIRMED_ROLLED_BACK` / `UNKNOWN`。
- UNKNOWN 必须新连接/新事务权威核验。
- 不得盲目冲正、补记或重复履约。
- Worker 使用 lease + generation fencing 与相同幂等键重试。

---

## 11. 同事务提交契约

支付成功时，同一数据库事务内完成：

```text
financial_event
order CAS
entitlement
order_fulfillment_bridge
journal + journal_line
financial_event_state_transition
financial_idempotency outcome
financial_audit_log
```

任一失败整体回滚。PAY-EI 将 side effect 记为 REJECTED / DEFERRED，由 recovery worker 同键重试。

UNKNOWN 时按幂等键核验全部对象：

- 全部存在：CONFIRMED_COMMITTED。
- 全部不存在：允许重试。
- 部分存在：Fail-Closed 安全事件，不自动补写。

PAY-SM reducer 与 `fact.to` 语义不改。

---

## 12. PG16 E2E 数据库边界

- 专用隔离 PG16 E2E 数据库用于 Ledger 与 E2E 验证。
- 历史 DOWN 测试库 `gcos_mvp05_rt_down_test` 保持原状，不用于 Ledger E2E。
- 新库必须有独立身份证据、独立 V2 Ledger 状态、独立测试快照。
- 不使用生产数据、真实 Provider 或真实资金。

---

## 13. 最终状态

| 层次 | 状态 |
|---|---|
| 设计 | FINAL COMPLETE |
| 源码 | NOT IMPLEMENTED |
| Migration 0024 | DRAFT ONLY / NOT EXECUTED |
| PostgreSQL 16 运行态 | NOT VERIFIED |
| 真实 Provider / 真实资金 | NOT CONNECTED |
| 商业发布 | NOT READY |
