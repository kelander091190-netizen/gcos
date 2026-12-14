# D-4 创始人决策归档 — AUTO-RESUME DISABLED

**任务编号：** `GCOS-MVP05-BUYER-CHECKOUT-RUNTIME-INTEGRATION-001`  
**决策编号：** D-4  
**决策状态：** `FROZEN — AUTO-RESUME DISABLED`  
**批准依据：** 创始人授权任务书第 0 节，任务状态 `正式批准`  
**归档日期：** 2026-12-02  
**文件性质：** 追加式正式决策归档；不覆盖 `DECISION_REQUEST_PENDING_TIMEOUT.md` 或其他历史文件

---

## 1. 正式冻结内容

```text
D-4: AUTO-RESUME DISABLED
```

具体语义按创始人授权原文冻结：

```text
Pending 不自动续做。
不重复生成订单。
不重复消费 Quote。
不因超时推断原事务已失败。
UNKNOWN 必须保留真实不确定性。
通过独立恢复流程查询并核实原事务结果。
未确认结果前禁止发起可能造成重复订单的操作。
不得以定时任务、Worker 或重试逻辑绕过本决定。
```

---

## 2. 对源码与运行态的约束

1. `checkout_attempt` 进入 `pending` 后，不得由超时自动迁移到 `succeeded`、`failed`、`abandoned` 或任何触发重试的状态。
2. 超时不得作为“原事务失败”的证据；`UNKNOWN` 必须原样保留。
3. 同一 `idempotency key` 在结果未确认前，不得发起新的订单创建或 Quote 消费。
4. 恢复只能由独立恢复流程执行：先查询原事务真实结果，再按已核实结果推进；查询不到确证时保持 UNKNOWN。
5. 禁止 cron、队列消费者、后台 Worker、定时清理器或隐式重试逻辑绕过本决策。
6. 源码不得重新引入默认 `pendingTimeoutMs` 或把缺失配置解释为可自动续做。
7. 状态机实现继续保持 fail-closed；本决策关闭的是自动续做路径，不授权把 UNKNOWN 改写为失败或成功。

---

## 3. 与既有交付物的关系

- 原 `DECISION_REQUEST_PENDING_TIMEOUT.md` 保留 `PENDING FOUNDER DECISION` 历史状态，不覆盖、不重写。
- 本文件是该决策请求的新增正式裁决归档。
- 连续实施阶段已实现的无默认超时与 fail-closed 状态机与本决策一致，不需要通过修改冻结值“启用”新行为。
- 运行态集成阶段只可新增显式恢复流程与门禁证据，不得弱化本决策。

---

## 4. 停止与边界

```text
D-4 DECISION: FROZEN
AUTO-RESUME: DISABLED
UNKNOWN REWRITE: PROHIBITED
DEFAULT TIMEOUT IN SOURCE: NONE
RETRY WORKER: PROHIBITED
PAYMENT / PRODUCTION / S6–S8: NOT AUTHORIZED BY THIS FILE
```
