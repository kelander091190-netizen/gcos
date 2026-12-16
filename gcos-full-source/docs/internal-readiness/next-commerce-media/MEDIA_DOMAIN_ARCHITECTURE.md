# GCOS Media 原生后端模块 — 领域架构

- 范围：`apps/api/src/media/**` + `infrastructure/db/0060_phase_media_native_core*.sql`（Phase 36-37）
- 状态：代码、迁移、单测均已落地并通过（详见各专项报告）
- 定位：GCOS Media 是 GCOS 主工程内的**原生 NestJS 模块**，前缀 `/api/v1/media`，不是独立服务、不引入新数据库、不引入外部网络调用。

---

## 1. 边界与硬约束

| 约束 | 落地方式 |
| --- | --- |
| 不修改冻结文件 | `apps/api/src/auth/session.guard.ts`、`apps/api/src/platform/platform.guard.ts`、`packages/contracts/src/payment-state-machine.ts`、编号 ≤ 0059 的迁移、`docs/MIGRATION_LEDGER_*` 均未改动；本模块只读取并复用它们 |
| 不触碰 `src/ops/**` 与 `src/files/**` | 只读参考了 `file_object` 表结构（`infrastructure/db/0003_*`），未修改其中任何文件 |
| 唯一的外部接线点 | `apps/api/src/app.module.ts` 只新增 `import { MediaModule } from './media/media.module';` 与 `imports: [..., MediaModule]` 两行 |
| DB 访问 | 全部经全局 `DATABASE_POOL` + `withTenant()`（`apps/api/src/db/database.module.ts`）；worker 例外地使用事务本地平台双 GUC（见 §6） |
| 无真实 OAuth / 无真实 AI | 渠道连接仅 `auth_mode='MOCK'`，发布仅走确定性 `MockChannelAdapter`；增长洞察为确定性规则引擎，不是 AI |
| 错误与响应契约 | 成功统一 `ok(data, requestId)`（`@gcos/shared`）；错误统一 JSON envelope（与 `apiError` 同形），由 `AllExceptionsFilter` 透传 `error.code` / `error.message`；读与写响应均 `Cache-Control: no-store` |

---

## 2. 文件布局

```
apps/api/src/media/
├─ media.module.ts                 # MediaModule（controllers/providers/exports）
├─ media.controller.ts             # 全部 HTTP 端点（/api/v1/media）
├─ media-no-store.interceptor.ts   # 类级 Cache-Control: no-store
├─ media.constants.ts              # 枚举、状态机表、阈值外无关常量（无 Nest/DB 依赖）
├─ media.errors.ts                 # MediaErrorCode、MediaDomainError、mediaHttpException
├─ media.logic.ts                  # ULID/幂等键校验、UTC 日期、slug、分页、LIKE 转义
├─ media.repository.ts             # readTenant / writeTenant / runInTenant / resolveMerchantId / withPlatformContext
├─ media.dto.ts                    # 全部 class-validator DTO（白名单 + 拒绝未知字段）
├─ media.service.ts                # facade：homeOverview、usage
├─ media-channels.service.ts       # provider 目录、渠道绑定/健康检查/暂停/恢复/断开
├─ media-assets.service.ts         # 资产、版本、扫描门、审核、归档/软删
├─ media-distributions.service.ts  # 单条/批量创建（幂等）、列表、详情、重试、取消
├─ distribution.logic.ts           # 纯函数：退避、结果状态机、前置条件、worker 配置
├─ distribution.worker.ts          # MediaDistributionWorker（claim → process → 回写）
├─ media-analytics.logic.ts        # 纯函数：比率、趋势补零、异常检测、todo、usage
├─ media-analytics.service.ts      # overview/channels/content/quality/anomalies/refresh、日汇总
├─ media-attribution.models.ts     # 纯函数：FIRST/LAST/LINEAR 分配与守恒
├─ media-attribution.service.ts    # ingest、订单归因计算、查询
├─ media-growth.rules.ts           # 5 条确定性规则（纯函数）
├─ media-growth.service.ts         # 指标采集、洞察 upsert 去重、ack/action/dismiss
├─ media-leads.logic.ts            # 脱敏、同意门、保留期、转化标记（纯函数 + 一个共享 writer）
├─ media-leads.service.ts          # 线索 CRUD、备注、活动
├─ media-campaigns.service.ts      # 活动 CRUD/状态机/表现、追踪链接
└─ channel-adapter/
   ├─ channel-adapter.port.ts      # ChannelAdapter 端口、错误码
   ├─ mock-channel.adapter.ts      # 确定性 Mock 适配器
   └─ channel-adapter.registry.ts  # provider_code → adapter（仅 mock_*）
```

