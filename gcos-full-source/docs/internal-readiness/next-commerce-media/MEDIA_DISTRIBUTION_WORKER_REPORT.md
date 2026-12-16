# GCOS Media 原生后端模块 — 分发 Worker 报告

- Worker：`apps/api/src/media/distribution.worker.ts`（`MediaDistributionWorker`）
- 纯状态机与配置：`apps/api/src/media/distribution.logic.ts`
- 入队/重试/取消：`apps/api/src/media/media-distributions.service.ts`
- 单测：`distribution.logic.test.ts`（32 用例）、`distribution.worker.test.ts`（23 用例，基于 Fake pg Pool 驱动真实 `runOnce`）
- 结论：分发由数据库持久化队列 + 可选的进程内轮询 worker 驱动；状态机确定、可重放、崩溃可恢复；所有平台调用只走 Mock 适配器，无外部网络。

---

## 1. 运行模型

| 项 | 行为 |
| --- | --- |
| 轮询开关 | `onModuleInit()` 仅当 `MEDIA_WORKER_ENABLED === '1'` 时启动 `setInterval`（`unref()`，不阻止进程退出）；否则 worker 完全被动 |
| 轮询间隔 | `MEDIA_WORKER_INTERVAL_MS`，合法 200..60000ms，越界/非法回落 2000ms |
| 重入保护 | `ticking` 标志避免同一实例并发 tick |
| 关闭 | `onModuleDestroy()` 清除定时器 |
| 手动/确定性触发 | `runOnce(now?, { limit? })` 是 public 方法；`POST /api/v1/media/distributions/dispatch`（`PUBLISH` + `@MerchantOwnerOnly()`，`limit` 1..50）同步调用它并只返回聚合计数 |
| Worker 标识 | `MEDIA_WORKER_ID`（≤80 字符）否则 `media-worker:<pid>`；写入 `lease_owner` 与 attempt `worker_id` |
| 批大小 | 默认 10（`WORKER_BATCH_LIMIT`），夹取 1..50（`WORKER_BATCH_LIMIT_MAX`） |
| 租约 | 60s（`WORKER_LEASE_SECONDS`）：claim 时 `lease_until = now + 60s` |

## 2. 一次 `runOnce()` 的流程

```
runOnce(now, {limit})
  ├─ 1. claim 事务（withPlatformContext，平台双 GUC，事务本地）
  │     ├─ CLAIM_SQL：SKIP LOCKED 领取到期行 → status=PROCESSING, lease_owner, lease_until, attempt_count+1, updated_at
  │     └─ 若有领取行：EXPIRE_STALE_ATTEMPTS_SQL 把这些行仍为 PROCESSING 的旧 attempt 标 TIMEOUT / LEASE_EXPIRED
  ├─ 2. 对每个领取行独立调用 processOne(row, now)（每个分发一个独立事务）
  │     ├─ CONTEXT_SQL 读取分发 + 资产/当前版本/渠道账户上下文，并校验 status=PROCESSING AND lease_owner=本 worker
  │     │    └─ 无行（租约丢失/已非 PROCESSING）→ SKIPPED，不写任何东西
  │     ├─ INSERT media_distribution_attempt（PROCESSING，attempt_no = 已递增的 attempt_count）
  │     ├─ 预检 evaluatePublishPreconditions（资产/当前版本扫描/渠道账户/适配器）
  │     ├─ 通过预检 → adapter.publish(request)（try/catch → normalizeError）
  │     ├─ decideDistributionOutcome(publish, attemptCount, maxAttempts, now)  // 纯函数
  │     ├─ 回写：
  │     │    ├─ SUCCEEDED：UPDATE 分发（带 status='PROCESSING' AND lease_owner=$worker 守卫）
  │     │    │               → 若 rowCount=0 → SKIPPED；否则插入 3 条 MOCK_ADAPTER 流量事件（IMPRESSION/CLICK/VISIT）
  │     │    ├─ RETRY_WAIT：UPDATE 分发 status=RETRY_WAIT, error_code/message, next_attempt_at, 清空 lease
  │     │    └─ FAILED / DEAD_LETTER：UPDATE 分发终态，error_code/message, next_attempt_at=NULL, 清空 lease
  │     ├─ UPDATE attempt：status=SUCCEEDED/FAILED/TIMEOUT, finished_at, error_code/message
  │     └─ COMMIT
  │        异常 → ROLLBACK，返回 ERROR（error_code='WORKER_TRANSACTION_FAILED', final=false）；
  │               行保持 PROCESSING + 原 lease，lease 过期后被重新 claim（崩溃恢复）
  └─ 3. 汇总 WorkerRunSummary { worker_id, started_at, finished_at, duration_ms,
         claimed, succeeded, failed, retry_wait, dead_letter, skipped, errored, results[] }
      └─ 若存在 SUCCEEDED 且注入了 MediaAnalyticsService：对涉及的每个租户 best-effort 调用
         refreshDailyForTenant(tenantId, utcDayKey(now), now)；任何异常被吞掉，不影响发布结果
```

