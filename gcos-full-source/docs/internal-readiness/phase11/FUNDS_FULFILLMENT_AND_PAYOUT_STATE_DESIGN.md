# Phase 11 · 资金、履约及结算状态架构设计

> 文档状态：DESIGN ONLY / 仅内部就绪设计；不实现、不改源码、不改迁移、不改冻结文件、不创建备份。  
> 适用范围：GCOS B 路径（Airwallex Platform Merchant / Connected Account）未来获准后的状态语义设计；当前真实支付、settlement、payout、reserve/hold 能力默认 `DISABLED` / `OPEN_DECISION`。  
> 日期：2026-12-07

## 1. 结论

1. 本设计不新增可落库的“权威资金状态”。业务状态标签只是对现有 Provider 事实、订单/履约事实、退款事实与对账事实的**派生投影**。
2. 只有 Provider 已验证事件、Provider retrieve 结果、Provider settlement/payout report 可表达 Layer 1 资金事实；GCOS 不得用订单状态、业务结算资格或展示文案替代。
3. “Settlement Eligible”只表示 GCOS 业务记录与风控/争议/退款前置条件满足，不表示 Provider 已确认资金 available，也不表示可提现。
4. Payout Requested/Processing/Completed/Failed 必须是 Provider 回报状态的展示映射；未获书面批准前，GCOS 不触发主动 payout，不建立商户余额或提现钱包。
5. 延迟结算只能通过 Provider 合法获准的 reserve / hold / delayed settlement / funds availability 能力实现；若 Airwallex 不支持，GCOS 不得把资金转入总账户或与自有账户混同后自行延迟、转付或代管。

## 2. 三层模型

| 层 | 名称 | 权威来源 | 可表达内容 | 禁止 |
| --- | --- | --- | --- | --- |
| L1 | Provider 权威资金状态 | 验签后的 Webhook、Provider retrieve、Provider settlement/payout report、官方 reserve/hold/availability 字段 | 支付成功/失败、provider settlement status、provider payout status、Provider reported available / on_hold / reserved / negative balance | 不得由 GCOS 自算；不得把 `available` 当 GCOS 可提现余额；`unknown` 不得解释为 committed |
| L2 | GCOS 业务结算资格 | 冻结业务事实的派生计算：payment confirmed、不可逆 Quote/FeeLine 快照、交付完成、无占用退款、无未决争议、对账无未解释差异、Provider 事实无阻断 | 是否可以进入内部结算/展示/客服流程；是否允许继续履约；是否需要人工复核 | 不得改变 L1；不得冻结、扣留、释放或划转第三方本金；不得生成“GCOS 应付商户款” |
| L3 | GCOS 展示信息 | L1 + L2 + 本地读模型 | Provider 来源、同步时间、账户、币种、fact mode、状态定义、预计时间（必须标估计）、Not provided / Unknown | 不得伪装成 L1；不得显示自算 merchant withdrawable balance；缺字段必须不显示或显示 Not provided |

### 2.1 Layer 1：Provider 权威资金状态

当前代码可确认的 L1 支付事实边界：PAY-SM 只产出 `fact.to`，`fulfillment_signal` 仅为 `NONE/CANDIDATE`，`CANDIDATE` 是事实信号而非发货授权（`packages/contracts/src/payment-state-machine.ts:106-118`, `:355-381`）。PAY-EI 持久化 `payment_state`、`payment_operation`、`payment_state_transition_audit`，并明确 UNKNOWN 不被解释为 COMMITTED/ROLLED_BACK（`infrastructure/db/0023_payment_event_intake.sql:104-119`, `:125-145`, `:188-208`）。

Provider settlement/payout 的标准状态 vocabulary 已在 PRD 定义：`not_reported / pending / available / payout_requested / payout_processing / paid / failed / on_hold / reserved / unknown`，同时明确 `available` 不得映射为 GCOS withdrawable wallet（`baseline/m0/01_PRD/GCOS_Core_Product_Production_PRD_v2.2.md:195-209`）。这些是内部 canonical 标准名，不是已取得的 Airwallex 字段映射；未获官方书面证据前一律 `NOT_EXPOSED / NOT_APPROVED`。

