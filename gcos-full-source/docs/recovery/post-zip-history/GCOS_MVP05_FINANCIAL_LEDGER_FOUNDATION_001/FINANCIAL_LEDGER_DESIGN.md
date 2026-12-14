# GCOS MVP-05 财务 Ledger 架构设计

任务编号：`GCOS-MVP05-FINANCIAL-LEDGER-FOUNDATION-001`  
文档状态：DESIGN COMPLETE / SOURCE NOT IMPLEMENTED / DATABASE NOT VERIFIED  
适用基线：PRD v2.2、MVP-05 冻结决策、既有 Order / Quote / FeeCalculator / PAY-SM / PAY-EI 源码  
安全边界：本设计不执行 SQL / Migration，不连接数据库，不修改 PostgreSQL 角色、权限、RLS，不接入真实 Provider，不移动真实资金。

---

## 0. 结论摘要

本设计把 GCOS 财务 Ledger 定义为**审计性子账（auditing subledger）**，而不是钱包、托管账户、银行账户、电子货币账户或商户可提现余额账本。

Ledger 只记录三类事实：

1. **交易经济金额**：Order / Quote / FeeLine 中经冻结的金额与费率快照。
2. **Provider 实际资金事件**：Provider payment / refund / dispute / settlement / payout / reserve / negative balance 的可信事实与引用。
3. **GCOS 合同费用收入**：买家平台服务费、商户订单抽成、SaaS 订阅费、资源服务费，以及对应的退款、冲回、调整与对账差异。

商户商品本金仅作为 Provider 回报事实的 **memo observation** 记录，不进入 GCOS 可支配资产、负债或收入分录，不形成 `merchant withdrawable balance`。

系统不得把订单状态直接等同财务入账状态。订单 `paid`、`payment_failed`、`refunded` 等状态只是业务状态；财务入账必须由可信财务事件、幂等键、会计映射版本和借贷平衡分录共同决定。

---

## 1. 设计依据与边界

### 1.1 PRD v2.2 依据

| 来源 | 约束 |
|---|---|
| 附录 F.4 | Checkout eligibility、Quote freeze、Order creation、Payment initiation、Fee and finance events 分阶段执行；不得把预估值当现金结算事实。 |
| 附录 F.5 | 买家平台服务费、商户抽成、支付处理费、FX、商户本金必须分别记录；商户本金只保存 Provider reference 与核对记录。 |
| 附录 F.6 | Provider settlement / payout 状态必须由 Provider API/report 证明；`available` 不是 GCOS 自算余额。 |
| 附录 F.7 | 退款、争议、reserve、negative balance 的责任和事实必须来自合同/Provider，不能人工修改 Provider 事实或账本历史。 |
| 附录 F.11 | GCOS 子账记录交易经济金额、Provider 实际资金事件、GCOS 合同费用收入；禁止算出商户可提现本金。 |
| 附录 F.12 | Webhook 签名、时间窗、防重放、原文持久化、快速 ACK、异步处理；API / Webhook / 对账文件三方校验，冲突进入 reconciliation case。 |
| 附录 G | Creator Payout Center 只是 Provider 状态展示入口，不是 GCOS 钱包或无条件付款承诺。 |
| 附录 E2 | 退款与费用冲回矩阵；不得创建未成功退款的账务分录。 |
| 附录 E3 | 金额使用整数 minor units 或 Decimal；禁止 IEEE-754；零位/两位/三位小数币种均需测试。 |
| FEE-001~006 | 四类收入独立建模；费率版本化；退款冲回使用反向分录；重复退款不重复冲回。 |
| PAY-004~012 | 本地 PaymentIntent 只能由可信 Provider 事实更新；重复事件幂等；金额币种不匹配进入 unknown_review；迟到成功禁止自动履约。 |
| FIN-001~003 | 不可变事件账本、收入确认记录、三方对账；更正采用 reversal / adjustment，不 UPDATE/DELETE 已记账记录。 |

完整表格证据见同目录：

