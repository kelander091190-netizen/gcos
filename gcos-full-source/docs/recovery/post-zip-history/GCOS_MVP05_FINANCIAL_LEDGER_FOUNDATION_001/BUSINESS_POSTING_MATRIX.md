# GCOS MVP-05 财务业务记账矩阵

任务编号：`GCOS-MVP05-FINANCIAL-LEDGER-FOUNDATION-001`  
文档状态：DESIGN DRAFT / NOT POSTED / NOT EXECUTED  
适用范围：订单、支付、退款、费用、Provider fee、Provider settlement、对账差异、商户结算资格变化。

> 本矩阵是工程可实施定义，不替代财务/税务/法律政策。实际科目、收入确认时点和费用承担方必须由 Finance 对账户映射策略签字确认后启用。任何未命中唯一策略的情况必须 fail closed，进入 `NEEDS_REVIEW`，不得猜测科目。

---

## 0. 符号与通用规则

| 符号 | 含义 |
|---|---|
| `P` | 商品/服务本金 minor units，来自 Quote `product_amount_minor` 快照。 |
| `B` | 买家平台服务费 minor units，来自 Quote `buyer_platform_fee_minor` 快照。 |
| `M` | 商户订单抽成 minor units，来自 Quote `merchant_commission_minor` 快照。 |
| `T` | 买家应付合计，`T = P + B`，来自 Quote `buyer_payable_total_minor`。 |
| `N` | 商户净额观察值，`N = P - M`，仅作 Provider proceeds 观察，不是 GCOS 负债。 |
| `Fp` | Provider payment processing fee。 |
| `Fr` | Provider refund fee。 |
| `R` | 已获 Provider 权威确认的退款金额。 |
| `rB` | 买家服务费冲回金额，`0 <= rB <= B`。 |
| `rM` | 商户抽成冲回金额，`0 <= rM <= M`。 |
| `Δ` | 对账差异金额，绝对值为 `abs(difference_minor)`。 |

通用规则：

1. 所有分录在**单一币种**内借贷平衡；禁止跨币种净额。
2. `MEMO_OBSERVATION` 账户只写 `financial_observation`，不写 `journal_line`。
3. 订单状态不是财务入账状态；只有可信财务事件 + 账户映射策略 + 平衡分录才能形成 journal。
4. 退款入账必须基于 Provider 权威退款成功事实；API 请求 200 / pending 不得入账。
5. 重复事件同键同摘要返回 `DUPLICATE_NOOP`；同键不同摘要返回 `FINANCIAL_IDEMPOTENCY_CONFLICT`，保留首次摘要。
6. UNKNOWN 不作成功/失败；通过新连接/新事务权威核验。
7. 更正通过反向 journal，不 UPDATE/DELETE 历史分录。
8. `financial_event` 状态不得就地更新；本矩阵中的状态变化均指新增 append-only `financial_event_state_transition` 行。
9. Provider 费用、退款手续费、dispute fee、FX 费用是否由 GCOS 承担，必须由 `fee_responsibility_policy` 唯一命中；未命中只记录 observation。

---

## 1. 订单创建但尚未付款

| 项目 | 内容 |
|---|---|
| 业务触发条件 | Checkout / Quote consume 成功，`customer_order.status = pending_payment`；尚无可信 Provider 成功事件。 |
| 会计分录 | **不创建 journal**。只创建 `financial_event.type = ORDER_CREATED_UNPAID` 与 `financial_observation`。 |
| 借贷方向 | 无借方、无贷方。禁止把 `pending_payment` 记为应收、收入或商户本金负债。 |
| 币种 | Quote `pricing_currency` / `transaction_currency` 快照；当前冻结迁移要求二者一致。 |
| 幂等键 | `order:{tenant_id}:{order_id}:UNPAID_OBSERVATION` |
| 状态变化 | `financial_event_state_transition.state = OBSERVED`；订单仍为 `pending_payment`；PaymentIntent 仍为 `requires_payment`/`processing`；无履约授权。 |
| 失败恢复 | 重复返回 DUPLICATE_NOOP；若订单最终取消，写 `ORDER_CANCELLED_UNPAID` observation，不生成冲回。不得从本观察派生任何 journal。 |

---

## 2. 支付成功