多 Provider 扩展时，所有外部引用必须以 `(provider_id, binding_id, external_ref)` 命名空间隔离；退款、拒付/争议、结算回查必须沿原交易绑定定位，不得按“商户 + 金额 + 时间”跨 Provider 合并或重放。`PENDING_PROVIDER_CONFIRMATION` 只表示等待 Provider 权威确认，不等于资金成功、可履约、可结算或可 payout；映射到本设计时只允许落在 `Payment Initiated / Allocation Pending / Observation Period / NEEDS_REVIEW` 等业务/展示语义，不得升级为 `Payment Confirmed`、`Allocation Confirmed` 或 `Settlement Eligible`。

### 2.2 Layer 2：GCOS 业务结算资格

L2 是只读派生门控，输出例如 `ELIGIBLE / NOT_ELIGIBLE / NEEDS_REVIEW / NOT_REPORTED_BY_PROVIDER`。计算输入限定为：

- 支付已确认：PAY-SM `succeeded` 且 `CANDIDATE` 已经由幂等 settlement port 完成 `markPaidOnce`，订单进入 `paid`；仅有 `succeeded` 不等于履约完成。
- 交易证据闭环：存在不可变 Quote/FeeLine 快照与订单绑定；当前 mock 绑定见 `order_settlement_evidence_binding.fact_mode='MOCK_ONLY'`、`status='ACTIVE'`（`infrastructure/db/0027_mock_order_binding.sql:57-114`）。
- 交付闭环：bridge 达到 `fulfilled` 且 entitlement 未 revoked（`infrastructure/db/0021_order_fulfillment_bridge.sql:16-25`, `infrastructure/db/0006_orders_delivery.sql:166-183`）。
- 无阻断：无 OPEN/UNDER_REVIEW 争议占用；无 APPROVED/PROCESSING/UNKNOWN/SUCCEEDED 占用退款（`infrastructure/db/0032_phase7_ops_lifecycle_persistence.sql:16-33`, `infrastructure/db/0025_refund_lifecycle.sql:441-451`）。
- 对账闭环：`settlement_report_batch.status='CLOSED'`，无 OPEN/IN_REVIEW reconciliation case；或明确标记 provider not reported（`infrastructure/db/0024_financial_ledger.sql:446-479`）。

L2 可在 UI 上用于“业务记录已齐备/待核实”，但绝不输出金额型余额，也不触发资金转移。

### 2.3 Layer 3：GCOS 展示信息

所有展示必须携带：`provider`、`providerReference`、`sourceKind`（WEBHOOK/RETRIEVE/REPORT）、`syncedAt`、`accountReference`、`currency`、`statusDefinition`、`factMode`。缺字段显示 `Not provided` / `Unknown`；展示层不得把 `SIMULATED_MOCK_ONLY`、`OBSERVATION_ONLY`、`UNVERIFIED` 渲染为“已到账/可提现”（`apps/api/src/financial-ledger/observation/financial-observation.types.ts:9-25`）。

## 3. 业务状态表

> 表中“业务状态”是本设计用于沟通与读模型的标签，不是新增数据库枚举，不是新的 PAY-SM 状态，也不是 Provider 字段断言。