- `PRD_TABLE_F5_FEES.json`
- `PRD_TABLE_SETTLEMENT_STATUS.json`
- `PRD_TABLE_REFUND_DISPUTE.json`
- `PRD_TABLE_F11_LEDGER.json`
- `PRD_TABLE_FIN_LEDGER_NOTE.json`
- `PRD_TABLE_REFUND_MATRIX.json`

### 1.2 源码事实基线

| 模块 | 当前事实 | 对 Ledger 的影响 |
|---|---|---|
| `packages/shared/src/fee-calculator.ts` | BigInt + bps + floor；金额上限 `2^53-1`；`computeQuoteAmounts` 维护五项金额关系；REGION→GLOBAL 回退且不叠加；未审批币种 fail closed。 | Ledger 必须复用同一金额精度和 fee policy snapshot，禁止自行重新计算费率。 |
| `apps/api/src/quote/quote.service.ts` | Quote 保存 buyer fee、merchant commission、buyer payable、merchant net；当前 fee 为 0 skeleton；Quote TTL 30 分钟。 | Ledger 应读取 Quote 快照而非客户端金额；费用为 0 时允许“无费用线”。 |
| `infrastructure/db/0013_quote_fee.sql` | `quote`、`fee_line`、`fee_policy_*`、`approved_currency`；RLS ENABLE + FORCE；DEFINER 固定 search_path；`gcos_app` 权限受控。 | 新 Ledger 沿用相同安全模式，不修改 0013。 |
| `apps/api/src/order/order.service.ts` | 订单状态单一 `customer_order.status`；`derivePaymentStatus` 只是展示别名；mockPay 直接改订单 paid 并创建 entitlement。 | Ledger 不得从订单状态推导付款事实；必须独立记录可信事件。 |
| `packages/contracts/src/payment-state-machine.ts` | 纯 reducer；`fact.to` 唯一权威出口；`CANDIDATE` 不是履约授权；DEC-003-1 冲突保留首次摘要。 | Ledger 只消费 APPLIED + succeeded + CANDIDATE 的权威事实，不参与状态机内部逻辑。 |
| `apps/api/src/payment-intake/payment-intake.service.ts` | expected evidence 必须从本地可信源获取；UNKNOWN 不作成功/失败；settlement 独立于 PAY-EI。 | Ledger posting 应与可信 settlement 绑定，不得由原始事件自证。 |
| `apps/api/src/payment-intake/integration/order-settlement.adapter.ts` | guarded CAS 将订单改为 paid，创建 entitlement，推进 bridge；明确不写 ledger。 | 后续实现需新增受控 LedgerPostingPort；建议与订单状态 CAS 同事务。 |

---

## 2. 账户模型（Chart of Accounts）

### 2.1 账户属性

账户是平台级配置，不属于任何租户；账户本身不持有商户本金。每个账户至少包含：

| 字段 | 含义 |
|---|---|
| `account_id` | ULID，不可变。 |
| `code` | 稳定科目编码，如 `4000-BUYER-FEE-REV`。 |
| `name` | 可读名称。 |
| `account_type` | `ASSET` / `LIABILITY` / `EQUITY` / `REVENUE` / `CONTRA_REVENUE` / `EXPENSE` / `CLEARING` / `MEMO_OBSERVATION`。 |
| `normal_balance` | `DEBIT` / `CREDIT` / `NONE`。 |
| `currency_behavior` | `PER_CURRENCY`；余额按币种分别汇总，禁止跨币种净额。 |
| `posting_enabled` | `MEMO_OBSERVATION` 必须为 false，不能进入借贷分录。 |
| `requires_reason` | 调整、冲回、对账差异类账户必须提供原因。 |
| `status` | `DRAFT` / `ENABLED` / `DISABLED` / `HISTORY`。 |
| `effective_from` / `effective_to` | 版本有效期。 |
| `policy_version` | 账户映射策略版本。 |

### 2.2 初始账户集（实施草案，需 Finance 确认）