## 3. Claim SQL（`CLAIM_SQL`）

```sql
UPDATE media_distribution AS d
   SET status = 'PROCESSING',
       lease_owner = $1,
       lease_until = $2::timestamptz,
       attempt_count = d.attempt_count + 1,
       updated_at = $3::timestamptz
 WHERE d.id IN (
   SELECT id
     FROM media_distribution
    WHERE (
            (status IN ('QUEUED', 'RETRY_WAIT')
             AND (next_attempt_at IS NULL OR next_attempt_at <= $3::timestamptz))
            OR
            (status = 'PROCESSING' AND lease_until IS NOT NULL AND lease_until < $3::timestamptz)
          )
      AND (lease_until IS NULL OR lease_until < $3::timestamptz)
    ORDER BY created_at ASC, id ASC
    FOR UPDATE SKIP LOCKED
    LIMIT $4
 )
RETURNING d.*
```

参数：`[$1=worker_id, $2=now+60s, $3=now, $4=limit]`。要点：
- 领取条件 = 到期的 `QUEUED`/`RETRY_WAIT`，或 `PROCESSING` 且租约已过期（崩溃恢复）；`lease_until` 不得仍被他人持有。
- `FOR UPDATE SKIP LOCKED` + 单条 `UPDATE ... RETURNING` 保证多个 worker 并发时同一行只会被一个事务领取。
- `attempt_count + 1` 与状态变更原子完成，attempt 计数单调。
- 排序 `created_at ASC, id ASC` 近似 FIFO；部分索引 `(status, next_attempt_at) WHERE status IN ('QUEUED','RETRY_WAIT')` 与 `(lease_until) WHERE status='PROCESSING'` 支撑领取查询。

`EXPIRE_STALE_ATTEMPTS_SQL`：`UPDATE media_distribution_attempt SET status='TIMEOUT', finished_at=$2, error_code='LEASE_EXPIRED', error_message='Worker lease expired before completion' WHERE distribution_id = ANY($1::char(26)[]) AND status='PROCESSING'`。在 claim 事务内、对新领取行执行，使崩溃遗留的悬空 attempt 闭合。

## 4. 状态机（`decideDistributionOutcome`，纯函数）

输入 `{ publish: PublishResult, attemptCount, maxAttempts, now }`（`attemptCount` 为 claim 自增后的 1-based 值）：

| 适配器结果 | 条件 | 分发下一状态 | attempt 状态 | 退避/下次时间 | 终态 |
| --- | --- | --- | --- | --- | --- |
| `SUCCEEDED` | — | `SUCCEEDED` | `SUCCEEDED` | — | 是 |
| 失败，`retryable=false`（含 `TIMEOUT` 但非重试） | — | `FAILED` | `FAILED`（`TIMEOUT`→`TIMEOUT`） | — | 是 |
| 失败，`retryable=true` | `attemptCount >= maxAttempts` | `DEAD_LETTER` | `FAILED`/`TIMEOUT` | — | 是 |
| 失败，`retryable=true` | `attemptCount < maxAttempts` | `RETRY_WAIT` | `FAILED`/`TIMEOUT` | `backoff = min(300, 10 × 2^(attempt-1))` 秒；`next_attempt_at = now + backoff` | 否 |

