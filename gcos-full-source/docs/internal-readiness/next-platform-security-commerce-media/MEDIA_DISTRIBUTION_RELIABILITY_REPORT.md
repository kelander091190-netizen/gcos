# MEDIA_DISTRIBUTION_RELIABILITY_REPORT

任务：GCOS-NEXT-PLATFORM-SECURITY-COMMERCE-AND-MEDIA-CLOSURE-001（阶段 3 · Media 发布可靠性 P0）
范围：`apps/api/src/media/**`（唯一所有者 media-backend）。
DB 契约：`infrastructure/db/0063_phase_media_distribution_reliability.sql`（db-lead 所有，本报告只引用，不修改）。

## 1. 结论（先写事实，未执行项不写 PASS）

| 项 | 状态 | 证据 |
|---|---|---|
| 外部副作用移出 DB 长事务 | 已实现 | `distribution.worker.ts` claim / intent / finalize 三个短事务；`distribution.worker.test.ts` 断言 `openTxAtPublish === [0]`（publish 时零打开事务） |
| 状态机 DRAFT→QUEUED→PROCESSING→PUBLISHING→SUCCEEDED/RETRY_WAIT/FAILED/DEAD_LETTER/UNKNOWN_RESULT | 已实现 | `media.constants.ts DISTRIBUTION_STATUSES`（10 值，与 0063 CHECK 一致）；`media.dto.ts ListDistributionsQueryDto.status @IsIn(DISTRIBUTION_STATUSES)` |
| attempt.status 6 值 PROCESSING/SUCCEEDED/FAILED/TIMEOUT/UNKNOWN/FENCED | 已实现 | attempt 行在发布中保持 PROCESSING（`ATTEMPT_STATUS_IN_FLIGHT='PROCESSING'`，带 tenant_id+generation 守卫的 UPDATE 保留）；`ReliableAttemptStatus` 已是 6 值；不再写 PUBLISHING |
| 稳定 provider 幂等键（重试不变） | 已实现 | `deriveProviderIdempotencyKey` → `media-pub:<distributionId>:publish`；草稿创建即持久化 `provider_idempotency_key`；单测断言两次重试键相同 |
| 租约续期心跳 | 已实现 | `HEARTBEAT_SQL` + `renewLease()`，周期 `resolveLeaseHeartbeatMs()`（默认 15000ms，钳制 1000..30000）；调用期间 interval 执行（unref） |
| 迟到结果拒绝 | 已实现 | `finalize`/`finalizeReconcile`/`MANUAL_RESOLVE_SQL` 均为 CAS：`id + tenant_id + generation + lease_owner`；CAS miss → attempt `FENCED`，绝不覆盖新 Worker 结果；`beginPublish` CAS 失败直接 FENCED 且不调 adapter |
| 持久化外部结果字段 | 已实现 | distribution: `external_request_id / external_status / result_payload(result) / platform_post_ref / published_at`；attempt: `result_payload / external_request_id / external_status / adapter_name / idempotency_key` |
| 超时≠失败 | 已实现 | `classifyPublishOutcome`：`uncertain===true` → `UNKNOWN_RESULT` + `reconciliation_required=true`，attempt=`UNKNOWN`，`next_attempt_at=now+30s`，永不写 platform_post_ref/published_at/traffic；即使最后一次尝试也是 UNKNOWN_RESULT（不 DEAD_LETTER） |
| 人工对账入口 | 已实现 | `POST /api/v1/media/distributions/:id/reconcile` → `MediaDistributionsService.reconcile()`（见 MEDIA_DOMAIN_COMPLETION_REPORT.md §1） |
| 自动对账入口 | 已实现 | `MediaDistributionWorker.reconcileOne()`（事务外 `adapter.queryResult`）；worker 的 claim 条件包含 `UNKNOWN_RESULT AND reconciliation_required AND next_attempt_at<=now` 的到期行 |
| 每次尝试可追溯 | 已实现 | claim 同事务 `INSERT INTO media_distribution_attempt`（generation, idempotency_key, adapter_name）；收尾 `CLOSE_ATTEMPT_SQL`；`GET /media/distributions/:id` attempts[] 透出全部新列 |
| 崩溃恢复先查外部结果 | 已实现 | `decideRecoveryAction`：prior_intent_at 非空或 prior_status∈{PUBLISHING,UNKNOWN_RESULT} → QUERY_EXTERNAL；测试覆盖「finalize 事务 DB 失败 → 下一轮 queryResult 而非再次 publish」 |
| DRAFT HTTP API | 已实现 | `POST /media/distributions`（初始 DRAFT）+ `POST /media/distributions/:id/queue`（DRAFT→QUEUED，其余状态 409） |