| 编码 | 名称 | 类型 | 正常余额 | 用途 |
|---|---|---|---|---|
| `1200-BUYER-FEE-AR` | 买家平台服务费应收 | ASSET | DEBIT | 费用已赚取但尚未收到 Provider 现金事实时确认。 |
| `1210-MERCH-COMM-AR` | 商户订单抽成应收 | ASSET | DEBIT | 商户合同费用的应计，不代表占有商户本金。 |
| `1300-GCOS-CASH-CLEARING` | GCOS 自有资金清算 | CLEARING | DEBIT | 仅记录 GCOS 自有费用实际收款；不得记录商户本金。 |
| `1400-PROVIDER-FEE-AR` | Provider 费用追偿/调整应收 | ASSET | DEBIT | Provider 费用按合同可向他方追偿时。 |
| `2000-PROVIDER-FEE-AP` | Provider 费用应付/应计 | LIABILITY | CREDIT | GCOS 承担的 processing/refund/dispute/FX 费用。 |
| `2100-RECON-SUSPENSE` | 对账差异暂挂 | CLEARING | CREDIT | Provider 差异、未解释差额；必须绑定 reconciliation case。 |
| `2200-TAX-PAYABLE` | 税费应付（条件启用） | LIABILITY | CREDIT | 仅在合同及政策明确 GCOS 收取/代缴时启用。 |
| `2300-DISPUTE-LOSS-PAYABLE` | 争议损失应计 | LIABILITY | CREDIT | GCOS 按合同承担争议损失时。 |
| `3000-EQUITY-LEDGER-ADJ` | 账本调整权益 | EQUITY | CREDIT | 历史重大更正且无法归入损益时；需双人审批。 |
| `4000-BUYER-FEE-REV` | 买家平台服务费收入 | REVENUE | CREDIT | FEE-002 对应收入。 |
| `4010-MERCH-COMM-REV` | 商户订单抽成收入 | REVENUE | CREDIT | FEE-003 对应收入。 |
| `4020-SAAS-REV` | SaaS 订阅收入 | REVENUE | CREDIT | 与订单退款分离。 |
| `4030-RESOURCE-REV` | 资源服务收入 | REVENUE | CREDIT | 与订单退款分离。 |
| `4100-BUYER-FEE-CONTRA` | 买家服务费冲回 | CONTRA_REVENUE | DEBIT | 退款、取消、政策冲回。 |
| `4110-MERCH-COMM-CONTRA` | 商户抽成冲回 | CONTRA_REVENUE | DEBIT | 退款、履约取消、合同冲回。 |
| `4120-SAAS-RESOURCE-CONTRA` | SaaS/资源费冲回 | CONTRA_REVENUE | DEBIT | 订阅/资源账单调整，不与订单退款混同。 |
| `5000-PROVIDER-PROCESSING-FEE` | Provider 处理费 | EXPENSE | DEBIT | GCOS 承担的支付处理费。 |
| `5010-PROVIDER-REFUND-FEE` | Provider 退款手续费 | EXPENSE | DEBIT | GCOS 承担的退款手续费。 |
| `5020-PROVIDER-DISPUTE-FEE` | Provider 争议费 | EXPENSE | DEBIT | chargeback / dispute fee。 |
| `5030-FX-COST-ROUNDING` | FX 成本与舍入差额 | EXPENSE | DEBIT | GCOS 承担的 FX 成本或舍入差额。 |
| `6000-RECON-DIFFERENCE` | 对账差异损益 | EXPENSE / REVENUE | 可配置 | 经审批后的差异关闭分录。 |
| `9000-MERCHANT-PROCEEDS-OBS` | 商户 proceeds 观察 | MEMO_OBSERVATION | NONE | 仅记录 Provider 报表事实；禁止入借贷分录、禁止形成余额。 |
| `9010-SETTLEMENT-OBS` | Provider 结算观察 | MEMO_OBSERVATION | NONE | payout / settlement 状态与金额事实。 |
| `9020-RESERVE-OBS` | reserve / hold 观察 | MEMO_OBSERVATION | NONE | Provider reserve、rolling reserve、negative balance 事实。 |

