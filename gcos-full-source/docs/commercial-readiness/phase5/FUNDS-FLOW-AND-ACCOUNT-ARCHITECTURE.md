# FUNDS-FLOW-AND-ACCOUNT-ARCHITECTURE

任务：`GCOS-PHASE5-COMMERCIAL-READINESS-AND-FOUNDER-DECISION-PACKAGE-001`  
决策：D-2  
Work ID：W-P5-002  
最高约束：GCOS 不做钱包、不托管商户资金、不持有商户可提现余额、不做二清或代收代付。

## 1. 不可采用模式

PRD PMF-003 禁止 GCOS 普通自有 Merchant Account 先收全部买家款，再形成内部商户余额并自行转账/代付。无论命名为“余额”“收入中心”还是“可提现”，均不得采用。

```mermaid
flowchart LR
    B[买家] --> G[GCOS 普通商户账户]
    G --> I[GCOS 内部商户余额: 禁止]
    I --> M[商户]
    X[X] -->|红线| I
```

## 2. 推荐资金架构

商户作为 Merchant of Record，使用 Full Connected Account 承接买家付款；GCOS 平台费通过 Provider 批准的费用分配机制进入 GCOS 合同主体；商户本金始终归商户账户持有人。

```mermaid
flowchart LR
    B[买家] -->|PaymentIntent| P[Provider 收单]
    P -->|商户本金| MCA[商户 Full Connected Account Wallet]
    P -->|平台费, 按合同| GCA[GCOS 合同主体收费账户]
    MCA -->|Provider Payout| BANK[商户外部银行账户]
    P -->|events/report| GL[GCOS observation-only Ledger]
    GCA -->|fee evidence| GL
```

## 3. 买家付款流程

1. 买家浏览公开商品，Quote 冻结金额、币种、政策版本、Provider capability。
2. Checkout 创建订单和本地 PaymentIntent 记录；真实 Provider adapter 创建支付。
3. Provider 权威事件确认成功后，金额/币种/商户账户引用匹配才可履约。
4. GCOS 只保存支付证据与 observation-only Ledger 事件。
5. 费用分配按 Provider 批准机制执行；未批准则费用 disabled。
6. 订单权益交付与 Provider 成功事件绑定；重复事件不得重复履约。

## 4. Merchant of Record 与直接商户关系

| 模式 | 买家合同相对方 | 本金归属 | 退款/争议责任 | 适用判断 |
|---|---|---|---|---|
| 商户 Full CA 为 MoR | 商户 | 商户账户持有人 | 商户承担，Provider 按合同处理 | 推荐 |
| GCOS 为 MoR 后转付商户 | GCOS | 先入 GCOS，再内部结算 | GCOS 承担主要责任 | 接近二清/钱包风险，禁止 |
| 直接商户普通 Merchant Account | 商户 | 商户 | 商户 | 无平台费/Connected Account 能力，不满足平台模式 |

## 5. 账户关系与层级

```mermaid
flowchart TB
    AW[Provider 持牌基础设施层] --> PL[GCOS 平台合同主体]
    PL -->|创建/管理| CA1[商户 A Full Connected Account]
    PL -->|创建/管理| CA2[商户 B Full Connected Account]
    CA1 --> W1[多币种钱包: 资金归商户 A]
    CA2 --> W2[多币种钱包: 资金归商户 B]
    PL --> GP[GCOS 平台钱包/收费账户: 仅平台费]
    AW --> R[Regulated safeguarding / client money rules]
```

| 层级 | 资金归属 | 可否收终端客户款 | 可否出款到银行 | 适用 |
|---|---|---|---|---|
| Ledger | 平台 | 否 | 有限 | 平台内部记账，不能证明商户自有资金 |
| Withdrawal | 账户持有人 | 否 | 是 | 出款场景，不能收单 |
| Full | 账户持有人 | 是 | 是 | 商户收单首选 |

## 6. 平台服务费与商户佣金

- 2% 平台交易费和商户套餐佣金仍是商业目标，当前全部 disabled。
- 平台费必须通过 Provider 批准费用分配机制收取；费基、币种、时点、失败、退款冲回需合同明确。
- 未取得费用证据前，不得用 Quote 预估费用替代 Provider fee evidence。
- FeeLine 零费用冻结语义不得修改。

## 7. 支付手续费承担

- Provider 支付处理费以合同报价为准；实际值与预估值必须分离。
- 谁承担手续费、如何展示、是否计入费基，必须写成版本化商业规则。
- 不得以 GCOS 内部计算值宣布真实成本或净收入。

## 8. 退款资金流

1. 退款申请绑定原订单、原支付、原币种与金额。
2. 优先原通道原币种退款；不支持时进入人工流程，不得静默换汇。
3. Provider 权威退款事件确认后，权益撤销与 observation-only journal 一致。
4. 平台费冲回按 Provider 规则和合同执行。
5. GCOS 不得从其他商户资金中垫付或跨商户填补负余额。

## 9. Chargeback 与争议处理

- 真实拒付依赖 Provider dispute 事件与合同责任划分。
- GCOS 保存 case、证据清单、截止日、责任人和 Provider escalation。
- Webhook 重复/乱序/验签失败时必须以权威 retrieve 补充核验。
- Reserve 和 negative balance 由 Provider 规则决定；GCOS 只展示 Provider 事实，不自行扣留或补偿。

## 10. 结算与可提现状态

- Payout/settlement report 必须提供 reference、状态、金额、币种、时间。
- 未到结算周期如实显示 pending；不得自算“可提现余额”。
- 商户提现由 Provider payout 发起或代发起，不经 GCOS 内部余额。
- 结算状态变化必须进入对账与审计，不修改历史账本。

## 11. 对账与资金证明

三方对账对象：

1. GCOS Quote/Order/Refund/Entitlement 证据。
2. Provider transaction/fee/refund/dispute/settlement/payout 事件与报表。
3. 商户银行账户到账证明或 Provider connected account activity。

未解释差异进入 reconciliation case，不自动写入结算成功。

## 12. Provider 失败、冻结、延迟与异常恢复

| 场景 | 处理 |
|---|---|
| capability UNKNOWN/RESTRICTED | 关闭该 corridor 新交易，保留售后 |
| Webhook 延迟/重复/乱序 | 幂等去重 + 权威 retrieve |
| Provider 冻结账户 | 停止新交易，保留订单与争议证据，人工升级 |
| Payout 失败/延迟 | 展示 Provider 事实，不生成内部余额 |
| 对账差异 | 建立 case，暂停结算确认 |
| 退款失败 | 保持可重试或人工流程，不自行垫付 |

## 13. 合同前提清单

- Platform Merchant / Payments for Platforms 协议。
- Connected Account 类型、国家、KYB 与 payment activation 条款。
- FundsSplit / Charge 费用分配规范。
- Refund / chargeback / reserve / negative balance 责任。
- Payout 支持国家、币种、时效、失败码。
- Settlement report 字段、下载方式、时间窗口。
- 数据处理、KYB 资料、审计与保密条款。
- GCOS contracting entity 与 Provider contracting entity 合法主体信息。

## 14. 实施影响与不可实施事项

推荐架构实施需新增 Provider adapter、capability registry、账户引用、webhook 验签、权威 retrieve、费用分配映射、payout/settlement 证据读取与三方对账。所有能力默认 disabled。

禁止：普通 Merchant Account 收全款后自行分账；内部余额标记 withdrawable；用订单金额推算 payout；合同未批准时启用 split/payout/refund/Live capability；把 2% 写成已启用。
