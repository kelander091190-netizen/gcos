# GCOS M0-01 · 09 B 路径资金流设计（Provider Approved Live）

> 目标行为设计，**非**对 Airwallex 产品能力的陈述。所有真实能力默认 `DISABLED`、`live_enabled=false`。不存在官方书面批准前，B 路径不可启用；不虚构 endpoint/字段；不建 GCOS 商户钱包；不用普通平台商户账户代收第三方本金再转付。

## 1. 双路径总览

| 路径 | 目的 | 启用条件 |
| --- | --- | --- |
| A：Mock | 完整开发订单、支付、退款、费率、账务、Payout Center UI 与 reconciliation 演练 | 开发/Staging 可用；Production 除受控演练外不得当真实交易 |
| B：Provider Approved Live | 真实商户 onboarding、买家付款、平台费分配、商户资金归属、结算与对账 | 合同、产品范围、API 文档、商户与地区批准、法律/税务审查、sandbox contract test、Live sign-off 全通过 |

两路径共用订单、Quote、费率快照、领域事件和账务抽象；**禁止 Mock 事件进入 Live 财务统计**。

## 2. 抽象交易资金流模式（待 Provider 指定，非 Airwallex 事实）

| 抽象策略 | 资金路径问题 | 必须保存的证据 | 默认 |
| --- | --- | --- | --- |
| M1 CONNECTED_ACCOUNT_DIRECT | Provider 是否允许以 Connected Account / 商户账户为收款方；GCOS 仅收 SaaS 或独立合同费用 | 交易创建主体、merchant account ref、资金归属证据、Provider 费用报告、平台收费合同依据 | OPEN / DISABLED |
| M2 PLATFORM_CHARGE_WITH_PROVIDER_ALLOCATION | Provider 是否允许一笔交易按批准规则分配商户 proceeds 与平台费 | fee recipient、fee basis、fee currency、allocation timing、split ref、失败回滚与退款冲回 | OPEN / DISABLED |
| M3 PROVIDER_MANAGED_SETTLEMENT | Provider 是否有其他 marketplace/platform 或 settlement construct | 正式产品名、合同条款、官方 API、资金流图、账户持有人、负余额责任 | OPEN / DISABLED |
| SEPARATE_MERCHANT_INVOICE | 若同笔分配不允许，佣金是否以获批准的独立 B2B 服务账单收取 | 是否允许、开票/扣款主体、法律税务分离 | OPEN / DISABLED |
| 不可采用 | GCOS 普通账户先收全部买家款再形成内部余额自行转账/代付 | —— | 禁止 |

最终只允许选中被正式批准的一种或多种模式，并在 Market Launch Record 中限定适用范围。

## 3. 买家付款至 Provider 的 8 步执行顺序

1. **Checkout eligibility**：验证 corridor、商户 GCOS 状态、Provider account status、国家、商品类别、实际扣款币种、付款方式、buyer fee policy、merchant agreement 与 Provider capabilities。任何 UNKNOWN／DISABLED／RESTRICTED 均 **fail closed**。
2. **Quote freeze**：锁定商品版本、数量、交易币种、税费政策版本、买家费版本、商户合同费率版本、FX snapshot、退款政策与条款同意版本。
3. **Order creation**：数据库事务中创建 Order、OrderItem、FeeLine、PaymentIntent 本地记录与 Outbox message；一个 Quote 仅能成功转一张有效订单。
4. **Payment initiation**：后端按已映射 Adapter 创建支付；**不得**从浏览器传入 Provider account id、平台费金额或商户分配金额作为可信输入。
5. **Provider response**：记录 provider payment ref、账户 ref、金额币种、状态、创建时间与幂等 ref；超时先查询，不盲目重试。
6. **Webhook**：验签、去重、持久化、快速 ACK、异步处理；成功后再次核对金额、币种、订单引用与账户 ref。
7. **Fulfillment release**：仅在权威 Provider 状态成功且金额、币种、商户关联均匹配后，允许数字交付或委托接单。
8. **Fee and finance events**：按批准合同与 Provider 事件记录 GCOS 费用收入、Provider 处理费、FX、refund、reserve、dispute；严禁把预估值当现金结算事实。

