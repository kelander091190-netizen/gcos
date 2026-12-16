# OPS AUDIT TRANSACTION CONSISTENCY REPORT

## 1. 基线缺陷（OPS-AUDIT-01）

`apps/api/src/ops/ops-task.service.ts`（基线 210-215 行）

```ts
await client.query('INSERT INTO public.ops_task_event ...');
this.audit.record({ actor, action: audit.action, target: `ops_task:${id}`, requestId: audit.requestId });
const updated = await client.query('SELECT * FROM public.ops_task ...');
// withPlatform() 随后 COMMIT
```

问题：
1. `OpsAuditService.record()` 走 `OPS_AUDIT_REPOSITORY`（`ops.module.ts:95` 默认绑定 `InMemoryOpsAuditRepository`），不写 PostgreSQL，与 `ops_task` 事务不同源；进程崩溃/重启即丢失。
2. 调用发生在 `COMMIT` 之前且不在 SQL 事务内：若 `COMMIT` 失败或后续步骤抛错回滚，审计已记录“成功”，形成虚假成功审计。
3. 审计字段仅含 actor/action/target/requestId，未包含 result/reason 等完整上下文；`ops_task_event` 与 `ops_audit_entry` 可能不一致。

## 2. 修复方案

`apps/api/src/ops/ops-task.service.ts`：

- 移除对 `OpsAuditService` 的依赖注入（构造器仅保留 `DATABASE_POOL`），任务中心不再写内存审计。
- 在 `transition()` 的同一 `client`（同一 `BEGIN…COMMIT` 事务）内、`ops_task_event` 之后、重新读取并返回之前执行：

```sql
INSERT INTO public.ops_audit_entry
  (id, actor_scope, actor_id, actor_role, action, target, reason, result, request_id, created_at)
VALUES ($1,$2,$3,$4,$5,$6,$7,'success',$8,now())
```

参数：`newUlid()`、`actor.scope`、`actor.id`（请求体不可控，来自平台会话）、`actor.role ?? null`、`audit.action`、`ops_task:${id}`、`${from}->${target}`（状态迁移作为 reason）、`audit.requestId ?? null`。

- `UPDATE public.ops_task ... WHERE id=$1 AND scope='PLATFORM' AND state=$2` 检查 `rowCount === 1`，否则抛 `OPS_STATE_CONFLICT`（不写事件/审计）。
- 提交顺序：`BEGIN` → 设置平台双 GUC → `SELECT ... FOR UPDATE` → 状态机校验 → `UPDATE ops_task`（守卫）→ `INSERT ops_task_event` → `INSERT ops_audit_entry` → `SELECT` 更新后行 → `COMMIT`；任一步失败 `ROLLBACK` 全部回滚。

## 3. 验证（`apps/api/src/ops/ops-task.service.test.ts`，20 项通过）

| 用例 | 断言 | 结果 |
| --- | --- | --- |
| assign 正常路径 | SQL 顺序 `UPDATE` < `INSERT ops_task_event` < `INSERT ops_audit_entry` < `COMMIT`；审计参数含 scope=`PLATFORM`、actor_id、actor_role=`PLATFORM_ADMIN`、action=`OPS_TASK_ASSIGN`、target=`ops_task:<id>`、request_id=`req-1` | PASS |
| 非法状态迁移（DONE→IN_PROGRESS） | 无 UPDATE、无 event、无 audit、无 COMMIT、发生 ROLLBACK | PASS |
| 审计插入失败（`SIMULATED_AUDIT_FAILURE`） | 整个事务回滚；`committed=false`；`auditRowPersisted=false`；无审计行 | PASS |
| COMMIT 失败（`SIMULATED_COMMIT_FAILURE`） | 抛错；执行 ROLLBACK；`committed=false`（不会产生“成功”审计） | PASS |
| 守卫 UPDATE 竞争（rowCount=0） | 抛 `OPS_STATE_CONFLICT`；不写审计；不提交 | PASS |
| 非法 assigneeRef | `OPS_FORBIDDEN`，0 条 SQL | PASS |

## 4. 一致性语义（修复后保证）

- **原子性**：业务 HEAD 状态（`ops_task`）、事件（`ops_task_event`）、审计（`ops_audit_entry`）在同一 PostgreSQL 事务提交或回滚，三者同生共死。
- **无虚假成功审计**：成功审计只在 COMMIT 成功后才对外可见；回滚/COMMIT 失败不会留下成功记录。
- **完整追踪**：每条任务迁移审计均含 actor_scope/actor_id/actor_role/action/target/reason(状态迁移)/result('success')/request_id/created_at。
- **其他 Ops 写路径**：`PostgresOpsStore`（dispute/ticket 原子写）原本已在同一事务写 `ops_audit_entry`（`postgres-ops-store.ts`），本包未削弱；但其默认 `OPS_PERSISTENCE_MODE=memory` 时仍走内存仓储（非本任务中心路径，未擅自切换默认模式）。

## 5. 残余说明

- `OpsAuditService` 仍被其他 Ops 服务（dispute/ticket 内存模式）使用，本包未改其语义；任务中心已完全脱离该双写风险点。
- 未在真实 PostgreSQL 上做进程崩溃注入测试；已通过延迟/失败注入语义（COMMIT 前/审计失败）在单测层证明事务顺序与回滚行为。

## 6. 结论

PASS（代码级 + 单测证据）；`npm/api` 全量测试通过记录见 `evidence/api_vitest_full.log`。
