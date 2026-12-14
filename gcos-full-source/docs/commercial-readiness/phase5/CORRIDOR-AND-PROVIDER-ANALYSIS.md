# CORRIDOR-AND-PROVIDER-ANALYSIS

任务：`GCOS-PHASE5-COMMERCIAL-READINESS-AND-FOUNDER-DECISION-PACKAGE-001`  
决策：D-1、D-2  
Work ID：W-P5-001、W-P5-002  
性质：Corridor 与 Provider 公开资料分析；不构成法律/税务意见，不构成 Provider 合同确认。

## 1. Corridor 候选总览

| 候选 | 商户侧 | 买家侧 | 主要风险 | 建议 |
|---|---|---|---|---|
| 新加坡 | 公开资料显示 Airwallex SG 为 Full account 市场；MAS MPI 明示 Merchant Acquisition；客户资金隔离信托结构待合同确认 | 信用卡/本地支付方式较广；SGD 单币种最简 | GCOS contracting entity 是否被接受待确认；PayNow Alias 等能力待确认 | 首选调查方向 |
| 中国香港 | Airwallex HK 覆盖香港、中国内地、中国澳门、中国台湾等注册地；Full account 市场 | 多币种 Global Account 覆盖广 | 资金保障结构与 SG 不同；储值/预付卡另涉 SVF | 备选 |
| 中国台湾 | Airwallex Ledger account 资金法律归平台；无 Full account/Global Account | JKOPay 等买家支付方式需境外 Full 主体申请且书面确认 | 商户不能作为 Full MoR 收终端客户款；本地牌照门槛高 | 不建议首发商户 corridor |

## 2. PRD §0.5 七字段

| 字段 | 当前已知事实 | 当前缺失信息 | 外部依赖 | 推荐/待确认 |
|---|---|---|---|---|
| GCOS contracting entity | PRD 要求完整法律名称、注册地、编号、签字授权 | 工作区无可批准主体信息 | 法务/公司注册文件 | 待创始人/法务确认 |
| Provider contracting entity / product | 公开名称对应 Payments for Platforms / Connected Accounts 能力组合 | 合同主体、产品名、国家/币种能力 | Provider 合同/官方能力清单 | 待合同确认；不得写单一 Platform Merchant API |
| Merchant corridor | SG/HK/TW 为评估候选 | 商户法律实体、UBO、KYB、业务垂直 | Provider onboarding/Legal | 推荐 SG 首选调查，HK 备选 |
| Buyer corridor | PRD 要求允许买家所在地和支付方式；IP 不能单独判定 | 各 corridor 支付方式、货币、消费者规则 | Provider/法律 | 推荐 SG/HK 优先；TW 仅买家支付评估 |
| Product vertical | 当前系统支持数字商品和数字委托服务 | 首发真实交易的垂直选择 | 创始人/法务/Provider | 推荐数字商品；数字委托服务 Live disabled |
| Currencies | PRD 要求 pricing/transaction/settlement/display 四币种分开 | 四字段批准组合 | Provider/财务/税务 | 推荐 SGD pricing/transaction/settlement；display 为参考价 |
| Fee model | 2% 为商业目标，当前全部 disabled | 买家费、抽成、SaaS 费、合同费基和冲回 | Provider 合同/财务/法律 | 待确认；不得描述为已启用 |

## 3. 十类 Corridor 字段逐项分析