## 4. 平台费与商户本金分配

| 项目 | 必须明确的合同/技术字段 | GCOS 处理原则 |
| --- | --- | --- |
| 买家平台服务费 | 是否允许收取、fee recipient、计算基数、mandatory、差异化、币种、退款/失败处理 | 与本金及抽成分开保存；缺政策/capability 不结账 |
| 商户订单抽成 | agreement id/version、费率/固定费/上下限、基数、承担方、币种、退款冲回 | 商户合同费用，不等于可从本金任意扣留；仅按获批资金流或独立合同结算 |
| 支付处理费 | 实际费率、固定费、退款/拒付费、计费币种、是否退还 | 实际值与预估值分开；不混入 GCOS 收入 |
| FX 与价差 | 汇率源、rate id、时间、价差、承担方、原/目标币种、舍入差额 | 保存报价快照；结账前显示实际扣款币种金额 |
| 商户本金 | gross/net proceeds、税、退款、reserve、hold、dispute、payout 处理顺序 | 只保存 Provider ref 与核对记录；不自生可提现本金数 |

> 四种事实必须分开：账面应收费用 / Provider 实际分配 / GCOS 收入确认 / 银行已结算现金。

## 5. Provider settlement / Payout 状态模型

| 内部状态 | 语义 | 页面文案 | 来源 |
| --- | --- | --- | --- |
| not_reported | Provider 未返回或不支持 | Provider 尚未提供此项状态 | capability registry / response metadata |
| pending | Provider 明确回报待结算 | 待结算（Provider 状态） | Provider API/report event |
| available | Provider 明确回报可进入 payout | Provider 显示可结算 | Provider API/report；记录可用余额定义 |
| payout_requested | Provider 确认收到请求 | 已提交结算请求 | Provider payout ref |
| payout_processing | Provider 回报处理中 | 结算处理中 | Provider payout status |
| paid | Provider 回报完成 | Provider 显示已完成 | Provider payout report/event |
| failed | Provider 回报失败 | 结算失败，需要处理 | Provider failure code |
| on_hold / reserved | Provider 回报资金受限/储备 | 资金受限／储备中 | Provider balance/reserve evidence |
| unknown | 查询异常/状态缺失 | 状态待核实 | 同步查询与对账 case |

**不得**把 `available` 映射为 GCOS withdrawable wallet balance；展示须标注来源、时间、币种、账户与状态定义。

## 6. Refund / Dispute / Reserve / Negative Balance 责任闭环

| 场景 | 需确定的责任 | GCOS 行为 | 禁止 |
| --- | --- | --- | --- |
| 退款申请 | 发起主体、本金/买家费/抽成/税/处理费/FX 由谁承担 | 建 refund case；验证可退余额与原交易；幂等；Provider 确认才完成 | API 200 即标到账；对未知状态重复发起 |
| 退款 pending/failed | 查询/重试/取消/升级主体 | 记录原交易与退款 ref、状态原因；超时先 retrieve | 人工改 Provider 事实或账本历史 |
| Chargeback/Dispute | 事件、举证、提交主体；本金/费用/汇兑/罚款责任 | 建 Dispute Case、截止日、证据 checklist、责任人、结果 | 保证争议结果；漏 deadline |
| Reserve | 设置/释放主体；比例、基数、期限、释放条件 | 记录 source、effective/release date、reason、currency | GCOS 自行扣留/释放第三方本金 |
| Negative balance | Provider 向谁追索；是否向商户追索/抵扣未来 proceeds | 显示 Provider 事实；建风险与财务 case；暂停风险范围新交易 | 未经授权从另一商户或 GCOS 账户填补 |
| 账户 restricted/closed | 未结款项、退款、拒付、reserve、订单义务 | 停新支付；售后继续；保留证据 | 因关户删除订单/财务/争议记录 |

## 7. 账务分层与三方对账

```
Order/Quote(经济金额) ──► Provider transaction(实际资金事件) ──► GCOS revenue subledger(合同费用收入)
        │                            │                              │
        └──── 交易—Provider—settlement 三方对账 ◄────────────────────┘
```

