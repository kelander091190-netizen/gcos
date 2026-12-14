# PAY-EI-001 定向修复创始人批准登记

## 批准状态

```text
APPROVAL: FOUNDER APPROVED
DECISION: PAY-EI-001 选项 A
FORM: 聊天明确批准；签署形式豁免；未代签、未伪造签署日期
SCOPE: 离线源码修复、源码测试、原专用隔离 PG16 数据库定向复验
```

创始人已明确批准：

```text
GCOS 创始人正式批准 PAY-EI-001 选项 A，包括离线源码修复、源码测试及原专用隔离 PG16 数据库定向复验。
```

## 允许范围

- 仅修改：
  - `apps/api/src/payment-intake/postgres-payment-intake.store.ts`
  - `apps/api/src/payment-intake/postgres-payment-intake.store.test.ts`
- 精确识别两个 L1 身份冲突约束：
  - `provider_event_inbox_pkey`
  - `provider_event_inbox_l1_uq`
- 保持其他 PostgreSQL 23505 为 Fail-Closed。
- 运行离线定向测试、API typecheck、全仓 typecheck、构建与冻结 SHA 核对。
- 仅在专用隔离库 `gcos_mvp05_rt_down_test` 执行 PG16 定向复验。
- 0023 保持 `UP CURRENT`；不执行 0023 Down；不改变 Migration Ledger 状态；不删除任何证据。

## 禁止范围

- 不修改 Migration 0001–0023。
- 不修改冻结 Ledger 控制文件、PAY-SM reducer、订单支付源码。
- 不修改冻结 finalize 签名、intent 白名单或 D-7 决策。
- 不删除历史证据。
- 不连接生产数据库或真实 Provider。
- 不接触真实资金、退款或结算。
- 不把本轮结果表述为 GCOS 生产就绪或商业发布批准。

## 最终报告要求

最终报告必须分别报告：

```text
SOURCE REPAIR
OFFLINE TESTS
PG16 TARGETED REVALIDATION
MIGRATION LEDGER STATUS
FROZEN SHA STATUS
COMMERCIAL RELEASE STATUS
```