## 2. 协议（时序）

1. **claim 短事务**（`CLAIM_SQL` + `EXPIRE_STALE_ATTEMPTS_SQL` + 每行 `CONTEXT_SQL` / `INSERT_ATTEMPT_SQL` / `ATTACH_ATTEMPT_SQL`）
   - `WITH due AS (SELECT ... FOR UPDATE SKIP LOCKED LIMIT $4)` 选出：QUEUED / RETRY_WAIT 且 next_attempt_at<=now；PROCESSING|PUBLISHING 且 lease_until<=now；UNKNOWN_RESULT 且 reconciliation_required 且 next_attempt_at<=now。
   - `UPDATE media_distribution SET status='PROCESSING', generation=generation+1, lease_owner=$worker, lease_until=now+60s, attempt_count=attempt_count+1, publish_intent_at=COALESCE(publish_intent_at, now)`。
   - 过期尝试 → attempt TIMEOUT/LEASE_EXPIRED；插入 attempt(PROCESSING, generation, provider key, adapter_name)；att 回写 `provider_idempotency_key` / `last_attempt_id`。
   - 提交。**此事务内不调用任何外部适配器。**
2. **intent 短事务**（`BEGIN_PUBLISH_SQL`）：`status PROCESSING→PUBLISHING`（CAS：id+tenant+generation+lease_owner），并把 attempt 以 fenced UPDATE 保持为 PROCESSING。失败 → FENCED。
3. **事务外外部调用**：`adapter.publishReliable(request)`（带 providerIdempotencyKey + generation），期间 interval 心跳 `HEARTBEAT_SQL` 续租。
4. **finalize 短事务**（`FINALIZE_SQL` + `CLOSE_ATTEMPT_SQL` 或 `FENCE_ATTEMPT_SQL`）：CAS `id+tenant_id+generation+lease_owner+status IN ('PROCESSING','PUBLISHING')`。
   - rowCount 0 → attempt `FENCED`，不写 traffic、不改分布状态（迟到 Worker 绝不覆盖）。
   - 成功 → 写 status / result / error_* / next_attempt_at / platform_post_ref / external_request_id / external_status / reconciliation_required / reconciled_at / published_at，并 best-effort 刷新当日 rollup。
5. **恢复路径**：先 `decideRecoveryAction`。QUERY_EXTERNAL → 事务外 `adapter.queryResult(providerIdempotencyKey)`：
   - PUBLISHED → `finalizeReconcile`（status SUCCEEDED + reconciled_at + published_at=provider.publishedAt，写 reconciled=true 的 mock traffic）→ 结果状态 `RECONCILED`；
   - EXTERNAL_FAILED → 走 `classifyExternalState` 后的可重试/终态路径；
   - STILL_UNKNOWN → 保持 UNKNOWN_RESULT（不写任何东西，不伪造成功/失败）；
   - NOT_FOUND → 安全地走正常 publish（provider 确认未受理）。

## 3. Mock 适配器可触发场景（`channel-adapter/mock-channel.adapter.ts`）

