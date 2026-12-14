# DECISION REQUEST — PAYMENT EVENT PERSISTENCE

**任务关联：** `GCOS-MVP05-PAYMENT-EVENT-INTAKE-IMPLEMENTATION-001`  
**决策状态：** `PENDING FOUNDER DECISION`  
**执行状态：** `STOPPED FOR THIS SPECIFIC OPERATION` — 未新增 Migration、未执行 SQL、未连接生产或真实 Provider  
**日期：** 2026-12-02

---

## 1. 需要裁决的唯一事项

PAY-EI 源码与 Mock/Sandbox 语义已实现并通过测试，但**真实持久化实现需要新增数据库 Migration、新角色/权限/RLS/受控函数**。任务书规定：

> 若实现需要新增数据库 Migration、改变冻结架构、改变资金语义或引入不可逆操作，必须先停止该具体操作并提交最小决策请求；其余源码工作继续推进。

因此本操作已停止，等待创始人裁决。当前代码使用确定性 `InMemoryPaymentIntakeStore`，**不得**被描述为真实 Postgres 持久化。

---

## 2. 为什么必须停下来

1. 当前工作区不存在 `provider_event_inbox`、`event_identity`、`event_conflict_record`、`payment_operation`、`operation_control`、`operation_attempt`、`payment_state_transition_audit`、`alert_outbox`、`worker_task`、`recovery_audit` 等 PAY-EI 表。
2. 现有 Migration 0001–0022 不包含这些表；PAY-EI B-2 设计文档明确指出持久化 Migration 需要**单独编码与执行审批**。
3. 真实持久化涉及：
   - 新表、唯一约束、部分唯一索引、RLS `ENABLE + FORCE`；
   - 专用 owner / worker 角色与最小 EXECUTE 授权；
   - `SECURITY DEFINER` 受控函数与固定 `search_path`；
   - append-only 审计、failure evidence、recovery audit；
   - 23505 约束名分类、lease/generation fencing、`operation_control → operation_attempt` 统一锁序。
4. 上述任一项均超出本轮“源码实现、Mock/Sandbox 测试”的授权边界。

---

## 3. 三个可选决策

| 选项 | 内容 | 后果 |
|---|---|---|
| **A（推荐）** | 批准“仅编写 PAY-EI 持久化 Migration 与 DB adapter 源码”，**不批准执行**；完成后另行申请隔离库验证 | 保留现有 Mock 成果；补齐真实持久化代码；仍不接触真实资金 |
| B | 维持当前 in-memory / Mock 实现，不批准任何 Migration | PAY-EI 永远停留在可测试模拟层，无法满足 K5 商业闭环 |
| C | 推迟整个 PAY-EI 持久化，先做其他 K5 模块 | 支付事件接入与 Buyer Checkout 之间继续缺少可靠状态桥 |

---

## 4. 若批准选项 A，建议的最小实施边界

- 新增唯一 Migration（不修改冻结 Migration 0001–0022，不修改 0013/0014 冻结语义）。
- 至少覆盖以下最小持久化集合：
  1. `provider_event_inbox`：L1 `(provider, external_event_id)` 唯一性与首次摘要不可变；
  2. `event_conflict_record`：`EVENT_ID_CONFLICT` 隔离与审计；
  3. `payment_operation` / `operation_control` / `operation_attempt`：operation identity、generation、lease、fencing；
  4. `payment_state_transition_audit`：`fact.to`、reason、fulfillment_signal 的 append-only 记录；
  5. `alert_outbox`：dedupe key、lease、generation、retry、dead-letter；
  6. `worker_task`：UNKNOWN 恢复任务、T-reap、lease/generation；
  7. `recovery_audit`：恢复决策不可变审计。
- 新增 `PostgresPaymentIntakeStore` 实现现有 `PaymentIntakeStore` 接口；`InMemoryPaymentIntakeStore` 仅保留测试用途。
- 新增真实 PG16 隔离测试矩阵（行锁、23505 分类、RLS、权限、原子性、UNKNOWN、旧 Worker fencing）。
- 不得连接生产 DB、真实 Provider、真实资金或退款链路。

---

## 5. 明确未请求事项

本决策请求**不**请求：

- 不请求真实 Provider Live API 接入；
- 不请求 Airwallex 合同、密钥或生产账户配置；
- 不请求商户资金托管、钱包、分账或真实退款；
- 不请求修改 PAY-SM 冻结 reducer、`payment.ts`、`webhook.ts`、`amount.ts`；
- 不请求修改冻结 Migration 或 ledger；
- 不请求生产部署或商业发布授权。

---

## 6. 当前结论

```text
PAY-EI SOURCE + MOCK/SANDBOX: IMPLEMENTED AND TESTED
PAY-EI REAL PERSISTENCE: BLOCKED — PENDING FOUNDER DECISION
PAY-EI LIVE PROVIDER: NOT REQUESTED / NOT AUTHORIZED
COMMERCIAL RELEASE: NOT READY
```
