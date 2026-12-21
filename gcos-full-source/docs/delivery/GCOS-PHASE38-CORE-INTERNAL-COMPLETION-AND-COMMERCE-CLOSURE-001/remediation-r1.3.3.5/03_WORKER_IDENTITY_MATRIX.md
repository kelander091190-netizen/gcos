# 03 Worker 身份矩阵（逐 Worker 九问）

对每个有数据库访问的 Worker 逐一回答任务书 2.3 的 9 个问题。证据见 `evidence/02`、`03`、`04`、`05`。

## QuotaExpiryWorkerService

1. **身份来源**：服务端 `DatabaseQuotaRepository`，通过 `DATABASE_POOL`（`gcos_app`）+ 平台 definer 函数执行过期。非客户端输入。
2. **可否伪造**：不能。构造函数仅注入仓库与可选 pool，无请求/payload 参数；`runOnce(now)` 的 `now` 仅作 TTL 参考时钟。
3. **连接池**：`DATABASE_POOL`（`gcos_app`），实际过期动作经 `DatabaseQuotaRepository` 的平台 expiry pool 调 `gcos_quota_expire_stale()`。
4. **DB 登录角色**：`gcos_app`（非 superuser、无 BYPASSRLS）。
5. **表权限**：`quota_reservation` SELECT/INSERT（无全局 UPDATE/DELETE）；过期由 definer 完成。
6. **SECURITY DEFINER 函数权限**：`gcos_app` 对 `gcos_quota_expire_stale(timestamptz)` **无** EXECUTE（WP-03），平台角色有；由平台 expiry pool 调用。
7. **BYPASSRLS/superuser**：否（WP-01）。
8. **跨租户读取**：伪造裸 GUC 无法读取其他租户（WP-07）；definer 用全局 advisory lock + RESERVED-only 语义。
9. **失败/重试/幂等**：`running` 防重叠；`tick()` 捕获异常只记日志不崩溃；过期语义幂等（R1.3.1 10 项回归，本轮 07 日志重跑通过）。

## FileScanWorkerService

1. **身份来源**：服务端 `PLATFORM_DATABASE_POOL` + S3 客户端（服务端 env）；`owner = scan-${pid}-${ulid()}` 服务端生成。
2. **可否伪造**：不能。claim 结果来自 `gcos_file_scan_claim()`，写回强制 `withTenant(pool, {tenantId from row})`，tenantId 取自已 claim 行而非客户端。
3. **连接池**：`PLATFORM_DATABASE_POOL`（`gcos_platform_app`）。
4. **DB 登录角色**：`gcos_platform_app`。
5. **表权限**：`file_security_event` INSERT/SELECT；`file_object` 更新经 `withTenant` 租户上下文。
6. **definer 函数权限**：`gcos_file_scan_claim(text,integer)` 仅平台角色有 EXECUTE（WP-04）。
7. **BYPASSRLS/superuser**：否（WP-01）。
8. **跨租户读取**：claimed 行的 tenantId 绑定写回；跨租户需在签名 assertion 上下文，裸 GUC 无效。
9. **失败/重试/幂等**：3 次扫描上限后 SCAN_FAILED；`inFlight` 防重叠；完整性校验不匹配走 failed 路径（R1.3 16 项 E2E，本轮 08 日志）。

## OutboxWorkerService

1. **身份来源**：服务端 `PLATFORM_DATABASE_POOL`；`workerId = outbox-worker:${hostname}:${pid}:${random}` 服务端生成。
2. **可否伪造**：不能。claim/complete/fail 全部经 v3 definer 的 owner+generation+lease CAS；客户端无法提供 owner/generation。
3. **连接池**：`PLATFORM_DATABASE_POOL`。
4. **DB 登录角色**：`gcos_platform_app`。
5. **表权限**：`ops_outbox_entry`/`ops_outbox_delivery_attempt`/`ops_audit_entry`，经 definer 函数。
6. **definer 函数权限**：claim_v3/complete_v3/fail_v3/renew_v3 仅平台角色有 EXECUTE（WP-05）。
7. **BYPASSRLS/superuser**：否（WP-01）。
8. **跨租户读取**：平台任务范围；stale owner 被 FENCED（WI-02），平台角色无租户业务表 SELECT（WP-10）。
9. **失败/重试/幂等**：重放 completion 被 FENCED（WI-03）；fail_v3 释放租约（WI-04）；超最大次数死信（WI-05）；UNKNOWN 不降级为失败（R1.3.3.4 单测 24 项）。