`MEMO_OBSERVATION` 账户不参与借贷平衡；其记录位于 `financial_event.payload` 与 `financial_observation` 表。设计和实现中必须明令禁止把这类账户写入 `journal_line`。

### 2.3 账户映射策略

`public.account_mapping_policy` 表定义事件类型、费用承担方、业务状态到借贷科目的映射，属于平台配置，租户会话不得直接访问。要求：

- 版本化、可追溯、maker-checker 审批后生效；历史版本通过版本和生效时间共存，不得覆盖。
- 生效时间之后的新事件使用新版本；历史分录锁定原版本。
- 未命中唯一策略时 fail closed，进入 `NEEDS_REVIEW`，禁止默认记账。
- 国家、税法、Provider 合同为硬约束，优先级高于 GCOS 商业费率。

---

## 3. 事件、凭证与分录模型

### 3.1 分层

```text
Quote / FeeCalculator / Order / PAY-SM / PAY-EI / Provider Report
        │
        ▼
financial_event（不可变事实层）
        │  idempotency + first digest + source evidence
        ▼
journal（不可变凭证层）
        │
        ▼
journal_line（借贷分录层）
        │
        ▼
balance projection / reconciliation / audit（只读或受控写入）
```

### 3.2 `financial_event`

必填语义：

- `event_id`：ULID，内部唯一。
- `tenant_id`：租户事件必填；平台级事件使用 `owner_scope = PLATFORM` 且 `tenant_id = NULL`。
- `event_type`：如 `ORDER_CREATED_UNPAID`、`PAYMENT_SUCCEEDED`、`REFUND_SUCCEEDED`、`PROVIDER_FEE_OBSERVED`、`SETTLEMENT_OBSERVED`、`RECONCILIATION_RESOLVED`。
- `source_domain`：`ORDER` / `PAYMENT` / `REFUND` / `PROVIDER` / `SETTLEMENT` / `FEE` / `RECONCILIATION`。
- `external_reference`：Provider event / refund / payout / settlement report line 的可信引用。
- `idempotency_scope` + `idempotency_key` + `request_hash`：同 scope、租户和键且同摘要为重复；同键不同摘要为冲突。平台事件的 tenant 槽位以空字符串参与唯一索引，避免 PostgreSQL 对 NULL 不冲突导致平台级重复。
- `first_digest`：首次内容摘要，冲突时不得覆盖。
- `amount_minor` / `currency`：事件主金额；跨币种另存 `source_currency`、`settlement_currency`、`fx_rate`、`fx_provider`、`fx_timestamp`、`rounding_delta`。
- `effective_at` / `recorded_at`：业务生效时间与系统记录时间分离。
- `policy_version`：`account_mapping_policy` 版本。
- `recorded_state`：记录时不可变初始状态，取 `OBSERVED` / `NEEDS_REVIEW`。当前状态不得就地更新，而是由 append-only `financial_event_state_transition` 推导，状态取 `OBSERVED` / `POSTED` / `REVERSED` / `SUPERSEDED` / `CANCELLED` / `NEEDS_REVIEW`。
- `payload_sha256`：脱敏后的事件载荷摘要。

### 3.3 `journal`

- `journal_id`：ULID。
- `journal_type`：`PAYMENT_CAPTURE` / `REFUND` / `FEE_REVERSAL` / `PROVIDER_FEE` / `RECONCILIATION_ADJUSTMENT` / `MANUAL_CORRECTION`。
- `currency`：单一币种。
- `business_date`、`posted_at`。
- `source_event_id`：外部事件引用。
- `reverses_journal_id`：冲回凭证引用；冲回凭证本身不可再被就地修改。
- `idempotency_key`：与 source event 一起构成唯一约束。
- `journal_digest`：凭证摘要，便于审计与 SHA 证据链。

凭证一旦写入，禁止 UPDATE / DELETE。更正只能通过新的 reversal / adjustment journal。

### 3.4 `journal_line`

