# 01 Worker 实际执行链

R1.3.3.5 只证明 Worker 从真实 Module 装配（`moduleRef.get` + `typeof runOnce === 'function'`）。本轮实际调用生产入口，并记录执行时数据库身份。

| Worker | 生产类 | 实际入口 | 数据库路径 | 执行结果 |
|---|---|---|---|---|
| FileScan | `FileScanWorkerService` | `runOnce(10)` | `gcos_platform_app` claim definer → `gcos_app` `withTenant()` 写入 | claimed≥1，`available/clean`，二次 claimed=0 |
| Outbox | `OutboxWorkerService` | `runOnce()` | `gcos_platform_app` claim_v3 definer | claimed≥1，sink 投递，`SENT`，二次 claimed=0 |
| SLA | `SlaWorkerService` | `runOnce(new Date())` | `gcos_platform_app` 事务 + 平台 GUC | due instance `BREACHED` |
| QuotaExpiry | `QuotaExpiryWorkerService` | `runOnce(new Date())` | `DatabaseQuotaRepository` → `gcos_platform_app` definer | reservation 不再 `RESERVED` |
| PaymentRecovery | `PaymentRecoveryWorker` | `tick()` | `PostgresPaymentIntakeStore` / `gcos_app` | task `DONE` |
| LedgerRecovery | `LedgerRecoveryWorker` | `evaluate()` | 无 DB pool，纯分类器 | 分类结果返回，无法直接触库 |

## 关键边界

- FileScan 的 claim 与写入必须是两个池：`gcos_platform_app` 没有 `file_object` 的 UPDATE/SELECT 权限；`gcos_app` 不能跨租户 claim。
- SLA/Outbox/QuotaExpiry 的平台动作必须带事务内 `app.platform_ops_scope=1` 与 `app.platform_actor_id`。
- Payment 的 definer 函数保持 `gcos_app` 作用域，不走平台池。
- 所有 SQL 由 `recordingPool()` 记录；身份探针走同一 pool/role 的独立 short-lived client，不注入 Worker 自己的事务。

证据：`evidence/04_worker_runtime_execution.log`、`evidence/06_all_new_tests.log`。
