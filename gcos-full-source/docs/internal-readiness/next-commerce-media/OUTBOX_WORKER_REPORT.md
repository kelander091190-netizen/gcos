# OUTBOX_WORKER_REPORT — Outbox 自动 Worker（任务书第七章）

## 1. 实现

| 组件 | 路径 | 说明 |
| --- | --- | --- |
| Migration 0058（Up/Down） | `infrastructure/db/0058_phase_automation_outbox_sla.sql` / `.down.sql` | `ops_outbox_entry.next_attempt_at_ms` + 索引；定义者函数 `gcos_ops_outbox_claim_v2`、`gcos_ops_outbox_complete_v2`、`gcos_ops_outbox_fail_v2`、`gcos_ops_outbox_replay`；全部 `REVOKE ALL FROM PUBLIC` 后仅授 `gcos_app` EXECUTE；未给 `gcos_app` 直接 UPDATE 权限（沿用 0031 最小权限） |
| Worker | `apps/api/src/ops/outbox-worker.service.ts` | Nest `OnModuleInit` 定时轮询（`OPS_OUTBOX_WORKER_ENABLED=1` 才启动；`OPS_OUTBOX_WORKER_INTERVAL_MS` 默认 5000，可配 200..300000）；`runOnce()` 公开可手动触发；`health()`；`replay()` |
| 平台 API | `apps/api/src/ops/platform-automation.controller.ts` | `GET /api/v1/platform/ops/outbox/health`（读 `platform:dashboard:read`）、`POST outbox/worker/run-once`、`GET outbox/:id`、`POST outbox/:id/replay`（写 `platform:refund:decide`）；保留既有 `GET outbox`、`POST outbox/relay`、`POST outbox/:id/retry` 手动路径 |
| 注册 | `apps/api/src/ops/ops.module.ts` | Provider + Controller 挂载于既有 `OpsModule`（复用 `PlatformGuard`，未修改冻结文件） |

## 2. 机制

- **原子领取**：`gcos_ops_outbox_claim_v2(p_owner,p_limit,p_now_ms,p_lease_ms)` 在 `FOR UPDATE SKIP LOCKED` 子查询中选出 `status='PENDING' AND (lease_until_ms IS NULL OR lease_until_ms <= now) AND (next_attempt_at_ms IS NULL OR next_attempt_at_ms <= now)` 的行，`UPDATE ... SET lease_owner, lease_until_ms=now+lease, generation=generation+1 RETURNING *`。多 Worker 并发不重复领取（隔离 PG16 验证：第一次 claim=1，租约内第二次 claim=0）。
- **租约与崩溃恢复**：租约到期后行自动可再领取；处理中进程退出不丢任务；`generation` 单调递增可用于下游去重。
- **Fencing**：完成/失败函数校验 `lease_owner`，过期 Worker 调用报 `OPS_OUTBOX_FENCED`（隔离 PG16 验证通过），不会覆盖新 Worker 状态。
- **幂等消费**：投递 sink 为既有 `NoopNotificationSink`（`LOCAL_DELIVERED` 标记，无邮件/短信/HTTP/Webhook）；`complete_v2` 仅接受 `PENDING` 且 lease owner 匹配，重复完成/重复领取不会重复产生业务结果。
- **指数退避**：`computeOutboxBackoffMs(attempt)=min(300000, base*2^(attempt-1))`，base 默认 1000ms（`OPS_OUTBOX_BACKOFF_BASE_MS`）。失败后 `fail_v2` 置 `attempts=attempts+1`、`next_attempt_at_ms=db_now+backoff`；`attempts+1 >= max_attempts`（默认 5，`OPS_OUTBOX_MAX_ATTEMPTS`）→ `DEAD_LETTER`（终态，不再自动领取）。
- **死信查询与人工重放**：`GET outbox?status=DEAD_LETTER` / `GET outbox/:id` 查询；`POST outbox/:id/replay` 调用 `gcos_ops_outbox_replay`（仅 `DEAD_LETTER` 可重放 → `PENDING`、`attempts=0`、清空退避；对 SENT 调用报 `OPS_OUTBOX_REPLAY_NOT_DEAD_LETTER`）。
- **Worker 健康/积压/延迟指标**：`health()` 返回 `enabled/running/worker_id/config/last_run_at/last_error/metrics{runs,claimed,sent,failed,dead_lettered}` 与实时 DB backlog（PENDING/SENT/DEAD_LETTER 计数、最早 PENDING 创建时间——可用于延迟观测）。
- **审计**：失败、死信、重放写入 `ops_audit_entry`（`actor_scope='SYSTEM'`，actor_id=workerId）。
- **租户上下文传播**：Outbox 条目自身携带 `scope/principal_id`（BUYER/MERCHANT/PLATFORM），投递在平台基础设施面执行，不依赖租户 GUC；Worker 不读取/修改业务表，无跨租户业务写。

## 3. 验证证据

- 隔离 PG16（`scripts/next_0058_0059_db_verify.sh`，日志 `evidence/security/next_0058_0059_verify.log`，PASS=113 FAIL=0）：
  - 首次领取 1 行；租约内第二次领取 0 行；错误 owner 完成/失败被 fenced；失败返回 PENDING 且退避期内不可领取、退避到期后可领取；完成后 status=SENT；SENT 重放被拒；`max_attempts=1` 失败进入 DEAD_LETTER 且不再被领取；重放后 PENDING 且 attempts=0；`gcos_app` 无直接 UPDATE 权限；0031 原始函数保留且在 Down 后仍存在。
- 单元测试：`apps/api/src/ops/outbox-worker.service.test.ts`（19 tests：退避、配置解析、领取/SENT/失败退避/死信/并发 inFlight/无池降级/claim 异常健康降级/重放/健康积压）。
- 全量 `src/ops` + `src/files` 套件：33 files passed + 2 skipped，251 tests passed + 17 skipped（本轮重跑）。

## 4. 已知边界与未覆盖

- 自动 Worker 默认关闭（`OPS_OUTBOX_WORKER_ENABLED=1` 启用）；HTTP 启动验证见 `HTTP_E2E_REPORT.md`。
- 真实投递通道（邮件/短信/Webhook）仍冻结，仅 NOOP sink；`SENT` 不代表外部真实送达。
- `ops_outbox_entry` 表本身无 RLS（0031 设计，跨租户平台基础设施表）；读取依赖最小权限 GRANT 与平台 API RBAC。是否加 RLS 待 D-001 一并决策。