## SlaWorkerService

1. **身份来源**：服务端 `PLATFORM_DATABASE_POOL`；actor `system:sla-worker` 服务端固定。
2. **可否伪造**：不能。所有状态迁移在平台事务内 + `FOR UPDATE SKIP LOCKED`，无外部身份输入。
3. **连接池**：`PLATFORM_DATABASE_POOL`。
4. **DB 登录角色**：`gcos_platform_app`。
5. **表权限**：`ops_sla_instance`/`ops_sla_event`/`ops_audit_entry`（平台作用域）。
6. **definer 函数权限**：SLA 迁移为平台事务内 SQL，无专用 definer 函数；权限由平台角色承担。
7. **BYPASSRLS/superuser**：否（WP-01）。
8. **跨租户读取**：平台任务中心范围；租户实例仅按规则扫描，不暴露跨租户业务数据。
9. **失败/重试/幂等**：确定性事件 ID + 状态谓词幂等；`inFlight` 防重叠；alert enqueue 失败计数不静默。

## PaymentRecoveryWorker

1. **身份来源**：`PaymentIntakeModule` 的 `PAYMENT_RECOVERY_WORKER` factory，注入 `PostgresPaymentIntakeStore`（`DATABASE_POOL`/`gcos_app`）、`SystemClock`。
2. **可否伪造**：不能。factory 内 `workerId='gcos-payment-recovery'` 固定；task 由 `claimTask` 按 generation 租赁。
3. **连接池**：`DATABASE_POOL`（`gcos_app`）。
4. **DB 登录角色**：`gcos_app`。
5. **表权限**：pay-ei task/operation 表，经 gcos_app definer 函数。
6. **definer 函数权限**：`gcos_pay_ei_*`（list_due_tasks/claim_task/complete_task/reap_expired_tasks）gcos_app 均有 EXECUTE（WP-06）。
7. **BYPASSRLS/superuser**：否（WP-01）。
8. **跨租户读取**：tenant gate + definer 租户绑定；队列 payload 不能指定身份。
9. **失败/重试/幂等**：generation  fencing（crashed worker 不能完成 stale lease）；T-reap 仅过期重领；fail/complete 分类处理。

## LedgerRecoveryWorker

1. **身份来源**：`FinancialLedgerModule` factory `new LedgerRecoveryWorker('gcos-financial-recovery')`；`FinancialRecoveryModule` 组合 Runner。
2. **可否伪造**：不能。无 DB 连接，仅确定性分类器 `classify(presence)`；不自动修复部分结算状态。
3. **连接池**：无（纯计算）。
4. **DB 登录角色**：不适用（无 DB 访问）。
5. **表权限**：不适用。
6. **definer 函数权限**：不适用。
7. **BYPASSRLS/superuser**：不适用。
8. **跨租户读取**：不读取任何业务数据；presence 由调用方传入。
9. **失败/重试/幂等**：纯函数分类，天然幂等。

## 独立 BullMQ GcosWorker

1. **身份来源**：`main.ts` bootstrap `new GcosWorker()`；Redis/DB/S3 连接全部来自服务端 env（`createRedisConnection`/`createDbPool`/`createS3Client`）。
2. **可否伪造**：不能。`GcosWorkerOptions` 仅允许注入 `scanContext`/relay 组件（服务端测试用），无客户端身份字段；BW-04 验证连接 host 来自 env。
3. **连接池**：`createDbPool()`（`gcos_app`，`@gcos/scan-core`）；notification relay 用同一 app pool。
4. **DB 登录角色**：`gcos_app`。
5. **表权限**：scan/relay 相关，经 definer + RLS。
6. **definer 函数权限**：relay postgres 模式用 0031 fenced claim/mark。
7. **BYPASSRLS/superuser**：否（应用角色）。
8. **跨租户读取**：队列任务只含业务引用，身份由服务端解析；BW-03 验证无 payment/recovery 队列。
9. **失败/重试/幂等**：BullMQ attempts/backoff；确定性 jobId 去重（BW-03）。真实长驻运行受 Redis/ClamAV/MinIO 外部依赖约束，见 10_KNOWN_GAPS（BLOCKED_EXTERNAL）。
