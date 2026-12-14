# COMMERCIAL-PILOT-EXIT-CRITERIA

任务：`GCOS-PHASE5-COMMERCIAL-READINESS-AND-FOUNDER-DECISION-PACKAGE-001`  
决策：D-8  
Work ID：W-P5-008  
性质：Commercial Pilot 退出标准设计；不执行真实资金、不连接真实 Provider、不部署生产。  
基线：PRD 附录 M、Phase 3/4 最终报告。

## 1. 阶段分层

| 类型 | 定义 | 是否真实资金 | 当前状态 |
|---|---|---|---|
| Mock Pilot | 完全 Mock Provider 与资金事件 | 否 | 内部链路已验证 |
| 内部封闭测试 | 内部人员与隔离环境，Provider 可 Mock | 否 | 已具备证据 |
| Provider Sandbox Pilot | Provider 沙箱契约测试 | 否 | NOT_STARTED |
| Limited Live LTP | 单 corridor 小额真实交易 | 是 | NOT_STARTED |
| Controlled Commercial Pilot | 小范围真实商户与买家 | 是 | NOT_STARTED |
| 正式商业发布 | 多 corridor/扩大开放 | 是 | NOT_READY |

不得把 Mock Pilot 或内部封闭测试写成真实商业试点通过。

## 2. S0–S5 阶段门

| 阶段 | 目标 | 退出条件 | 未通过处理 |
|---|---|---|---|
| S0 内部 Mock 验收 | 复用 Phase 3/4 证据 | Mock E2E、PG16、浏览器、退款新数据链 PASS | 不进入 Provider 阶段 |
| S1 Provider Sandbox Contract Tests | 验证字段/状态/Webhook/错误码 | 官方 sandbox 契约测试 PASS，字段映射登记完成 | capability disabled |
| S2 内部演练 | 跑通退款/争议/对账/告警 Runbook | 演练证据与值班表齐备 | 不进入 LTP |
| S3 Limited Live LTP | 单 corridor 小额真实交易 | PRD 附录 M LTP 通过标准全部满足 | 暂停新交易，保留售后 |
| S4 Controlled Commercial Pilot | 小范围商户与买家 | Pilot Exit 指标达标且 Gate 签核 | 回滚或缩小范围 |
| S5 Exit Review | 决定是否扩 corridor | Market Launch Record 与 capability review 完成 | 不得推论全球可用 |

## 3. 商户准入

- 仅允许 GCOS approved 且 Provider enabled 的商户进入 allowlist。
- KYB/KYC、UBO、银行账户、国家、商品类别与 Provider 状态分别记录。
- action_required / restricted / missing capability 一律 fail-closed。
- 记录 account status snapshot、merchant id、store/product version。
- 商户合同、商品审核、账户安全与高权限 MFA 必须完成。

## 4. 买家交易链路

| 场景 | 必须验证 | 证据 |
|---|---|---|
| 商品浏览 | allowed/restricted 展示，异常类别隐藏 | 公开列表/详情响应 |
| 报价 | Quote hash、金额、币种、政策版本 | quote id/hash |
| 购物车 | 商品和数量一致 | cart snapshot |
| Checkout | 幂等、requestHashV2、resultDigest | order id |
| 支付 | 真实 Provider 成功事件与金额币种一致 | provider transaction id |
| 订单 | 状态与支付权威一致 | order state |
| 权益交付 | 正确、无重复 | entitlement/delivery record |
| 数字服务履约 | 委托状态、里程碑、通知 | fulfillment events |

## 5. 资金与财务

- Provider 真实接入证明：合同、签约实体、能力清单、sandbox 测试报告。
- 资金归属证明：connected account activity 与商户银行账户。
- 支付对账：订单/Quote、Provider transaction/fee/refund/dispute、settlement/payout 三方一致。
- 退款演练：全额、部分、重复请求、重复事件、失败重试。
- Chargeback：case、证据清单、截止日、Provider escalation。
- 结算证明：reference、状态、金额、币种、时间。
- 异常资金：reserve、negative balance、payout failure 均有 Runbook。

不得自算可提现余额；未到结算周期显示 pending。

## 6. 平台运营

必须准备：

- 风险监控与 capability kill switch。
- 审计日志集中检索。
- 客服流程与值班表。
- 争议处理与升级路径。
- 故障告警，基于真实依赖探针。
- 数据备份与恢复演练证据。
- 暂停与回滚机制。

## 7. 必须使用 Provider Sandbox 的测试

- PaymentIntent 创建/确认/取消、金额币种校验。
- Webhook 事件格式、验签、重复/乱序。
- Connected Account onboarding/KYB/RFI 状态。
- FundsSplit / Charge 费用分配。
- Refund / dispute / reserve 事件与字段。
- Payout/settlement report 字段与下载。

## 8. 必须经合同或法律确认的事项

- 真实买家与真实资金的 LTP。
- 商户资金归属与结算法律证明。
- 费用收取、退款冲回、拒付、负余额责任。
- KYB/KYC、数据跨境、隐私与法律保留。
- 消费者保护、数字商品即时交付同意与退款政策。
- 首发 corridor 税务与价格披露。

## 9. 暂停与回滚条件

| 条件 | 动作 |
|---|---|
| 真交易金额/币种与 Quote 不符 | 暂停新支付，进入 unknown_review |
| Provider capability 变 UNKNOWN/RESTRICTED | 关闭 corridor 新交易，保留售后 |
| 三方对账出现未解释差异 | 暂停结算确认，建立差异 case |
| Webhook 验签失败或大量乱序 | 暂停自动履约，切换权威 retrieve |
| 退款/争议无法处理 | 暂停新交易，启动人工流程 |
| 法律/Provider/Finance/Security/Operations Gate 未签核 | 不得上线 |

## 10. Pilot Exit 指标

至少评估：交易成功率、退款率、拒付率、Provider settlement failure、reconciliation exception、support contact rate、merchant activation、merchant retention、净收入。

指标阈值与观察窗口待创始人/运营/财务共同确认；本任务不虚构阈值。

## 11. 最终结论标准

`COMMERCIAL_PILOT_EXIT: PASS` 必须同时满足：

1. 七字段已签核。
2. Provider 合同与能力闭合。
3. LTP 通过。
4. 三方对账无未解释差异。
5. Runbook、告警、事故响应可用且有演练证据。
6. Legal/Provider/Finance/Security/Operations Gate 全部签字。

当前状态：`NOT_STARTED`。不得声称商业闭环或发布就绪。