测试（与实现同目录，`vitest run src/media` 全部执行）：`media.dto.test.ts`、`mock-channel.adapter.test.ts`、`distribution.logic.test.ts`、`distribution.worker.test.ts`、`media-growth.rules.test.ts`、`media-attribution.models.test.ts`、`media-leads.logic.test.ts`、`media-analytics.logic.test.ts`、`media.logic.test.ts`、`media.errors.test.ts`、`media.migration.test.ts`。

---

## 3. 复用的平台能力（不重造）

| 能力 | 来源 | 复用方式 |
| --- | --- | --- |
| 会话认证 | `SessionGuard`（`apps/api/src/auth/session.guard.ts`，冻结） | `MediaController` 类级 `@UseGuards(SessionGuard)`；`req.auth = { userId, tenantId, role, sessionId }`。**tenantId / userId 只来自 `req.auth`**，不接受 body/query/path 传入 |
| 角色能力矩阵 | `MerchantRoleGuard` + `@RequireMerchantPermission(MerchantPermission.X)` + `@MerchantOwnerOnly()`（`apps/api/src/auth/merchant-role.guard.ts`、`merchant-permissions.ts`，冻结） | 每个写端点显式标注 `CREATE` / `UPDATE` / `DELETE` / `REVIEW` / `PUBLISH`；`distributions/dispatch` 额外 `@MerchantOwnerOnly()`；`MediaModule` 的 providers 中声明 `MerchantRoleGuard`（与 `WebsiteModule` 相同） |
| 租户事务 | `withTenant(pool, { tenantId, userId }, fn)`（`src/db/database.module.ts`） | `MediaRepository.readTenant / writeTenant / runInTenant` 内部调用；事务内 `set_config('app.tenant_id' / 'app.user_id', ..., true)`，RLS 策略据此隔离 |
| 连接池 | `DATABASE_POOL`（全局 provider） | `MediaRepository` 与 `MediaDistributionWorker` 构造函数注入 |
| ULID | `newUlid()`（`@gcos/shared`） | 全部主键（26 位字符）与应用层生成的活动/尝试/流量 id |
| 响应包装 | `ok(data, requestId)`（`@gcos/shared`） | 控制器 `respond()` 统一 `{ ok: true, data, request_id }`（`ok()` 的具体字段以共享实现为准）；`request_id` 来自 `req.requestId`（`RequestIdMiddleware`），缺失时为 `'unknown'` |
| 错误信封 | 与 `src/common/api-error.ts` 的 `apiError` 同形；`AllExceptionsFilter` 已支持解析 JSON 字符串化的 `HttpException` | `media.errors.ts` 生成 `{ error: { code, message, request_id, retryable, details? } }`；未知异常统一 500 `INTERNAL_ERROR`（不泄露 SQL/堆栈） |
| 全局校验 | `ValidationPipe({ whitelist, transform, forbidNonWhitelisted })`（`main.ts`） | 所有 body/query 绑定 `media.dto.ts` 的 DTO；伪造 `tenant_id` / `merchant_id` / `status` 等字段会被 400 拒绝 |

`app.module.ts` 接入位置：`imports` 数组在 `FeesModule` 之后新增 `MediaModule`。

---

## 4. 关键设计：`merchant_id` 绝不等于 `tenant_id`

这是本模块的数据所有权红线。结论与证据如下。

### 4.1 `SessionGuard` 不携带商户 id

`apps/api/src/auth/session.guard.ts`（冻结）只从 `app_session` + membership 解析 `{ userId, tenantId, role, sessionId }`，没有 `merchant_id`。因此任何 `merchant_id = tenant_id` 的写法都是无依据的假设。

### 4.2 权威的 tenant → merchant 绑定是 `public.merchant_entity_binding`

- 表定义：`infrastructure/db/0043_phase20_core_persistence_and_buyer_commerce.sql:89` `CREATE TABLE IF NOT EXISTS public.merchant_entity_binding`；
  - `:99` `CONSTRAINT merchant_entity_binding_tenant_uq UNIQUE (tenant_id)` —— 一个租户至多一条绑定；
  - `:100` `CONSTRAINT merchant_entity_binding_entity_fk FOREIGN KEY (tenant_id, entity_id) ...` 指向 `public.identity_entity`，即 `entity_id` 是独立于 `tenant_id` 的法人/商户实体；
  - `:107-110` ENABLE + FORCE RLS + 隔离策略，因此只能在租户上下文内读取。
