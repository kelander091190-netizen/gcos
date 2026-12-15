# SLA 与任务中心设计（SLA_AND_TASK_CENTER_DESIGN）

- 任务：`GCOS-AFTERSALES-OPERATIONS-AND-TENANT-SECURITY-CLOSURE-001` / Task #77
- 作者：backend-lead；日期：2026-12-16
- 范围：内部 MOCK_ONLY 工程证据；**COMMERCIAL_RELEASE: NOT_READY**。
- 复用：`apps/api/src/ops/`、`infrastructure/db/0048_phase31_ops_task.sql`。不重建领域模型，不改 `OPS_PERSISTENCE_MODE` 默认值。

## 1. 当前事实（不能把 seed 当引擎）

- `support.sla_hours=48` 只是内存仓储的种子数据（`apps/api/src/ops/adapters/in-memory-ops.repository.ts:75-81`），没有读取它的计算引擎、超时事件或升级任务。
- 0048 迁移已定义 `ops_task.due_at` 与 `ops_task_event`（`infrastructure/db/0048_phase31_ops_task.sql:45-83`），但此前无 API/Service 使用；本轮新增 `apps/api/src/ops/ops-task.service.ts` 提供真实 SQL 读写。
- 结论：**SLA 业务定义 OPEN_DECISION，SLA 展示字段可用，但没有正式 SLA 引擎。**

## 2. SLA 生命周期梳理（全部 OPEN_DECISION，不自创政策）

| 阶段 | 起点候选 | 终点候选 | 当前状态 |
|---|---|---|---|
| 创建→首响 | 争议创建（`ops.dispute.service.ts:126-134`） | 平台 request-evidence / under-review（`platform-ops.controller.ts:119-150`） | OPEN_DECISION |
| 补证 | request-evidence | 商户 respond / 买家 append evidence（`merchant-ops.controller.ts:66-99`；`buyer-ops.controller.ts:109-148`） | OPEN_DECISION |
| 商户响应 | 争议进入 EVIDENCE_REQUESTED | RESPONDED（`ops.dispute.service.ts:228-238`） | OPEN_DECISION |
| 平台审核 | UNDER_REVIEW | RESOLVED_* / CLOSED（`ops.dispute.service.ts:296-356`） | OPEN_DECISION |
| 超时升级 | due_at 到期 | 生成 ops_task / 通知 outbox | NOT_IMPLEMENTED（无调度器） |
| 暂停/恢复 | 业务批准后才定义 | — | OPEN_DECISION |
| 工作日口径 | 时区/节假日/营业日历未定 | — | OPEN_DECISION |

`support.sla_hours=48` 不得被解释为上述任一阶段的正式规则；前端不得显示“48 小时 SLA 已生效”。

## 3. 任务中心已实现部分（本轮新增）

- Service：`apps/api/src/ops/ops-task.service.ts`
  - 状态/优先级常量沿用 0048 CHECK：`:22-24`；转换白名单 `:63-69`；事件名映射 `:71-78`。
  - PLATFORM RLS 事务：`:117-133`，`app.platform_ops_scope=1` + `app.platform_actor_id` 均为 `SET LOCAL`，COMMIT/ROLLBACK 后自动清理。
  - 列表查询：`:135-154`，过滤 `scope='PLATFORM'`，state/priority/assignee 全在 SQL，`LIMIT/OFFSET` 有上限（limit≤200）。
  - 详情：`:153-161`。
  - 状态变更：`:165-213`，`SELECT ... FOR UPDATE` → 白名单校验 → `UPDATE ops_task` + `INSERT ops_task_event` 同事务（QA `evidence/ev_ops_task_sql_atomicity.log` 已实证）→ `OpsAuditService.record()` 调用存在（`:210`），但 `OPS_AUDIT_REPOSITORY` 默认绑定 `InMemoryOpsAuditRepository`（`apps/api/src/ops/ops.module.ts:88-95`），审计**不持久化、不与 SQL 同事务**，状态 PARTIAL / BLOCKED_AUTH → reread 返回 view。
  - `slaOverdue` 派生：`:103`，仅 `due_at < now()` 且处于 `OPEN/ASSIGNED/IN_PROGRESS` 为真；**不**触发升级动作。
  - 关联对象：`payload.source/disputeId/refundId` 读取到 view（`:27-46`），不把 payload 当权威状态源。
