# GCOS-PHASE5-CORRIDOR-AND-PROVIDER-ANALYSIS-001

任务：`GCOS-PHASE5-COMMERCIAL-READINESS-AND-FOUNDER-DECISION-PACKAGE-001` / D-1、D-2  
性质：首发 Corridor 与 Provider 公开资料分析；不构成法律/税务意见；具体能力以正式合同与官方文档为准  
外部资料检索日期：2026-12-06

## 1. Corridor 候选

PRD §30.3 列出新加坡、中国香港、中国台湾为优先评估候选；§0.5 要求七字段必须先决。下表为候选评估，不是已批准清单。

| 候选 | 商户侧可行性 | 买家侧可行性 | 主要风险 | 建议 |
|---|---|---|---|---|
| 新加坡 | 公开资料显示 Airwallex SG 为 Full account 市场，MAS MPI 明示 Merchant Acquisition，客户资金隔离信托结构 | 信用卡/本地支付方式覆盖较广；SGD 单币种最简 | GCOS 签约实体是否被接受待确认；Global Account 不支持 PayNow Alias | **首选候选** |
| 中国香港 | Airwallex HK 实体覆盖香港、中国内地、中国澳门、中国台湾等注册地；Full account 市场 | 多币种 Global Account 覆盖广；需确认 MSO/SVF 产品边界 | 资金保障结构与 SG 不同；储值/预付卡另涉 SVF | 备选候选 |
| 中国台湾 | 仅 Ledger account，资金法律归平台；无 Full account；无 Global Account | JKOPay 买家收单可由境外 Full 主体申请，需 Provider 确认 | 商户不能作为 Full MoR 收终端客户款；本地牌照门槛高 | **不建议作为首发商户 corridor** |

## 2. PRD 七字段分析

| 字段 | PRD 要求 | 当前分析 | 状态 |
|---|---|---|---|
| GCOS contracting entity | 完整法律名称、注册地、编号、签字授权 | 工作区未提供可批准信息 | 待创始人/法务确认 |
| Provider contracting entity / product | 以 Airwallex 合同与官方产品文件为准 | 官方公开名称对应 Payments for Platforms / Connected Accounts；不得写为单一 Platform Merchant API | 待合同确认 |
| Merchant corridor | 商户国家、形态、业务、UBO、KYB/KYC | 新加坡优先，中国香港备选，中国台湾商户不建议首发 | 待确认 |
| Buyer corridor | 允许买家所在地与支付方式；IP 不能单独判定法律居住地 | 新加坡/中国香港优先；中国台湾买家 JKOPay 需书面确认 | 待确认 |
| Product vertical | 首个真实交易只选一个垂直 | 建议数字商品；数字委托服务 Live disabled | 待创始人裁决 |
| Currencies | 四币种分开，无批准组合不结账 | 建议 SGD pricing/transaction/settlement；display 可为参考价 | 四字段待 Provider 确认 |
| Fee model | 买家费/抽成/SaaS 费需合同、法务、Provider 证据 | 当前全部 disabled；2% 目标不得描述为已启用 | 待确认 |

## 3. Airwallex 适用性

公开资料显示 Airwallex 官方没有单一“Platform Merchant API”产品名；相关能力由以下组合构成：

- Payments for Platforms：平台收单/嵌入式金融产品线。
- Connected Accounts：平台为客户创建的关联账户；分 Ledger / Withdrawal / Full 三层。
- Payment Intents / Embedded Elements / Hosted Payment Page：收单。
- FundsSplit / CA Transfer / Charge：资金分配与平台费收取。
- Transfers / Payouts：出款到银行账户。
- Onboarding verification / Embedded KYB / RFI：身份与业务核验。

普通 Merchant API 或 API Key 不等于平台商户合同、Connected Account 权限、split、payout 或某国家资格获批。

## 4. Provider 替代方案

| Provider | 公开能力 | 优势 | 风险/待确认 |
|---|---|---|---|
| Airwallex | Connected Accounts、多币种钱包、FundsSplit、200+ 国家出款、SG/HK 实体结构 | 与 PRD 跨境/多币种/平台费方向最贴近 | 需合同确认平台模式、费用分配、reserve、国家/币种能力；无公开自助平台报价 |
| Stripe Connect | 嵌入式 onboarding、验证筛查、split/payout、135+ 币种、180+ 国家收款 | 生态成熟，文档丰富 | 跨境 payout 受平台/子账户区域限制；需确认 SG/HK/中国台湾能力 |
| Adyen for Platforms | KYC/KYB、split、dynamic reserve、global payout、自有银行牌照 | 企业级合规和风险能力 | 商务门槛较高；需确认目标 corridor 与 MoR 结构 |
| Checkout.com Platforms | 子实体 onboarding、split、payout | 欧洲/美国/IAPAC 覆盖 | 平台报价和具体国家能力需商务确认 |

## 5. 首发推荐

推荐以“新加坡商户 corridor + 新加坡/中国香港买家 corridor + 数字商品 + SGD 单币种”作为首选调查方向，并完成七字段的正式填表。中国香港作为备选；中国台湾仅作为消费者支付方式评估，不作为首批商户 corridor。

## 6. 不可行/不应声称事项

- 不得声称 Airwallex 已批准 GCOS 的 Platform Merchant 模式。
- 不得声称 2% 费率、商户抽成、split 或 payout 已启用。
- 不得把 Mock/Sandbox 事件写入 Live 财务统计。
- 不得把中国台湾 Ledger 账户解释为商户自有资金账户。
- 不得用 API Key 存在推定任何 Live capability。

## 7. 上线前置条件

1. 创始人裁决 D-1/D-2。
2. 取得 Provider 正式合同、产品名、签约实体、国家/币种/支付方式能力清单。
3. 完成 Legal + Tax Gate 与 corridor 合规意见。
4. 完成 Provider sandbox contract tests。
5. 完成 LTP 与 Commercial Pilot Exit；任何 Gate 未签核不得上线。

## 8. 证据来源

- PRD：`docs/prd-audit/PRD_V22_SOURCE.md` §0.4、§0.5、附录 F/M/L、§30.3。
- 项目证据：`docs/prd-traceability-rebaseline/GCOS-REMAINING-WORK-AND-DEPENDENCY-REGISTER-001.md`、`docs/internal-platform-completion/GCOS-PHASE4-IMPLEMENTATION-REPORT-001.md`。
- 公开资料（2026-12-06 检索）：Airwallex Connected Accounts account types / wallets and funds flow / platform sample integration / JKOPay launch；MAS institution register for Airwallex Singapore；Stripe Connect features；Adyen for Platforms / payouts；Checkout.com platform comparison。具体公开链接已由检索工具返回，合同条款以正式文件为准。