| 项目 | 内容 |
|---|---|
| 业务触发条件 | PAY-EI 返回 `kind = APPLIED`、`fact.to = succeeded`、`fulfillment_signal = CANDIDATE`；expected evidence 与 Provider 事实匹配；OrderSettlementAdapter guarded CAS 成功或已幂等完成。 |
| 会计分录（默认 accrual） | ① Dr `1200-BUYER-FEE-AR` `B` / Cr `4000-BUYER-FEE-REV` `B`；② Dr `1210-MERCH-COMM-AR` `M` / Cr `4010-MERCH-COMM-REV` `M`；③ 若 GCOS 承担 Provider processing fee：Dr `5000-PROVIDER-PROCESSING-FEE` `Fp` / Cr `2000-PROVIDER-FEE-AP` `Fp`。 |
| 商户本金 | 仅记录 `9000-MERCHANT-PROCEEDS-OBS`：`P`、预计商户净额 `N`、Provider reference；不记入 GCOS 资产、收入或负债。 |
| 借贷方向 | GCOS 费用收入贷方增加；应收/费用借方增加；Provider fee payable 贷方增加。 |
| 币种 | `transaction_currency`；若有 settlement currency / FX，以独立字段记录，不跨币种相抵。 |
| 幂等键 | `payment:{tenant_id}:{payment_intent_id}:{external_event_id}:{digest}` |
| 状态变化 | `financial_event_state_transition.state = POSTED`；journal 写入一次；订单由 settlement adapter 转 `paid`；PAY-EI operation side effect `FULFILLED` / `ALREADY_FULFILLED`。 |
| 失败恢复 | 分录与订单 CAS 建议同事务：任一失败整体回滚；PAY-EI 记录 side effect REJECTED/DEFERRED，由 recovery worker 以相同 idempotency key 重试。UNKNOWN 不记账，先权威核验。 |

---

## 3. 支付重复事件

| 项目 | 内容 |
|---|---|
| 业务触发条件 | 同一 `external_event_id` 再次到达，`request_hash` 与首次摘要一致。 |
| 会计分录 | **不创建新 journal**。返回首次 journal id 作为 replay 结果。 |
| 借贷方向 | 无新增借贷。 |
| 币种 | 沿用首次事件币种。 |
| 幂等键 | 与首次支付事件相同。 |
| 状态变化 | `DUPLICATE_NOOP`；PAY-EI payment state 不变；订单不重复履约；`financial_event` 计数可更新为非财务审计字段，但不得覆盖 first digest。 |
| 失败恢复 | 直接返回 replay；不得因重试创建第二笔收入、费用或 entitlement。 |

---

## 4. 支付冲突及待人工审核

| 项目 | 内容 |
|---|---|
| 业务触发条件 | 同一 `external_event_id` 对应不同 normalized content / digest，或 expected evidence 与事件金额、币种、订单引用、租户不一致。 |
| 会计分录 | **不创建 journal**。创建 `financial_event_state_transition.state = NEEDS_REVIEW` 与告警。 |
| 借贷方向 | 无借贷。首次摘要保留不变；冲突载荷另存证据，不覆盖首次记录。 |
| 币种 | 保留首次事件币种；冲突中的币种差异作为 mismatch evidence。 |
| 幂等键 | 同键不同摘要显式进入 conflict 分支，禁止覆盖。 |
| 状态变化 | PAY-SM `needs_review` / `unknown_review`；`fulfillment_signal = NONE`；订单不转 paid；ledger event NEEDS_REVIEW；告警进入 alert outbox。 |
| 失败恢复 | 禁止自动恢复；由 Finance/Support 依据 Provider retrieve 和合同证据裁决。裁决后以新的 resolution event 和新的 idempotency key 修正，不改写首次事件。 |

---

## 5. 全额退款