| 记录域 | 必须记录 | 不允许简化 |
| --- | --- | --- |
| Order/Quote | 本金、折扣、税、买家费、预计抽成、交易币种、政策版本、quote hash | 合并为 total_fee |
| Provider transaction | transaction ref、实际金额币种、状态、账户 ref、实际 provider fee | 用本地订单状态推断已收款 |
| Merchant proceeds observation | 报表行、账户 ref、金额币种、hold/reserve/adjustment、有效时间 | 自算 merchant withdrawable balance |
| GCOS revenue subledger | buyer fee receivable/collected、commission、SaaS、resource、reversal | 把商户本金计入 GCOS 营收 |
| Settlement/payout | payout ref、净额、币种、状态、日期、费用、失败码 | 用订单金额表示实际结算金额 |
| Reconciliation case | 预期与实得差额、source refs、原因、owner、SLA、审批关闭证据 | 人工改账后删除差异历史 |

对账键优先官方交易 reference；金额、币种、商户账户、日期、状态均需匹配；未匹配/重复/金额差/币种差/缺 payout 建 Reconciliation Case；手工核销 Maker-Checker；高风险差异可关闭相关市场新 Live payment。

## 8. Webhook、事件与恢复

- 验签、时间窗、防重放；敏感字段脱敏/加密；先持久化原文再快速 ACK；业务异步。
- `provider_event_id` 唯一约束；无唯一 id 时用官方确认的复合去重键。
- 乱序不按接收时间覆盖；必要时 retrieve 权威状态与版本推进。
- 超时先查询既有 reference；不在未知状态生成新付款/退款。
- 重试指数退避、max、DLQ、人工 replay；重放保留 original_event_id 与 replay_id。
- Provider API / Webhook / 对账文件三种来源互校；冲突进 reconciliation case，不自动忽略。

## 9. B 路径验收测试（F.13，B-001~B-014）

| Case | 场景 | 预期 |
| --- | --- | --- |
| B-001 | capability 未审批 | 不调用 Live endpoint；checkout 显示不可用 |
| B-002 | GCOS approved 但 Provider 未 enabled | 草稿可用；禁建 Live Intent |
| B-003 | account restricted/action_required | 停新 Live；已付款订单继续售后 |
| B-004 | 金额/币种与 Quote 不符 | unknown_review；禁自动交付；告警+工单 |
| B-005 | Webhook 重复/乱序/签名错误 | 重复无副作用；乱序不回滚；签名错误拒绝告警 |
| B-006 | 成功但资金归属证据缺失 | 不得过 LTP；建财务差异 case |
| B-007 | Payout 状态未提供 | 显示 Not reported/Unknown，不虚构金额 |
| B-008 | capability 未批准却发起 Payout | 按钮隐藏/禁用，返回 NOT_SUPPORTED |
| B-009 | 退款提交超时 | retrieve 原状态，不重复提交 |
| B-010 | Chargeback 触发负余额 | 存 Provider 事实与责任 case；不跨租户扣款 |
| B-011 | Reserve 释放 | 仅按 Provider 事件更新 |
| B-012 | 合同/capability 暂停 | 关闭 corridor 新交易，保留历史售后 |
| B-013 | Settlement report 重复导入 | hash/batch 去重，无重复分录 |
| B-014 | Live key 误配到 staging | 环境门禁拒绝启动或拒绝 Live call |

## 10. Live Enablement 与 LTP（简述，详见 PRD 附录 M）

- 每 capability 设为 APPROVED_LIVE_LIMITED，绑定市场/商户类型/币种/支付方式/生效日期。
- 正式字段映射、OpenAPI schema、Webhook signatures、idempotency、error mapping 完成。
- Sandbox contract test 覆盖 onboarding/payment/fee allocation/payout/refund/dispute/negative balance/reconciliation。
- 密钥进 Secret Manager；法律/税务/财务/安全/Provider/创始人共同签 Go/No-Go。
- 小额真实试点：单一 corridor、单一商户类型、单一付款方式；逐笔对账与限额监控；一键 kill switch。
- LTP 不得由 Mock/Sandbox/GCOS 自算余额替代；商户资金归属须 Provider 端可核实。