- `line_id`、`journal_id`、`line_no`。
- `account_id`。
- `direction`：`DEBIT` / `CREDIT`。
- `amount_minor`：正整数；禁止 0 或负数行。
- `currency`：必须与 `journal.currency` 相同。
- `fee_type` / `tax_code` / `memo` / `source_reference`。
- 约束：同一 journal 内，按币种 `sum(debit) = sum(credit)`；多币种分别平衡，不跨币种净额。

### 3.5 幂等与冲突

`financial_idempotency` 表：

- 唯一键：`(scope, COALESCE(tenant_id, ''), idempotency_key)`；租户事件的 tenant 为 ULID，平台事件 tenant 为 NULL 并折算为空字符串。不得依赖 PostgreSQL 对多个 NULL 不去重的默认行为。
- 同键同 `request_hash`：返回 `DUPLICATE_NOOP` 与首次 journal id，不新增分录。
- 同键不同 `request_hash`：返回 `FINANCIAL_IDEMPOTENCY_CONFLICT`，事件进入 `NEEDS_REVIEW`，保留首次摘要，写告警，不记账。
- 冲突处理与 DEC-003-1 对齐：首次摘要不可变、不自动恢复、不生成履约或资金副作用。

建议幂等键语法：

| 场景 | 幂等键 |
|---|---|
| 订单未付款观察 | `order:{tenant_id}:{order_id}:UNPAID_OBSERVATION` |
| 支付成功入账 | `payment:{tenant_id}:{payment_intent_id}:{external_event_id}:{digest}` |
| 退款成功 | `refund:{tenant_id}:{refund_id}:{provider_refund_reference}:{status}` |
| 费用行 | `fee:{tenant_id}:{quote_id}:{fee_type}:{policy_version}` |
| Provider 结算报告 | `settlement:{provider}:{batch_id}:{file_sha256}` |
| 对账调整 | `reconciliation:{case_id}:{resolution_id}` |

### 3.6 事件状态转换

`financial_event` 是事实记录，受不可变 guard 保护，禁止 UPDATE/DELETE。运行期状态变化写入独立的 `financial_event_state_transition` 表：

- 每行包含 `event_id`、`state`、`reason_code`、`evidence_ref`、`recorded_at`。
- 同一 `event_id + state` 只允许一次，防止重复转换；未知或非法转换由 DEFINER 函数 fail closed。
- 当前状态由最新有效转换推导；报表不得依赖就地更新的 `state` 字段。
- 状态转换表同样 append-only，并纳入审计链。

---

## 4. Reversal 与 Adjustment

1. 原始 journal / journal_line 永不更新或删除。
2. 冲回创建新的 `journal_type = FEE_REVERSAL` 或 `REFUND` 凭证，并写入 `reverses_journal_id`。
3. 全额冲回按原分录逐行反向；部分冲回按审批金额和分摊基数计算。
4. 累计冲回不得超过原始可冲回金额；数据库用唯一约束/部分约束配合应用层校验，应用必须给出 `REVERSAL_LIMIT_EXCEEDED`。
5. 冲回原因、审批人、政策版本、Provider 事实引用必须写入 `financial_audit_log`。
6. 拒绝的退款、失败的退款、超时的退款不得创建冲回分录；超时按 UNKNOWN 恢复流程处理。
7. 错误入账的更正不得删除差异历史；通过 adjustment journal 保留“原分录—冲回—更正”完整链路。

---

## 5. 币种与金额精度

- 内部金额统一使用整数 `minor units`，以 `BIGINT` 存储，并沿用冻结上限 `<= 9007199254740991`（2^53-1）。
- 禁止 IEEE-754 浮点数参与金额计算。
- 百分比费用使用整数 basis points，计算规则为 BigInt 乘法后整除（非负整数下等同 floor）。
- 每一币种独立平衡；不得用汇率把不同币种分录相抵。
- `pricing_currency`、`display_currency`、`transaction_currency`、`settlement_currency` 分开保存。
- 若 Provider settlement currency 与 transaction currency 不同，必须以 Provider report / API 事实记录 FX；未获批时进入 reconciliation case，不得自动折算入账。
- 零位、两位、三位小数币种都要进入源码测试与 PG16 测试矩阵。

