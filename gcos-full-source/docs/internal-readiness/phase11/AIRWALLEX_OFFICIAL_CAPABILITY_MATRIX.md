# Phase 11 / A1 — Airwallex 官方能力矩阵（资料研究，非集成实施）

- 研究日期 / 访问日期：**2026-12-07**
- 主要依据：Airwallex 官方开发者文档 https://www.airwallex.com/docs
- 范围：Platform / Connected Accounts、Onboarding、Verification、Payment Activation、Account Status、Payments、Funds Allocation / Transfers / Payouts、Webhooks、Refunds、Disputes、Reconciliation、API Authentication、Sandbox。
- 证据标记：`UNVERIFIED_FROM_OFFICIAL_DOCS` 表示本阶段未能从官方公开页取得足以支持结论的内容。

## 1. 结论摘要

1. Airwallex 官方文档明确存在 Platform + Connected Accounts 模型：平台可创建并代表 connected account 调 API（`x-on-behalf-of`），Airwallex 承担底层合规、银行基础设施与资金托管。Connected account 有独立 Wallet、身份、能力、交易历史与报告。
2. 官方明确给出三类 onboarding verification 集成方式：Embedded component、Hosted flow、Native API；另有 Web app 方式。Hosted/Embedded 官方文档明确写「business accounts only」；Native API 文档示例覆盖 individual / business，并允许 create → update → submit → status transitions。
3. Payment activation verification（旧称 KYB）只在 connected account 作为 Merchant of Record 并通过 Airwallex gateway 收款时适用，且仅适用于 full connected accounts；ledger-only / withdrawal accounts 不经过该阶段。
4. 官方明确给出 FundsSplit、Connected Account Transfers API、Charges API、Transfers API 等实际产品/API 名称，可支持平台与 connected account 之间分账、佣金/收益/退款类资金移动；但**分账比例、延迟结算、观察期/预留金、合同费率均需 Airwallex 商务/合规确认**。
5. 官方区域页列示 `China CN` 具备 `Full account` 与 `Ledger account` 的 onboarding eligibility，但同页明确「onboarding eligibility does not guarantee that all account types or product capabilities are available」。因此**不得据此推断中国大陆自然人、个体工商户、有限公司均可开某类账户或可收款/分账**。
6. 中国大陆本地 CNY Payout 官方页列有个人/企业受益人字段及 B2C 货物贸易、B2B 货物贸易场景，并要求 declarant / order information；**数字商品、数字服务、创作者个人银行卡 Payout 未在官方文档中被明确确认**，保持待确认。

## 2. 来源 URL 列表（均于 2026-12-07 访问）

