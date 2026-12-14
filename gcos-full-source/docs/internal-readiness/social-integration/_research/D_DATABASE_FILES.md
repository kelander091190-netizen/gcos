# D_DATABASE_FILES — Core 数据库与文件/媒体基础设施只读盘点

> 任务：GCOS-CORE-SOCIAL-INTEGRATION-BASELINE-001 · 领域 D（数据库体系）+ E（文件和媒体基础设施）
> 性质：**READ_ONLY**。未修改任何源码/Migration/DB/配置；未连接生产库、真实 Provider、真实 MinIO/ClamAV；未读取任何 phase36-37 目录内容。
> 唯一权威源：`E:\AI智能\2026-11-27-22-41-29\GCOS_WORKSPACE_20261127`（源码，非 GitHub 副本）。
> 状态分类枚举：`IMPLEMENTED_AND_VERIFIED` / `IMPLEMENTED_NOT_VERIFIED` / `PARTIAL` / `NOT_IMPLEMENTED` / `BLOCKED_EXTERNAL` / `BLOCKED_AUTH` / `UNKNOWN`。
> 判定口径：**源码级确认**记为 `IMPLEMENTED_AND_VERIFIED`（表示代码/SQL 真实存在且内部自洽）；需要运行中真实环境才能证明生产行为的一律 `IMPLEMENTED_NOT_VERIFIED` 或 `BLOCKED_EXTERNAL`；无证据即 `UNKNOWN`。测试通过 ≠ 生产就绪；Mock/Sandbox/InMemory ≠ 真实能力。

---

## 1) 范围与方法

### 1.1 实际读取的源码 / 迁移路径清单

**迁移与账本（D）**
- `infrastructure/db/*.sql`：确认共 **119** 个 `.sql` 文件（含 `.down.sql`）；UP 迁移编号范围 **0001–0055**，最大编号 `0055_phase36_account_lifecycle_dual_guc.sql`。
- `docs/MIGRATION_LEDGER_AUTHORITY_STATUS.md`（权威来源状态：SUCCESSOR_V2_AUTHORITATIVE）。
- `infrastructure/db/postgres_migration_ledger_control_v2.sql`（权威账本控制，registry 见 665–712 行）。
- `infrastructure/db/postgres_migration_ledger_control_v2_baseline_extension.sql`（基线扩展）。
- 逐份细读：`0001_auth_tenant.sql`、`0003_file_object.sql`、`0005_file_scan_security.sql`、`0028_identity_persistence.sql`、`0043_phase20_core_persistence_and_buyer_commerce.sql`、`0054_phase36_webhook_audit.sql`、`0055_phase36_account_lifecycle_dual_guc.sql`。
- 统计：`FORCE ROW LEVEL SECURITY` 出现在 15 个 sql 文件；`ENABLE ROW LEVEL SECURITY` 共 99 处；无 `CREATE SCHEMA`（全部落在 `public`）。

**连接 / 事务 / 配置（D）**
- `apps/api/src/db/database.config.ts`、`db-env-keys.ts`、`database.module.ts`、`test-db.config.ts`。
- `apps/api/src/config.ts`、`.env.example`。
- `infrastructure/docker/docker-compose.dev.yml`、`docker-compose.security.yml`、`docker-compose.test.yml`。

**文件与媒体（E）**
- `apps/api/src/files/`：`file.service.ts`、`file.controller.ts`、`file.dto.ts`、`minio.module.ts`、`presign.ts`、`scan-queue.ts`、`file.service.test.ts`、`clamav-timeout.test.ts`、`presign.test.ts`。
- `packages/scan-core/src/`：`clamd.ts`、`scan.processor.ts`、`db.ts`、`index.ts`。
- `apps/worker/src/`：`main.ts`、`worker.ts`、`minio.ts`、`connections.ts`。
- `infrastructure/db/0003_file_object.sql`、`0005_file_scan_security.sql`（元数据表与扫描安全约束）。

### 1.2 方法
Grep/Read 逐一核实真实路径、类名、方法名、表名、Migration 编号、环境变量名；对无源码证据的项标 `UNKNOWN`。**未执行**任何迁移、未运行任何服务、未查询任何数据库。

---

## 2) 逐项能力表

### 2.1 领域 D — 数据库体系

