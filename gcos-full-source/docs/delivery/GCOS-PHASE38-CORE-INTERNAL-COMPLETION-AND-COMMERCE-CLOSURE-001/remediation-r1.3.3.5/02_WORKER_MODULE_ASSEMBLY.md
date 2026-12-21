# 02 Worker 真实生产 Module 装配

## 方法

R1.3.3.4 的 WP-01 使用手工 `TestingModule({providers:[...]})` + 手工 `Reflect.defineMetadata('design:paramtypes', ...)`，不符合本任务"真实生产 Module 装配"要求。本轮改为：

```ts
Test.createTestingModule({
  imports: [
    R135GlobalTestInfraModule,   // 仅 override 基础设施边界
    UnifiedModule, FileModule, OpsModule, MediaModule,
    PaymentIntakeModule, FinancialLedgerModule, FinancialRecoveryModule,
  ],
})
  .overrideProvider(PLATFORM_DATABASE_POOL).useValue(platformPool)
  .compile();
```

- 导入真实生产 Module，Worker 由真实 provider / provider factory 创建。
- 仅 override：`DATABASE_POOL`、`RATE_LIMIT_STORE`、`S3_CLIENT`/`S3_BUCKET`、`SCAN_QUEUE`（global 测试模块）与 `PLATFORM_DATABASE_POOL`（overrideProvider，因 PlatformDatabaseModule 自带 @Global factory）。
- 不手工 `new` 任何 Worker，不手工声明 worker 的 design:paramtypes。

## 结果（evidence/02，8/8 PASS）

| 用例 | 断言 | 结果 |
|---|---|---|
| WA-01 | `QuotaExpiryWorkerService` 从真实 UnifiedModule 解析，pool=`DATABASE_POOL`，生命周期方法存在 | PASS |
| WA-02 | `FileScanWorkerService` 从真实 FileModule 解析，pool=`PLATFORM_DATABASE_POOL` | PASS |
| WA-03 | `OutboxWorkerService` 从真实 OpsModule 解析，pool=`PLATFORM_DATABASE_POOL` | PASS |
| WA-04 | `SlaWorkerService` 从真实 OpsModule 解析，pool=`PLATFORM_DATABASE_POOL` | PASS |
| WA-05 | `MediaDistributionWorker` 从真实 MediaModule 解析，pool=`PLATFORM_DATABASE_POOL` | PASS |
| WA-06 | `PaymentRecoveryWorker` 经真实 `PAYMENT_RECOVERY_WORKER` factory 解析，含 tick/tReap | PASS |
| WA-07 | `LedgerRecoveryWorker` 经真实 `FINANCIAL_LEDGER_RECOVERY_WORKER` factory 解析，`FINANCIAL_RECOVERY_RUNNER` 可用 | PASS |
| WA-08 | 关闭 enable flag 时无 Worker 意外启动后台定时器 | PASS |

## 关键修正记录

- 初次用 global module 同时提供 `PLATFORM_DATABASE_POOL`，但 `PlatformDatabaseModule` 的 `@Global` factory 优先，worker 拿到的是 `BoundPool`（真实 env pool）而非测试池。改为 `.overrideProvider(PLATFORM_DATABASE_POOL)` 后正确。
- `AuthModule` 需要 `DATABASE_POOL`，通过 `@Global()` 测试基建模块暴露解决。

## 独立 BullMQ

独立 `GcosWorker` 不是 NestJS provider，用 `evidence/05`（真实 Redis bootstrap）验证，不混入本表。