| 主题 | URL | 备注 |
|---|---|---|
| 文档入口 | https://www.airwallex.com/docs | 产品/开发工具总览 |
| Connected Accounts 总览 | https://www.airwallex.com/docs/connected-accounts/overview | 创建、onboarding、RFI、用例入口 |
| About connected accounts | https://www.airwallex.com/docs/connected-accounts/about/about-connected-accounts | 三层平台模型、Wallet、`x-on-behalf-of` |
| Regional availability | https://www.airwallex.com/docs/connected-accounts/about/regional-availability | `China CN` / Full / Ledger 与 eligibility 限制 |
| Onboarding requirements | https://www.airwallex.com/docs/connected-accounts/onboarding/understand-onboarding-requirements | 两个合规阶段、deferred IDV 条件 |
| Onboarding verification | https://www.airwallex.com/docs/connected-accounts/onboarding/kyc-and-onboarding | Embedded / Hosted / Native 方法比较 |
| Hosted onboarding | https://www.airwallex.com/docs/connected-accounts/onboarding/kyc-and-onboarding/hosted-onboarding | business accounts only、template open ID、authorize |
| Embedded onboarding | https://www.airwallex.com/docs/connected-accounts/onboarding/kyc-and-onboarding/embedded-kyc-component | iframe、business accounts only、enablement、`kycStatus` |
| Native API onboarding | https://www.airwallex.com/docs/connected-accounts/onboarding/kyc-and-onboarding/native-api | create/update/submit、状态流转、RFI |
| Business KYC requirements | https://www.airwallex.com/docs/connected-accounts/onboarding/kyc-and-onboarding/native-api/business-kyc-requirements | sole trader 子类型（未给出 CN 明细） |
| Individual KYC requirements | https://www.airwallex.com/docs/connected-accounts/onboarding/kyc-and-onboarding/native-api/individual-kyc-requirements | individual 要求概览（未给出 CN 明细） |
| Payment activation | https://www.airwallex.com/docs/connected-accounts/onboarding/kyb-and-onboarding | MoR、full CA、状态与限制 |
| Account webhooks | https://www.airwallex.com/docs/developer-tools/webhooks/listen-for-webhook-events/account | `account.active` / `account.submitted` 等事件 |
| Payments for Platforms | https://www.airwallex.com/docs/payments-for-platforms/overview | marketplace / SaaS / PSP-agnostic 用例 |
| Payments for marketplaces | https://www.airwallex.com/docs/payments-for-platforms/use-cases/payments-for-marketplaces | Full CA vs Ledger Account 模型 |
| Gateway overview | https://www.airwallex.com/docs/payments-for-platforms/airwallex-gateway/airwallex-payment-gateway-overview | MoR、FundsSplit、资源 owner/lodger、争议/储备归属 |
| Process payments and manage funds | https://www.airwallex.com/docs/payments-for-platforms/airwallex-gateway/process-payments-and-manage-funds | FundsSplit 定义 |
| PSP-agnostic | https://www.airwallex.com/docs/payments-for-platforms/psp-agnostic/implement-your-psp-agnostic-solution | platform fee、Collateral Account、holding account |
| Move funds between accounts | https://www.airwallex.com/docs/global-treasury/move-funds-between-accounts | Connected Account Transfers / Charges |
| Create a transfer | https://www.airwallex.com/docs/payments-for-platforms/pay-out-funds/create-a-transfer | `x-on-behalf-of`、beneficiary、transfer_date |
| Payouts | https://www.airwallex.com/docs/payouts/overview | Wallet / Linked Account 资金源 |
| Bank account payout network | https://www.airwallex.com/docs/payouts/payout-network/bank-accounts | China CNY local / SWIFT 覆盖 |
| China payout guide | https://www.airwallex.com/docs/payouts/payout-network/bank-accounts/china | 大陆 CNY 本地付款限制与字段 |
| China local transfer guide | https://www.airwallex.com/docs/payouts/transfers/transfers-to-from-countries-with-regulatory-requirements/china | declarant、order items、额度 |
| Payments | https://www.airwallex.com/docs/payments/overview | 160+ APM、PaymentLinks、checkout |
| Refunds | https://airwallex.com/docs/payments__refunds （页面内规范链接：https://www.airwallex.com/docs/payments/payment-operations/manage-payments/refunds） | 退款条件、状态、同工具退回 |
| Disputes | https://airwallex.com/docs/payments__disputes （页面内规范链接：https://www.airwallex.com/docs/payments/payment-operations/disputes） | 争议通知、web app / API |
| Reporting | https://airwallex.com/docs/payments__reporting （页面内规范链接：https://www.airwallex.com/docs/payments/payment-operations/reporting） | 对账报告 |
| Webhooks | https://www.airwallex.com/docs/developer-tools/webhooks/listen-for-webhook-events | 订阅、HMAC-SHA256、200 OK、重试 |
| Webhooks overview | https://airwallex.com/docs/developer-tools/webhooks/webhooks-overview | 幂等、顺序不保证、重试约 3 天 |
| API | https://www.airwallex.com/docs/developer-tools/api | access token、版本、错误处理 |
| API Access Token | https://www.airwallex.com/docs/api/authentication/api_access_token/login | Client ID + API key、30 分钟 token、scopes |
| Sandbox | https://www.airwallex.com/docs/developer-tools/sandbox-environment | 独立环境、无真实资金、仿真 API |

## 3. 能力矩阵

分类：`S` = 官方明确支持；`A` = 需要申请/开通/合同确认；`U` = 当前无法确认 / `UNVERIFIED_FROM_OFFICIAL_DOCS`。