| 能力项 | 状态分类 | 源码路径:行号 | 类名/方法名/表名/Migration号 | 证据 | 当前限制 |
|---|---|---|---|---|---|
| PostgreSQL 版本 | IMPLEMENTED_NOT_VERIFIED | `infrastructure/docker/docker-compose.dev.yml:5`；`docker-compose.test.yml:30` | `image: postgres:16.6-alpine` | dev 与 test compose 均固定 16.6-alpine；0054/0055 头注明 "ISOLATED PG16 VERIFIED" | 仅 compose 定义；未连接真实实例，生产实际版本 `UNKNOWN` |
| 连接方式（单一 pg Pool） | IMPLEMENTED_AND_VERIFIED | `apps/api/src/db/database.module.ts:29-34,363-365` | `DatabaseModule`、`buildConnectionString()`、`DATABASE_POOL`（max=10, idle=30s） | Node `pg.Pool`，连接串由唯一 fail-closed 入口构造 | 未验证生产连接池实际参数 |
| 连接配置 fail-closed | IMPLEMENTED_AND_VERIFIED | `apps/api/src/db/database.config.ts:176-214`；`db-env-keys.ts:11-18,71-79` | `loadRuntimeDatabaseConfig()`、`resolveAppPasswordFromProcessEnv()` | 无 host/port/db/user/password 默认值；非法即抛错；禁止 profile 对应禁库名 | 需真实 env 才能启动，隔离环境无 env |
| 环境变量契约 | IMPLEMENTED_AND_VERIFIED | `db-env-keys.ts:11-18`；`.env.example:16-21,32-34` | `POSTGRES_HOST/PORT/DB`、`APP_DB_USER=gcos_app`、`APP_DB_PASSWORD`、`GCOS_DB_PROFILE` | 源码与 .env.example 一致；`APP_PASSWORD` 仅 env-file 别名，绝不从 process.env 隐式读取 | 生产值不在仓库 |
| Schema 组织 | IMPLEMENTED_AND_VERIFIED | 全量 `infrastructure/db/*.sql` | 全部对象在 `public`；函数 `SECURITY DEFINER SET search_path = public` | grep 无 `CREATE SCHEMA`；0001 建表无 schema 前缀 | 单一 public schema；Social 若用独立 schema 无既有先例 |
| tenant_id 规范 | IMPLEMENTED_AND_VERIFIED | `0001_auth_tenant.sql:54-69`；`database.module.ts:61-65` | `tenant.id CHAR(26)`、`membership.tenant_id CHAR(26)`；`isUlid()` 校验 | 全部 `tenant_id` 列均为 `CHAR(26)`（ULID）；服务端 `set_config` 前做 isUlid 校验；`gcos_tenant_id()` 用 `::character(26)` 不截断 | Social 必须沿用 CHAR(26) ULID，否则跨表 FK/RLS 失效 |
| 租户上下文注入（事务级 GUC） | IMPLEMENTED_AND_VERIFIED | `database.module.ts:56-85,93-105` | `withTenant()`、`withAuthenticatedTenant()` | `BEGIN` → `SELECT set_config('app.tenant_id',…,true)` / `app.user_id` → `fn` → `COMMIT`/`ROLLBACK`；`SET LOCAL` 事务级自动回滚，池复用不泄漏 | 仅认证商户路径应使用 `withAuthenticatedTenant()` |
| 认证商户路径强制 principal | IMPLEMENTED_AND_VERIFIED | `database.module.ts:93-105` | `withAuthenticatedTenant()` | 缺 principal/非 ULID 即 `AUTH_TENANT_CONTEXT_REQUIRED`；principal 必须由服务端 SessionGuard 解析 | 依赖上层 Guard 正确调用 |
| RLS 策略（ENABLE + FORCE） | IMPLEMENTED_AND_VERIFIED | `0001_auth_tenant.sql:93-119`；`0003:34-44`；`0005:70-80`；`0043:61-81` | `tenant_isolation`、`file_object_isolation`、`scan_result_isolation`、`service_*_isolation`、`merchant_entity_binding_isolation` | 策略 `USING/WITH CHECK` 均为 `tenant_id = gcos_tenant_id()`；共 99 处 ENABLE，15 个文件含 FORCE | 平台跨租户读取走独立 dual-GUC 分支（非通用） |
| FORCE RLS 覆盖 | IMPLEMENTED_AND_VERIFIED | 15 个 sql 文件，例 `0001:95-100`、`0003:35`、`0005:71`、`0043:62,64,66,108` | `ALTER TABLE … FORCE ROW LEVEL SECURITY` | 对 owner 也强制 RLS，防绕过 | 并非每张表都 FORCE（需逐表查） |
| GUC 辅助函数 | IMPLEMENTED_AND_VERIFIED | `0001_auth_tenant.sql:82-90` | `gcos_tenant_id()`、`gcos_user_id()` | 均 `NULLIF(current_setting(...,true),'')::character(26)` | 无 GUC 时返回 NULL → RLS 0 行（fail-closed） |
| dual-GUC 平台分支（最新收敛） | IMPLEMENTED_AND_VERIFIED | `0055_phase36_account_lifecycle_dual_guc.sql:36-75`；`0054:16-21` | `account_lifecycle_tenant_isolation`、`provider_webhook_audit` RLS | 平台可见需 `app.platform_ops_scope='1'` **且** `app.platform_actor_id` 非空；租户可见需 tenant+user 双 GUC | 0054/0055 均为 FILE CREATION ONLY、隔离 PG16 验证，**未注册权威账本**，生产执行 `BLOCKED_AUTH` |
| 数据库角色与 gcos_app 权限 | IMPLEMENTED_AND_VERIFIED | `0001_auth_tenant.sql:11-19,124-125`；`test-db.config.ts:66` | 角色 `gcos_app`：`NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE`；`GRANT SELECT,INSERT,UPDATE,DELETE` | `gcos_app` 为唯一运行时应用角色；逐表 GRANT；审计表仅 SELECT+INSERT | 管理/owner 角色名与生产权限边界 `UNKNOWN`（源码仅见 `gcos` 管理用户 `.env.example:19`） |
| 事务处理 | IMPLEMENTED_AND_VERIFIED | `database.module.ts:69,77,80` | `withTenant()` 内 `BEGIN`/`COMMIT`/`ROLLBACK` | 异常即 ROLLBACK，`finally` 释放连接 | 事务隔离级别未显式设置（默认 Read Committed，`UNKNOWN` 是否显式声明） |
| 迁移账本权威来源 | IMPLEMENTED_AND_VERIFIED | `docs/MIGRATION_LEDGER_AUTHORITY_STATUS.md:9-64`；`postgres_migration_ledger_control_v2.sql:30-101,665-712` | `gcos_migration_registry_v2`、`gcos_migration_current_v2`、`gcos_migration_applied_v2`、`gcos_migration_attempt_v2`；SHA-256 冻结 | SUCCESSOR V2 为唯一权威；legacy 仅历史；禁止双权威；registry 明确 "0001-0022" | **权威账本仅覆盖 0001–0022（UP 1–24 / DOWN 1–24）；0023–0055 未登记** |
| 迁移编号上限 / 账本缺口 | IMPLEMENTED_AND_VERIFIED | `infrastructure/db/` 文件列表；`0054:2-5`、`0055:2-5`、`0043:1-3` | 最大 `0055`；119 文件；共 59 个 UP 编号（0001–0055，含 0013/0014 变体） | 0054/0055/0043 头均 "NOT registered in the authoritative V2 migration ledger … BLOCKED_AUTH / NOT EXECUTED" | 0023–0055（含身份/商户绑定 0043、webhook 审计 0054、双 GUC 0055）**不在权威账本**，跨项目冲突风险高 |
| 索引规范 | IMPLEMENTED_AND_VERIFIED | 全量迁移 grep | 普通索引后缀 `_idx`（122 处）、唯一约束/索引后缀 `_uq`（22 处）；复合 `(tenant_id, …)` 普遍 | 例 `service_order_tenant_idx`、`file_object_final_key_uq`、`scan_result_tenant_file_idx` | 无社交类索引先例 |
| 软删除规范 | IMPLEMENTED_AND_VERIFIED | `0001_auth_tenant.sql:29,38,60`；含 `deleted_at` 的 11 个 UP 迁移 | `app_user.deleted_at`、`app_session.revoked_at`、`tenant.deleted_at` | 以 `deleted_at TIMESTAMPTZ NULL` 表示软删除；非全表统一 | 并非所有表都有 `deleted_at`（11/约59），Social 需自定义并显式声明 |
| 审计字段规范 | IMPLEMENTED_AND_VERIFIED | `0001_auth_tenant.sql:28-39,71-77`；31 个迁移含 `updated_at`、7 个含 `created_by` | `created_at`、`updated_at`、`created_by`、`observed_at`、`*_at` | 主流 `created_at/updated_at TIMESTAMPTZ DEFAULT now()`；审计表 append-only + `authoritative=FALSE` 约束（0054:61-62） | `created_by` 覆盖不全；统一审计模型为 `UNKNOWN` |
| 测试隔离库 | IMPLEMENTED_AND_VERIFIED | `test-db.config.ts:24-65,212-325` | `ALLOWED_TEST_DB_NAMES`（7 个）、`TEST_DATABASE_URL`、`loadTestDbConfig()` | 仅 `TEST_DATABASE_URL` 入口；库名白名单；admin≠gcos_app；禁 `gcos_dev/staging/production` 标记 | 仅测试用途；非生产证据 |