| 业务状态 | 层次/语义 | Provider 权威映射 | 现有 GCOS 对应 | 进入条件与限制 |
| --- | --- | --- | --- | --- |
| Payment Initiated | L3 业务进度：用户已发起支付，尚无权威成功事实 | Provider `requires_payment/processing` 或等效权威响应 | `checkout_attempt.status='pending'`（`0019_checkout_attempt.sql:34-35`）；PAY-SM `requires_payment/processing`；`customer_order.status='pending_payment'`（`0006_orders_delivery.sql:92-93`） | 只表示“已开始”；不得履约、不得显示商户 proceeds |
| Payment Confirmed | L2/L3：支付成功事实已确认且订单已幂等标记 paid | Provider verified success，PAY-SM `succeeded` + `fulfillment_signal='CANDIDATE'` | `payment_state.state='succeeded'`；`checkout_attempt.status='succeeded'`；`customer_order.status='paid'`；`payment_operation.side_effect_status='FULFILLED'` | `succeeded` 只是支付事实；必须经 settlement port `markPaidOnce` 后才视为可履约；迟到/证据不一致进 `unknown_review/needs_review`，不得确认 |
| Allocation Pending | L2：费用/本金分配证据未闭环 | 未取得 Provider allocation/settlement line；或 Provider `pending` | Quote/FeeLine 不可变快照已存在；`financial_event` 仅有 `PAYMENT_CAPTURED` 观察；`account_mapping_policy.status='OBSERVATION_ONLY'`（`0024_financial_ledger.sql:234-250`） | 不得自算 gross/net proceeds；当前 v1 为 zero-fee + observation-only，journal 仅费用相关且需 Finance 批准映射 |
| Allocation Confirmed | L2/L3：分配事实已由 Provider 报表/事件确认并对账 | Provider settlement/allocation line 明确回报；标准状态可为 `available/paid` | `financial_event.source_domain IN ('SETTLEMENT','FEE')`；`settlement_report_batch.status='CLOSED'`；无 OPEN reconciliation case | 不是 `available` 的同义词；journal posting 必须在获批 policy 下 append-only，更正用 reversal/adjustment |
| Fulfillment Pending | L2/L3：支付已确认，交付未完成 | 不改变 Provider 资金状态 | `order_fulfillment_bridge.status IN ('pending','ready')`；entitlement 尚未或已 active 但交付未确认（`0021_order_fulfillment_bridge.sql:24-25`） | 只允许在 Payment Confirmed 后进入；`CANDIDATE` 本身不是发货授权 |
| Fulfillment Completed | L2/L3：交付事实完成 | 不改变 Provider 资金状态 | `order_fulfillment_bridge.status='fulfilled'`；`delivery_entitlement.status='active'`；PRD 计划中的 order `delivered/completed` 仅作未来映射，当前 DB 未实现 | 退款/争议可使其失去结算资格，但不自动回退交付已完成事实 |
| Dispute Pending | L2/L3：争议案件未决 | 若有 Provider chargeback/dispute，只能记录 Provider reference 与回报状态 | `ops_dispute.status IN ('OPEN','EVIDENCE_REQUESTED','RESPONDED','UNDER_REVIEW')`（`0032_phase7_ops_lifecycle_persistence.sql:22-24`）；PAY-SM 枚举含 `disputed` 但 reducer 不新增该转换 | 不得因 GCOS 内部 dispute 改写 payment_state；不得建立 GCOS 自有资金 hold |
| Observation Period | L2：等待 Provider 可用性/储备/对账观察结果 | 仅当 Provider 明确回报 `pending/on_hold/reserved` 或 settlement schedule 时存在对应 L1 事实；否则只是 Unknown | `financial_observation` 的 9xxx MEMO_OBSERVATION 记录（`0024_financial_ledger.sql:368-383`）；`account_mapping_policy.status='OBSERVATION_ONLY'` | 不是 GCOS 资金冻结期；不得使用 `checkout_attempt.expires_at` 充当结算观察期；不得自算释放日期 |
| Settlement Eligible | L2：业务记录与风控门控满足，可进入内部结算流程/展示状态 | 若需展示“可结算”，仍要求 Provider 明确 `available`；Provider 未报则只能 `not_reported/unknown` | 由 payment confirmed、allocation confirmed、fulfillment completed、无 dispute/refund 占用、对账闭环派生；无独立 DB 权威字段 | 不表示资金已到账、不代表 Provider available、不代表可提现；不得生成 GCOS 应付余额 |
| Payout Requested | L3：Provider 已确认收到 payout request | Provider `payout_requested` + provider payout reference | 当前迁移无对应权威字段；未来只能由 Provider adapter 只读投影；PRD 标准见 `PRD_v2.2.md:202` | 本地 request id 只是幂等键，不是 Provider 已受理证明；capability 未批准时按钮禁用/API `NOT_SUPPORTED` |
| Payout Processing | L3：Provider 回报处理中 | Provider `payout_processing` | 同上，当前无对应权威字段 | 超时先 retrieve 原 reference，不得重复提交 |
| Payout Completed | L3：Provider 回报已完成 | Provider `paid`；银行到账证据另记 | 同上；可落 Provider report reference 与 hash | 不得写“GCOS 已打款”；不得用订单金额代替实际结算金额 |
| Payout Failed | L3：Provider 回报失败 | Provider `failed` + failure code/reason | 同上 | 创建支持/财务 case；不得自动改用 GCOS 账户补付 |
| Refund Pending | L2/L3：退款案件在处理中 | Provider refund `PENDING/UNKNOWN` 或尚无权威结果 | `refund_request.status IN ('REQUESTED','UNDER_REVIEW','APPROVED','PROCESSING','UNKNOWN')`；`provider_status` 与 `ledger_status` 分离（`0025_refund_lifecycle.sql:218-230`） | 不新增 PaymentState 退款转换；occupancy 状态占用可退额度；API 200 不等于退款完成 |
| Refund Completed | L2/L3：退款业务已成功结束 | Provider refund `SUCCEEDED` | `refund_request.status='SUCCEEDED'`，按实际证据设置 `provider_status`、`ledger_status`（`0025_refund_lifecycle.sql:164-203`, `:277-297`） | 不得人工改 Provider 事实或账本历史；退款责任决策冻结，不在本设计重判 |

