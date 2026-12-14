# GCOS MVP-05 财务 Ledger 最终业务记账矩阵

任务编号：`GCOS-MVP05-FINANCIAL-LEDGER-DESIGN-FINALIZATION-002`  
唯一基础：`GCOS-MVP05-FINANCIAL-LEDGER-FOUNDATION-001`  
文档状态：FINAL MATRIX COMPLETE / NOT POSTED / NOT EXECUTED  
边界：本矩阵只定义工程可实施规则，不替代 Finance 合同、税务或法律政策。

---

## 0. 通用规则与符号

| 符号 | 含义 |
|---|---|
| `P0` | 原 Quote 商品/服务金额 minor units。 |
| `B0` | 原 Quote 买家平台服务费。 |
| `M0` | 原 Quote 商户订单抽成。 |
| `T0 = P0 + B0` | 买家应付合计。 |
| `N0 = P0 - M0` | 商户净额观察值，不是 GCOS 负债。 |
| `Rcum` | Provider 权威确认的累计退款金额。 |
| `rB_target` | 当前应累计冲回的买家服务费。 |
| `rM_target` | 当前应累计冲回的商户抽成。 |
| `deltaB/deltaM` | 本笔退款新增冲回额。 |
| `Fr` | Provider 退款手续费，是否由 GCOS 承担取决于 Finance 政策。 |

### 0.1 强制规则

1. Quote 冻结快照是唯一财务金额基数。
2. 借贷按币种独立平衡，禁止跨币种净额。
3. `MEMO_OBSERVATION` 只写 `financial_observation`，不写 `journal_line`。
4. 订单状态不等于财务入账状态，订单 `paid` 不等于收入确认。
5. 退款必须基于 Provider 权威成功事实；pending / API 200 不生成冲回。
6. 更正通过新 journal / reversal，不修改历史分录。
7. 冲突保留首次摘要，不自动恢复。
8. UNKNOWN 通过新连接/新事务权威核验，不盲目冲正。
9. 任何未命中唯一政策的情况进入 `NEEDS_REVIEW`，不猜测科目。
10. v1 初始政策为零费用与 observation-only，不启用真实收入、税务或 Provider fee expense。

---

## 1. 订单创建但尚未付款

| 项目 | 内容 |
|---|---|
| 业务触发 | Quote consume 成功，订单 `pending_payment`，无 Provider 成功事实。 |
| 分录 | 无 journal。写 `financial_event = ORDER_CREATED_UNPAID` 与 observation。 |
| 借贷 | 无。 |
| 币种 | Quote `pricing_currency` / `transaction_currency`。 |
| 幂等键 | `order:{tenant_id}:{order_id}:UNPAID_OBSERVATION` |
| 状态 | event `recorded_state = OBSERVED`；订单仍 pending_payment；无履约。 |
| 恢复 | 重复同键 DUPLICATE_NOOP；取消只写 observation，不生成冲回。 |

---

## 2. 支付成功

| 项目 | 内容 |
|---|---|
| 业务触发 | PAY-EI `APPLIED`，`fact.to=succeeded`，`fulfillment_signal=CANDIDATE`，expected evidence 与 Quote 快照一致，trusted settlement 成功。 |
| 金额基数 | 仅 `QuoteFinancialSnapshot`：`B0`、`M0`、`P0`、`T0`。 |
| 分录（v1 零费用） | 若 `B0=0` 且 `M0=0`，不生成费用收入 journal；写支付事实 event。 |
| 分录（真实费用，需 Finance 政策） | ① Dr `1200-BUYER-FEE-AR` `B0` / Cr `4000-BUYER-FEE-REV` `B0`；② Dr `1210-MERCH-COMM-AR` `M0` / Cr `4010-MERCH-COMM-REV` `M0`。 |
| Provider fee | v1 只 observation；真实费用须 Finance 政策命中后才 Dr `5000` / Cr `2000`。 |
| 商户本金 | 只写 `9000-MERCHANT-PROCEEDS-OBS`，不进 GCOS 资产/收入/负债。 |
| 借贷方向 | 收入贷方增加，应收借方增加；Provider fee expense 借方增加。 |
| 币种 | `transaction_currency`；settlement currency 差异只 observation + FX evidence。 |
| 幂等键 | `payment:{tenant_id}:{payment_intent_id}:{external_event_id}:{digest}` |
| 状态 | 同事务写入 event、order CAS、entitlement、bridge、journal、audit；订单 CAS 到 paid。 |
| 收入确认 | 只有 Finance policy 明确 GCOS 服务义务在 capture 时完成，才可确认收入；否则递延。 |
| 恢复 | 任一事务步骤失败整体回滚；UNKNOWN 新连接核验全部对象。 |