### 2.2 领域 E — 文件和媒体基础设施

| 能力项 | 状态分类 | 源码路径:行号 | 类名/方法名/表名/Migration号 | 证据 | 当前限制 |
|---|---|---|---|---|---|
| MinIO/S3 客户端 | IMPLEMENTED_NOT_VERIFIED | `apps/api/src/files/minio.module.ts:18-36`；`apps/worker/src/minio.ts:4-21` | `MinioModule`、`S3_CLIENT`、`S3_BUCKET`、`createS3Client()` | `S3Client` + `forcePathStyle:true`；env：`MINIO_ENDPOINT/PORT/USE_SSL/ROOT_USER/ROOT_PASSWORD/BUCKET`；默认私有桶 `gcos-private` | 未连接真实 MinIO；隔离环境无运行实例 |
| MinIO 镜像与版本控制 | IMPLEMENTED_NOT_VERIFIED | `infrastructure/docker/docker-compose.security.yml:10-46` | `minio/minio:RELEASE.2025-01-17T23-25-50Z`、`minio-init` | compose 定义私有桶 + `mc versioning enable`（:43）——版本控制是扫描不可变设计的前提 | 仅 compose 定义，未启动；真实桶版本控制状态 `UNKNOWN` |
| 文件上传 API（预签名 PUT） | IMPLEMENTED_AND_VERIFIED | `file.controller.ts:16-24`；`file.service.ts:84-139` | `FileController.uploadIntent()`、`FileService.createUploadIntent()` | `PutObjectCommand` + `getSignedUrl`，`PRESIGN_TTL=15min`（:26）；客户端直传，服务端生成不可变 object_key `tenants/{tid}/incoming/{fileId}/attempt-N.{ext}`（:103） | 仅单文件 PUT；无分片（见下） |
| 文件元数据表 | IMPLEMENTED_AND_VERIFIED | `0003_file_object.sql:13-32`；`0005:32-47` | `file_object`（id/tenant_id/owner_user_id/object_key/purpose/filename/content_type/size_bytes/sha256/status/scan_status + final_* 字段） | 复合唯一 `(id,tenant_id)`；`final_object_key` 唯一部分索引；RLS FORCE | 元数据仅 `product_cover`/`digital_delivery` 两类用途 |
| 文件归属 | IMPLEMENTED_AND_VERIFIED | `0003:15-16`；`file.service.ts:105-125,381-394` | `file_object.tenant_id REFERENCES tenant(id)`、`owner_user_id`、`getOwned()` | 同一租户 + 上传者；`getOwned()` 强制 `WHERE id=$1 AND tenant_id=$2` 且走 RLS | 归属粒度为 tenant+uploader，非「商户媒体集合」抽象 |
| MIME / 类型验证 | IMPLEMENTED_AND_VERIFIED | `file.dto.ts:13-24,36-47`；`file.service.ts:89-96,55-69` | `ALLOWED_COVER_TYPES`（png/jpeg/webp/gif）、`ALLOWED_DELIVERY_TYPES`（pdf/zip/txt/csv/json + png/jpeg）、`safeExt()` | DTO MIME 正则 + purpose 白名单；服务端二次校验；purpose 仅 `product_cover`/`digital_delivery`（无视频） | 无 `video/*`；无基于魔数的真实内容嗅探（`UNKNOWN`） |
| 文件大小限制 | IMPLEMENTED_AND_VERIFIED | `file.dto.ts:25,43,54`；`0003_file_object.sql:22-23` | `MAX_FILE_BYTES=50*1024*1024`；DB `CHECK size_bytes>0 AND <=52428800` | 应用层与 DB 双层 50MiB 上限 | 单一 50MiB 限制，无大文件通道 |
| 下载授权（非 fileId 授权） | IMPLEMENTED_AND_VERIFIED | `file.service.ts:334-368`（SQL :341-349） | `FileService.getDownloadUrl()` | **必须** `status='available' AND scan_status='clean' AND final_object_key/final_version_id IS NOT NULL` **且** `EXISTS(product … (cover_file_id=f.id OR digital_file_id=f.id))`；否则 `FILE_NOT_DOWNLOADABLE` | fileId 本身**不是**授权凭证；强绑定 product 关联，Social 媒体无 product 归属将被拒 |
| 下载端点高风险二次校验 | IMPLEMENTED_AND_VERIFIED | `file.controller.ts:50-59` | `@RequireHighRiskStepUp('identity_document_access')` + `SessionGuard`(:12) | 下载需 SessionGuard + step-up + 服务端授权链 | 该 step-up 名称含 `identity_document_access`，与身份文件术语耦合（见「身份文件隔离」） |
| 下载 URL 公网 endpoint | IMPLEMENTED_AND_VERIFIED | `apps/api/src/files/presign.ts:10-48` | `presignDownload()`、`FILE_DOWNLOAD_PUBLIC_ENDPOINT`、`FILE_DOWNLOAD_PUBLIC_PATH_STYLE` | 非 dev 未配置公网 endpoint 即 `FILE_DOWNLOAD_PUBLIC_ENDPOINT_REQUIRED` fail-closed；仅 dev 回退内网签名 | 该环境变量**未写入 `.env.example`**（部署易漏配） |
| ClamAV 扫描引擎 | IMPLEMENTED_NOT_VERIFIED | `packages/scan-core/src/clamd.ts:28-80`；`docker-compose.security.yml:48-61` | `scanBuffer()`、`readVersion()`、`image: clamav/clamav:1.4` | 真 `clamd INSTREAM` TCP 协议；HOST/PORT/TIMEOUT env（3310/30000ms）；异常/超时 → `error`（fail-closed） | 隔离环境无真实 clamd；真实环境行为需 `RUN_SCAN_TESTS=1`（.env.example:79-80） |
| 扫描处理器 | IMPLEMENTED_NOT_VERIFIED | `packages/scan-core/src/scan.processor.ts:65-130+` | `processScanJob()` | 顺序：RLS 加载 → STALE 守卫（attempt+version）→ 幂等（scan_result）→ 完整性 sha256/size → ClamAV → clean 才服务器复制到不可变 final key 并复核 → available/clean；infected→blocked，error→quarantined | 需真实 PG+MinIO+ClamAV；单元测试非生产证明 |
| 扫描队列（生产者） | IMPLEMENTED_AND_VERIFIED | `apps/api/src/files/scan-queue.ts:31-73` | `ScanQueueService.enqueue()`、`FILE_SCAN_QUEUE` | BullMQ + Redis；确定性 `jobId` 幂等；API 只入队不接受公网结果 | Redis 依赖（`REDIS_HOST/PORT`）；隔离环境无 Redis |
| 扫描队列（消费者/Worker） | IMPLEMENTED_NOT_VERIFIED | `apps/worker/src/worker.ts:121-133`；`main.ts:3-6` | `GcosWorker.scanWorker`、`processScanJob()` | Worker 构造真实 `ScanContext`（PG/ MinIO/ bucket）；启动日志声明 `gcos-file-scan` | 未启动 Worker；无真实运行证据 |
| 确认上传 / 重新扫描 | IMPLEMENTED_AND_VERIFIED | `file.service.ts:146-241,250-327` | `confirmUpload()`、`rescan()` | HEAD 读取精确 `VersionId` + sha256；确认后进入 quarantined 并入队；rescan 新建 attempt，永不删业务数据 | 依赖对象版本控制 |
| scan_result 审计 | IMPLEMENTED_AND_VERIFIED | `0005_file_scan_security.sql:49-85` | `scan_result` 表、`scan_result_job_uq`、`scan_result_file_attempt_uq` | 每 (file,attempt) 一条终态；job_id 唯一防重放；RLS FORCE | — |
| 身份文件隔离 | IMPLEMENTED_AND_VERIFIED | `0028_identity_persistence.sql:215-250,381-443` | `identity_encrypted_object`（AES-256-GCM `iv/auth_tag/ciphertext BYTEA`，`object_ref LIKE 'identity-db://%'`） | 身份文件在 DB 内加密存储，**与 `file_object`/MinIO 媒体完全分表分通道**；purpose 仅 KYB/KYC/RISK_REVIEW | 身份文件与媒体**不得混用**；其读取权限属身份域，非本文 Media 授权链 |
| 大文件分片上传 | NOT_IMPLEMENTED | 全量源码 grep `multipart/UploadId/CreateMultipart` 无命中 | — | 仅单一 `PutObjectCommand` 预签名 PUT；50MiB 硬上限 | Social 视频等大文件无现成分片能力 |
| 视频上传 / 转码 | NOT_IMPLEMENTED | `file.dto.ts:14-24`；源码 grep `video/|transcode|ffmpeg` 无命中 | — | purpose 与 MIME 白名单均无视频；无 `ffmpeg`/转码服务/依赖 | 视频文件当前**不能**安全上传（类型被拒） |
| 图片缩略图 / 媒体处理 | NOT_IMPLEMENTED | 源码 grep `thumbnail|resize|sharp` 无命中 | — | 无图片变换/缩略图代码或依赖 | 无媒体缩略图能力 |
| 商户媒体隔离 | PARTIAL | `0003:15,34-44`；`file.service.ts:341-349`；`presign.ts:33-48` | tenant RLS + 公网签名 endpoint | 租户级 RLS 隔离已实现；最终对象是服务器私有 key + 短时签名 | 无「商户媒体集合/相册」模型；下载强绑 product 关联；公网 endpoint 未入 .env.example |
| Social 文件读取授权 | NOT_IMPLEMENTED | `file.service.ts:334-368` | `getDownloadUrl()` 授权 SQL | 授权链仅覆盖 product 关联文件；Social 帖子/媒体无 product 归属 → 无现成授权路径 | Social 需自持授权或扩展 Core（需独立评审，不得直接改 Core） |