## 4. 状态转换图

```mermaid
flowchart TD
    subgraph L1["L1 · Provider 权威资金事实（唯一可称资金状态）"]
      A0["Intent created / requires_payment"] --> A1["processing"]
      A1 -->|verified success| A2["succeeded"]
      A1 -->|authoritative failed| AF["failed"]
      A1 -->|timeout / unknown| AU["unknown_review"]
      A2 --> S0["settlement: not_reported / pending"]
      S0 --> S1["available（Provider reported only）"]
      S0 --> SH["on_hold / reserved（Provider only）"]
      S1 --> P1["payout_requested"]
      P1 --> P2["payout_processing"]
      P2 --> P3["paid"]
      P2 --> P4["failed"]
      S0 --> U["unknown / needs review"]
    end

    subgraph L2["L2 · GCOS 业务结算资格（派生，不支配资金）"]
      B0["Payment Initiated"] --> B1["Payment Confirmed"]
      B1 --> B2["Allocation Pending"]
      B2 --> B3["Allocation Confirmed"]
      B3 --> B4["Fulfillment Pending"]
      B4 --> B5["Fulfillment Completed"]
      B5 --> B6{"阻断项？"}
      B6 -->|dispute / refund / hold / unknown| B7["Observation Period / NEEDS_REVIEW"]
      B6 -->|无阻断且证据闭环| B8["Settlement Eligible"]
      B7 --> B6
      B8 --> B9["Refund Pending 可随时进入并撤销资格"]
    end

    subgraph L3["L3 · GCOS 展示"]
      C0["Provider source + syncedAt + currency + account + factMode"]
      C0 --> C1["Not provided / Unknown（缺字段）"]
      C0 --> C2["Provider settlement/payout 状态文案"]
      C2 --> C3["payout_requested / processing / completed / failed"]
    end

    A2 -. "CANDIDATE，不是授权" .-> B1
    A2 -. "未验证成功禁止进入" .-> B0
    S1 -. "仅当 Provider 提供" .-> B8
    B8 -. "业务资格不等于资金可用" .-> C2
    P1 --> C3
    P2 --> C3
    P3 --> C3
    P4 --> C3
    B7 -. "不得建立 GCOS hold" .-> SH
```

## 5. 与现有代码/迁移对照

| 主题 | 现有事实 | 本设计处理 |
| --- | --- | --- |
| 支付状态 | `packages/contracts/src/payment.ts:30-45` 定义冻结 PaymentState；`packages/contracts/src/payment-state-machine.ts:449-505` reducer 不实现退款/拒付转换 | 不新增 state；Payment Initiated/Confirmed 是投影标签 |
| Provider 事件 | `infrastructure/db/0023_payment_event_intake.sql:104-119` payment_state；`:125-145` operation；`:188-208` append-only audit | L1 只取已验签事实；UNKNOWN 不推进履约 |
| Checkout | `infrastructure/db/0019_checkout_attempt.sql:34-35` pending/succeeded/failed/conflict/abandoned；`:64-66` 每 Quote 仅一个 succeeded | Payment Initiated/Confirmed 复用，不改 checkout |
| 订单/交付 | `infrastructure/db/0006_orders_delivery.sql:92-93` pending_payment/paid/cancelled/payment_failed；`:166-183` entitlement active/revoked；`0021_order_fulfillment_bridge.sql:24-25` pending/ready/fulfilled | Fulfillment Pending/Completed 由 bridge + entitlement 派生 |
| 事实绑定 | `infrastructure/db/0027_mock_order_binding.sql:57-114` binding；`:376-501` evidenceMode 只认本订单 binding | Allocation 证据不回退到“租户最新 journal”或估算 |
| Ledger/观察 | `infrastructure/db/0024_financial_ledger.sql:155-179` MEMO_OBSERVATION；`:208-250` 观察账户与 OBSERVATION_ONLY 映射；`:271-320` 事件与状态；`:368-383` observation；`:446-479` settlement batch/reconciliation | Observation/Settlement Eligible 只读这些事实；不改账本 |
| 退款 | `infrastructure/db/0025_refund_lifecycle.sql:164-203` 9 态；`:218-230` provider_status/provider_fund_source/ledger_status；`:441-451` occupancy；`apps/api/src/refund/refund.state-machine.ts:12-36` 与 SQL 对齐 | Refund Pending/Completed 直接复用；不改责任决策 |
| Ops 争议 | `infrastructure/db/0032_phase7_ops_lifecycle_persistence.sql:16-33` dispute 状态；`:104-118` account lifecycle；`0035_ops_idempotency.sql:11-26` create idempotency | Dispute Pending 使用 ops 状态；legal hold 仅记录/访问控制，不是资金 hold |
| Provider onboarding | `infrastructure/db/0030_auth_onboarding_security.sql:198-215` 明确 status 仅展示，不授予 payment/settlement/payout capability | 不把 enabled 当作资金能力或余额 |
| Payout Center 规则 | `baseline/m0/01_PRD/GCOS_Core_Product_Production_PRD_v2.2.md:328-376`，`baseline/m0/docs/09_MONEY_FLOW_B_PATH.md:49-74` | 仅按 Provider 模式展示；无能力则 Not provided/Unknown |