---

## 3. 支付重复事件

| 项目 | 内容 |
|---|---|
| 触发 | 同 `external_event_id` 再到达，摘要相同。 |
| 分录 | 无新 journal。返回首次 journal id。 |
| 借贷 | 无新增借贷。 |
| 幂等 | `DUPLICATE_NOOP`，first digest 不变。 |
| 状态 | 不重复履约、不重复 entitlement、不重复收入。 |
| 恢复 | 直接 replay。 |

---

## 4. 支付冲突及待人工审核

| 项目 | 内容 |
|---|---|
| 触发 | 同 `external_event_id` 不同摘要，或金额/币种/order/quote/tenant 不一致。 |
| 分录 | 无 journal。写 `financial_event_state_transition.state = NEEDS_REVIEW` 与告警。 |
| 借贷 | 无。 |
| 冲突处理 | 首次摘要保留；冲突载荷另存证据。 |
| PAY-SM | `needs_review` 或 `unknown_review`，`fulfillment_signal=NONE`。 |
| 幂等键 | 同键不同摘要 → `FINANCIAL_IDEMPOTENCY_CONFLICT`。 |
| 恢复 | 禁止自动恢复；依据 Provider retrieve 和合同证据人工裁决，裁决用新事件和新幂等键。 |

---

## 5. 全额退款

### 5.1 前置判定

必须同时满足：

1. Provider 权威 `refund succeeded`。
2. 原 payment journal 存在。
3. `Rcum <= P0`。
4. 累计目标计算通过。
5. 退款账户方向根据“原应收是否已清偿 + Provider 实际资金流”确定。

### 5.2 累计目标

```text
if P0 = 0 and (B0 > 0 or M0 > 0): NEEDS_REVIEW

rB_target = min(B0, round_half_up(B0 * Rcum, P0))
rM_target = min(M0, round_half_up(M0 * Rcum, P0))
deltaB = rB_target - rB_prev
deltaM = rM_target - rM_prev
```

全额退款时若 `Rcum = P0`，则 `rB_target = B0`、`rM_target = M0`。

### 5.3 分录方向

| 原应收状态 / Provider 资金事实 | GCOS 费用冲回分录 |
|---|---|
| 原应收尚未收取 | Dr `4100-BUYER-FEE-CONTRA` `deltaB` / Cr `1200-BUYER-FEE-AR` `deltaB`；Dr `4110-MERCH-COMM-CONTRA` `deltaM` / Cr `1210-MERCH-COMM-AR` `deltaM`。 |
| 原应收已通过 Provider 事实收取 | Dr contra revenue / Cr `1300-GCOS-CASH-CLEARING`，不得贷记原 AR。 |
| Provider 已实际从 GCOS 自有资金退款 | Dr contra revenue / Cr `1300-GCOS-CASH-CLEARING`。 |
| Provider 从未来 GCOS settlement 扣回 | Dr contra revenue / Cr 对应 Provider settlement receivable / `1300`，依据 Provider 事实，不贷记原 AR。 |
| Provider 从商户 proceeds 扣回 | 商户本金只 observation；若含 GCOS 费用，按费用实际承担方拆分。 |
| Provider 退款尚未确认 | 无 journal，只写 refund attempt observation。 |

退款手续费：