---

## 6. 租户隔离与平台账户边界

### 6.1 数据分区

- 租户事件、凭证、分录：`owner_scope = TENANT` 且 `tenant_id NOT NULL`。
- 平台级事件、汇总、账户映射、Provider 报告批次：`owner_scope = PLATFORM` 且 `tenant_id = NULL`。
- 租户会话绝不能读取 `owner_scope = PLATFORM` 行；RLS 策略默认只放行 `tenant_id = gcos_tenant_id()`。
- 平台财务读取平台行必须通过受控 DEFINER 函数或平台权限门禁，不能依赖 `BYPASSRLS`。

### 6.2 RLS 设计

对 `financial_event`、`financial_event_state_transition`、`journal`、`journal_line`、`reconciliation_case`、`financial_observation`、`financial_operation`、`ledger_recovery_task`、`financial_audit_log` 等含租户数据的表：

```sql
ALTER TABLE ... ENABLE  ROW LEVEL SECURITY;
ALTER TABLE ... FORCE   ROW LEVEL SECURITY;

CREATE POLICY ..._tenant_isolation ON ...
  USING (owner_scope = 'TENANT' AND tenant_id = gcos_tenant_id())
  WITH CHECK (owner_scope = 'TENANT' AND tenant_id = gcos_tenant_id());
```

平台配置表（账户、映射策略、settlement batch）无 tenant RLS，但 `gcos_app` 无直接 DML；平台财务操作通过 DEFINER 与 maker-checker 审计。

### 6.3 权限边界

| 角色 / 主体 | 允许 | 禁止 |
|---|---|---|
| `gcos_app` | 通过 DEFINER 提交财务事件；读取租户可见 journal 视图 | 直接 UPDATE/DELETE journal/journal_line；读取平台级账户配置；跨租户读取 |
| 租户 Finance | 查看本租户费用、退款、Provider 观察与对账摘要 | 发起 GCOS 自有资金付款；查看商户可提现余额；修改账本 |
| Platform Finance | 查看平台收入子账、Provider 事件、对账案例 | 单独发布国家政策/费率；单人修改已发布映射 |
| DEFINER 函数 | 在固定 search_path 下校验租户、平衡分录、写入不可变表 | 接受客户端 tenant_id 作为唯一依据；调用外部网络；修改冻结表 |
| 平台 Owner / Approver | maker-checker 审批账户映射、重大冲回、对账关闭 | 覆盖 Provider 事实、删除历史 |

---

## 7. 审计与证据链

`financial_audit_log` 为 append-only，记录：

- actor、role、tenant scope、request id、actor token hash（不记录明文 token）。
- action：`EVENT_RECORDED` / `JOURNAL_POSTED` / `JOURNAL_REVERSED` / `RECONCILIATION_OPENED` / `RECONCILIATION_RESOLVED` / `POLICY_CHANGED`。
- target table / target id / before digest / after digest。
- reason code、policy version、evidence refs、recorded_at。
- 告警和失败尝试也记录；禁止因成功而删除失败历史。

不可变保护：

- `journal`、`journal_line`、`financial_event`、`financial_event_state_transition`、`financial_audit_log` 使用 BEFORE UPDATE/DELETE guard trigger，拒绝更新或删除。
- 对账 case 可以状态推进，但关闭证据与历史版本不可删除。
- `account_mapping_policy` 与 Chart of Accounts 配置通过新增版本生效；历史版本保留，旧版本不可 UPDATE/DELETE。

---

## 8. 失败恢复

### 8.1 事务结果模型

沿用 PAY-EI 的结果语义：

- `NOT_STARTED`
- `IN_PROGRESS`
- `CONFIRMED_COMMITTED`
- `CONFIRMED_ROLLED_BACK`
- `UNKNOWN`

`UNKNOWN` 不得视为成功或失败。必须新建连接/事务，以权威源（Provider retrieve、provider event inbox、journal 表）核验。

### 8.2 场景处理

