# GCOS M0-01 · 08 Provider Capability Mapping

> 核心原则：GCOS 先定义内部 canonical field，再由**官方正式文档**逐项映射；无官方文档写 `NOT_EXPOSED`，合同未确认写 `NOT_APPROVED`，未知写 `OPEN_DECISION`。**不得虚构 Airwallex endpoint、字段、账户模型或资金流。** 当前所有 B 路径 capability 默认 `DISABLED`、`live_enabled=false`。

## 1. Capability Registry 设计（源自 PRD 附录 F.8）

| 字段 | 类型／要求 | 说明 |
| --- | --- | --- |
| capability_id / provider_id | ULID / FK | 唯一能力记录及 Provider 身份 |
| provider_legal_entity / contracting_entity | 受控文本引用 | 签约实体、注册地、合同编号；不由 AI 猜测 |
| product_name / api_version | 文本 | 正式产品名与 API 版本（当前 OPEN） |
| platform_entity / merchant_country / buyer_country | 国家码 + 法律实体引用 | 限定获批 corridor |
| merchant_type / product_category | 受控枚举 | 限定商户法律形态与业务种类 |
| transaction_currency / settlement_currency | ISO 4217 | 分别管理扣款与结算币种 |
| account_model / onboarding_mode | 受控枚举 | connected account / platform；hosted/direct/assisted |
| capabilities | JSONB + 规范化子行 | payment_create, fee_allocation, connected_account, refund, dispute, payout, reserve, negative_balance, settlement_report |
| evidence_refs | 文档 ID / SHA256 / URL / received_at | 合同、官方 API、Webhook、批准函、sandbox 结果 |
| approval_status | 状态枚举 | NOT_REVIEWED / EVIDENCE_PENDING / UNDER_LEGAL_REVIEW / UNDER_TECH_REVIEW / APPROVED_SANDBOX / APPROVED_LIVE_LIMITED / SUSPENDED / REVOKED |
| maker / checker / approvers | User ref | 创建、法务、技术、财务、最终审批责任人 |
| last_verified_at / version | 时间 + 整数 | 复核时间与版本 |
| live_enabled | boolean | 默认 false；未批准禁止调用 Live |

## 2. 抽象能力清单与当前状态

| capability | 抽象职责（GCOS 内部） | 当前状态 | 启用前置 |
| --- | --- | --- | --- |
| connected_account | 商户 Provider 账户引用与 onboarding 状态同步 | OPEN / DISABLED | AWX-E-002 onboarding guide + 书面批准 |
| payment_create | 创建支付并回传权威状态 | OPEN / DISABLED | AWX-E-004 Payment API + idempotency |
| fee_allocation | 买家费/商户抽成分配至不同受益方 | OPEN / DISABLED | AWX-E-003 funds flow + 合同 |
| refund | 全额/部分退款，原币种 | OPEN / DISABLED | AWX-E-006 refund guide |
| dispute | 拒付状态、证据提交、截止日 | OPEN / DISABLED | AWX-E-006 dispute guide |
| payout | 主动/自动结算状态与触发 | OPEN / DISABLED（默认 DISPLAY_ONLY） | AWX-E-007 payout guide |
| reserve | 储备/冻结状态展示 | OPEN / DISABLED | AWX-E-007/AWX-E-008 |
| negative_balance | 负余额事实展示与责任 case | OPEN / DISABLED | AWX-E-008 责任矩阵 |
| settlement_report | 结算/对账报告导入 | OPEN / DISABLED | AWX-E-009 report spec |
| webhook | 验签、事件目录、幂等 | OPEN / DISABLED | AWX-E-005 webhook reference |

## 3. 内部 canonical field → 官方映射表（全部 OPEN）