```text
若 Finance 政策命中 GCOS 承担：
Dr 5010-PROVIDER-REFUND-FEE Fr
Cr 1300-GCOS-CASH-CLEARING（实际扣款）
或 Cr 2000-PROVIDER-FEE-AP（应付事实）
```

| 项目 | 内容 |
|---|---|
| 商户本金 | Provider 已退本金只写 `9000-MERCHANT-PROCEEDS-OBS` refund observation。 |
| 币种 | 原交易币种；跨币种必须人工 FX 流程。 |
| 幂等键 | `refund:{tenant_id}:{refund_id}:{provider_refund_reference}:succeeded:{digest}` |
| 状态 | 新 reversal journal；原 journal 不变；`financial_reversal_state` 更新。 |
| 恢复 | 重复事件 DUPLICATE_NOOP；超限 `REVERSAL_LIMIT_EXCEEDED`；失败/超时不生成冲回。 |

---

## 6. 部分退款

| 项目 | 内容 |
|---|---|
| 业务触发 | Provider 权威确认部分退款成功；`Rcum` 递增但未超过 `P0`。 |
| 计算 | 使用累计目标算法，不使用单次退款金额独立四舍五入后累加。 |
| 累计舍入差额 | `rounding_delta_scaled_B = rB_target * P0 - B0 * Rcum`，M 同理；保存为审计字段。 |
| 分录方向 | 与全额退款相同科目，金额改为 `deltaB` / `deltaM`。 |
| 上限 | `rB_target <= B0`、`rM_target <= M0`、`Rcum <= P0`。 |
| 并发 | 锁定 `financial_reversal_state` 行；同键事件幂等；乱序 `delta < 0` 进入 NEEDS_REVIEW。 |
| 失败恢复 | 重复 DUPLICATE_NOOP；超限 REVERSAL_LIMIT_EXCEEDED；无分摊基数 fail closed。 |

---

## 7. 退款失败、pending 与超时

| 项目 | 内容 |
|---|---|
| 触发 | Provider refund request 返回 pending / failed / timeout，retrieve 未确认成功。 |
| 分录 | 无冲回 journal。 |
| 记录 | refund attempt observation。 |
| 幂等键 | `refund-attempt:{tenant_id}:{refund_id}:{provider_refund_reference}:{status}` |
| 状态 | OBSERVED 或 NEEDS_REVIEW；refund case 开放。 |
| 恢复 | timeout 先 retrieve 原 reference；UNKNOWN 进入 recovery task；failed 保留失败历史。 |

---

## 8. 平台费用与商户佣金

| 子场景 | 分录 | 说明 |
|---|---|---|
| Quote 冻结 | 无 journal；写 fee snapshot | v1 费用为 0。 |
| 支付成功 | 仅 Finance policy 命中时确认 B/M 收入 | 见场景 2。 |
| Provider 报告费用已收 | Dr `1300` / Cr `1200` 或 `1210`（不超过原应收） | 只有 Provider 事实才能把应收改为现金清算。 |
| SaaS 订阅 | 政策命中后 Dr `SAAS_AR` / Cr `4020-SAAS-REV` | 与订单退款分离；未履约时不得确认。 |
| 资源服务 | 政策命中后 Dr `RESOURCE_AR` / Cr `4030-RESOURCE-REV` | 与订单退款分离。 |
| 费用差异 | 无自动 journal；开 reconciliation case | 审批后按场景 10。 |

| 项目 | 内容 |
|---|---|
| 幂等键 | `fee:{tenant_id}:{quote_id}:{fee_type}:{policy_version}` |
| 状态 | snapshot immutable；收入状态 ACCRUED / COLLECTED / REVERSED / NEEDS_REVIEW。 |
| v1 限制 | 真实收入未启用；`B0/M0 > 0` 时 fail closed。 |

---

## 9. Provider 手续费