---

## 3) 关键问题逐条回答

### D — 数据库

**Q1. Social 独立数据库是否可行？**
`PARTIAL / UNKNOWN`。架构上 `loadRuntimeDatabaseConfig()`（`database.config.ts:176-214`）以 env 驱动、无硬编码库名，可为 Social 配置另一个 `POSTGRES_DB`，故「技术上可行」。但**隔离环境无证据**证明生产可新增库、角色与网络策略；生产实际部署拓扑 `UNKNOWN`。结论：可行但未验证，不构成本盘点可冻结的事实。

**Q2. Social 使用独立 Schema 是否可行？**
`UNKNOWN`。Core 全部对象位于单一 `public`，无任何 `CREATE SCHEMA` 先例；`gcos_tenant_id()` 与所有 FK 均为 public 限定，跨 schema 需改 `search_path`/限定的函数与 FK，属于对 Core 的侵入式变更。无证据支持直接采用独立 schema。

**Q3. Social 与 Core 是否应共用数据库？**
`UNKNOWN（不可推定必须共用）`。源码既未要求共用也未禁止。任务口径明确：**不得把「可以共用」理解为「必须共用」**。本盘点不给出强制结论，交由架构决策（见 §4）。

**Q4. 哪些表绝不能由 Social 重复创建？**
`IMPLEMENTED_AND_VERIFIED`（存在性证据）：租户与身份根 `tenant`/`app_user`/`app_session`/`membership`/`merchant_profile`（0001）；商户与实体绑定 `merchant_entity_binding`（0043）；身份体系 `identity_*`、`identity_encrypted_object`（0028）；商户 RBAC `merchant_role/merchant_permission/merchant_role_permission`（0037/0047）；订阅/额度 `merchant_subscription*`/`usage_event`（0044/0053）；文件元数据与扫描 `file_object`/`scan_result`（0003/0005）。重复创建将破坏 RLS GUC 约定、FK 根与权威账本。