- 退避序列：attempt 1→10s，2→20s，3→40s，4→80s，5→160s，6+→300s（`RETRY_BASE_BACKOFF_SECONDS=10`，`RETRY_BACKOFF_CAP_SECONDS=300`）；非法/小于 1 的 attempt 夹到 1。
- 缺失 `errorCode`/`errorMessage` 时可重试失败回退为 `PUBLISH_FAILED` / "Publish failed"。
- attempt 状态：`publish.status === 'SUCCEEDED' → SUCCEEDED`；`'TIMEOUT' → TIMEOUT`；其余 `FAILED`。
- `max_attempts` 由入队 DTO 限制为 1..10，DB CHECK 同范围；`max_attempts=1` 时首次可重试失败即 `DEAD_LETTER`。

### 4.1 预检（`evaluatePublishPreconditions`，调用适配器之前）

| 检查顺序 | 条件 | `error_code`（非重试，直接 FAILED） |
| --- | --- | --- |
| 1 | 资产不存在 / 已软删 / `status='DELETED'` / `status='ARCHIVED'` | `ASSET_UNAVAILABLE` |
| 2 | 资产当前版本 `scan_status !== 'CLEAN'`（含无版本 `null`、`PENDING_SCAN`、`INFECTED`、`SCAN_FAILED`、`QUARANTINED`、`UPLOADED`、`SCANNING`） | `ASSET_NOT_CLEAN` |
| 3 | 渠道账户不存在或已软删 | `CHANNEL_ACCOUNT_UNAVAILABLE` |
| 4 | `registry.get(provider_code) === null`（非 `mock_*` 或未知） | `PROVIDER_UNSUPPORTED` |

预检失败时不调用 `adapter.publish`，仍会记录 attempt（FAILED）并走同一回写事务。扫描门在此再次执行，是为了覆盖“入队时 CLEAN → 入队后上传了未过扫的新版本”的时间窗。

## 5. 商家侧状态操作与语义

| 操作 | 允许的起始状态 | 结果 | 说明 |
| --- | --- | --- | --- |
| `POST /distributions/:id/retry` | `FAILED` / `DEAD_LETTER` / `CANCELLED` | `QUEUED`，`next_attempt_at = now`（立即可领取） | 清空旧 `error_code/error_message/result/platform_post_ref` 并写入新的 `request_id`；**`attempt_count` 不重置**（保留尝试历史，单调整增）：手动重试只额外给一次机会，若再次可重试失败且 `attempt_count+1 >= max_attempts` 会直接回到 `DEAD_LETTER`；其他状态 → 409 `MEDIA_STATE_CONFLICT` |
| `POST /distributions/:id/cancel` | `DRAFT` / `QUEUED` / `RETRY_WAIT` | `CANCELLED`（`cancelled_at`） | `PROCESSING` → 409（正在发布的尝试不可中途取消）；`SUCCEEDED/FAILED/DEAD_LETTER/CANCELLED` → 409 |
| 入队 `POST /distributions` | — | `QUEUED` | `next_attempt_at = schedule_at`（未来）或 `now`；`attempt_count=0`，默认 `max_attempts=3`；幂等键冲突按指纹重放或 409 |

## 6. 幂等、并发与崩溃恢复

