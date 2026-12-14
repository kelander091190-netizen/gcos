# Phase 11 / C3 — Provider 与创作者 Payout 资料矩阵（仅研究，非代码集成）

- 研究日期 / 访问日期：**2026-12-07**
- 范围：Stripe Connect、Adyen for Platforms、Checkout.com、中国大陆合规跨境支付机构、第三方 MoR。
- 重点：中国大陆自然人 / 个体工商户 / 有限公司、数字商品与数字服务、平台佣金、商户分账、延迟结算、大陆个人银行卡 Payout。
- 证据标记：`UNVERIFIED_FROM_OFFICIAL_DOCS` 表示未从官方公开页取得足以支持结论的内容；本文件不把营销材料或新闻稿当作监管许可证明。

## 1. 结论摘要

1. 已核查的官方资料中，**没有任何一家 Provider 明确同时确认**：中国大陆自然人/个体工商户/有限公司 + 数字商品/数字服务 + 平台佣金 + 商户分账 + 延迟结算 + 大陆个人银行卡 Payout 的完整组合。
2. Stripe Connect、Adyen for Platforms、Checkout.com 官方文档均明确具备平台入驻、分账/佣金与 Payout 能力；但已抓取的官方可用地区页中，Stripe Connect Express/Custom 与 Adyen for Platforms 未列中国大陆，仅列中国香港/中国澳门/中国台湾等；Checkout.com 已抓取页面未给出中国大陆可用性明细。均须商务/合规确认后才能纳入 GCOS 路径。
3. Airwallex 官方 China payout 文档确认 CNY 本地付款与部分货物贸易场景，但对数字商品/服务及创作者个人银行卡用途未确认；该结论不得外推到其他 Provider。
4. 中国大陆跨境支付机构只能以「持牌主体 + 具体业务许可 + 合同场景」逐家核验；本阶段未取得逐家官方许可与产品能力文件，统一标记 `UNVERIFIED_FROM_OFFICIAL_DOCS`。
5. 第三方 MoR（如 Paddle、Stripe Managed Payments）适合数字商品/服务的税务与合规转售模型，但这改变法律关系；GCOS 不因此成为 MoR，也不得把创作者分账包装成 MoR 结算。

## 2. 来源 URL 列表（均于 2026-12-07 访问）

| Provider / 类别 | URL | 备注 |
|---|---|---|
| Stripe Connect | https://docs.stripe.com/connect | 平台、charges、balances、payouts 总览 |
| Stripe Connect accounts（Legacy） | https://docs.stripe.com/connect/accounts | Standard / Express / Custom；可用地区未列中国大陆 |
| Stripe Connect charges | https://docs.stripe.com/connect/charges | direct / destination / separate charges and transfers、application fee、`on_behalf_of` |
| Stripe Connect payouts（产品页） | https://stripe.com/zh-my/connect/payouts | 全球打款与入驻营销描述，不作为监管许可证明 |
| Stripe embedded finance availability | https://stripe.com/use-cases/embedded-finance/availability | Instant Payouts / next-day settlement 区域表 |
| Stripe Managed Payments eligibility | https://docs.stripe.com/payments/managed-payments/eligibility | 数字产品、不支持 Connect platforms；具体支持地区清单未抓取到 |
| Adyen for Platforms | https://docs.adyen.com/platforms/ | onboard/verify、split payments、payouts、reports；支持地区未列中国大陆 |
| Adyen Managed payouts | https://docs.adyen.com/platforms/managed-payouts | Standard T+2 / Accelerated T+1、本地同币种限制 |
| Adyen payouts（产品页） | https://adyen.com/payouts | 190+ 国家与实时付款营销描述 |
| Checkout.com Platforms | https://checkout.com/docs/platforms | sub-entity、sole trader/company、split、payouts |
| Checkout.com onboard sub-entities | https://checkout.com/docs/platforms/onboard-sub-entities | API / Dashboard / Hosted Onboarding、webhook 状态 |
| Checkout.com marketplaces | https://checkout.com/solutions/marketplaces | 佣金类型、splits、payout schedules 营销描述 |
| 中国大陆监管核验入口 | https://www.pbc.gov.cn/ 、https://www.safe.gov.cn/ | 仅作为监管信息核验入口；本阶段未取得逐家许可明细 |
| Paddle | https://paddle.com/ | Merchant of Record、数字产品、300+ markets |
| Paddle blog | https://paddle.com/blog/paddle-launches-ai-toolkit-bringing-global-selling-into-ai-workflows | MoR legal reseller、payments/tax/compliance 表述 |
| Lemon Squeezy | https://www.lemonsqueezy.com/merchant-of-record | 官方页显示 winding down，并建议迁移至 Stripe Managed Payments |
| Airwallex China payout（对照） | https://www.airwallex.com/docs/payouts/payout-network/bank-accounts/china | 仅作为 A1 对照，不推断其他 Provider |