**Q5. 哪些业务表应由 Social 自己拥有？**
`UNKNOWN（当前不存在）`。Core 中未发现任何社交域表（post/comment/like/follow/feed/reaction 均无；`social_links` 仅为 W3 网站区块 `website/block-registry.ts:335`）。Social 的自有表应在独立项目/独立所有权边界内新建，具体清单不在本盘点范围。

**Q6. 如何防止跨项目 Migration 冲突？**
关键风险已证实：权威账本 V2 仅登记 **0001–0022**（`postgres_migration_ledger_control_v2.sql:665-712`、`MIGRATION_LEDGER_AUTHORITY_STATUS.md:24`），而**0023–0055 未登记**（0043/0054/0055 文件头明示 NOT registered / BLOCKED_AUTH）。建议：Social 使用**与 Core 不重叠的独立编号空间**（如 `S0001…`）并维护自有账本；绝不改写冻结的 Core 迁移；若要共用库，需先解决 Core 0023–0055 的账本缺口（当前 Phase B 未授权，见 `MIGRATION_LEDGER_AUTHORITY_STATUS.md:79-82`）。此为冲突避免的**必要条件**，非本次可实施动作。

**Q7. 如何保证 tenant_id 一致？**
`IMPLEMENTED_AND_VERIFIED` 规范可复用：统一 `CHAR(26)` ULID（`gcos_tenant_id()` = `::character(26)`，`database.module.ts:61-65` 做 isUlid）；Social 库/表必须使用同类型同语义的 `tenant_id`，并通过同样的 `SET LOCAL app.tenant_id` 事务上下文与 RLS `USING/WITH CHECK tenant_id=gcos_tenant_id()` 对齐。**跨不同数据库无法用 FK 关联 tenant 根**——若分库，租户一致性只能靠约定 + 事件同步（机制当前 `UNKNOWN`）。

