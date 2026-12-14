# Phase 14 Outbox 与幂等报告

任务：GCOS Phase 14 P0-A
边界：at-least-once 语义；NOOP sink 不执行外部投递；不声称 exactly-once；无真实资金/Provider。

## 1. 语义声明

- Ops Outbox 为 at-least-once：内部 intent 与业务写/审计同事务落库，Worker 可重复消费；consumer 必须幂等。
- `SENT`/`LOCAL_DELIVERED` 仅表示进程内标记，不证明任何外部系统已收到（沿用 Phase 6/7/8 既有声明）。
- 所有模式下 external delivery 均为 `NOOP_NO_EXTERNAL_IO`。

## 2. 本阶段增强

1. **非 create 操作数据库级幂等（0040）**
   - `ops_idempotency_request.operation` CHECK 扩展至 6 类新操作：`DISPUTE_EVIDENCE_APPEND`、`TICKET_REPLY`、`TICKET_REOPEN`、`NOTIFICATION_READ`、`DISPUTE_STATUS`、`TICKET_STATUS`。
   - `ops_ticket.status` CHECK 对齐内存态：`WAITING_CUSTOMER`、`REOPEN`（含历史 `REOPENED`）。
   - 幂等 claim 在业务事务内 `INSERT ... ON CONFLICT DO NOTHING`；同键同 body 重放返回 prior result_ref（无二次副作用），同键异 body 抛 `OPS_IDEMPOTENCY_CONFLICT`（409），不静默归零。

2. **审计与 outbox 同事务**
   - `atomicMutation()` 在 apply 后写 `ops_audit_entry`，若提供 notification 则 `enqueueInTransaction` 写 outbox intent，再 COMMIT。任一失败 ROLLBACK 撤销全部（含 claim）。

3. **故障注入窗口一致**
   - preCommit/postCommit 钩子覆盖全部 3 条原子写路径（createDispute、createTicket、atomicMutation），支持 PRE_COMMIT/POST_COMMIT 崩溃点测试。

## 3. 验证

| 检查 | 结果 | 证据 |
|---|---|---|
| 幂等 claim/replay（同键同 body） | PASS | `phase14-ops-atomic-mutation.test.ts`：`replays an idempotent mutation without a second business write`，replayed=true、committed=false、无第二条业务写 |
| 审计写失败回滚 | PASS | 单测 `rolls back the full transaction when the audit insert fails`：ROLLBACK、无 COMMIT、client.release |
| 业务状态/所有权校验 | PASS | 单测：终态争议拒绝、非 owner 拒绝回复/标记 |
| Outbox intent 同事务 | PASS | 单测 `reopenTicket ... optional outbox`：outbox 非空且 COMMIT 一次 |
| 0040 operation CHECK 覆盖 | PASS | 生命周期 Up→Down→Up 后约束存在；账本 52/52 |
| fault hook 三路径一致 | PASS | `phase9-api-fault-hook.static.test.ts` 3/3（COMMIT/pre/post 各 3） |

## 4. 保留边界

- 未在本阶段重跑 Phase 8/9 的 Worker 崩溃/重复消费 5 项进程级故障注入（已有历史 PASS 证据，语义未变；新增路径的故障钩子结构已静态验证）。
- 不声称 exactly-once；external delivery 仍 NOOP。
- 默认 `OPS_PERSISTENCE_MODE=memory` 未切；在线 cutover 需新授权。

## 5. 判定
`PHASE14_OUTBOX_IDEMPOTENCY: PASS`（内部 at-least-once 语义与数据库级幂等已实施并验证）。
`COMMERCIAL_RELEASE: NOT_READY`。