- Controller：`apps/api/src/ops/platform-ops.controller.ts` 新增 `GET tasks`、`GET tasks/:id`、`POST tasks/:id/assign|start|complete|cancel`（operationId `platformOpsTasks` 等），权限复用冻结 0026 位：`platform:order:read` / `platform:refund:resolve`。
- **实测阻断（QA，真实 PG16）**：列表/详情可读；`assign/start/complete/cancel` 对所有真实平台角色均返回 403。根因是 `infrastructure/db/0050_phase32_feature_flag.sql:47-66` 覆盖了 0026 的角色权限数组，`platform:refund:resolve` 已不在任何角色的 DB 权限中（同一根因也影响平台退款与 incident write 的既有守卫）。四个动作端点状态为 **BLOCKED_AUTH / PENDING**，依赖 db-lead 的 `DR-MIG-06` 恢复决策；授权前不改冻结 SQL、不改账本、不降低守卫强度。
- DTO：`apps/api/src/ops/dto/ops-task.dto.ts`（查询过滤 + 26 位 assigneeRef）。
- Module：`apps/api/src/ops/ops.module.ts:33,106,179` 注册/导出 `OpsTaskService`。
- 测试：`apps/api/src/ops/ops-task.service.test.ts`（4/4 PASS），用 fake pool 证明 SQL 路径、PLATFORM GUC、`ops_task` UPDATE 与 `ops_task_event` INSERT 同事务、非法转换拒绝、缺失任务返回 null；审计仅验证 `record()` 被调用，默认内存仓储未持久化，不能视为审计原子性证据。

## 4. 未实现 / BLOCKED

| 项 | 状态 | 原因 |
|---|---|---|
| 任务创建来源（争议超时/退款案件自动建单） | NOT_IMPLEMENTED | 需先定 SLA 规则；不得伪造任务 |
| SLA 到期自动升级 | NOT_IMPLEMENTED | 无 scheduler/cron；outbox worker 仅手动 HTTP 触发 |
| 真实通知投递 | BLOCKED_AUTH | `NoopAlertTransport`（`payment-intake/runtime/noop-alert.transport.ts:13-24`） |
| 任务负责人自动派单 | OPEN_DECISION | 派单策略未定；当前只能显式 assign |
| 工作日/时区/节假日 | OPEN_DECISION | 商业规则未批准 |
| Ops 默认持久化切 PG | BLOCKED_AUTH | `ops-persistence-mode.ts:17` 默认 memory，本轮未改 |
| 任务变更端点（assign/start/complete/cancel） | BLOCKED_AUTH / PENDING | QA 真实 PG16 实测全部角色 403；`0050_phase32_feature_flag.sql:47-66` 覆盖 0026 权限数组，缺 `platform:refund:resolve`；等待 DR-MIG-06，见 §3 |
| OpsAudit 持久化原子性 | PARTIAL / BLOCKED_AUTH | `OpsAuditService.record()` 存在但 `OPS_AUDIT_REPOSITORY` 默认 InMemory（`ops.module.ts:88-95`）；仅 SQL 层 UPDATE+INSERT 同事务已实证，审计未持久化；默认切 PG 未授权 |

## 5. 验证命令

```bash
cd apps/api
npx vitest run src/ops/ops-task.service.test.ts        # 4 passed
pnpm --filter @gcos/api exec tsc -p tsconfig.json --noEmit
npx eslint src/ops/ops-task.service.ts src/ops/ops-task.service.test.ts src/ops/platform-ops.controller.ts src/ops/dto/ops-task.dto.ts src/ops/ops.module.ts
```


**替代路径评估（不改权限语义 / 不改冻结守卫 / 不新增权限位）**：`0050` 之后真实角色仍持有 `platform:order:read`、`platform:audit:read`、`platform:role:manage` 等位，但 read 位没有写语义，`platform:role:manage` 是角色管理且仅 OWNER/SRE 持有，均不等价于任务裁决。用 `DISPUTE_READ`（`platform:order:read`）代替 `PLATFORM_DECIDE`（`platform:refund:resolve`）会弱化语义，不得采用；建绕过守卫的管理端点同样禁止。**结论：无安全替代，维持 fail-closed**，等待 `DR-MIG-06`。
> 真实 PG16 端到端任务流（含 RLS、事件表、重启恢复）未在本轮执行，不计 PASS；需在隔离库由 QA 另行取证。