## 6. 延迟结算与资金可用性管理调查

### 6.1 当前可确认与不可确认

可确认：PRD 已定义 `not_reported/pending/available/payout_requested/payout_processing/paid/failed/on_hold/reserved/unknown` 的 canonical 语义，并规定 reserve/hold 必须由 Provider 设置或释放，GCOS 不得自行扣留/释放第三方本金（`PRD_v2.2.md:211-220`）。B 路径设计要求保存 merchant proceeds observation、Provider payout reference、reserve/negative balance 责任与证据（`09_MONEY_FLOW_B_PATH.md:65-74`, `:84-93`）。

不可确认：本工作区未提供 Airwallex Platform Merchant / Connected Account 的正式资金流规范或官方字段映射文档；`AGENTS.md:6` 指向 `02_PROVIDER_MONEY_FLOW`，但当前工作区未找到该正式文件。因此本设计把 Airwallex 的 reserve/hold/delayed settlement/funds availability 能力全部标记为 `OPEN_DECISION / DISABLED`，不得据 PRD canonical 名反推 Airwallex 已支持。

### 6.2 必须向 Airwallex 确认的问题

见第 8 节清单。核心是：是否存在合同授权且 API/报表可验证的“资金暂缓/延迟结算/资金可用性管理”能力；若有，必须由 Provider 实施和释放，GCOS 只记录 Provider 来源、生效/释放日、原因、币种、账户与证据。

### 6.3 若 Provider 不支持的合规替代路径

1. 不提供任何 GCOS 侧 reserve/hold、内部余额、提现钱包、商户可提现金额或“预计可提现金额”。
2. 不让第三方本金进入 GCOS 普通商户账户或总账户；不执行“先代收、后转付/代付”；不跨租户抵扣或填补负余额。
3. 若 Provider 仅自动结算：显示 Provider 官方 schedule/estimated date（必须标估计）或 portal 跳转；隐藏手动提现按钮。
4. 若 Provider 不提供 payout/availability 状态：显示 `Not provided / Unknown` 与客服路径；不虚构金额、不推算余额。
5. 若存在争议/退款/风险：使用 ops dispute、refund、reconciliation case 与风险门禁暂停新交易或要求人工复核；这些措施约束 GCOS 流程和记录，不表示冻结 Provider 资金。
6. GCOS 自身费用按已批准合同作为 `contractual fee receivable` 或独立 B2B 发票处理；不得从商户本金中自行扣留。
7. legal hold 只用于记录保存限制与访问控制，不得解释为对商户资金的 hold 或 payout block，除非 Provider 官方能力明确支持并由其执行。

## 7. 冻结边界声明

本设计明确不改、不重定义、不绕过：