1. **入队幂等**：`UNIQUE (tenant_id, idempotency_key)`；事务内先按幂等键查已有行（含指纹比对），无则 `INSERT ... ON CONFLICT (tenant_id, idempotency_key) DO NOTHING`；若竞态导致未插入则重读并按指纹判定重放/冲突，不会产生重复任务。
2. **领取互斥**：`FOR UPDATE SKIP LOCKED` + 单个 `UPDATE ... RETURNING`；不同 worker 不会领取同一行。
3. **租约防陈旧写入**：成功回写要求 `status='PROCESSING' AND lease_owner=$worker`；若租约已被他人接管，旧 worker 的 `UPDATE` 影响 0 行 → `SKIPPED`，不写流量事件。
4. **尝试唯一**：`UNIQUE (distribution_id, attempt_no)`，`attempt_no` 取自 claim 后的 `attempt_count`，每次尝试至多一行。
5. **崩溃恢复**：处理事务失败/进程崩溃 → 事务回滚（无半写状态）；行留在 `PROCESSING` 直到 `lease_until`（claim 时刻 + 60s）过期，随后被 `status='PROCESSING' AND lease_until < now` 条件重新 claim；旧 `PROCESSING` attempt 被标 `TIMEOUT/LEASE_EXPIRED`。
6. **重放安全**：`RETRY_WAIT → PROCESSING` 领取时不会重复创建流量事件——只有进入 `SUCCEEDED` 的那次事务才插入 3 条 mock 流量事件，且与状态回写同事务提交。
7. **Mock 发布确定性**：同一 `distributionId + attemptNo` 的 `platformPostRef` 恒为 `mockpost_<id>_<attemptNo>`（真实平台未来需按平台幂等键语义另行设计）。

## 7. 成功后的 Mock 流量事件

`SUCCEEDED` 时在同一事务内插入 3 行 `media_traffic_event`：

| 字段 | 值 |
| --- | --- |
| `event_type` | 依次 `IMPRESSION`、`CLICK`、`VISIT` |
| `source_type` | `'MOCK_ADAPTER'` |
| `tenant_id / merchant_id` | 来自分发行（`merchant_id` 为入队时从 `merchant_entity_binding` 解析的权威值） |
| `channel_account_id / asset_id / distribution_id / campaign_id` | 来自分发行（`campaign_id` 可空；关联在入队时已校验属本租户） |
| `tracking_link_id` | `NULL` |
| `visitor_ref` | `mock_visitor_<distributionId>` |
| `occurred_at` | `now + i 秒`（i=0,1,2） |
| `metadata` | `{ mock:true, simulated:true, adapter:'mock', provider_code, distribution_id, attempt_no, platform_post_ref, event_order }` |

事件由 worker 直接以平台上下文写入（`tenant_id` 取自分发行，受 RLS WITH CHECK 约束）；`gcos_app` 对 `media_traffic_event` 仅有 SELECT/INSERT，写入后不可篡改。

## 8. 平台上下文与 RLS

- Worker 跨租户，其每个事务都通过 `withPlatformContext(pool, 'system:media-worker', fn)` 开启：`BEGIN` → `set_config('app.platform_ops_scope','1',true)` → `set_config('app.platform_actor_id',$1,true)` → 业务 → `COMMIT`；异常 `ROLLBACK`；`finally release()`。两个 GUC 均为事务本地，不会泄漏到连接池中的下一个使用者。
- 一次 `runOnce` 至少 1 个事务（claim），每个成功领取的分发各 1 个独立事务（如 1 次 claim + 2 个分发 = 3 次 BEGIN/COMMIT）。
- 0060 的策略同时接受租户分支与平台双 GUC 分支，因此 worker 可在 `gcos_app`（NOSUPERUSER NOBYPASSRLS）角色下完成跨租户领取与回写，无需 BYPASSRLS。

## 9. 可观测性与错误处理

- `WorkerRunSummary.results[]` 每项：`{ distribution_id, tenant_id, attempt_no, status: SUCCEEDED|FAILED|RETRY_WAIT|DEAD_LETTER|SKIPPED|ERROR, error_code, final }`；`summary` 含各状态计数与耗时。
- 每次尝试在 `media_distribution_attempt` 留痕（`worker_id, request_id, started_at, finished_at, error_code, error_message, status`），分发行保留最近一次的 `error_code/error_message/result/platform_post_ref`。
- 日志：tick 汇总日志（`claimed/succeeded/failed/retry_wait/dead_letter`）；行处理事务异常以 `warn` 记录分发 id 与 attempt（不含敏感数据）；`dispatch` 接口通过 `ok(data, requestId)` 返回 `request_id`。
- 轮询 tick 内的异常被捕获并记录，不会导致进程崩溃；analytics 刷新失败不影响发布结果。

