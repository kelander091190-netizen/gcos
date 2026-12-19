# 05 — Reservation 生命周期与过期

## 1. 状态机

`RESERVED → CONFIRMED` 表示真实业务成功且已计量。
`RESERVED → RELEASED` 表示确定失败或取消，不产生 usage。
`RESERVED → EXPIRED` 表示超过明确 TTL 且没有活跃业务恢复路径。
`CONFIRMED` 不可释放，`RELEASED` / `EXPIRED` 不可确认。

## 2. 真实调度入口

新增 `QuotaExpiryWorkerService` 作为 NestJS 可运行 worker：

- 只在 `SUBSCRIPTION_PERSISTENCE_MODE=postgres` 且 DB 依赖存在时启动。
- `onModuleInit()` 启动定时器并 `unref()`；`onModuleDestroy()` 清理定时器。
- 每次执行调用 `DatabaseQuotaRepository.expireStale()`，传入当前时间减 TTL（默认 30 分钟，可通过环境变量配置）。
- 记录每次过期数量；失败记录错误日志作为告警，不让异常终止进程。
- 幂等且多实例安全：SQL 侧取全局 advisory lock，状态 CAS 只修改 RESERVED。

## 3. 过期安全边界

`gcos_quota_expire_stale()` 使用可控 SECURITY DEFINER 并显式 `SET search_path = public`，不授予任何角色 BYPASSRLS。它只更新超过 TTL 的 RESERVED，并排除仍处于有效发布重试或对账中的媒体事实：

- `RETRY_WAIT`
- `UNKNOWN_RESULT`
- `PROCESSING`
- `PUBLISHING`
- `QUEUED` 且 `next_attempt_at` 在未来

文件上传超时由 TTL 回收；媒体终态失败由 worker 显式释放，不依赖 TTL。

## 4. 校验

`evidence/quota_idempotency_pg16.log` 中包含 TTL 边界、CONFIRMED 不被清理、active media 预留不被清理、重复执行幂等等断言。