- 写入路径：`IdentityService.submitKyb`（`apps/api/src/identity/identity.service.ts:103`）在 KYB 提交时于 `:136` 调用 `this.bindings.upsertBinding({...})`；PG 适配器为 `PostgresMerchantEntityBinding.upsertBinding`（`apps/api/src/identity/postgres-merchant-entity-binding.ts:42`，`INSERT INTO public.merchant_entity_binding ...`）。
- `merchant_profile` 以 `tenant_id` 为主键，本身依附于租户，**不是独立的商户身份**，因此不能作为 `merchant_id` 来源。

### 4.3 Media 的解析规则

`apps/api/src/media/media.repository.ts` 的 `resolveMerchantId(client, tenantId)`：

```sql
SELECT entity_id FROM public.merchant_entity_binding
 WHERE tenant_id = $1 AND status = 'ACTIVE' LIMIT 1
```

- 仅在 `MediaRepository.writeTenant()` 的租户事务内调用，成功后将 `{ tenantId, userId, merchantId }` 作为写上下文传给所有 INSERT。
- 无 `ACTIVE` 绑定时**失败关闭**：抛 `MEDIA_MERCHANT_BINDING_REQUIRED`（HTTP 409），不会回退为 `tenant_id`。
- 读接口不要求绑定（只按 `tenant_id` + RLS 读取）；写接口统一经过 `writeTenant()`。
- 每张租户表的 `merchant_id` 列都保存解析出的 `entity_id`；worker 回写时使用 `media_distribution.merchant_id`（入队时已解析并固化），不再二次猜测。

该依据同时记录在 `media.repository.ts` 文件头注释与 `0060` 迁移头部注释中。

---

## 5. 请求生命周期

```
HTTP 请求
  → RequestIdMiddleware        生成/校验 X-Request-Id 与 Idempotency-Key 形状
  → ValidationPipe(global)     白名单、拒绝未知字段、类型转换
  → SessionGuard               解析 req.auth（tenantId/userId/role）
  → MerchantRoleGuard(写路由)  @RequireMerchantPermission / @MerchantOwnerOnly
  → MediaNoStoreInterceptor    Cache-Control: no-store
  → MediaController.respond()  调 service → ok(data, requestId)
                                 异常 → mediaHttpException → AllExceptionsFilter 输出 JSON envelope
  → Service
      ├─ repo.readTenant()     只读：withTenant + SQL
      └─ repo.writeTenant()    withTenant + resolveMerchantId → SQL（单事务）
```

跨租户 id：所有按 `:id` 的查询都带 RLS 的 `tenant_id = public.gcos_tenant_id()` 条件；他租户的行对当前事务不可见，`rowCount = 0` → `MEDIA_NOT_FOUND`（404），不泄露“存在但不属于你”。路径 id 先经 `isValidMediaId` 校验（非法 ULID → 400）。

---

## 6. 发布状态机与 Worker 架构

### 6.1 分发状态机（`media_distribution.status`）

```
QUEUED ──claim──▶ PROCESSING ──成功────────────────────────────▶ SUCCEEDED（终态）
                    │ ├─ 非重试失败 / 预检失败 ────────────────▶ FAILED（终态）
                    │ ├─ 可重试失败且 attempt < max_attempts ──▶ RETRY_WAIT ──(到期)──▶ claim
                    │ ├─ 可重试失败且 attempt >= max_attempts ─▶ DEAD_LETTER（终态）
                    │ └─ worker 崩溃 / 租约过期 ────────────────▶ 被 lease 过期条件重新 claim
                    └─ PROCESSING 期间商家取消 → 409 MEDIA_STATE_CONFLICT
FAILED / DEAD_LETTER / CANCELLED ──商家 retry──▶ QUEUED（attempt_count 不重置）
DRAFT / QUEUED / RETRY_WAIT ──商家 cancel──▶ CANCELLED
```

- 退避：`10s × 2^(attempt-1)`，上限 300s（`distribution.logic.ts: computeBackoffSeconds`）。
- 租约：60s（`WORKER_LEASE_SECONDS`）；`attempt_count` 由 claim SQL 原子 `+1`，单调不减。
- `DRAFT` 仅保留在枚举中，当前 HTTP 面不会产生该状态。
- 详细设计、claim SQL、崩溃恢复与幂等见 `MEDIA_DISTRIBUTION_WORKER_REPORT.md`。