| 项目 | 内容 |
|---|---|
| 业务触发条件 | Provider 权威确认 `refund succeeded`；对应原支付成功 journal 存在；退款未超过可退余额；审批通过。 |
| 会计分录（默认） | ① Dr `4100-BUYER-FEE-CONTRA` `rB` / Cr `1200-BUYER-FEE-AR` `rB`；② Dr `4110-MERCH-COMM-CONTRA` `rM` / Cr `1210-MERCH-COMM-AR` `rM`；③ 若 GCOS 承担退款手续费：Dr `5010-PROVIDER-REFUND-FEE` `Fr` / Cr `2000-PROVIDER-FEE-AP` `Fr`。若费用已由 Provider 实际从 GCOS 自有资金扣除，Cr 应为 `1300-GCOS-CASH-CLEARING`。 |
| 商品本金 | Provider 已退本金只写 `9000-MERCHANT-PROCEEDS-OBS` 的 refund observation；不记 GCOS 费用或收入。 |
| 借贷方向 | 冲回收入以借方 contra revenue 表示；应收减少以贷方表示。 |
| 币种 | 原交易币种；PRD 要求原币原渠道退款。不得静默换币。 |
| 幂等键 | `refund:{tenant_id}:{refund_id}:{provider_refund_reference}:succeeded` |
| 状态变化 | refund event `POSTED`；原 journal 通过 `reverses_journal_id` 关联但不被修改；订单退款状态由独立退款流程推进，不由 ledger 反推。 |
| 失败恢复 | 重复退款返回 DUPLICATE_NOOP；累计退款超过上限 must fail closed；退款失败/超时不生成冲回。 |

默认冲回比例来自 PRD E2：全额退款时买家服务费与商户抽成默认 100% 冲回，但当地法律或已审核合同可覆盖。覆盖必须写入 policy version。

---

## 6. 部分退款

| 项目 | 内容 |
|---|---|
| 业务触发条件 | Provider 权威确认部分退款成功；按行项目/里程碑批准金额；累计退款 `<=` 原交易可退余额。 |
| 金额计算 | `refundable_basis = 可退款商品金额 / 原商品金额`。PRD 建议：`rB = min(B, round_half_up(B × refundable_basis))`；`rM = min(M, round_half_up(M × refundable_basis))`。具体舍入模式由市场/合同 policy 决定，必须保存分摊基数、rate、rounding mode。 |
| 会计分录 | 与全额退款相同科目，金额改为 `rB`、`rM`、`Fr`；每次部分退款生成独立 reversal journal。 |
| 借贷方向 | Dr contra revenue / Cr AR 或 cash clearing；费用按政策记 Dr expense / Cr payable/clearing。 |
| 币种 | 原交易币种；跨币种必须人工流程 + FX evidence，禁止静默折算。 |
| 幂等键 | `refund:{tenant_id}:{refund_id}:{provider_refund_reference}:{digest}` |
| 状态变化 | 累计退款额增加；剩余可退额减少；不得覆盖原费用记录。 |
| 失败恢复 | 多次部分退款以累计上限约束；重复事件幂等；分摊基数缺失时 fail closed 进入 NEEDS_REVIEW。 |

---

## 7. 退款失败、退款 pending 与退款超时

| 项目 | 内容 |
|---|---|
| 业务触发条件 | Provider refund request 返回 pending / failed / timeout，或 retrieve 仍未确认成功。 |
| 会计分录 | **不创建冲回 journal**。只创建 refund attempt observation。 |
| 借贷方向 | 无借贷。 |
| 币种 | 原交易币种。 |
| 幂等键 | `refund-attempt:{tenant_id}:{refund_id}:{provider_refund_reference}:{status}` |
| 状态变化 | `financial_event_state_transition.state = OBSERVED` 或 `NEEDS_REVIEW`；refund case 仍开放；不得把 API 200 记为退款到账。 |
| 失败恢复 | timeout 先 retrieve 原 reference；UNKNOWN 进入 recovery task；failed 记录失败原因并可发起新的退款请求（新 idempotency key），旧失败历史保留。 |

---

## 8. 平台费用与商户佣金

