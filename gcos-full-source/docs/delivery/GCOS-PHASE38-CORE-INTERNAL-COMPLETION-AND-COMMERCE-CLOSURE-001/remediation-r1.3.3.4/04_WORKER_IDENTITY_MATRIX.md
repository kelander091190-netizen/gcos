# 04 Worker 身份矩阵

## 真实 Worker 清单

本轮通过全仓类声明与 NestJS/BullMQ 注册关系确认，实际存在以下 Worker：

| Worker | 注册位置 | 运行形态 | 身份来源 | 客户端可控身份 |
|---|---|---|---|---|
| MediaDistributionWorker | `MediaModule` | NestJS provider + 可选定时器 | 服务端平台任务；跨租户分发，使用 `PLATFORM_DATABASE_POOL` | 否 |
| QuotaExpiryWorkerService | `UnifiedModule` | NestJS provider + 可选定时器 | 服务端定时任务；普通池读上下文，过期清理通过平台 definer | 否 |
| FileScanWorkerService | `FilesModule` | NestJS provider + 可选定时器 | 服务端扫描任务；claim 使用平台 definer，结果写回按任务 tenant 绑定 | 否 |
| OutboxWorkerService | `OpsModule` | NestJS provider + 可选定时器 | 服务端通知 outbox relay；平台池 | 否 |
| SlaWorkerService | `OpsModule` | NestJS provider + 可选定时器 | 服务端 SLA 扫描；平台池 | 否 |
| PaymentRecoveryWorker | `PaymentIntakeModule` via `PAYMENT_RECOVERY_WORKER` | NestJS provider factory | 服务端恢复任务，任务记录来自可信 store | 否 |
| LedgerRecoveryWorker | `FinancialLedgerModule` via provider factory | NestJS provider factory | 服务端财务恢复任务，workerId 由服务端配置 | 否 |
| GcosWorker（health / file-scan / notification-relay） | `apps/worker/src/worker.ts` | 独立 BullMQ 进程 | 服务端配置、Redis 队列、DB/S3 配置 | 否 |

## 租户上下文来源

- `MediaDistributionWorker`：只从已提交的分发任务记录读取 tenant/resource，不接受 HTTP 请求体指定身份。
- `QuotaExpiryWorkerService`：扫描过期 `quota_reservation`，不做跨租户身份切换。
- `FileScanWorkerService`：claim 返回的 `tenant_id` 来自数据库 definer 函数，写回时通过 `withTenant(pool, { tenantId })` 绑定。
- `OutboxWorkerService` / `SlaWorkerService`：平台运维任务，不按客户端 tenant 运行。
- `PaymentRecoveryWorker`：任务记录由 `PaymentIntakeStore` 持久化，`tenantId` 从任务记录解析。
- `LedgerRecoveryWorker`：财务恢复，使用服务端 workerId 与可信账本记录。
- BullMQ GcosWorker：任务 payload 只触发处理，文件扫描身份来自 DB/对象存储记录，不接受客户端 GUC 冒充平台身份。

## 平台权限必要性

只有跨租户平台任务使用 `gcos_platform_app`：

- MediaDistributionWorker：需要跨租户 claim 平台分发任务并确认计费。
- FileScanWorkerService：需要调用 `gcos_file_scan_claim` 平台 definer。
- OutboxWorkerService / SlaWorkerService：平台级运维队列与 SLA 规则。

这些路径均没有 BYPASSRLS，且平台 definer 函数权限由数据库显式授权控制，见 `05_WORKER_DATABASE_PRIVILEGE_AUDIT.md`。

## 真实装配证据

`evidence/08_worker_least_privilege_pg16.log` 中 WP-01 证明上述 NestJS Worker 均通过真实容器解析，而不是测试内直接 `new Worker()` 替代装配证据。独立 BullMQ 进程不以 NestJS module 注册，已单独列为运行形态差异，不伪装成 NestJS provider。