| 场景 | 触发标记（caption 或 external_account_ref 前缀） | publishReliable 行为 | queryResult 行为 |
|---|---|---|---|
| 成功 | 默认 | SUCCEEDED，注册 key，external_request_id=`mockreq_<id>_<attempt>`、post_ref=`mockpost_<id>_<attempt>` | PUBLISHED |
| 确定可重试失败 | `[mock:fail]` / `mock-fail-` | FAILED retryable PUBLISH_FAILED | NOT_FOUND |
| 限流 | `[mock:ratelimit]` / `mock-ratelimit-` | FAILED retryable RATE_LIMITED | NOT_FOUND |
| 超时（未受理） | `[mock:timeout]` / `mock-timeout-` | TIMEOUT uncertain=true，**不注册** | NOT_FOUND |
| 已成功但响应丢失 | `[mock:lost-response]` / `mock-lost-` | TIMEOUT uncertain=true RESPONSE_LOST，**已注册 PUBLISHED** | PUBLISHED |
| 结果不确定（提供方也未知） | `[mock:unknown]` / `mock-unknown-` | TIMEOUT uncertain=true RESULT_UNKNOWN，进入 indeterminate | uncertain UNKNOWN |
| 重复请求 | 同一 providerIdempotencyKey 二次调用 | 返回 duplicate=true + 同一 external_request_id/post_ref，不二次发布 | PUBLISHED |
| 账户不可用 | account.status != CONNECTED | 确定非重试失败（AUTH_EXPIRED 等） | NOT_FOUND |

测试断言场景覆盖：成功、失败→RETRY_WAIT→DEAD_LETTER、超时→UNKNOWN_RESULT（含最后一次尝试）、响应丢失→reconcile→SUCCEEDED(reconciled)、unknown→保持 UNKNOWN、重复键幂等、租约过期重领→先查外部、旧 Worker 迟到→FENCED、intent CAS miss→FENCED、DB 失败回滚（claim 事务 / finalize 事务）、adapter 从未被调用（前置检查失败）。

## 4. `distribution.worker.test.ts` 断言变更说明（原 23 用例 → 41 用例）
原文件断言的是旧「事务内 publish、每个分发 1 个事务、TIMEOUT 可重试、SUCCEEDED 由 `UPDATE ... SET status='SUCCEEDED'` 语句写入」的协议；新协议下这些断言在语义上不再成立，处理如下（**未放宽安全断言，均为收紧或等价重写**）：

| 原用例 | 处理 |
|---|---|
| success path (3 项) | 重写：adapter 由 `publish` 改为 `publishReliable`；断言 `openTxAtPublish===[0]`（新增，核心不变量）、provider 幂等键与 generation 进入请求、3 个事务（claim/intent/finalize）；analytics refresh 3 项语义不变 |
| retry/backoff (4 项) | 3 项等价重写为 `FINALIZE_SQL` 参数断言；原「TIMEOUT→RETRY_WAIT/DEAD_LETTER」按新语义改为「[mock:timeout] → UNKNOWN_RESULT（≤2 次尝试均不 DEAD_LETTER）」+「[mock:fail] 最后一次 → DEAD_LETTER」；保留 RATE_LIMITED→DEAD_LETTER |
| non-retryable + precheck (7 项) | 等价重写：`publishReliable` 与 `queryResult` 均未被调用（比原来只断言 `publish` 更严） |
| lease/crash/batch (7 项) | 「rows 无上下文 → SKIPPED」保留；「attempt 插入失败」改为断言 claim 事务 ROLLBACK 且异常上抛（新协议下 attempt 插入在 claim 事务内）；「mixed batch」事务数 3→5（claim + 2×(intent+finalize)）；「SUCCEEDED 更新丢租约」改为「finalize CAS 失败 → FENCED 且 0 traffic」 |
| polling lifecycle (1 项) | 原样保留 |
新增 18 项：reconcileOne 4 项、resolveManually 3 项、幂等/恢复 5 项、fencing 2 项、UNKNOWN 语义 4 项左右。

其余 10 个测试文件 284 项用例**未改动、全部通过**。

## 5. 未决 / 需他人决定
1. `media_distribution_attempt.status`：0063 已定稿为 6 值（不含 PUBLISHING）；本模块只写这 6 值。`media_reliability.logic.ts` 类型与常量已同步。
2. `POST /media/distributions/:id/reconcile` 的 fencing 拒绝使用 HTTP 409 + `error.code='MEDIA_FENCING_REJECTED'`（details.pg_code='40001'），不是字面 40001 状态码。
3. worker 的 claim SQL 依赖 0063 新增列；0063 未应用时 worker 会 SQL 报错（fail-closed），不降级为旧协议。