### 6.2 发布前置条件（队列时 + worker 调用适配器前双重校验）

| 条件 | 队列时（`POST /distributions`） | worker 预检（`evaluatePublishPreconditions`） | 错误码（worker 写入 `error_code`，均为非重试） |
| --- | --- | --- | --- |
| 资产存在且未删/未归档 | `MEDIA_NOT_FOUND` / `MEDIA_STATE_CONFLICT` | 是 | `ASSET_UNAVAILABLE` |
| 当前版本 `scan_status = CLEAN` | `MEDIA_SCAN_NOT_CLEAN`(422) | 是（防止入队后新版本未过扫） | `ASSET_NOT_CLEAN` |
| 渠道账户存在且未删 | `MEDIA_NOT_FOUND` | 是 | `CHANNEL_ACCOUNT_UNAVAILABLE` |
| 渠道 `status = CONNECTED` | `MEDIA_CHANNEL_UNAVAILABLE`(422) | 适配器账户状态门 | `NOT_CONNECTED` / `AUTH_EXPIRED` / `INSUFFICIENT_SCOPE` / `CHANNEL_PAUSED` / `CHANNEL_ERROR` |
| provider 有已注册适配器 | `MEDIA_CHANNEL_UNAVAILABLE` | 是（`registry.get` 仅 `mock_*`） | `PROVIDER_UNSUPPORTED` |
| 能力匹配（image/video）与文案长度 | 是 | 否（入队后不可变） | — |

### 6.3 其他状态机

- **活动 `media_campaign.status`**：`DRAFT → ACTIVE | ENDED`；`ACTIVE → PAUSED | ENDED`；`PAUSED → ACTIVE | ENDED`；`ENDED` 终态；同状态提交视为幂等 no-op。实现：`canTransitionCampaign`（`media.constants.ts`）。
- **线索 `media_lead.status`**：`NEW → CONTACTED|QUALIFIED|CONVERTED|LOST`；`CONTACTED → QUALIFIED|CONVERTED|LOST`；`QUALIFIED → CONVERTED|LOST`；`LOST → CONTACTED|CONVERTED`；`CONVERTED` 终态。实现：`LEAD_STATUS_TRANSITIONS` / `canTransitionLead`。
- **洞察 `media_growth_insight.status`**：`OPEN → ACKNOWLEDGED → ACTIONED`；`OPEN|ACKNOWLEDGED → DISMISSED`；`ACTIONED` / `DISMISSED` 为终态（再次操作 409）。
- **资产状态**：`DRAFT`（未过扫或未发布）→ `ACTIVE`（`CLEAN`）/ `ARCHIVED` / `DELETED`（软删 `deleted_at`）；存在活跃分发（`DRAFT/QUEUED/PROCESSING/RETRY_WAIT`）时归档/删除返回 409。

---

## 7. 渠道适配器边界（Mock-only）

- 端口：`channel-adapter/channel-adapter.port.ts` 的 `ChannelAdapter`（`connect / healthCheck / publish / queryPublish / retry / disconnect / normalizeError / capabilities`）。
- 唯一实现：`MockChannelAdapter`（`code = 'mock'`）。`ChannelAdapterRegistry.get(providerCode)` 只对 `mock_` 前缀返回 Mock 适配器，其他一律 `null` → worker 记录 `PROVIDER_UNSUPPORTED`，**fail-closed，不伪造成功**。
- `media_channel_provider` 目录只种子 3 个 `mock_*` provider（`mock_social_feed`、`mock_video_channel`、`mock_shop_broadcast`），无任何真实平台。
- Mock 行为完全由 `(账户状态, external_account_ref 前缀, caption 标记, distributionId, attemptNo, now)` 决定，同输入必得同输出；所有成功结果都带 `mock: true, simulated: true, adapter: 'mock'` 元数据，写入 `media_distribution.result` 与流量事件 `metadata`，前端可据此明确标注“模拟数据”。
- 详见 `MEDIA_MOCK_ADAPTER_REPORT.md`。

---

## 8. 数据与分析架构要点

