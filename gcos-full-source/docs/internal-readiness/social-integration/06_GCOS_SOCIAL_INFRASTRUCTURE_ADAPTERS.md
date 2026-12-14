# GCOS Core 基础设施适配器清单（面向 Social）

- 任务：`GCOS-CORE-SOCIAL-INTEGRATION-BASELINE-001`
- 性质：只读盘点产出。描述 Social 可复用/需自建/不可用的文件、队列、数据库、日志、监控、备份适配。
- 权威源：`E:\AI智能\2026-11-27-22-41-29\GCOS_WORKSPACE_20261127`。

---

## 1. 适配器总表

| 基础设施 | Core 现状 | Social 复用判定 | 状态 |
|---|---|---|---|
| PostgreSQL 16.6 | 单一 pg.Pool（max=10/idle=30s），env 驱动、fail-closed，单 `public` schema | 规范可复用；独立库技术可行未验证 | EXISTS_VERIFIED（规范）/ UNKNOWN（拓扑） |
| Redis + BullMQ | 仅文件扫描一个专用队列；ioredis 也用于限流；health ready 报 `redis:'skipped'` | 模式可复用（确定性 jobId/attempts=3/退避），无通用工厂 | EXISTS_VERIFIED（模式）/ BLOCKED_EXTERNAL（真实连通） |
| Outbox | dedupeKey 去重 + 原子写（0031 claim/mark SGIN DEFINER）；投递 sink NOOP；默认 memory | 幂等模式可复用；消费进程未见 | PARTIAL |
| Webhook 审计 | append-only（0054，未注册账本）；默认 memory；REAL Provider 未配置 | 审计模式可复用；真实事件 UNKNOWN | PARTIAL / BLOCKED_AUTH |
| MinIO/S3 | 私有桶 + 预签名 PUT；env `MINIO_*`；隔离环境无真实实例 | 上传/扫描可受控复用 | IMPLEMENTED_NOT_VERIFIED / BLOCKED_EXTERNAL |
| ClamAV | `packages/scan-core/src/clamd.ts` + scan.processor；compose 有镜像；无真实实例 | 复用的前提是真实例 | IMPLEMENTED_NOT_VERIFIED / BLOCKED_EXTERNAL |
| 日志 | 结构化 + `x-request-id` 贯穿；`AllExceptionsFilter` 统一错误信封 | 约定可复用 | EXISTS_VERIFIED |
| 监控 | 无指标端点、无 Prometheus/APM | Social 需自建（PROPOSED） | NOT_IMPLEMENTED |
| 健康检查 | `/health`，ready 中 DB/redis 依赖 `skipped`（health.service.ts:28） | 端点可复用；真实依赖检查缺失 | PARTIAL |
| 备份/恢复 | 源码镜像 `I:/GCOS`（BACKUP_CONFIG.json，mode=RUNNABLE_RECOVERY_MIRROR，retention=1，44 keyFiles，restore sample 35）；不含生产数据；未做全量恢复演练 | 治理模式可参考；不用于生产数据 | PARTIAL / UNKNOWN（生产数据） |

---

## 2. 文件与媒体适配器

### 2.1 可复用部分（受控依赖）
- 上传：预签名 PUT，MIME 白名单 `image/*,pdf,zip,txt,csv,json`，50MiB 上限（`file.dto.ts:14-25`）。
- 扫描：ClamAV 集成（`packages/scan-core`）+ 扫描结果表 `scan_result`（0005，RLS）。
- 元数据：`file_object`（0003），服务器私有 final key + 短时公网签名（`presign.ts:10-48`）。

### 2.2 不可直接复用 / 缺口
- 下载授权强绑 product：`EXISTS(product.cover_file_id/digital_file_id)`（`file.service.ts:334-368`），purpose 仅两类。Social 媒体无 product 归属 → 不可直接复用。
- `FILE_DOWNLOAD_PUBLIC_ENDPOINT` 未在 `.env.example` 标准模板中（`presign.ts:10-48`），环境变量漂移。
- 全为 `NOT_IMPLEMENTED`：`video/*` 上传、ffmpeg 转码、缩略图/resize/sharp、大文件分片上传、商户媒体集合模型、Social 媒体读取授权。
- 身份文件 `identity_encrypted_object`（0028）与媒体物理隔离，不得混用；Step-up 术语陷阱见 05 §5。

**Social 适配建议（PROPOSED）**：Social 自持媒体存储与授权（路径 A），或经评审扩展 Core purpose 与授权链（路径 B，侵入 Core 需单独授权）。视频/缩略图能力须 Social 自行建设。

---

## 3. 队列与后台任务适配器

### 3.1 可复用模式
- BullMQ producer：`ScanQueueService.enqueue()`（`files/scan-queue.ts:40-60`）——`new Queue(name).add('scan', data, { jobId: data.jobId })`，`defaultJobOptions` attempts=3、exponential backoff 5000ms、removeOnComplete=1000、removeOnFail=5000，lazyConnect。确定性 jobId 由 file+attempt+version 派生，生产者重试不重复入队。
- Outbox：`enqueue()` 按 dedupeKey 去重；`enqueueWithBusinessTransaction()` 用 `withTenant(pool,{tenantId,userId})` 同事务写业务+outbox，`INSERT … ON CONFLICT (dedupe_key) DO NOTHING`（`postgres-outbox-writer.ts`）。
- 失败处理：attempts 上限→DEAD_LETTER；bounded relay clamp 100；SENT 终态不可回退；支付 relay 失败→RETRY_SCHEDULED/DEAD_LETTER。