| 能力主题 | 分类 | 官方依据与边界 |
|---|---|---|
| Platform / Connected Accounts | S | 平台创建并管理 connected accounts；可代表 CA 调用 Accounts APIs；Airwallex 处理合规与资金托管。CA 有独立 Wallet、身份、能力、交易历史。 |
| Connected Account 创建及关联 | S/A | `Create a connected account` 返回 `account_id`，文档明确「created through this endpoint are linked to your platform」；`account.connected` 事件可监听。具体平台能力开通/CA 类型需商务确认。 |
| Hosted Onboarding | S/A | 官方支持重定向至 Airwallex 托管表单；`Create hosted flow instance` + `Authorize the flow`；错误码与 RFI 处理明确。前提：平台账号已启用 hosted flow 并取得 template open ID；需联系 Account Manager。官方文档明确 **business accounts only**。 |
| Embedded Onboarding | S/A | iframe 预构建 UI、`Airwallex.js`、服务端授权、`onboarding:write` scope、PKCE、`kycStatus` 重入处理。需启用 Embedded Components 与品牌配置；官方文档明确 **business accounts only**。 |
| Native API Onboarding | S/A | 支持 individual/business 资料收集、文件上传、submit；状态 `CREATED` → `SUBMITTED` → `ACTIVE` / `ACTION_REQUIRED` / `SUSPENDED`。Deferred identity verification 仅部分平台与市场可用，需风险合规审批。 |
| Verification | S | onboarding verification 对所有 CA 强制，覆盖身份、证件、制裁与 AML；三种集成方式 + web app；所有方式支持 AML/sanctions。 |
| Payment Activation（旧 KYB） | S/A | 仅当 business CA 作为 Merchant of Record 通过 Airwallex gateway 收款时适用；须先完成 onboarding verification；full CA 才适用，ledger-only / withdrawal 不适用。状态 Inactive / Under review / Active / Failed，可能部分支付方式的批准不完整。适用市场、支付方式、网站与业务模型需逐案确认。 |
| Account Status / Webhooks | S | `account.active`、`account.submitted`、`account.action_required`、`account.suspended`、`account.connected`、`account.offboarding.*`；`account.dormant` / `account.closed` 自 API 2026-08-21 可用。状态与 RFI 应通过 webhook + retrieve 双通道处理。 |
| Payments | S/A | 支持 online payments、Payment Links、Invoice、卡片与 160+ 替代支付方式；需激活支付方式、配置 settlement currency、reserve/PCI。具体市场、MCC、数字商品/服务可用性需确认。 |
| Funds Allocation（官方名称） | S/A | 官方名称为 **FundsSplit**：PaymentIntent 的收款在多个目的地之间分配；Gateway 两种模型为 collect payments directly / on behalf of connected accounts。另有 **Connected Account Transfers API**（平台 Wallet → CA Wallet，同币种，用于佣金/销售收益/退款）与 **Charges API**（CA Wallet → 平台 Wallet，同币种，用于手续费/扣费）。具体比例、费率、可分配主体、合同约束需确认。 |
| Transfers / Payouts | S/A | `Create a new transfer` API；平台可用 `x-on-behalf-of` 代表 CA；beneficiary 字段随国家/币种/ Clearing system 动态 schema 变化；支持 `transfer_date`、LOCAL / SWIFT。Payout network 称 local payout 100+ / 120+ 国家地区（不同页面口径），SWIFT 200+ 国家地区、90+ 币种。 |
| 中国大陆 CNY Payout | S/A | China 页列 LOCAL CNY（UnionPay / NUCC）与 SWIFT；本地 CNY 需 declarant information + order information；官方列示用途为 B2C 货物贸易、B2B 货物贸易且货物需从中国出口；个人受益人字段含 `personal_id_type=CHINESE_NATIONAL_ID`。能力启用 `transfer_cny_local` 需提交申报人资料并等待 `ENABLED`。**数字商品/数字服务、创作者个人银行卡 Payout 未确认**。 |
| Refunds | S | 原支付成功、未处于争议晚期、支付方式支持且在时限内、有可退余额时可退；退款退回原支付工具；`RECEIVED` / `ACCEPTED` / `SETTLED` / `FAILED` 与对应 webhook；API `/pa/refunds/create`。 |
| Disputes | S | 争议通过 email/webhook 通知；可在 web app 查看或通过 API 查询/处理；Airwallex 协助流程但一般不控制结果。费用与责任按 gateway 模型（平台或 CA owning payment）不同。 |
| Reconciliation | S | Payment activity export、Settlement report、Fee report、Transaction reconciliation report、Balance activity report；可通过 web app / Settlements API / Financial Reports API / Settlement Records API 获取。 |
| Webhooks | S | HTTP POST JSON；`x-timestamp` + `x-signature`（HMAC-SHA256）；必须返回 200；失败重试约 3 天；事件 id 幂等、顺序不保证。需 HTTPS 与 IP whitelist。 |
| API Authentication | S | Client ID + API key 换 30 分钟 access token；`Authorization: Bearer`；按 API key scopes 授权；多账号可用 `x-login-as`；平台代表 CA 用 `x-on-behalf-of`；仅 HTTPS。 |
| Sandbox | S/A | 独立环境、无真实资金移动；官方称可访问除 Connected Account APIs 外的产品；测试 Connected Account APIs 需联系 Sales；另有 Connected Accounts 仿真 API 与 `x-on-behalf-of` 仿真。不得据此在本阶段连接生产。 |

