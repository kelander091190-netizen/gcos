# Phase 6 Workstream A — API → PostgreSQL Outbox 实施与验收

**任务编号：** `GCOS-PHASE6-COMMERCIAL-DECISION-IMPLEMENTATION-001`
**Work ID：** `W-P5-006` (D-6)
**状态：** `OUTBOX: PARTIAL`
**日期：** 2026-12-06

## 1. 结论摘要

API 侧 PostgreSQL Outbox 持久化能力已经实现并在隔离 PG16 上通过真实运行态验证：同事务写入（提交/回滚）、dedupe、进程重启后可见、Worker 通过 0031 DEFINER 函数 claim/mark、lease_owner fencing、retry → DEAD_LETTER 全部 PASS。

但是，**现有 ops 业务仓储仍为内存态**（`InMemoryDisputeRepository` / `InMemoryTicketRepository`），真实调用点没有可供同事务加入的 PostgreSQL 业务写入。把这些调用点改为"内存业务写 + 异步 PG outbox 写"属于任务书明确禁止的**非原子双写冒充事务一致性**。因此：

- 默认运行模式保持 `memory`（内部 Mock 平台行为不变）；
- 持久化 writer 与 `enqueueWithBusinessTransaction` 原语已就绪，供未来 PG 业务仓储调用点使用；
- 真实调用点的 cutover 标记为阻塞，需先完成业务仓储 PG 化（登记在剩余工作册）。

这是如实的能力边界，不将"writer 实现 + PG16 原语验证"写成"全链路 cutover 完成"。

## 2. 修改文件

| 文件 | 变更 |
|---|---|
| `apps/api/src/ops/outbox-mode.ts` | 新增。`OPS_OUTBOX_MODE = memory\|shadow\|postgres`，非法值 fail-closed。 |
| `apps/api/src/ops/adapters/postgres-outbox-writer.ts` | 新增。只做 `INSERT INTO public.ops_outbox_entry ... ON CONFLICT (dedupe_key) DO NOTHING`；不 UPDATE/DELETE；`enqueueInTransaction(client, input)` 接受调用方事务客户端。 |
| `apps/api/src/ops/ops.notification.ts` | 新增 `enqueueAsync` / `enqueueAndDeliverAsync` / `enqueueWithBusinessTransaction` / `getOutboxMetrics` 与 `OpsOutboxMetrics`。 |
| `apps/api/src/ops/outbox/postgres-outbox-writer.test.ts` | 新增。验证使用调用方 client、无 UPDATE/DELETE、dedupe 冲突解析、业务 callback 抛错时回滚无残留。 |
| `apps/api/src/ops/outbox/outbox-mode-routing.test.ts` | 新增。验证 mode 映射、非法值 fail-closed、metrics、memory 模式无事务路径。 |

Migration 0031 **未修改**，`gcos_ops_outbox_claim` / `gcos_ops_outbox_mark` 的冻结语义未改变。

## 3. 事务一致性设计

`enqueueWithBusinessTransaction(params, fn, input)`：

1. 通过 `withTenant(pool, params, ...)` 取得绑定租户上下文的 `PoolClient`；
2. 在同一 client 上先执行业务 callback `fn(client)`；
3. 同一 client 上执行 outbox INSERT；
4. callback 抛错 → 整个事务回滚，业务写入与 outbox 事件都不存在；
5. dedupe 冲突 → `ON CONFLICT DO NOTHING` 后回读既有行，不产生重复事件。

Worker 继续走 0031 既有安全路径：`gcos_ops_outbox_claim`（SKIP LOCKED + generation 单调 + lease）、`gcos_ops_outbox_mark`（DEFINER + lease_owner fencing + 终态约束）。API 侧 writer 不直接 UPDATE/DELETE。

## 4. rollout 模式

| 模式 | 行为 |
|---|---|
| `memory` (默认) | 保留现有 in-memory enqueue + NOOP sink，不改变内部 Mock 行为。 |
| `shadow` | PG INSERT 作为影子副本，同时保留 memory 路径；不声明与内存业务写原子。 |
| `postgres` | PG 为唯一 enqueue 源，投递交给 Worker；仅在业务写入也已 PG 化且调用点改用 `enqueueWithBusinessTransaction` 时才能声明原子性。 |

非法 `OPS_OUTBOX_MODE` 值在启动时抛错（fail-closed），不静默降级。

## 5. 隔离 PG16 运行态证据

脚本：`docs/commercial-readiness/phase6/runtime/P6_A_OUTBOX_SAME_TX_PG16.py`
证据：`docs/commercial-readiness/phase6/runtime/P6_A_OUTBOX_SAME_TX_PG16_evidence.json`
目标库：`gcos_phase6_a_outbox_sametx_pg16_rt_001`（由 `gcos_phase3_runtime_integration_001` 模板创建，隔离，非生产）
执行身份：`gcos_app`（与 API 一致的最小权限角色）

34 步全部 PASS，关键结果：

| 验证项 | 结果 |
|---|---|
| 0001/0031 表与函数最小权限（SELECT/INSERT，无 UPDATE/DELETE；函数仅 EXECUTE） | PASS |
| 同事务提交：业务行 + outbox 行均持久化 | `committed_row=1` |
| 同事务回滚：业务行与 outbox 行均不存在 | `rolled_back_row=0`, `rolled_back_business_row=0` |
| dedupe 冲突后单行 | `dedupe_count=1` |
| 新连接读取（API 重启模拟） | `persisted_status=PENDING` |
| Worker claim 领取事件 | `claimed=2` |
| 过期 owner mark 被 fencing | `OPS_OUTBOX_MARK_FENCED` (rc=1) |
| 正确 owner mark SENT | `fence_final_status=SENT` |
| retry 达阈值进入 DEAD_LETTER | `retry_final=DEAD_LETTER\|3` |

证据 JSON 内 `postgres-outbox-writer.ts` 的 SHA-256 与实际源码一致。

## 6. 单项测试

- `postgres-outbox-writer.test.ts`：3 tests PASS
- `outbox-mode-routing.test.ts`：3 tests PASS
- API 全量回归：见 `PHASE6-IMPLEMENTATION-REPORT.md`

## 7. 未完成 / 阻塞

1. **真实调用点 cutover（阻塞）**：`ops.dispute.service.ts` / `ops.ticket.service.ts` 仍使用同步 in-memory `enqueueAndDeliver()`。要在安全条件下改为持久化，必须先把争议/工单仓储迁移到 PostgreSQL 并提供事务客户端。此改造不在本任务授权范围内（涉及运营域数据结构变更），登记为后续工作。
2. **API 崩溃窗口的运行态故障注入**：脚本证明了同事务提交/回滚与持久化，但没有执行真实 API 进程 kill -9 的崩溃注入；这一类证据仍以 Phase 3/4 的 Outbox Worker 跨进程恢复结论为准。
3. **监控指标**：`getOutboxMetrics()` 提供进程内计数（mode / enqueueAttempts / persistentEnqueues / shadowWrites / deliveryAttempts / deadLetters）；尚未接入 Prometheus/日志聚合（内部平台无此组件）。

## 8. 安全边界

- 不连接生产数据库；不改 Migration 0031；不连接真实 Provider；不执行真实外发（NOOP sink）。
- `gcos_app` 对 outbox 表只有 SELECT/INSERT，claim/mark 通过 SECURITY DEFINER 函数，与 Phase 4 P0-D 结论一致。
- `ops_outbox_entry` 无 `tenant_id`：scope/principal_id 由服务端派生，不伪造租户上下文。