| 子场景 | 触发 | 分录 | 说明 |
|---|---|---|---|
| Quote 冻结 |  FeeCalculator 计算 B / M | 无 journal；写 `fee_line` 与 fee snapshot | 费用为 0 时无 fee line；费率 policy id/version 必须保存。 |
| 支付成功确认 | PAY-SM succeeded + trusted settlement | Dr `1200-BUYER-FEE-AR` B / Cr `4000-BUYER-FEE-REV` B；Dr `1210-MERCH-COMM-AR` M / Cr `4010-MERCH-COMM-REV` M | 与场景 2 一致；四类收入不得合并。 |
| Provider 报告 GCOS 费用已收 | settlement report 明确 GCOS fee proceeds | Dr `1300-GCOS-CASH-CLEARING` collected / Cr `1200-BUYER-FEE-AR`（不超过 B）；Cr `1210-MERCH-COMM-AR`（不超过 M） | 只有 Provider 事实才能把应收改为现金清算；未报告不得推算。 |
| SaaS 订阅费 | 订阅账单生效 | Dr `SAAS_AR` / Cr `4020-SAAS-REV` | 与订单退款分离，订单退款不自动撤销。 |
| 资源服务费 | 用量账单被接受 | Dr `RESOURCE_AR` / Cr `4030-RESOURCE-REV` | 与订单退款分离。 |
| 费用差异 | Provider 报告与应收不一致 | 先建 reconciliation case；审批后按场景 10 处理 | 不得自动改账。 |

| 项目 | 内容 |
|---|---|
| 借贷方向 | 收入类贷方；应收/现金清算借方；冲回使用 contra revenue 借方。 |
| 币种 | 费用 snapshot 币种与 transaction currency；cash clearing 只在 Provider 事实币种下入账。 |
| 幂等键 | `fee:{tenant_id}:{quote_id}:{fee_type}:{policy_version}`；cash receipt 使用 `settlement:{provider}:{batch_id}:{file_sha256}`。 |
| 状态变化 | fee snapshot immutable；收入状态 `ACCRUED` → `COLLECTED` / `REVERSED` / `NEEDS_REVIEW`。 |
| 失败恢复 | policy 不唯一时 fail closed；Provider 报告重复 batch 用 file hash/batch id 去重；差异进 reconciliation case。 |

---

## 9. Provider 手续费

| 项目 | 内容 |
|---|---|
| 业务触发条件 | Provider 返回 processing fee / refund fee / dispute fee / FX cost 事实。 |
| 会计分录（GCOS 承担） | payment：Dr `5000-PROVIDER-PROCESSING-FEE` `Fp` / Cr `2000-PROVIDER-FEE-AP` `Fp`；refund：Dr `5010-PROVIDER-REFUND-FEE` `Fr` / Cr `2000`；dispute：Dr `5020-PROVIDER-DISPUTE-FEE` / Cr `2000`；FX：Dr `5030-FX-COST-ROUNDING` / Cr `2000`。 |
| 实际从 GCOS 资金扣除 | 若已有 payable：Dr `2000-PROVIDER-FEE-AP` / Cr `1300-GCOS-CASH-CLEARING`；若无预计提：Dr 对应 expense / Cr `1300`。 |
| 非 GCOS 承担 | 只写 `financial_observation`，不写 journal。 |
| 借贷方向 | 费用借方；应付/清算贷方；实际支付时应付借方、清算贷方。 |
| 币种 | Provider fee 币种；若与 transaction currency 不同，必须记录 FX source、rate、timestamp、rounding delta。 |
| 幂等键 | `provider-fee:{provider}:{provider_fee_reference}:{fee_type}:{digest}` |
| 状态变化 | `OBSERVED` → `POSTED`（GCOS 承担且政策命中）或 `OBSERVED_ONLY`（非 GCOS 承担）。 |
| 失败恢复 | 重复 report 行幂等；缺 file hash / reference 时 NEEDS_REVIEW；不得把预估值覆盖实际值。 |

---

## 10. Provider 对账差异

| 项目 | 内容 |
|---|---|
| 业务触发条件 | 内部账、Provider API/Webhook、settlement report 三方在金额、币种、reference、状态或时间窗口上不一致。 |
| 会计分录 | 差异确认时**不自动入账**；打开 `reconciliation_case`。审批关闭后：GCOS 费用少收 → Dr `6000-RECON-DIFFERENCE` `Δ` / Cr `1200` 或 `1300`；GCOS 费用多收 → Dr `1300` 或 provider receivable `Δ` / Cr `6000`。商户本金差异仅 observation。 |
| 借贷方向 | 按审批结论决定；无审批无借贷。 |
| 币种 | 差异币种必须与 case 币种一致；跨币种差异先走 FX evidence 与人工审批。 |
| 幂等键 | `reconciliation:{case_id}:{resolution_id}` |
| 状态变化 | case `OPEN` → `IN_REVIEW` → `RESOLVED` / `REJECTED`；source event 可置 `NEEDS_REVIEW` 直至关闭。 |
| 失败恢复 | 同一 settlement batch 重复导入按 `file_sha256 + batch_id` 去重；差异历史不可删除；关闭后仍保留 source refs 和审批证据。 |