| 场景 | 处理 |
|---|---|
| 重复事件 | 同键同摘要 → DUPLICATE_NOOP，不新增 journal。 |
| 冲突事件 | 同键不同摘要 → FINANCIAL_IDEMPOTENCY_CONFLICT，保留首次摘要，state=NEEDS_REVIEW，告警，不记账。 |
| 分录不平衡 | 整个 posting 事务回滚；记录失败审计；不生成半张凭证。 |
| Provider timeout | 先 retrieve 原 reference；不得新建 payment/refund 请求。 |
| UNKNOWN 提交 | 写 `financial_operation` UNKNOWN 与 recovery task；新连接核验；不得盲目冲正。 |
| Worker 崩溃 | lease + generation fencing；重放相同 idempotency key；不会重复记账。 |
| 退款失败 | 不生成冲回；只更新退款尝试观察。 |
| 迟到成功 | 进入人工审核，不自动履约、不自动入账；财务政策确认后再决定履约或退款。 |
| 对账差异 | 打开 reconciliation case；未审批不得自动调整。 |

---

## 9. 对账模型

### 9.1 三方来源

1. GCOS 内部账：financial_event + journal。
2. Provider API / Webhook：payment、refund、dispute、payout 事件。
3. Provider settlement report：批次文件、报表行、金额、币种、reference。

三者冲突时进入 reconciliation case，不允许自动忽略或人工删除差异历史。

### 9.2 匹配维度

- amount minor + currency。
- merchant reference / order reference。
- Provider external transaction id / refund id / payout id。
- 状态与时间窗口。
- fee / FX / reserve / adjustment 分解。

### 9.3 差异关闭

- 必须填写 reason code、owner、evidence refs、SLA、审批记录。
- 关闭差异如产生入账影响，创建 reconciliation adjustment journal。
- 平台差异不得记入商户本金余额；商户本金差异仅更新 memo observation。

---

## 10. 与现有模块的集成

### 10.1 数据流

```text
FeeCalculator / Quote
  → quote fee snapshot（零费用也可）
  → Checkout attempt 绑定 order + local paymentIntentId
  → PAY-EI 接收 Provider 事件
  → PAY-SM reducePayment：仅 fact.to=succeeded 且 fulfillment_signal=CANDIDATE 可进入后续
  → OrderSettlementAdapter guarded CAS：order paid + entitlement + bridge
  → LedgerPostingPort：同事务写入 payment captured journal
  → Provider settlement/refund/dispute report
  → financial observation + reconciliation case
```

### 10.2 关键规则

- Ledger 不修改 PAY-SM reducer，不新增 PaymentState，不改 `fact.to` 权威出口。
- Ledger 不接受事件自带 expected evidence 自证；金额、币种、订单引用来自 Quote/Order 可信快照。
- Ledger posting 的触发点是 Provider 权威成功事实和受控 settlement adapter，而不是浏览器返回、订单状态或 Webhook 请求 200。
- 当前 `customer_order.amount_minor` 的 OPEN-2 映射尚未最终确认；实现前必须由决策确认 Ledger 使用 Quote 的哪个金额字段作为可信基数。
- 费率当前为零 skeleton；Ledger 设计支持零费用（无费用分录），不自行启用费率。

### 10.3 建议事务边界

推荐方案：**支付成功/退款成功的财务分录与对应订单履约 CAS 同事务提交**。

- 支付成功：订单 CAS 到 paid、entitlement、bridge、ledger journal 在同一数据库事务中完成。
- 任一环节失败，整个事务回滚；PAY-EI operation 记录 side effect 为 REJECTED / DEFERRED，由 recovery worker 重试。
- Provider settlement report、对账差异等外部事实导入使用独立事务和 reconciliation case，不与订单履约强绑定。

该方案避免“订单已 paid 但收入未入账”的长期不一致；代价是需要修改当前 `OrderSettlementAdapter` 以调用 LedgerPostingPort。此修改不属于本设计授权范围，后续实施需单独授权。

---

## 11. 冻结冲突与未决项

