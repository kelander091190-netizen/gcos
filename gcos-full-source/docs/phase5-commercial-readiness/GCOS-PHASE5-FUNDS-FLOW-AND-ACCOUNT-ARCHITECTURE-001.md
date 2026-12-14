# GCOS-PHASE5-FUNDS-FLOW-AND-ACCOUNT-ARCHITECTURE-001

任务：`GCOS-PHASE5-COMMERCIAL-READINESS-AND-FOUNDER-DECISION-PACKAGE-001` / D-2  
性质：资金架构与账户关系设计；不是对 Airwallex 能力的合同确认  
最高约束：**GCOS 不托管商户资金、不建钱包、不建商户可提现余额、不做二清或代收代付**

## 1. 不可采用模式

PRD PMF-003 明确禁止：GCOS 普通自有 Merchant Account 先收全部买家款，再形成内部商户余额并自行转账/代付。无论 UI 命名为“余额”“收入中心”还是“可提现”，均不得采用。

```mermaid
flowchart LR
    B[买家] --> G[GCOS 普通商户账户]
    G --> I[GCOS 内部商户余额: 禁止]
    I --> M[商户]
    X[X] -->|红线| I
```

## 2. 推荐资金架构

推荐模式：商户作为 Merchant of Record，使用 Full Connected Account 承接买家付款；GCOS 平台费通过 Provider 批准的费用分配机制进入 GCOS 合同主体；商户本金始终归商户账户持有人。

```mermaid
flowchart LR
    B[买家] -->|PaymentIntent| P[Provider 收单]
    P -->|商户本金| MCA[商户 Full Connected Account Wallet]
    P -->|平台费, 按合同| GCA[GCOS 合同主体收费账户]
    MCA -->|Provider Payout| BANK[商户外部银行账户]
    P -->|events/report| GL[GCOS observation-only Ledger]
    GCA -->|fee evidence| GL
```

### 资金流向顺序

1. Quote 冻结交易币种、金额、政策版本与 Provider capability。
2. 创建订单与本地 PaymentIntent 记录；Provider adapter 创建真实支付。
3. Provider 权威事件确认成功后，金额、币种、商户账户引用匹配才履约。
4. 按 Provider 批准方式分配 GCOS 平台费；没有批准方式则费用 disabled。
5. Provider 出款由商户账户直接发起/代发起，不经 GCOS 内部余额。
6. GCOS 保存 Provider transaction、fee、refund、dispute、settlement/payout 证据并三方对账。

## 3. 账户关系图

```mermaid
flowchart TB
    AW[Airwallex 持牌基础设施层] --> PL[GCOS 平台合同主体]
    PL -->|创建/管理| CA1[商户 A Full Connected Account]
    PL -->|创建/管理| CA2[商户 B Full Connected Account]
    CA1 --> W1[多币种钱包: 资金归商户 A]
    CA2 --> W2[多币种钱包: 资金归商户 B]
    PL --> GP[GCOS 平台钱包/收费账户: 仅平台费]
    AW --> R[Regulated safeguarding / client money rules]
```

Ledger / Withdrawal / Full 三层差异：

| 层级 | 资金归属 | 可否收终端客户款 | 可否出款到银行 | 适用 |
|---|---|---|---|---|
| Ledger | 平台 | 否 | 有限 | 平台内部记账，不能证明商户自有资金 |
| Withdrawal | 账户持有人 | 否 | 是 | 出款场景，不能收单 |
| Full | 账户持有人 | 是 | 是 | 商户收单首选 |

## 4. 谁承担什么责任

| 事项 | 商户 Full CA 模式 | GCOS 责任 |
|---|---|---|
| 买家本金 | 法律归商户账户持有人 | 不托管、不挪用、不自算可提现余额 |
| 平台费 | 通过 Provider 批准机制进入 GCOS | 合同/费基/币种/退款冲回必须可追溯 |
| 支付处理费 | Provider 报价与合同 | 实际值与预估值分开 |
| 退款 | Provider 原交易/原币种优先 | GCOS 不自行从其他商户资金垫付 |
| 拒付/负余额 | 按合同确定追索主体 | 不得未经授权跨商户填补 |
| Reserve | Provider 设置/释放 | GCOS 只展示 Provider 事实，不自行扣留 |
| 结算 | Provider payout/settlement report | 只读证据与三方对账 |

## 5. 合同前提清单

- Platform Merchant / Payments for Platforms 协议。
- Connected Account 类型、国家、KYB 与 payment activation 条款。
- FundsSplit / Charge 费用分配规范：费基、币种、时点、失败、退款冲回。
- Refund / chargeback / reserve / negative balance 责任。
- Payout 支持国家、币种、时效、失败码。
- Settlement report 字段、下载方式、时间窗口。
- 数据处理、KYB 资料、审计与保密条款。
- GCOS contracting entity 与 Provider contracting entity 的合法主体信息。

## 6. 不可实施事项

- GCOS 普通商户账户收取全部本金后自行分账。
- GCOS 内部余额标记为 withdrawable。
- 用 Quote 预估费用替代 Provider fee evidence。
- 用订单金额推算 settlement payout。
- 在合同/能力未批准时启用 split、payout、refund 或 Live capability。
- 把 2% 目标费率描述为已启用。

## 7. 实施影响

B 路径实施需新增 Provider Adapter、capability registry、账户引用、webhook 验签、权威 retrieve、费用分配映射、payout/settlement 证据读取与三方对账；数据库实体需版本化记录资金流与责任边界。所有能力默认 disabled，直到合同与书面批准闭合。
