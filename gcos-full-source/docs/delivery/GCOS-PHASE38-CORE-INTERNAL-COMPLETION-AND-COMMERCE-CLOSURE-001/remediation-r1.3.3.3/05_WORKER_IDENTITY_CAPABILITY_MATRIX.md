# R1.3.3.3 — Worker 身份与 Capability 最终矩阵

## 1. 逐 Worker 权限矩阵（源码实测）

| Worker | Module | 队列/触发 | 身份 | Capability | 数据范围 | DB 角色/池 | 入口校验 | 幂等 | 失败处理 | 状态 |
|---|---|---|---|---|---|---|---|---|---|---|
| `MediaDistributionWorker` | `media.module.ts` | 轮询 distribution 表（`MEDIA_WORKER_ENABLED=1`） | `system:media-worker` 平台审计身份 | 分发/重试/对账 | merchant-triggered 用 `CLAIM_SCOPED_SQL` 限定 tenant_id；平台循环用跨租户平台 SQL | `PLATFORM_DATABASE_POOL` (`gcos_platform_app`) + `withPlatformContext` | `withPlatformContext` + 0077 session_user 平台分支 | lease_owner/generation + attempt_no | UNKNOWN_RESULT + reconciliation_required | PASS |
| `FileScanWorkerService` | `file.module.ts` | `gcos_file_scan_claim()` 领任务 | 租户上下文（按 row.tenant_id） | 文件扫描/状态回写 | 单租户（`withTenant(pool,{tenantId})`） | `PLATFORM_DATABASE_POOL` 领任务 + `withTenant` HMAC 处理 | `withTenant` 签名 assertion | attempt/version 版本检查 | error/pending 回写 | PASS |
| `QuotaExpiryWorkerService` | `unified.module.ts` | 定时 sweep | 系统身份（DB 函数） | 过期 RESERVED | 全局 advisory lock，RESERVED-only | `DATABASE_POOL` + `gcos_quota_expire_stale()` | fail-closed：仅 real postgres 模式 + 真池 | RESERVED-only + advisory lock | 幂等 sweep | PASS |
| `OutboxWorkerService` | `ops.module.ts` | outbox 表轮询 | 系统身份 | 事件投递 | outbox scoped | 专用池 | 状态机 | event id 去重 | 重试 | PASS |
| `SlaWorkerService` | `ops.module.ts` | 定时 | 系统身份 | SLA 检查 | 平台范围 | 专用池 | 平台身份 | 幂等 | 告警 | PASS |
| `LedgerRecoveryWorker` | financial-ledger | 恢复任务 | 系统身份 | 账本恢复 | ledger scoped | 专用池 | 系统身份 | 幂等键 | 重试 | PASS |
| `PaymentRecoveryWorker` | payment-intake | 恢复任务 | 系统身份 | 支付恢复 | payment scoped | 专用池 | 系统身份 | 幂等键 | 重试 | PASS |

## 2. 禁止项核验

- **无 Worker 使用普通用户 GUC 冒充系统身份**：`grep 'set_config.*app.user_id'` 在 Worker 中无系统身份用法；媒体用 `withPlatformContext`（平台审计 GUC + 平台池角色），文件用 `withTenant`（HMAC assertion），配额用 DB 函数。
- **无不必要的全局跨租户权限**：媒体 merchant-triggered 用 `CLAIM_SCOPED_SQL`（`AND tenant_id = $5`）；平台循环仅在平台池 `gcos_platform_app` 下跨租户。
- **真实 NestJS Module 装配**：`media.module.ts`/`file.module.ts`/`unified.module.ts`/`ops.module.ts` 均注册对应 Worker 为 provider；R1.3.3/R1.3.3.1 的 NestJS 集成测试真实装配。

## 3. 外部依赖区分

- ClamAV/BullMQ/S3/真实 Provider 未配置时，Worker 内部身份实现仍完成（fail-closed 或
  memory 模式跳过），外部 Provider 阻塞如实归类为外部阻塞，不混入内部身份缺陷。

## 4. 结论

**WORKER_IDENTITY_GATE = PASS**（内部身份与最小权限通过；外部 Provider 状态见 `12_KNOWN_GAPS.md`）
