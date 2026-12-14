# Phase 7 内部实施设计记录

**任务编号：** `GCOS-PHASE7-INTERNAL-PLATFORM-CLOSURE-001`
**日期：** 2026-12-06

本记录是实施前的内部设计依据，不等待重复审批。以实际源码为准。

## 1. 源码核对结论

- Ops 仓储端口 `DisputeRepositoryPort` / `TicketRepositoryPort` / `OpsAuditRepositoryPort` / `NotificationRepositoryPort` 全部为同步方法（`save(): Dispute`），实现为 `OpsMemoryStore`（进程内存 Map）。
- `DisputeService` / `TicketService` 的写方法同步调用 `repo.save()` 与 `notification.enqueueAndDeliver()`；无法直接加入 PG 事务。
- `PostgresOutboxWriter` 已具备 `enqueueInTransaction(client, input)`，只 INSERT，复用 0031。
- Worker `PostgresOutboxRelay` 通过 0031 DEFINER 函数 claim/mark，fencing/lease/retry/dead-letter 完整。
- `AccountLifecycleService` 状态存于进程内存 Map（`tenantId:userId` 键），`permanentDeleteAllowed` 恒 false。
- MFA 能力（TOTP、恢复码、审计、step-up）已在 `AccountSecurityService`；全局门禁走 interceptor；冻结守卫未改。
- PG16 隔离模板库 `gcos_phase3_runtime_integration_001` 只有 `ops_outbox_entry`，无 ops 业务表或 lifecycle 表。

## 2. 关键设计决策

### Workstream A — Ops 持久化与原子性
1. 新增 Migration `0032`，建立 `ops_dispute` / `ops_dispute_evidence` / `ops_ticket` / `ops_ticket_reply` / `ops_notification` / `ops_audit_entry` 表；不建 `ops_outbox_entry`（复用 0031）。
2. 新增 PostgreSQL Ops 仓储 Adapter，实现与内存仓储相同的端口接口，但内部用同步缓存 + 异步持久化队列？→ **否决**：异步补写不构成原子性。
3. 采用 **同步端口 + 显式事务写入器** 模式：保留内存仓储作为 `memory` 模式；新增 `PostgresOpsUnitOfWork`，在 `postgres` 模式下由 `DisputeService` / `TicketService` 的**新异步写方法**调用，在同一 `withTenant` 事务内完成业务写 + outbox INSERT + audit。
4. 模式控制 `OPS_PERSISTENCE_MODE = memory|shadow|postgres`：
   - `memory`：现状（内部 Mock）。
   - `shadow`：业务写仍以内存为权威，PG 仅做**观测比较**（读路径对账），不做双写权威。
   - `postgres`：业务与 outbox 均由 PG 事务权威；切换失败 fail-closed。
5. 真实调用点：`buyer-ops.controller.ts` 的 `createDispute` 与 `merchant-ops.controller.ts` / `platform-ops.controller.ts` 的写端点切换到 `postgres` 模式的异步原子路径；内存模式保持原同步路径。

### Workstream B — 生命周期持久化
1. Migration `0032` 增加 `account_lifecycle` 与 `account_lifecycle_audit` 表，按 `(tenant_id, user_id)` 主键，FORCE RLS + 租户隔离策略，平台 legal hold 走显式平台上下文（与 0028 一致）。
2. `AccountLifecycleService` 增加 PG 仓储 adapter；状态持久化；非法迁移、幂等、审计保留。
3. 导出保护：只实现请求/token 哈希/过期元数据与下载授权检查，不生成真实导出包；复用 MinIO 既有安全机制（不建第二套文件系统）。
4. 清理：`dry-run` 默认，尊重 legal hold 与保留依据，`permanentDeleteAllowed` 恒 false。

### Workstream C — MFA
1. 不启用商业化 enforce；不修改冻结守卫。
2. 针对真实因子流程增加 PG16 运行态验证脚本与防锁死测试矩阵；输出启用前检查表。

## 3. 安全边界
- 不连接生产、不连接真实 Provider、不处理真实身份资料、不生成真实导出包。
- gcos_app 对新增业务表仅必要 SELECT/INSERT/UPDATE；无 DELETE、无 BYPASSRLS、无 SUPERUSER。
- 不伪造 tenant_id；Buyer Ops 无 tenant 的行以 buyer_ref/scope 作为边界，平台级 Ops 用 platform context。
- 不改 0030/0031 冻结语义；不改 PAY-SM/Ledger/Refund/Checkout。

## 4. 验收策略
- 单元/集成测试 + 隔离 PG16 运行态脚本（Migration Up/Down/Up、事务原子性、故障注入、重启恢复、跨租户）。
- 全量测试与退出码留档；未完成的调用点如实登记，不把 writer PASS 写成全链路 PASS。
