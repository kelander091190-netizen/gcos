# 01 Worker 全量清单（源码实证）

本清单以实际源码、`@Module` 注册、Provider Factory 与 BullMQ bootstrap 为准，通过 `grep`/`Read` 逐文件核验，不复制 R1.3.3.4 的 Markdown 矩阵。

## 1. NestJS 容器管理的 Worker（7 个）

| Worker 类 | 源文件 | 注册 Module | DI Token | 注入连接池 |
|---|---|---|---|---|
| `QuotaExpiryWorkerService` | `apps/api/src/unified/quota-expiry.worker.ts` | `UnifiedModule`（providers+exports） | 类本身 | `DATABASE_POOL`（`gcos_app`），通过 `DatabaseQuotaRepository.expireStale()` 调平台 definer |
| `FileScanWorkerService` | `apps/api/src/files/file-scan.worker.ts` | `FileModule`（providers） | 类本身 | `PLATFORM_DATABASE_POOL`（`gcos_platform_app`） |
| `OutboxWorkerService` | `apps/api/src/ops/outbox-worker.service.ts` | `OpsModule`（providers+exports） | 类本身 | `PLATFORM_DATABASE_POOL` |
| `SlaWorkerService` | `apps/api/src/ops/sla-worker.service.ts` | `OpsModule`（providers+exports） | 类本身 | `PLATFORM_DATABASE_POOL` |
| `MediaDistributionWorker` | `apps/api/src/media/distribution.worker.ts` | `MediaModule`（providers+exports） | 类本身 | `PLATFORM_DATABASE_POOL` |
| `PaymentRecoveryWorker` | `apps/api/src/payment-intake/payment-worker.ts` | `PaymentIntakeModule` | `PAYMENT_RECOVERY_WORKER`（factory） | 间接经 `PostgresPaymentIntakeStore`（`DATABASE_POOL`/`gcos_app`） |
| `LedgerRecoveryWorker` | `apps/api/src/financial-ledger/workers/ledger-recovery.worker.ts` | `FinancialLedgerModule` + `FinancialRecoveryModule` | `FINANCIAL_LEDGER_RECOVERY_WORKER`（factory） | 无直接连接池（纯分类器）；Runner 由 `FINANCIAL_RECOVERY_RUNNER` 组合 |

## 2. 独立 BullMQ 运行形态（非 NestJS Provider）

| 进程 | 源文件 | bootstrap | 队列 | 身份来源 |
|---|---|---|---|---|
| `GcosWorker` | `apps/worker/src/worker.ts` + `main.ts` | `new GcosWorker()` 独立进程 | `m1a1-health`、`gcos-file-scan`、`gcos-notification-relay` | 服务端环境变量（`REDIS_*`/`PLATFORM_DATABASE_URL`/`MINIO_*`/`WORKER_ID`），不接受客户端 payload 注入身份 |

- 该进程**不在** NestJS 容器中，是独立 BullMQ worker，如实标注，不用 NestJS 测试冒充。
- 未发现 payment/recovery/ledger 队列：这些业务恢复留在 API 域（`PaymentRecoveryWorker`/`LedgerRecoveryWorker`）。

## 3. 全仓检索结论

- 以 `class *Worker*`、`@Injectable()`、`WorkerHost`、`Process(`、`new BullWorker(` 多模式检索 `apps/api/src` 与 `apps/worker/src`。
- 除上表 7 个 NestJS Worker + 1 个独立 BullMQ GcosWorker 外，未发现其他实际 Worker 类。
- `PaymentIntakeModule`/`FinancialLedgerModule` 中的 `*/workers/*` 与 `recovery-runtime` 均为上述 Worker 的 Provider Factory 或 Runner 组合，不是额外 Worker。

## 4. 证据

- 源码检索：`evidence/02_worker_real_module_assembly_8.log`（WA-01～WA-07 从真实 Module 解析 7 个 Worker）。
- 清单由 `01`/`02` 的 `moduleRef.get()` 真实容器解析证明，非文档声明。