| GCOS canonical field | 官方映射需填写 | 当前状态／处理 |
| --- | --- | --- |
| provider_account_reference | 官方 account id 路径、创建方式、生命周期、是否敏感 | OPEN：等待 Platform Merchant onboarding 文档 |
| payment_reference | 官方 payment/transaction id、merchant reference、幂等字段 | OPEN：不得手写 endpoint 或 payload |
| fee_allocation_reference | 费用分配对象、金额、币种、受益方字段 | OPEN：需合同与官方 API 双重证据 |
| merchant_proceeds_reference | 商户资金归属记录／活动／账单行引用 | OPEN：需 Provider 说明其权威性 |
| payout_reference | 结算请求、状态、失败原因、银行到账 reference | OPEN：未批准不得展示主动 payout |
| refund_reference | 退款创建与检索字段、部分退款限制、状态事件 | OPEN：以官方退款文档映射 |
| dispute_reference | 争议对象、证据提交、截止时间、结果字段 | OPEN：以官方争议文档映射 |
| reserve / negative_balance | 余额、hold、reserve、负余额及追索字段 | OPEN：Provider 不提供则不自行推导 |
| settlement_report_reference | 报告下载、时间范围、币种、对账字段、文件格式 | OPEN：等待正式报表规范 |

> 官方证据登记（AWX-E-001…010）当前全部 OPEN，见 `07_ENGINEERING/AIRWALLEX_OFFICIAL_EVIDENCE_REGISTER.md` 与 PRD 附录 L。

## 4. Adapter 内部接口（非 Airwallex endpoint）

| 内部接口 | 职责 | 幂等／验证 |
| --- | --- | --- |
| getCapabilities(corridor, merchant) | 读取获批 registry 与生效版本 | 无唯一可用 capability 返回 NOT_SUPPORTED/DISABLED |
| createConnectedAccountOnboarding(merchant) | 按获批模式生成账户引用/session | merchant + onboarding request id 幂等；不存 KYB 原件 |
| retrieveMerchantAccountStatus(ref) | 同步账户状态与 requirements | 记录 source、retrieved_at、status version |
| createPaymentIntent(order, quote, capability) | 按已核准资金流创建交易 | Idempotency-Key；金额币种与 account ref 校验 |
| retrievePayment(ref) | 处理未知状态/超时/乱序 | 不重复扣款；核对金额币种 |
| createRefund(payment, refund_request) | 创建退款 | 累计不超可退额；同请求幂等 |
| retrieveDispute(ref)/submitEvidence(case) | 同步争议、提交证据（仅获批） | deadline、证据 hash、审批记录 |
| retrievePayouts(account, period) | 同步结算与 Payout 状态 | 只读 Provider facts；分页与重复导入检测 |
| importSettlementReport(batch) | 导入结算/对账报告 | 文件 hash、batch id 唯一、行级 source ref |

## 5. 官方证据 → 启用映射（Gate）

| Evidence ID | 类别 | 当前 | 解锁的 capability |
| --- | --- | --- | --- |
| AWX-E-001 | Platform Merchant agreement | OPEN | 全部 B 路径前置 |
| AWX-E-002 | Connected Account onboarding | OPEN | connected_account |
| AWX-E-003 | Funds flow / fee allocation | OPEN | fee_allocation |
| AWX-E-004 | Payment API / idempotency | OPEN | payment_create |
| AWX-E-005 | Webhook signature / events | OPEN | webhook |
| AWX-E-006 | Refund / dispute / chargeback | OPEN | refund, dispute |
| AWX-E-007 | Payout / settlement / reserve | OPEN | payout, reserve |
| AWX-E-008 | Negative balance / liability | OPEN | negative_balance |
| AWX-E-009 | Reconciliation report / fees | OPEN | settlement_report |
| AWX-E-010 | Data processing / security | OPEN | 合规 Gate |

## 6. 每笔交易的资金流可重建要求（PMF-002）

系统必须记录：付款人、交易创建主体、Provider 商户账户、商户资金归属、平台费用受益方、处理费承担方、结算账户。缺任一项不得视为可进入 Live；Provider 未提供的字段显示 `Not provided / Unknown`，不得由 GCOS 推导伪装（PMF-005）。

## 7. 明确禁止

- API Key 存在 ≠ Platform Merchant / Connected Account / split / Payout / 国家资格获批（PMF-001）。
- 普通 GCOS 商户账户代收第三方本金再转付（PMF-003）；不建内部 merchant wallet。
- ledger total 标为 withdrawable balance（PMF-004）。
- 虚构 endpoint/字段、人工改 Provider 事实或账本历史。
