# OPS OUTBOX & WORKER REPORT

状态：**NOT_IMPLEMENTED（自动 Worker 路径）/ 手动路径基线存在**

## 1. 基线能力（真实读取）

| 能力 | 位置 | 说明 |
| --- | --- | --- |
| Outbox 表 | `infrastructure/db/0031_*.sql` `public.ops_outbox_entry`；状态 `PENDING/SENT/DEAD_LETTER`（`apps/api/src/ops/ops.constants.ts:89`） | 事务内与业务同写：`apps/api/src/ops/adapters/postgres-outbox-writer.ts` `enqueueInTransaction` |
| 手动中继 | `apps/api/src/ops/ops.notification.ts:218 relayOutbox(...)`；HTTP `POST /platform/ops/outbox/relay`（`platform-ops.controller.ts:557`） | 运维/平台手动触发，将 PENDING 逐条投递给 `OPS_NOTIFICATION_SINK`（默认 `NoopNotificationSink`，`ops.module.ts:96`） |
| 手动单条重试 | `ops.notification.ts:175-181,198`；HTTP `POST /platform/ops/outbox/retry`（`platform-ops.controller.ts:579`） | `attempts >= MAX_OUTBOX_ATTEMPTS` 或已是 `DEAD_LETTER` 保持死信；`DEAD_LETTER→PENDING` 不退化为重放成功；SENT 不可倒退 |
| 死信原因统计 | `postgres-ops-read.store.ts snapshot()` 查询 `status='DEAD_LETTER'` 分组 `last_error` | 平台监控页数据源 |

`ops.module.ts:88-95`：默认 `OPS_PERSISTENCE_MODE=memory`，仓储全部为内存实现；outbox 默认 `InMemoryOutboxRepository`。

## 2. 缺口（本包核查结论）

1. **无自动调度**：仓库中无 cron / `@Cron` / `setInterval` / 独立 worker 进程消费 outbox；仅 HTTP 手动 relay/retry。
2. **无租约/领取（claim）语义**：无 `locked_by/locked_until` 或 `FOR UPDATE SKIP LOCKED` 批量领取；并发 relay 可能重复投递。
3. **无自动指数退避**：`attempts` 仅递增并判定死信，无 `next_attempt_at` 调度列与退避算法。
4. **无自动死信重放/重启恢复**：依赖人工 retry；进程重启后 PENDING 不会自动继续。
5. **无独立 Worker 可观测指标**：仅内存 `metrics.deadLetters` 与 snapshot 聚合。
6. **幂等依赖**：`dedupe_key` 唯一约束 + `NoopNotificationSink` 本地标记，无外部投递确认。

## 3. 本轮未实施原因与后续设计建议

本工作包在有限执行轮次内优先完成了有明确验收矩阵的安全底座（0056/0057）与任务中心/审计事务一致性修复；自动 Worker 需要新增迁移（如 `next_attempt_at`、`locked_by`、`locked_until`、`lease_id` 列 + 部分索引 `WHERE status='PENDING'`）与独立调度入口，涉及 `0031` outbox 表结构演进与跨进程部署，本轮未获单独编号/未做隔离验证，因此**未写代码、未声称完成**。

建议下一迭代最小实现：
- 迁移：`ops_outbox_entry` 增加 `next_attempt_at TIMESTAMPTZ NOT NULL DEFAULT now()`、`locked_by TEXT`、`locked_until TIMESTAMPTZ`；索引 `(status, next_attempt_at) WHERE status IN ('PENDING','DEAD_LETTER')`。
- 领取：`UPDATE ... SET locked_by=$worker, locked_until=now()+interval '60 seconds' WHERE id IN (SELECT id FROM ops_outbox_entry WHERE status='PENDING' AND next_attempt_at<=now() AND (locked_until IS NULL OR locked_until<now()) ORDER BY next_attempt_at, id FOR UPDATE SKIP LOCKED LIMIT $n) RETURNING *`。
- 退避：`delay = min(60s * 2^(attempts-1), 1h)`；超过 `MAX_OUTBOX_ATTEMPTS` → `DEAD_LETTER`。
- 入口：`OnModuleInit` 定时器或独立 `apps/worker` 进程（默认关闭，环境变量 `OPS_OUTBOX_WORKER_ENABLED=false`，仅在测试/隔离验证中开启）；死信重放写入新 `attempts=0` 记录或显式重置并审计。
- 测试：去重、并发领取无重复、指数退避、死信、重启恢复、重放。

## 4. 结论

`OPS_OUTBOX_WORKER_REPORT`：手动 relay/retry 语义存在且未被破坏；**自动 Worker 未实现（NOT_IMPLEMENTED）**，未冒充通过。