## 10. 测试覆盖

- `distribution.logic.test.ts`（32 用例）：退避序列与上限/夹取、`computeNextAttemptAt`、`decideDistributionOutcome` 全部分支（成功、非重试失败、非重试超时、可重试失败→RETRY_WAIT/DEAD_LETTER、超限、`max_attempts=1`、缺省错误码）、`canRetry/canCancel/isActive`、预检所有失败码（`ASSET_UNAVAILABLE` 四种、`ASSET_NOT_CLEAN` 含 `null`、DRAFT+CLEAN 可发、账户/适配器缺失、扫描门优先）、worker 配置 helper（仅 `'1'` 启用、轮询间隔夹取、worker id、批大小夹取）。
- `distribution.worker.test.ts`（23 用例，Fake pg Pool 精确模拟 worker 发出的每条 SQL，驱动真实 `MockChannelAdapter` 与 `runOnce`）：
  - 成功路径：claim 参数（lease=now+60s、默认 limit 10）、attempt 以 PROCESSING 插入（`merchant_id` 来自分发行）、`SUCCEEDED` 回写与 `mockpost_<id>_1` 结果、3 条流量事件类型/时间/visitor/metadata、attempt 关闭、2 个事务均 COMMIT 且都使用平台双 GUC（scope=1, actor=`system:media-worker`, txOpen=true）。
  - 分析刷新：成功后对每个租户调用一次 `refreshDailyForTenant(tenant, 'YYYY-MM-DD', now)`；刷新抛错不影响 `SUCCEEDED`；无成功时不调用。
  - 重试/退避/死信：attempt 1 可重试失败 → `RETRY_WAIT` + 10s 后；attempt 2 超时 → 20s 后且 attempt 记 `TIMEOUT`；attempt 3 超时 → `DEAD_LETTER`；末次限流 → `DEAD_LETTER / RATE_LIMITED`。
  - 非重试与预检：`AUTH_EXPIRED` 账户 → `FAILED`（无流量）；6 个预检场景逐一断言适配器**从未被调用**且 `error_code` 正确。
  - 租约与批处理：空队列摘要；limit 夹取（默认/3/0→1/999→50）；重新领取时过期旧 attempt（`LEASE_EXPIRED`），无上下文行 → `SKIPPED`；`lease_owner` 非本 worker → `SKIPPED` 且零写入；成功回写 rowCount=0 → `SKIPPED` 且不写流量；attempt 插入抛错 → 回滚（commits=1, rollbacks=1）、`ERROR / WORKER_TRANSACTION_FAILED`；混合批次 1 成功 1 失败、1+2=3 个事务、仅成功行产生流量。
  - 生命周期：未设 `MEDIA_WORKER_ENABLED='1'` 时 `onModuleInit` 不创建定时器；设为 `'1'` 时创建且 `onModuleDestroy` 清除。

## 11. 已知边界

- 轮询是进程内的：多实例部署时每个实例各自轮询，靠 `SKIP LOCKED` 与租约互斥；未引入独立 worker 进程或外部队列。
- 单实例内同一时刻只处理一批（串行处理批次内各行）；未实现并行度配置。
- 租约固定 60s；若未来接入真实慢速平台，需按调用超时调整租约与心跳续约（当前 Mock 同步返回，无此需求）。
- 成功后流量事件固定为 1 IMPRESSION + 1 CLICK + 1 VISIT 的模拟序列，不代表真实平台投放数据；`source_type='MOCK_ADAPTER'` 明确区分。
- `POST distributions/dispatch` 为同步执行并等待本批处理完毕（受批大小 50 上限约束），仅 Owner 可用。