- **流量来源标注**：`media_traffic_event.source_type ∈ {MOCK_ADAPTER, GCOS_STORE, INTERNAL}`。`MOCK_ADAPTER` 由 worker 成功发布后写入；`GCOS_STORE` 由 `recordStoreVisitEvent` 写入；`INTERNAL` 由 `POST attribution/ingest`（追踪链接事件）写入。mock 流量从不伪装成真实平台数据。
- **日汇总**：`media_analytics_daily` 以 `(tenant_id, day, channel_account_id, asset_id, source_type)` 唯一；事件桶按真实 `source_type` 存，线索桶用 `LEAD`、归因桶用 `ATTRIBUTION` 哨兵 `source_type`（不是流量来源）；`POST analytics/refresh` 幂等 upsert，worker 成功后 best-effort 刷新当天。
- **趋势**：`analytics/overview` 的 `trend` 为跨来源日级合计（`source_type: 'ALL'` 哨兵），只读 `PRIMARY_ATTRIBUTION_MODEL = LAST_TOUCH` 的订单归因，避免三模型重复计数。
- **归因**：三模型（FIRST_TOUCH / LAST_TOUCH / LINEAR）都持久化到 `media_order_attribution`；金额只取 `customer_order.amount_minor`，LINEAR 的余数给最后触点，各模型份额之和严格等于权威金额。详见 `MEDIA_ANALYTICS_ATTRIBUTION_REPORT.md`。
- **增长洞察**：纯规则引擎（`LOW_CTR`、`HIGH_PERFORMING_ASSET`、`CHANNEL_UNDERPERFORMING`、`TRAFFIC_DROP`、`FAILURE_RATE_HIGH`），每条 finding 携带阈值、公式、窗口和指标快照；部分唯一索引保证同一 live（`OPEN/ACKNOWLEDGED`）洞察不重复。
- **线索 PII 最小化**：仅 `consent_status = CONSENTED` 才持久化 email/phone；列表始终脱敏，详情仅 CONSENTED 返回完整联系方式；`retention_until` 默认 `NULL`（待业务决策，仅在部署显式设置 `MEDIA_LEAD_RETENTION_DAYS` 时计算）。

---

## 9. 配置项

| 环境变量 | 默认 | 说明 |
| --- | --- | --- |
| `MEDIA_WORKER_ENABLED` | 未设置（关闭） | 仅当值为 `'1'` 时 `MediaDistributionWorker.onModuleInit` 启动轮询定时器（测试保持确定性）。`runOnce()` 与 `POST distributions/dispatch` 不受此开关影响 |
| `MEDIA_WORKER_INTERVAL_MS` | `2000` | 轮询间隔，合法范围 200..60000，越界回落默认 |
| `MEDIA_WORKER_ID` | `media-worker:<pid>` | 写入 `lease_owner` 与 attempt `worker_id`，最长 80 字符 |
| `MEDIA_LEAD_RETENTION_DAYS` | 未设置 | 正整数 1..3650；设置后 `retention_until = first_seen_at + N 天` 的 UTC 日期；未设置时保持 `NULL` |

---

## 10. 已知边界与未决事项

1. **公开追踪重定向端点不在本阶段范围**：`tracking_url` 以相对路径 `/t/<slug>` 返回；事件进入系统的方式是 `POST /api/v1/media/attribution/ingest`（需认证 + `CREATE` 权限）。真正的匿名 `/t/:slug` 重定向与反爬/限流需在公开路由与安全评审后另行实现。
2. **`media_asset_version.file_id` 是逻辑引用**：指向 `file_object.id`，不建跨域外键（`file_object.purpose` 目前仅允许 `product_cover` / `digital_delivery`，且 `src/files/**` 属其他所有权域）。导入时若 `file_id` 存在，以 `file_object` 元数据为准并映射扫描状态；不存在时采用 DTO 元数据并置 `PENDING_SCAN`。
3. **线索详情完整联系方式的权限门**：冻结的 `MerchantPermission` 矩阵中没有 `lead:contact:read`，因此详情接口以“同意状态 = CONSENTED”作为唯一暴露门，而不是按角色区分。
4. **`retention_until` 默认 `NULL`**：不自行编造保留期；无自动清理任务。
5. **迁移 0060 的账本登记**：`docs/MIGRATION_LEDGER_*` 为冻结文件，本次未修改；0060 已在隔离 PG16 中验证（见 `MEDIA_DATABASE_MODEL.md`），生产登记与发布审批由迁移账本流程负责。
6. **`DRAFT` 分发状态**：保留于枚举/状态机但未通过 HTTP 暴露。
7. **`media_channel_provider` 为全局目录**：RLS 仅一条 `FOR SELECT USING (true)` 策略，`gcos_app` 只有 SELECT 权限；由 0060 在 ENABLE/FORCE RLS 之前种子，迁移角色无需 INSERT 策略。