### 3.2 不可复用 / 缺口
- 无通用队列工厂；无 Social Queue；无常驻 BullMQ Worker（仅 API 内 run-once HTTP 端点 `POST internal/payment-events/worker/run-once`，`x-gcos-internal-token` 鉴权）。
- Outbox PG 函数 `gcos_ops_outbox_claim/gcos_ops_outbox_mark`（0031）有 Migration 与静态测试，但**未见消费进程实际调用**（UNKNOWN）。
- 投递 sink 为 `noop-notification.sink.ts`（无 email/SMS/HTTP/webhook 真实外发）。
- 所有 mode env 默认 memory：`OPS_PERSISTENCE_MODE`、`OPS_OUTBOX_MODE`、`ACCOUNT_LIFECYCLE_PERSISTENCE_MODE`、`FULFILLMENT_PERSISTENCE_MODE`、`SUBSCRIPTION_PERSISTENCE_MODE`、`WEBHOOK_AUDIT_PERSISTENCE_MODE`（非法值 fail-closed）。

**Social 适配建议（PROPOSED）**：独立 `gcos-social-*` Queue + 常驻 Worker，复用 attempts/backoff/jobId 幂等；任务载荷带 tenantId；任务状态 PG 持久化需独立设计（当前无通用方案）。

---

## 4. 日志 / 追踪 / 错误适配

- `x-request-id` 贯穿（`common/request-id.middleware.ts:18-57`）；与 `Idempotency-Key` 分离（trace 不复用为幂等键）。
- 统一错误信封 `{error:{code,message,request_id,retryable}}`（`all-exceptions.filter.ts:51`）；码表 `common/api-error.ts`。
- `ok()` 成功信封 `{ok:true,data,request_id}`（`packages/shared/src/response.ts`）。
- Social 应输出同形 request_id 与错误码命名空间（建议 `SOCIAL_*`，不与 Core `ApiErrorCode` 冲突）。

---

## 5. 监控与健康适配

- `/health` 端点存在（`apps/api/src/health/`），但 ready 对 DB/redis 依赖报 `skipped`（`health.service.ts:28`）——真实依赖健康检查 `NOT_IMPLEMENTED`。
- 无指标端点、无 Prometheus/APM、无告警（全仓 grep 无相关实现）。
- Social 若需生产监控，须自建指标与健康检查（PROPOSED）；不能依赖 Core 当前 skipped 态作为可用能力。

---

## 6. 备份与恢复适配

- 制度：`I:/GCOS/BACKUP_CONFIG.json`，`mode=RUNNABLE_RECOVERY_MIRROR`、`retention=1`、44 keyFiles、restore sample 35、SOURCE/CURRENT HASH MANIFEST、KEY_HASH_VERIFICATION.tsv。
- 备份对象是**源码镜像**，明确不含生产数据库/真实资金/真实身份资料；未做生产数据全量恢复演练。
- 部署拓扑、生产数据备份策略 `UNKNOWN`。
- **注意（集成时序）**：当前 Core 正处于 Phase36 全量镜像同步在途（E→CURRENT 646 差异文件）；Social 项目冻结契约前应在该同步完成、D14 终验通过后取最终基线。

---

## 7. 环境变量对齐清单（Social 独立开发须核对）

| 变量 | Core 现状 | 问题 |
|---|---|---|
| `DATABASE_HOST/PORT/DB`、`APP_DB_USER=gcos_app`、`APP_DB_PASSWORD`、`GCOS_DB_PROFILE` | fail-closed，无默认值（`db-env-keys.ts:11-18`） | Social 需自配；禁开发 profile 覆盖库名（QA 曾遇 `GCOS_DB_PROFILE=development` 覆盖问题） |
| `OPS_PERSISTENCE_MODE` 等 6 个 mode env | 默认 memory，非法 fail-closed | cutover 需授权；不非原子双写 |
| `MINIO_*`、`S3_BUCKET=gcos-private` | 有定义，隔离无实例 | BLOCKED_EXTERNAL |
| `FILE_DOWNLOAD_PUBLIC_ENDPOINT` | presign.ts 读取，未入 `.env.example` | 模板漂移，需补 |
| `NEXT_PUBLIC_API_BASE_URL` | `.env.example:14` 存在但源码未读取（实际用 `NEXT_PUBLIC_API_BASE`/`API_UPSTREAM`） | 漂移，需决策对齐 |
| `API_UPSTREAM` | 默认 `http://127.0.0.1:3102`（next.config.mjs:2） | 与 `.env.example API_PORT=3001` 不一致 |
| `MFA_ENFORCEMENT_MODE` | off/shadow/enforce，商业 enforce 未授权 | Social 不得假定已启用 |
| `PROVIDER_*` | 默认 PROVIDER_NOT_CONFIGURED | 真实 Provider 未配置 |

---

## 8. 适配结论

Social 可复用 Core 的**规范与模式**（事务 GUC、幂等键、信封、队列幂等、上传扫描基础设施、备份治理思路），但**不可假定**任何默认 memory/NOOP/skipped/BLOCKED 能力在生产真实可用。独立 Queue/Worker、监控、CORS、真实文件下载授权、视频处理均为 PROPOSED 或 NOT_IMPLEMENTED，须在 Social 独立工作区内设计并经集成评审。