## 3. Provider 能力矩阵

分类：`S` = 官方明确支持；`A` = 需要申请/开通/合同确认；`U` = 当前无法确认 / `UNVERIFIED_FROM_OFFICIAL_DOCS`。

| Provider | 官方明确支持 | 需要申请/开通/合同确认 | 当前无法确认（GCOS 关键场景） |
|---|---|---|---|
| Stripe Connect | 入驻与验证；direct / destination / separate charges and transfers；application fee；balances；payouts / external accounts；`on_behalf_of` 影响 business of record。 | 中国大陆主体开户/收款是否可用；Instant Payouts / next-day settlement 区域、币种、资格；Connect 平台费率、负余额、争议责任。 | 中国大陆自然人/个体工商户/有限公司作为 connected account；数字服务分账到大陆个人银行卡；延迟结算/观察期具体规则。 |
| Adyen for Platforms | onboard & verify users；split payments、deduct costs、hold funds；managed / custom payouts；reports & reconciliation。Managed payouts 官方给出 Standard T+2、Accelerated T+1（工作日），且 managed payouts 限同国家同币种本地付款。 | 中国大陆用户入驻与收款；平台与用户合同关系、MCC、资金留存、custom payout 跨境路径；Adyen contact 配置。 | 中国大陆自然人/个体工商户/有限公司；数字商品/数字服务 + 大陆个人银行卡 Payout；具体分账比例与观察期。 |
| Checkout.com | Platforms 支持 onboard sub-entities、split funds、payouts；sub-entity 可为 sole trader 或 incorporated company；Hosted Onboarding、API/Dashboard 提交与 webhook 状态。产品页描述 fixed / variable / compound commission、on-demand/daily/weekly/monthly payout schedule。 | 中国大陆实体/个人可用性；MCC / processing channel；佣金与 split 规则；payout 到银行卡/账户的国家与币种清单。 | 中国大陆自然人/个体工商户/有限公司是否可入驻；数字服务场景的法规口径；大陆个人银行卡 Payout；延迟结算与储备金。 |
| 中国大陆合规跨境支付机构 | 本阶段未从监管官方页取得逐家许可与产品能力明细。 | 逐家核验支付业务许可证、跨境人民币/外汇资质、实际业务合同、可结算行业与主体类型；不得以品牌名替代许可核验。 | 全部能力与费率：**UNVERIFIED_FROM_OFFICIAL_DOCS**。包括自然人/个体工商户/有限公司、数字商品/服务、平台佣金、商户分账、延迟结算、大陆个人银行卡 Payout。 |
| 第三方 MoR（Paddle / Stripe Managed Payments 等） | Paddle 官方自称数字产品 Merchant of Record，管理 payments/tax/compliance/billing 覆盖 300+ markets；Stripe Managed Payments 官方支持数字产品、明确不支持 Connect platforms / platform-controlled accounts。 | 卖方主体所在地是否在支持清单；数字商品税码、产品类别、争议/退款规则、结算周期；合同中的 reseller / liability 条款。 | 中国大陆卖方/创作者资格、中国大陆个人银行卡 Payout、GCOS 平台内多卖家分账是否仍可由 MoR 承载。Lemon Squeezy 官方页显示停止新增并计划 2027-03-31 停止处理，不应作为新集成默认选项。 |