---

## 11. 商户结算资格变化

| Provider 状态 | 系统行为 | 会计分录 |
|---|---|---|
| `not_reported` | 记录 capability/response metadata；显示「Provider 尚未提供」 | 无 journal |
| `pending` | 记录 Provider payout pending observation | 无 journal |
| `available` | 只记录 Provider reported amount；禁止显示为 GCOS 可提现余额 | 无 journal |
| `payout_requested` | 保存 payout reference | 无 journal |
| `payout_processing` | 保存 Provider payout status | 无 journal |
| `paid` | 记录 Provider payout completed evidence | 若涉及 GCOS 自有费用清算，按场景 8 的 cash receipt 分录；商户本金无 journal |
| `failed` | 记录 failure code/reason，开启运营/财务 case | 无 journal；若 GCOS 费用不可收回需审批后按场景 10 处理 |
| `on_hold` / `reserved` | 记录 Provider reserve/hold 事实 | 商户本金仅 observation；GCOS 自有资金受影响时按审批进 reconciliation |
| `unknown` | 同步查询与对账 case | 无 journal；不得推算余额 |

| 项目 | 内容 |
|---|---|
| 业务触发条件 | Provider API / payout report / settlement report 状态变化，且有可验证 reference。 |
| 借贷方向 | 商户本金状态变化没有 GCOS 借贷；仅 GCOS 自有费用或应收的审批调整才产生借贷。 |
| 币种 | settlement currency 按 Provider 事实记录；不换算为商户可提现余额。 |
| 幂等键 | `settlement-status:{provider}:{payout_reference}:{status}:{digest}` |
| 状态变化 | `financial_observation.state = OBSERVED`；reconciliation case 可打开；不得改变订单 paid 状态或生成 entitlement。 |
| 失败恢复 | 状态乱序按 Provider authoritative status/version 推进，不按到达时间覆盖；unknown 不自动关闭。 |

---

## 12. 场景与 PAY-SM / Order 状态边界

| 财务事件 | 允许的 PAY-SM 事实 | 是否履约 | 是否入账 |
|---|---|---|---|
| 订单创建未付款 | `requires_payment` | 否 | 否 |
| 支付成功 | `fact.to = succeeded` 且 `fulfillment_signal = CANDIDATE` | 是，经 SettlementPort | 是，按场景 2 |
| 重复事件 | `DUPLICATE_NOOP` | 否 | 否 |
| EVENT_ID_CONFLICT | `needs_review` | 否 | 否 |
| EVIDENCE_MISMATCH | `unknown_review` / `needs_review` | 否 | 否 |
| UNKNOWN 提交 | `unknown_review` 或 operation UNKNOWN | 否 | 否，待权威核验 |
| 退款成功 | 退款是独立状态机/流程；PaymentState vocabulary 仅为冻结枚举 | 不产生新履约 | 是，按场景 5/6 |
| 拒付/争议 | `disputed` vocabulary，仅为冻结枚举 | 否 | 仅费用/损失按政策 |

---

## 13. 矩阵验收准则

后续源码实现与 PG16 运行态测试必须证明：

1. 11 类场景均有唯一 idempotency key 和 first digest 策略。
2. 订单创建未付款、重复、冲突、退款失败、Provider 状态变化不产生新 journal。
3. 支付成功/全额退款/部分退款/Provider fee/GCOS 费用现金收款在政策命中时产生平衡 journal。
4. 每个 journal 的借贷按币种平衡，零/两/三位小数币种均通过。
5. `MEMO_OBSERVATION` 账户永远不会出现在 `journal_line`。
6. 冲突保留首次摘要，无法自动恢复。
7. 累计退款不能超过可退上限。
8. 对账差异未经审批不自动入账。
9. 所有更正通过 reversal journal，历史不可变。
10. 商户本金不会产生可提现余额。
