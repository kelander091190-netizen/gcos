# Phase 7 — Outbox 持久化与事务原子性报告

任务编号：`GCOS-PHASE7-INTERNAL-PLATFORM-CLOSURE-001` / Workstream A

## 结论
`OUTBOX_ATOMICITY: PASS` · `OUTBOX_WORKER_RECOVERY: PASS` · `OPS_PERSISTENCE: PASS`

业务写与 Outbox 事件在 `postgres` 模式下由 `PostgresOpsStore` 通过单一 `PoolClient` 在同一事务内提交；任一环节失败全量回滚。Worker 侧 0031 DEFINER claim/mark/lease fencing/retry/dead-letter 语义未改，隔离验证通过。

## 实现
- `apps/api/src/ops/persistence/ops-persistence-mode.ts`：`OPS_PERSISTENCE_MODE=memory|shadow|postgres`，fail-closed。
- `apps/api/src/ops/persistence/postgres-ops-store.ts`：`createDispute`/`createTicket`（同事务写业务 HEAD + audit + outbox INSERT，COMMIT）；`projectDispute`（完整序列后 ROLLBACK，仅 shadow 投影）。
- `apps/api/src/ops/persistence/ops-atomic.service.ts`：mode facade + 指标（shadowProjections/shadowFailures/committedWrites）。
- `apps/api/src/ops/buyer-ops.controller.ts`：真实调用点 postgres 模式走 atomic path；shadow 先投影（roll-back）再走 memory；内存模式不变。
- `apps/api/src/ops/ops.module.ts`：注册 PostgresOutboxWriter/PostgresOpsStore/OpsAtomicService。

## 关键语义
- gcos_app 在业务表有 SELECT/INSERT/UPDATE，无 DELETE；audit/evidence append-only。
- Outbox 生命周期（claim/mark）仍走 0031 SECURITY DEFINER，gcos_app 无直接 UPDATE 权限。
- `dedupe_key` 冲突在同一事务内解析为单行，不产生重复事件。
- shadow 模式绝不形成第二权威：投影事务强制 ROLLBACK（由测试驱动补齐 audit 步骤）。

## 证据（隔离 PG16 `gcos_phase7_a_ops_atomic_pg16_rt_001`）
脚本：`runtime/P7_A_OPS_ATOMIC_PG16.py`，证据：`P7_A_OPS_ATOMIC_PG16.evidence.json`，**34 步 PASS**。
- T1 0032 Up 建 8 表；T2 commit 后 dispute/audit/outbox 三行均持久化；T3 注入除零失败后三行全部回滚；T4 dedupe 单行；T5 无 DELETE/无 BYPASSRLS/SUPERUSER；T6/T7 生命周期 FORCE RLS 与平台 GUC；T8 新连接读回；T9 Worker claim + lease owner fencing（stale owner mark 被拒）+ rightful mark SENT；T10 Down 只删 Phase 7 表、0031 outbox 保留、再 Up 成功。
单元测试：13 项 PASS（含故障注入、dedupe、rollback-only shadow、fail-closed）。
