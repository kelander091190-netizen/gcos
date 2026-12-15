# 争议三角色闭环与运营接线设计（DISPUTE_OPERATIONS_DESIGN）

- 任务：`GCOS-AFTERSALES-OPERATIONS-AND-TENANT-SECURITY-CLOSURE-001` / Task #77
- 作者：backend-lead；日期：2026-12-16
- 范围：内部 MOCK_ONLY 工程证据；**COMMERCIAL_RELEASE: NOT_READY**。复用现有 `apps/api/src/ops/` 领域，不重建 dispute/ticket/outbox 状态机。

## 1. 三角色真实 API 与权限矩阵

| 角色 | 入口（文件:行） | Guard / 身份来源 | 允许动作 |
|---|---|---|---|
| 买家 | `buyer/ops.controller.ts:28-29,45-77`（创建）、`:83-103`（列表/详情）、`:109-193`（证据/取消）、`:206-319`（工单） | `BuyerSessionGuard` + `BuyerCsrfGuard`；buyerRef 只取 session（`:53-58`） | 创建争议、追加证据、取消；工单创建/回复/重开 |
| 商户 | `merchant-ops.controller.ts:22-23,40-99`（争议列表/详情/respond）、`:113-223`（工单） | `SessionGuard`；tenantId 只取 `req.auth`（`:19`） | 只查看本租户争议、在 `EVIDENCE_REQUESTED` 状态 respond |
| 平台 | `platform-ops.controller.ts:47-48,68-232`（争议）、新增 `tasks` 端点见 §4 | 冻结 `PlatformGuard` + `RequirePlatform(OPS_PERMISSIONS.*)` | link-tenant、request-evidence、under-review、resolve、close、任务中心读写 |

- 领域层 scope 校验：`ops.dispute.service.ts:49-56`（平台裁决仅 PLATFORM；买家/商户只能看自己的）；终态拒绝 `:59`；状态机集中校验 `:69-82`。
- 状态集：`ops.constants.ts:44-60`（OPEN / EVIDENCE_REQUESTED / RESPONDED / UNDER_REVIEW / RESOLVED_BUYER / RESOLVED_MERCHANT / CANCELLED / CLOSED；终态不可出）。
- 复杂度：争议创建绑定真实订单归属 `TrustAnchorOrderBinding`（`ops.module.ts:89`），未提供绑定则 fail-closed。

## 2. 持久化现状（不得默认切 PG）

- `OPS_PERSISTENCE_MODE` 默认 `memory`，可选 `shadow`/`postgres`，非法值 fail-closed（`ops/persistence/ops-persistence-mode.ts:12-21`）。本轮**未**修改默认值。
- `ops.module.ts:96-149` 同时注册内存与 PG 适配器，按 mode 选择 repository bundle；PG bundle 在 bootstrap 缺失任一适配器时 fail-closed。
- 结果：三角色 HTTP 是真接线，但默认运行时争议数据仍在进程内，重启丢失；不得宣称“持久化已闭合”。

## 3. SLA 与任务中心现状

- 唯一 SLA 痕迹是 `ops/adapters/in-memory-ops.repository.ts:75-81` 的种子 `support.sla_hours=48`；没有到期计算、超时升级、暂停/恢复或工作日口径引擎。按 `SLA_AND_TASK_CENTER_DESIGN.md` 标 OPEN_DECISION。
- `/platform/ops/tasks` 此前缺失；本轮新增真实 SQL 任务中心（见 §4），读取已迁移的 0048 `ops_task` / `ops_task_event`，不使用静态数组。
- Outbox：`ops/adapters/postgres-outbox-writer.ts:8-20,44-83` 只 INSERT；`payment-intake/runtime/recovery-orchestrator.ts:27-31` 只由 token HTTP 手动触发；`NoopAlertTransport`（`runtime/noop-alert.transport.ts:13-24`）不投递。详见 `OUTBOX_WORKER_RECOVERY_DESIGN.md`。

## 4. 本轮新增任务中心端点（供 frontend-lead 接线）

所有响应的 HTTP 状态由 Nest POST 默认决定（POST 201），body 统一 `ok(data, requestId)` = `{ok:true,data,request_id}`。

