# SLA IMPLEMENTATION REPORT

状态：**NOT_IMPLEMENTED（SLA 引擎/自动升级/提醒）**

## 1. 基线事实（真实读取）

- `apps/api/src/ops/ops-task.service.ts:103`：`slaOverdue: Boolean(dueAt && OPEN_STATES.includes(state) && new Date(dueAt).getTime() < Date.now())` —— 仅对 `OPEN/ASSIGNED/IN_PROGRESS` 且 `due_at < now()` 的派生布尔值，读取时即时计算，无持久化、无事件。
- 任务查询排序：`ORDER BY (due_at IS NOT NULL AND due_at < now()) DESC, created_at DESC, id ASC`（`ops-task.service.ts:145`），逾期优先展示。
- `apps/api/src/ops/adapters/in-memory-ops.repository.ts:75-76`：默认设置 `support.sla_hours`（内存仓储初始值），无规则引擎读取它计算 `due_at`。
- `public.ops_task.due_at`（0048）为可空列；无 `sla_policy`/`sla_breach_event`/`escalation` 表与 Worker。

## 2. 已明确规则 vs 未定义规则

| 项 | 状态 |
| --- | --- |
| 逾期判定（due_at < now 且任务处于开放态） | 已实现（派生） |
| 任务优先级/状态机 | 已实现（0048 + `OpsTaskService`） |
| 按优先级/来源（争议/退款/工单）设定 `due_at` 的具体 SLA 时长 | **规则未定义**（仅内存默认 `support.sla_hours`，未看到按类型/优先级的权威业务规则） |
| 临期预警阈值、升级对象、节假日/工作时间日历、暂停计时 | **规则未定义** |
| 自动升级/改派/通知 | **未实现** |

按任务书第 3 章：SLA 业务规则未明确处不得臆造。建议以 `DECISION_REQUEST_SLA_RULES.md` 形式由业务确认：
1. 各任务类型/优先级的目标响应时限与解决时限；
2. 计时起点（创建/指派/开始）、是否按工作时间日历、是否节假日顺延；
3. 临期（如 80%）与逾期动作（通知对象、是否自动提升优先级/改派、是否记审计）；
4. 逾期是否影响商户/平台考核指标。

## 3. 建议技术底座（待规则确认后实施）

- 迁移：`ops_sla_policy(task_type, priority, response_minutes, resolve_minutes, calendar_code, active)`；`ops_task` 复用 `due_at`；`ops_sla_event(task_id, event_type ENUM('WARN','BREACH','ESCALATE'), occurred_at, policy_snapshot JSONB, actor_ref)` 追加写、FORCE RLS + 平台分支。
- 计算：任务创建/状态迁移事务内按命中策略写 `due_at`；派生 `slaState: OK/WARNING/BREACHED` 与剩余时长。
- 调度：复用 Outbox Worker 轮询（需先完成 `OPS_OUTBOX_WORKER_REPORT.md` 的领取/退避底座），扫描 `due_at` 命中临期/逾期的开放任务，写 `ops_sla_event` + 通知 outbox（幂等 dedupe `sla:{taskId}:{event}:{dueAt}`）。
- 测试：策略优先级、边界时间（now == due_at 不算逾期）、幂等事件、时区/日历、事务回滚无事件、FORCE RLS 跨租户负例。

## 4. 结论

SLA 仅存在只读派生标识；规则未定 + 引擎未实现，状态 **NOT_IMPLEMENTED**，已给出决策输入与实施蓝图，不虚构完成度。