| 编号 | 冲突/缺口 | 影响 | 最小决策请求 |
|---|---|---|---|
| DR-FL-001 | 当前订单只有单一 `status`，无独立 payment/refund/dispute status。 | Ledger 不能依赖订单状态推导财务事实；PRD 全量状态模型仍未闭合。 | 是否在未来 Migration 增加独立状态字段；Ledger 本阶段先独立建模。 |
| DR-FL-002 | Quote fee 当前为 0，fee policy 表为空，真实费率未激活。 | 无费用收入分录；设计仍可验证零费用路径。 | 是否批准激活任何费用政策；未批准前保持零费用。 |
| DR-FL-003 | OPEN-2：`customer_order.amount_minor` 与 Quote 五项金额映射未最终确认。 | 支付入账基数可能不一致。 | 确认 Ledger 以 Quote 的 `product_amount_minor` / `buyer_payable_total_minor` 中哪一个作为可信基数。 |
| DR-FL-004 | Provider fee、refund fee、reserve、negative balance 会计归属需合同确认。 | 影响 expense / payable / memo observation 映射。 | 在 Provider 合同与 Finance 政策确认前，仅记录 observation，不入 expense。 |
| DR-FL-005 | 需新建财务 owner 角色与 DEFINER 函数权限。 | 当前任务禁止修改角色/权限。 | 实施阶段授权新建最小权限角色与函数 grant。 |
| DR-FL-006 | Migration 编号与 V2 Ledger 注册需确认。 | 0023 当前为 UP；0024 尚未注册。 | 实施阶段确认使用 0024 并按 V2 Ledger 正式执行。 |
| DR-FL-007 | 0016–0022 在当前隔离库 NOT CURRENT，E2E 运行态仍阻断。 | Ledger 运行态和端到端验证无法在本任务执行。 | 创始人裁决 `DECISION_REQUEST_RUNTIME_SCHEMA_BASELINE_001.md` 的 A/B/C。 |
| DR-FL-008 | 账户映射策略、收入确认时点、费用承担方尚未由 Finance 批准。 | 生产账务科目不得由工程默认值猜测；未命中时必须 fail closed。 | Finance 批准 `account_mapping_policy` 初版；批准前仅允许零费用、纯 observation 的测试路径。 |
| DR-FL-009 | 部分退款分摊基数、舍入模式和累计冲回上限的数据库级强制方式需确认。 | 影响能否防止累计退款超过原费用收入。 | 确认按交易币种、按费用类型分别累计，并由 DEFINER 在行锁下校验；未确认前禁止启用部分退款生产入账。 |
| DR-FL-010 | PAY-EI 与 Ledger/Order 是否共用同一数据库事务需要实施授权。 | 跨事务会导致订单已 paid 但收入未入账的中间态。 | 批准采用推荐方案：Order CAS + entitlement + bridge + Ledger posting 同事务；否则必须定义补偿流程和恢复 SLA。 |

详细决策请求见 `RISK_AND_DECISION_REQUESTS.md`。

---

## 12. 本设计明确不做什么

- 不创建钱包、充值、提现、内部转账或商户可提现余额。
- 不把商户商品本金计入 GCOS 营收。
- 不把 Provider `available` 状态换算为 GCOS 自有余额。
- 不把订单状态等同财务入账状态。
- 不把 Webhook 请求成功、Provider API 200、客户端 success query 视为资金到账。
- 不修改冻结的 0001–0023 Migration、V2 Ledger 控制文件或历史基线。
- 不在本任务执行 SQL、Migration、数据库连接、角色/权限/RLS 变更。
- 不宣称商业发布就绪。

---

## 13. 状态分层

| 层次 | 状态 |
|---|---|
| 设计 | COMPLETE — 本文件及配套矩阵/实施准备已交付。 |
| 源码 | NOT IMPLEMENTED — 本任务未授权源码实现。 |
| 数据库运行态 | NOT VERIFIED — 本任务未连接数据库、未执行 Migration。 |
| Provider / 真实资金 | NOT CONNECTED — Mock/Sandbox 之外的真实资金未授权。 |
| 商业发布 | NOT READY |