| 项目 | 内容 |
|---|---|
| 触发 | Provider 返回 processing / refund / dispute / FX fee 事实。 |
| v1 | 只写 observation，不写 journal。 |
| 真实政策命中 | payment：Dr `5000` / Cr `2000`；refund：Dr `5010` / Cr `2000` 或 `1300`；dispute：Dr `5020` / Cr `2000`；FX：Dr `5030` / Cr `2000`。 |
| 实际从 GCOS 资金扣除 | Dr `2000` / Cr `1300`，或直接 Dr expense / Cr `1300`。 |
| 非 GCOS 承担 | 只 observation。 |
| 币种 | Provider fee currency；FX 必须有 evidence。 |
| 幂等键 | `provider-fee:{provider}:{provider_fee_reference}:{fee_type}:{digest}` |
| 恢复 | 重复 report 行幂等；缺 reference / digest 进入 NEEDS_REVIEW。 |

---

## 10. Provider 对账差异

| 项目 | 内容 |
|---|---|
| 触发 | 内部账、Provider API/Webhook、settlement report 三方不一致。 |
| 分录 | 差异确认时不自动入账；打开 `reconciliation_case`。 |
| 审批关闭后 | GCOS 费用少收：Dr `6000-RECON-DIFFERENCE` / Cr `1200` 或 `1300`；多收：Dr `1300` 或 provider receivable / Cr `6000`。 |
| 商户本金差异 | 只 observation，不产生 GCOS 借贷。 |
| 幂等键 | `reconciliation:{case_id}:{resolution_id}` |
| 状态 | OPEN → IN_REVIEW → RESOLVED / REJECTED。 |
| 恢复 | 重复 batch 按 `file_sha256 + batch_id` 去重；差异历史不可删除。 |

---

## 11. 商户结算资格变化

| Provider 状态 | 行为 | 分录 |
|---|---|---|
| `not_reported` | capability metadata | 无 |
| `pending` | payout pending observation | 无 |
| `available` | 只记录 Provider reported amount，禁止显示为 GCOS 可提现余额 | 无 |
| `payout_requested` | 保存 payout reference | 无 |
| `payout_processing` | 保存 status | 无 |
| `paid` | 记录 payout completed evidence | 商户本金无 journal；GCOS 自有费用按场景 8 |
| `failed` | 记录 failure code，开 case | 无；GCOS 费用不可收回需审批 |
| `on_hold` / `reserved` | Provider reserve/hold observation | 商户本金无 journal |
| `unknown` | 同步查询与 reconciliation case | 无 |

| 幂等键 | `settlement-status:{provider}:{payout_reference}:{status}:{digest}` |
|---|---|
| 恢复 | 按 Provider authoritative status/version 推进，不按到达时间覆盖。 |

---

## 12. 收入确认时点矩阵

| 收入类型 | 可确认条件 | 不可确认情况 |
|---|---|---|
| 买家平台服务费 | Finance policy 明确 marketplace facilitation 义务在 payment capture 完成，且 B0 > 0。 | 仅 order paid；存在未履行服务义务；政策未命中。 |
| 商户订单抽成 | 同上，且 M0 > 0。 | 仅 Provider settlement available；商户 net 观察。 |
| SaaS 订阅 | 订阅服务期间按政策分摊。 | 一次性用订单 paid 确认全部订阅收入。 |
| 资源服务 | 用量被接受且账单生效。 | 预估用量或 Provider observation。 |
| 税费 | Finance/tax policy 明确代收代缴或收入属性。 | v1 默认 DISABLED。 |

---

## 13. 矩阵验收准则

后续源码与 PG16 测试必须证明：

1. 11 类场景均有幂等键与首次摘要策略。
2. 未付款、重复、冲突、退款失败、Provider 状态变化不产生新 journal。
3. v1 零费用不产生收入 journal；observation-only 不进 journal_line。
4. 真实收入仅在 Finance policy 命中时产生。
5. 退款方向区分 AR 未清偿 / 已清偿 / Provider 实际资金流。
6. 原 AR 已清偿后不再贷记原 AR。
7. 累计退款算法无逐次舍入漂移，超限返回 REVERSAL_LIMIT_EXCEEDED。
8. 并发退款不重复冲回。
9. 收入确认不凭订单 paid 单独推导。
10. 商户本金不产生可提现余额。