- PAY-SM / PAY-EI：`packages/contracts/src/payment.ts`、`packages/contracts/src/payment-state-machine.ts`、`infrastructure/db/0023_payment_event_intake.sql`；不新增 PaymentState，不把退款/争议塞入 PAY-SM。
- Checkout：`0019_checkout_attempt.sql`、checkout intent whitelist、fingerprint、idempotency、pending timeout fail-closed 语义。
- Refund：`0025_refund_lifecycle.sql`、`apps/api/src/refund/*`、9 态状态机、occupancy、generation、evidence first-digest、退款责任决策。
- FeeLine / Quote / 定价快照：不可变快照、四币种分离、FX snapshot；不重写历史订单。
- Financial Ledger：`0024_financial_ledger.sql` 的 append-only、reversal/adjustment、MEMO_OBSERVATION 不进 journal、平台可见性门禁。
- GCOS 不做 MoR / 不托管本金 / 不建钱包；不创建 GCOS 可储值、内部转账、提现或代付能力。
- 不虚构 Airwallex endpoint、字段、国家覆盖、payout capability 或 settlement report schema。

## 8. 待 Airwallex 确认清单

| ID | 待确认问题 | 必须取得的证据 | 未确认时默认 |
| --- | --- | --- | --- |
| AWX-P11-01 | Platform Merchant / Connected Account 是否合同授权 GCOS 设置 reserve、hold 或 delayed settlement？ | 正式合同、产品条款、官方 API/report 文档、法律/税务批准 | `DISABLED / OPEN_DECISION` |
| AWX-P11-02 | 若支持，执行主体是 Provider、平台还是商户？GCOS 是否有权设置/释放？ | 权限矩阵、scope、审批流、audit 字段 | GCOS 无设置/释放权 |
| AWX-P11-03 | reserve/hold 的官方字段、webhook event、report line、状态机、生效日、释放条件、失败/异常状态 | 字段路径、事件样例、sandbox 回放证据 | `NOT_EXPOSED` |
| AWX-P11-04 | `available` 的准确定义：是否等于可 payout 金额？是否含 hold/reserve/fee/FX/refund/pending dispute？ | Provider 官方定义、账户对账单样例 | 不展示余额数字 |
| AWX-P11-05 | 是否有 Provider-managed delayed settlement / scheduled payout？频率、cutoff、时区、estimated vs confirmed | 官方 schedule 文档与 sandbox evidence | 显示 Not provided/Unknown |
| AWX-P11-06 | merchant-initiated payout 是否获批？适用国家、币种、商户类型、账户状态与能力 gate | capability approval、API scope、live sign-off | 按钮禁用，API `NOT_SUPPORTED` |
| AWX-P11-07 | payout request 幂等键、超时 retrieve、重复提交、失败码、银行到账证据字段 | API 文档、幂等测试、失败码表 | 超时只 retrieve，不重试提交 |
| AWX-P11-08 | dispute/chargeback webhook、deadline、证据提交主体、结果字段、对 reserve/proceeds 的影响 | 官方 dispute guide、sandbox case | 仅 ops 流程，不写资金 hold |
| AWX-P11-09 | settlement report 的字段、文件 hash、batch id、币种、商户账户、费用/税/FX/refund 行 | 正式报表规范与样例 | 只导入已获准报告，不解析猜测 |
| AWX-P11-10 | 负余额追索主体、是否跨账户抵扣、insolvency 处理；不得由另一商户/GCOS 填补 | 合同责任矩阵、Provider policy | 建风险/财务 case，不代付 |
| AWX-P11-11 | 资金归属与法律实体：buyer/goods seller/G contracting entity、GCOS 是否 MoR、商户资金何时归商户 | 法律意见、合同、市场 launch record | 默认 GCOS 非 MoR、不托管本金 |
| AWX-P11-12 | Payout Center 展示权限：哪些字段可向 Tenant Owner / Finance 展示，PII 遮罩与审计要求 | 合规审批、UI 字段矩阵 | 最小展示，缺字段不显示 |

## 9. 落地审查要点

- 任何实现 PR 必须证明：业务状态没有写回 PAY-SM；没有新增余额表/钱包表；没有把 Provider `available` 转成可提现金额。
- 所有 Provider 状态必须可追溯到 signed event / retrieve / report，并有 `provider_id`、`(provider_id, binding_id, external_ref)` 命名空间、`syncedAt`、`accountReference`、`currency` 与 `factMode`。
- 退款、拒付/争议、结算只能回查原交易绑定；禁止按商户跨 Provider 合并外部引用或从 `PENDING_PROVIDER_CONFIRMATION` 推导资金成功。
- 所有业务资格计算必须是纯派生或 append-only 读模型；争议、退款、对账状态变化后重新计算，不覆盖 Provider 事实。
- Payout 相关能力在 `capability registry` 明确 `APPROVED_LIVE_LIMITED` 且 corridor/币种/商户/账户全部匹配前保持 `DISABLED`。