**Q8. 当前隔离环境是否有足够证据支持判断？**
部分支持。对「代码/SQL 是否存在且内部自洽」证据充分（D 大部分 `IMPLEMENTED_AND_VERIFIED`）；对「生产实际拓扑、0023–0055 是否在权威账本落库、真实 MinIO/ClamAV 行为、生产角色权限」证据不足（`BLOCKED_AUTH`/`BLOCKED_EXTERNAL`/`UNKNOWN`）。**不足以冻结生产级结论**。

### E — 文件和媒体

**Q9. Social 是否可以复用 Core 文件服务？**
`PARTIAL`。可复用上传/扫描/元数据基础设施（预签名 PUT + ClamAV + RLS），但**下载授权链仅覆盖 product 关联文件**（`file.service.ts:341-349`），且 purpose 枚举仅两类；Social 媒体既无 product 归属也不在该枚举内。复用需对 Core 授权与 purpose 做侵入式扩展——**不可直接复用**，须独立评审。

**Q10. 视频文件能否安全上传？**
`NOT_IMPLEMENTED`。MIME/类型白名单（image/*、pdf/zip/txt/csv/json）与 purpose 均不含 `video/*`（`file.dto.ts:14-24`、`0003:19`）；50MiB 上限（`file.dto.ts:25`、`0003:23`）。视频当前会被 `FILE_INVALID_TYPE` 拒绝，无转码/隔离通道。

**Q11. 是否有转码服务？**
`NOT_IMPLEMENTED`。源码/依赖无 ffmpeg/transcode。

**Q12. 是否有媒体缩略图能力？**
`NOT_IMPLEMENTED`。无 thumbnail/resize/sharp 实现。

**Q13. 如何隔离商户媒体？**
`PARTIAL`。租户级 RLS（`file_object_isolation`）+ 服务器私有 final key + 短时公网签名（`presign.ts`）提供基础隔离；但无商户媒体集合抽象，下载必须经 product 关联，公网 endpoint env 未标准化（`.env.example` 缺失）。

**Q14. Social 如何获得文件读取权限？**
当前 `NOT_IMPLEMENTED`。Core 授权 SQL 要求 `EXISTS(product …)`；Social 无此关联。可选路径：Social 自持授权并自管文件，或经独立评审后扩展 Core——本文不擅自决定。fileId **不是**下载凭证（`getDownloadUrl()` 多级校验）。

**Q15. 是否支持大文件分片上传？**
`NOT_IMPLEMENTED`。无 multipart 实现，50MiB 硬上限。

**Q16. 哪些能力目前尚不存在？**
分片上传、视频上传/转码、缩略图/图片处理、商户媒体集合模型、Social 媒体读取授权、身份文件与媒体统一视图（且不应统一）、公网 endpoint 的标准 env 模板。以上均为 `NOT_IMPLEMENTED` 或 `UNKNOWN`。

---

## 4) 数据所有权建议（只读盘点口径，不构成实施）

1. **Social 绝不重建**：所有 Core 身份/租户/RBAC/订阅/额度/文件基础表（§3-Q4 清单），以及 `file_object`/`scan_result`（0003/0005）。这些表承载 GUC/RLS 约定、FK 根与扫描不可变设计，重复创建会破坏隔离与审计链。
2. **Social 可自持**：社交域自有业务表（帖子/评论/点赞/关注/媒体关联等）——当前 Core 中均不存在；须在独立所有权边界内新建，并使用 `CHAR(26)` ULID `tenant_id`。
3. **tenant_id 一致性方案**：全链路 `CHAR(26)` ULID + `SET LOCAL app.tenant_id/app.user_id` 事务 GUC + 同款 RLS 谓词；若分库，tenant 根跨库一致性需额外同步机制（当前 `UNKNOWN`，必须显式设计）。
4. **Migration 冲突避免**：独立的 Social 编号空间与账本；不修改任何冻结 Core 迁移；共用库前必须先解决 Core 0023–0055 未登记权威账本的缺口（Phase B 当前 `BLOCKED_AUTH`）。
5. **文件服务边界**：可复用 Core 的「上传/扫描/元数据」基础设施作为受控依赖，但下载授权、purpose 枚举、媒体集合须由 Social 独立设计并经评审；身份文件（`identity_encrypted_object`）与媒体文件保持物理与权限隔离，绝不混用。

> 注：以上为「建议/约束」而非已授权实施动作；任何改动 Core 的方案均须单独授权与评审。

---

## 5) 证据索引与 UNKNOWN 清单

### 5.1 证据索引（关键结论 → 路径:行号）
- PG 版本：`infrastructure/docker/docker-compose.dev.yml:5`
- 连接池/事务/GUC：`apps/api/src/db/database.module.ts:29-34,56-105,363-365`
- fail-closed 配置：`apps/api/src/db/database.config.ts:176-214`；`db-env-keys.ts:11-18`
- 角色/gcos_app：`0001_auth_tenant.sql:11-19,124-125`
- RLS/FORCE/GUC 函数：`0001:82-119`；`0003:34-44`；`0005:70-80`；`0043:61-81`
- 权威账本：`docs/MIGRATION_LEDGER_AUTHORITY_STATUS.md:9-64`；`postgres_migration_ledger_control_v2.sql:665-712`
- dual-GUC：`0055:36-75`；`0054:16-21`
- 文件元数据/限制：`0003_file_object.sql:13-32`；`file.dto.ts:13-25`
- 下载授权：`file.service.ts:334-368`
- MinIO：`minio.module.ts:18-36`；`docker-compose.security.yml:10-46`
- ClamAV：`packages/scan-core/src/clamd.ts:28-80`；`docker-compose.security.yml:48-61`
- 扫描处理：`packages/scan-core/src/scan.processor.ts:65-130`；`apps/worker/src/worker.ts:121-133`
- 公网签名：`apps/api/src/files/presign.ts:10-48`
- 身份文件隔离：`0028_identity_persistence.sql:215-250,381-443`
- 测试隔离库：`test-db.config.ts:24-65,212-325`

### 5.2 UNKNOWN / 受限清单（无足够证据，禁止推断）
- 生产实际 PostgreSQL 拓扑、版本、是否可新增库/schema（`UNKNOWN`）。
- 0023–0055（含 0043/0054/0055）是否在真实环境落库及权威账本登记状态（`BLOCKED_AUTH`，Phase B 未授权）。
- 生产环境 `gcos_app` 之外的角色名/权限矩阵、owner 角色（`UNKNOWN`）。
- 事务隔离级别是否显式设定（`UNKNOWN`）。
- 真实 MinIO 桶版本控制、ClamAV 引擎/签名版本与可用性（`BLOCKED_EXTERNAL`；compose 有镜像定义但本任务未连接）。
- 文件类型是否做魔数/内容嗅探（`UNKNOWN`）。
- `FILE_DOWNLOAD_PUBLIC_ENDPOINT` 生产配置状态（`.env.example` 未收录，`UNKNOWN`）。
- Social 自持表的具体清单与跨库租户同步机制（`UNKNOWN`）。
- Core 是否存在统一审计字段模型（`created_by` 仅 7 处覆盖，`UNKNOWN`）。

**一句话结论**：Core 的租户/RLS（CHAR(26) ULID + GUC + FORCE）、事务、文件扫描链在源码层完备可复用，但权威迁移账本仅覆盖 0001–0022（0023–0055 未登记且 BLOCKED_AUTH），文件下载授权强绑 product 关联且无视频/转码/缩略图/分片能力——Social 不可直接复用 Core 下载授权、不可重建 Core 身份与文件基础表，生产级结论受隔离环境证据限制。