| 方法/路径 | 请求 | 响应 data | 权限 |
|---|---|---|---|
| `GET /api/v1/platform/ops/tasks` | query `state?,priority?,assigneeRef?,limit?,offset?` | `OpsTaskView[]` | `platform:order:read` |
| `GET /api/v1/platform/ops/tasks/:id` | — | `OpsTaskView` | `platform:order:read` |
| `POST /api/v1/platform/ops/tasks/:id/assign` | `{assigneeRef: 26位ULID}` | `OpsTaskView` | `platform:refund:resolve` |
| `POST /api/v1/platform/ops/tasks/:id/start` | — | `OpsTaskView` | 同上 |
| `POST /api/v1/platform/ops/tasks/:id/complete` | — | `OpsTaskView` | 同上 |
| `POST /api/v1/platform/ops/tasks/:id/cancel` | — | `OpsTaskView` | 同上 |

- **实测阻断（QA，真实 PG16）**：上表 `GET tasks` / `GET tasks/:id` 可读；四个 `POST` 动作（assign/start/complete/cancel）对所有真实平台角色返回 403。根因：`infrastructure/db/0050_phase32_feature_flag.sql:47-66` 覆盖 0026 角色权限数组，`platform:refund:resolve` 不再授予任何角色（同类影响还包括平台退款与 incident write 守卫）。状态标 **BLOCKED_AUTH / PENDING**，等待 `DR-MIG-06` 恢复决策；授权前不改冻结 SQL/账本，不降低守卫强度，不新增绕过守卫的端点。
- `OpsTaskView` 字段：`id, scope='PLATFORM', taskType, title, state, priority, createdByRef, assigneeRef, source, relatedDisputeId, relatedRefundId, payload, dueAt, slaOverdue, createdAt, updatedAt`（`apps/api/src/ops/ops-task.service.ts:27-41`）。关联争议/退款 ID 从 `payload.disputeId/refundId` 读取；任务来源从 `payload.source` 读取。
- 真实 SQL：`SELECT * FROM public.ops_task WHERE scope='PLATFORM' ...`（`:135-154`），状态/优先级/负责人过滤与 LIMIT/OFFSET 在 DB 完成；`slaOverdue` 由 `due_at < now()` 且非终态计算（`:103`）。
- 平台 RLS：事务内 `set_config('app.platform_ops_scope','1',true)` + `set_config('app.platform_actor_id',$1,true)`（`:120-123`），与 0048 的 PLATFORM 分支一致；tenant 任务对本端点不可见。
- 变更事务：任务 `UPDATE` + `ops_task_event INSERT` 在同一事务（`:182-207`，QA `evidence/ev_ops_task_sql_atomicity.log` 已实证）；`OpsAuditService.record()` 调用存在（`:210`），但 `OPS_AUDIT_REPOSITORY` 默认绑定 `InMemoryOpsAuditRepository`（`apps/api/src/ops/ops.module.ts:88-95`），审计不持久化、不与 SQL 同事务，状态 **PARTIAL / BLOCKED_AUTH**（默认切 PG 未授权）。状态机沿用表 CHECK 的五态 `OPEN/ASSIGNED/IN_PROGRESS/DONE/CANCELLED`，服务层只做转换白名单（`:63-69`）。

## 5. 仍冻结 / OPEN_DECISION

- `OPS_PERSISTENCE_MODE` 与 `OPS_OUTBOX_MODE` 默认 memory，未切换；切 PG 需授权。
- SLA 业务规则（创建/首响/补证/商户响应/平台审核/超时升级/暂停恢复/工作日）未定义，标 OPEN_DECISION。
- Outbox Worker 自动调度、真实 transport、失败重试/死信/手动重放的运营权限均未授权实现。
- 任务来源写入方（争议超时升级/退款案件自动生成任务）尚未接线；本轮只实现读取与人工处理端点，不伪造任务数据。
- 任务变更端点 403（见 §4）：BLOCKED_AUTH / PENDING，依赖 `DR-MIG-06`；QA 原始 403 日志保留在 QA 证据中，本文未改动。
- OpsAudit 持久化：PARTIAL / BLOCKED_AUTH；默认内存仓储（`ops.module.ts:88-95`），审计调用存在但不与 `ops_task`/`ops_task_event` 的 SQL 事务共同持久化；未改 QA 报告。
- 替代路径评估：0026 中真实角色仍持有的其他位均不具任务裁决语义；不得用 `DISPUTE_READ` 代替 `PLATFORM_DECIDE`，也不得新增绕过守卫的端点。**无安全替代，维持 fail-closed**，等待 `DR-MIG-06`。