## 4. 未确认项清单（必须在商务/合规阶段关闭）

1. **中国大陆主体适用性**：Regional availability 列 `China CN` 为 Full/Ledger onboarding eligibility，但同页明确不保证所有账户类型/能力；不得推断大陆自然人、个体工商户、有限公司可开通哪类账户或可收款。
2. **Hosted / Embedded 仅 business accounts**：官方文档明确 business only；Native API 虽出现 individual 示例，但不能据此推断中国大陆自然人/个体工商户适用。
3. **Payment Activation**：中国大陆主体、数字商品/数字服务、具体支付方式是否可批准；网站/MCC/业务模型要求；部分批准与最终拒绝的申诉路径。
4. **FundsSplit / 分账比例**：平台佣金、卖家分账比例、上限、币种、跨区限制、退款/争议时的回冲逻辑需合同确认。
5. **延迟结算 / 观察期 / Reserve plan**：官方仅说明可能基于风险与行业应用 reserve，具体周期、比例、释放条件、是否可用于大陆创作者均未公开确认。
6. **大陆个人银行卡 Payout**：官方 China 页确认 CNY 本地付款字段与货物贸易场景；对创作者服务费、数字商品/数字服务、个人银行卡收款的组合用途 `UNVERIFIED_FROM_OFFICIAL_DOCS`。
7. **Ledger Account / Withdrawal Account**：same-name payout、200+ 国家覆盖与中国大陆个人受益人组合需逐案确认；官方 marketplace 页仅写 Ledger Account「limited - restricted to same-name payout only」。
8. **Airwallex 法律实体与监管口径**：Regional availability 说明可能由非本地法律实体/监管模型服务某市场，需确认 GCOS 场景下签约主体、税务与数据合规。
9. **Sandbox Connected Account APIs**：普通 sandbox 不直接包含 Connected Account APIs，需 Sales 开通；本阶段不得因此提交真实资料。
10. **退款/争议责任归属**：collect directly 与 on behalf of CA 两种 gateway 模型的 fees / disputes / reserves / refunds 归属不同，需在合同中固定后再实现账务映射。

## 5. 与 GCOS 的边界含义

- GCOS **不托管资金**：真实资金、Wallet、余额、结算、提现只存在于 Airwallex（或其他持牌 Provider）的账户体系中；GCOS 数据库只能保存内部账本/事件镜像/对账状态，不得充当资金账户。
- GCOS **不做 MoR**：不得自称法律上的 merchant of record、转售方或税务责任主体；是否由平台、connected account 或第三方 MoR 承担，须由合同和业务模型确定。
- GCOS **不伪装余额**：UI/API 不得把内部记账字段包装成「GCOS 余额」「可提现余额」或 Airwallex Wallet 余额；如需展示，只能明确标注为第三方 Provider 状态的只读镜像，并带 Provider、账户、更新时间与状态来源。
- 本阶段只做资料研究与边界记录，不据此实现生产资金流、不生成真实身份资料提交流程、不启用真实 payout。

## 6. 阶段声明

**本阶段不连接生产 / 不提交真实身份资料 / 不触碰真实资金。** 本文档不构成 Airwallex 对中国大陆自然人、个体工商户、有限公司、数字商品/数字服务、分账比例、延迟结算、观察期或大陆个人银行卡 Payout 的可用性承诺；所有未确认项均以 Airwallex 官方商务、合规与合同书面答复为准。