| 字段 | 当前已知事实 | 缺失信息 | 外部依赖 | 推荐选择 | 替代方案 | 对代码/DB/运营/合规/商业影响 |
|---|---|---|---|---|---|---|
| 商户国家或地区 | SG/HK/TW 候选；TW 商户侧限制明显 | 首发商户注册地、实体类型、UBO | Provider/法务 | SG | HK | 决定 KYB 模板、政策表、税务披露、可签商户 |
| 买家国家或地区 | SG/HK 买家侧可行性较高 | 允许买家清单、居住地判定证据 | Provider/消费者法 | SG/HK | TW 买家-only | 决定支付方式、退款规则、IP 风控与文案 |
| 交易币种 | SGD 单币种最简；四币种需分开 | pricing/transaction/settlement/display 批准值 | Provider/财务 | SGD 单币种 | HKD 多币种 | 影响 Quote hash、金额校验、对账与结算证据 |
| 支付方式 | 信用卡/本地方式由 Provider 覆盖 | 实际可用 payment method 与 activation | Provider 合同 | 以 SG 可用卡组为主 | HK 多币种/本地方式 | 影响 embedded element、失败码、退款路径 |
| 商户准入条件 | 内部 KYB/onboarding 有双闸门 | 真实 KYB 清单、银行账户、国家限制 | Provider onboarding | GCOS approved + Provider enabled | Provider-only | 影响 case 状态机、权限与运营审核 |
| KYB/KYC | 内部模拟和 display-only 状态存在 | 真实 UBO/董事/授权代表要求 | Provider/法务 | 混合合规域 | 完全 Provider-hosted | 影响实体模型、敏感资料保护、审计 |
| 税务与发票 | PRD 要求披露与发票规则 | corridor 税制、发票主体、跨境规则 | 法务/税务 | 待 Legal/Tax Gate | 延后收费试点 | 影响价格展示、receipt、财务账本证据 |
| 消费者保护与退款 | 内部退款链 Mock PASS | 真实退款窗口、即时交付同意、争议规则 | Provider/法律 | 原币种原通道优先 | 人工流程 | 影响 refund policy、订单履约、客服 Runbook |
| 资金归属与结算 | 推荐商户 Full CA，本金归商户 | 账户类型、payout 国家/币种/时效 | Provider 合同 | 商户 Full CA | 暂不收费试点 | 影响账户引用、资金证据、不可建内部余额 |
| Provider 支持范围 | Airwallex/Stripe/Adyen/Checkout.com 均有平台方向公开能力 | 具体 corridor 能力、报价、reserve、payout | Provider 书面确认 | Airwallex 候选优先 | 多 Provider 比较 | 影响 adapter、capability registry 和 commercial model |

## 4. Airwallex 候选能力边界

公开资料显示 Airwallex 官方没有单一“Platform Merchant API”产品名。相关能力由以下组合构成：

- Payments for Platforms：平台收单/嵌入式金融产品线。
- Connected Accounts：Ledger / Withdrawal / Full 三层账户。
- Payment Intents / Embedded Elements / Hosted Payment Page：收单。
- FundsSplit / CA Transfer / Charge：平台费分配与费用收取。
- Transfers / Payouts：出款到银行账户。
- Onboarding verification / Embedded KYB / RFI：身份与业务核验。

普通 Merchant API 或 API Key 不等于平台商户合同、Connected Account 权限、split、payout、refund 或任何国家/币种资格获批。

## 5. 替代 Provider

| Provider | 公开能力 | 优势 | 风险/待确认 |
|---|---|---|---|
| Airwallex | Connected Accounts、多币种钱包、FundsSplit、多国家 payout、SG/HK 实体 | 与跨境平台方向贴近 | 需合同确认平台模式、费用、reserve、国家/币种能力 |
| Stripe Connect | Embedded onboarding、验证筛查、split/payout、多币种 | 生态成熟、文档丰富 | SG/HK/TW 具体能力、payout 区域限制 |
| Adyen for Platforms | KYC/KYB、split、dynamic reserve、global payout | 企业级合规与风控 | 商务门槛高、corridor 确认 |
| Checkout.com Platforms | 子实体 onboarding、split、payout | IAPAC/欧美覆盖 | 平台报价和国家能力需商务确认 |

## 6. 推荐与不可声称事项

推荐以“新加坡商户 corridor + 新加坡/中国香港买家 corridor + 数字商品 + SGD 单币种”作为首选调查方向；中国香港作为备选；中国台湾仅作为消费者支付方式评估，不作为首批商户 corridor。

不可声称：

- Airwallex 已批准 GCOS Platform Merchant 模式。
- 2% 费率、商户抽成、split 或 payout 已启用。
- Mock/Sandbox 事件可写入 Live 财务统计。
- 中国台湾 Ledger 账户是商户自有资金账户。
- API Key 存在可推定任何 Live capability。

## 7. 上线前置条件

1. 创始人裁决 D-1/D-2。
2. 取得 Provider 合同、产品名、签约实体、国家/币种/支付方式能力清单。
3. 完成 Legal/Tax Gate 与 corridor 合规意见。
4. 完成 Provider sandbox contract tests。
5. 完成 LTP 与 Commercial Pilot Exit；任何 Gate 未签核不得上线。

## 8. 证据来源

- `docs/prd-audit/PRD_V22_SOURCE.md` §0.4、§0.5、附录 F/M/L、§30.3。
- `docs/internal-platform-completion/GCOS-PHASE4-IMPLEMENTATION-REPORT-001.md`
- `docs/prd-traceability-rebaseline/GCOS-REMAINING-WORK-AND-DEPENDENCY-REGISTER-001.md`
- 2026-12-06 公开资料检索：Airwallex Connected Accounts / wallets and funds flow / platform sample integration / JKOPay launch；MAS institution register；Stripe Connect；Adyen for Platforms；Checkout.com Platforms。具体合同条款以正式文件为准。