## 4. 重点场景矩阵

| 场景 | Stripe Connect | Adyen for Platforms | Checkout.com | 大陆持牌跨境支付机构 | 第三方 MoR |
|---|---|---|---|---|---|
| 中国大陆自然人 | U：Connect 可用地区页未列中国大陆 | U：支持地区未列中国大陆 | U：已抓取页未列明 | U：逐家核验 | U：Paddle/Stripe MP 支持地清单未抓取到中国大陆 |
| 中国大陆个体工商户 | U：同上 | U：同上 | U/需确认 sole trader 是否映射 | U：需监管与合同确认 | U |
| 中国大陆有限公司 | U：同上 | U：同上 | U：需确认公司入驻地区 | U：需监管与合同确认 | U |
| 数字商品/数字服务 | S（Connect 可处理支付；MoR 另有 Stripe Managed Payments）/A | S（平台支付处理）/A | S/A | U | S（Paddle、Stripe Managed Payments 明确面向数字产品） |
| 平台佣金 | S：`application fee` / destination 留存 | S：deduct costs | S：fixed/variable/compound commission（产品页） | U | A：取决于 MoR 合同，GCOS 不得自任 MoR |
| 商户分账 | S：direct/destination/separate charges transfers | S：split payments | S：split funds | U | U：MoR 与 marketplace 分账并非同一法律关系 |
| 延迟结算 | A：区域与 `delay_days` 等需确认 | S/A：managed payouts Standard T+2、Accelerated T+1；具体合同为准 | A：payout schedule 产品页描述，需合同 | U | U |
| 大陆个人银行卡 Payout | U：未确认 | U：未确认 | U：未确认 | U：需逐家许可与合同核验 | U：未确认 |

## 5. 未确认项清单

1. 中国大陆三类主体（自然人、个体工商户、有限公司）在各 Provider 的开户、KYC/KYB、收款、提现资格差异。
2. 数字商品/数字服务的 MCC、税码、消费者保护、退款与争议规则是否允许通过平台分账而非 MoR 直接销售。
3. 大陆个人银行卡 Payout 的合规依据：申报主体、订单/服务凭证、外汇/人民币结算路径、银行卡而非银行账户的可行性。
4. 平台佣金与商户分账的比例、上限、币种、跨币种、退款/争议回冲、负余额责任。
5. 延迟结算/观察期/储备金：时长、触发条件、释放规则、是否对创作者可见及如何对账。
6. 监管与合同口径：中国大陆持牌机构的逐家许可证范围、跨境人民币/外汇资质、数据跨境与个人信息处理边界。
7. MoR 与 GCOS 的边界：若采用第三方 MoR，谁是对消费者/税务/退款的法律责任主体，GCOS 是否仅保留订单与 entitlement 镜像。
8. Sandbox 范围、真实资料提交门槛、上线前生产权限与财务审批链。

## 6. 与 GCOS 的边界含义

- GCOS **不托管资金**：不持有、不沉淀、不代管用户资金；Provider 或持牌机构才是资金账户与结算主体。
- GCOS **不做 MoR**：不得对外宣称或实现为法律转售方；第三方 MoR 只作为可选外部模型，须由合同确定责任。
- GCOS **不伪装余额**：内部财务账本、积分、额度、待结算镜像不得显示为「GCOS 余额」或「可提现余额」；展示需明确来源 Provider、账户标识、状态和时间。
- 创作者 Payout 的可用路径必须先在 Contract / Compliance / Finance 三方形成书面结论，再进入任何 API 设计或生产联调。
- 本文件为资料矩阵，不构成集成授权。

## 7. 阶段声明

**本阶段不连接生产 / 不提交真实身份资料 / 不触碰真实资金。** 所有 Provider 能力以官方最新文档、商务报价与签署合同为准；凡标注 `UNVERIFIED_FROM_OFFICIAL_DOCS` 的项，不得被后续实现当作已支持能力。
