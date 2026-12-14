# 13 — Social 原生板块：运行时与事件契约补充盘点

> 任务：GCOS-CORE-SOCIAL-INTEGRATION-BASELINE-001 恢复执行（产品约束修正后补充）
> 修正约束（创始人明确）：**GCOS Social 是 GCOS 原生业务板块，非独立应用/SaaS；独立仓库仅开发隔离。**
> 性质：**READ_ONLY** — 未改源码/Migration/DB/配置，未连生产/真实 Provider/资金/消息中间件，未跑测试，未触碰 phase36-37 目录。
> 唯一权威源：`E:\AI智能\2026-11-27-22-41-29\GCOS_WORKSPACE_20261127`（bash 用 E:/）。
> 三种状态：**源码存在 / 测试通过（测试文件存在，未实跑）/ 实际运行（本次未切流、未连生产 → 多为 UNKNOWN）**。状态词沿用 `EXISTS_VERIFIED` / `PARTIAL` / `NOT_IMPLEMENTED` / `BLOCKED_EXTERNAL` / `UNKNOWN` / `PROPOSED`。

---

## 0) 结论摘要（先看）

- **无独立门户**：源码中不存在 Social 独立服务端口、独立 API Base URL、独立认证/会话入口。全仓唯一 API host 由 `API_PORT`/`API_UPSTREAM` 决定；`social` 命中仅是站点 SEO 社交元数据（socialLinks）。**NOT_IMPLEMENTED**（搜索证据见 §5）。原生板块应与 Core **同源共用 `/api/v1`、同一 Nest App、同一 `gcos_session` 鉴权**。
- **事件契约**：Core 有 3 套真实事件机制，但语义各异、且默认 memory/NOOP：①通知 Outbox（dedupeKey 幂等 + 状态机 + 死信，**投递为 NOOP**）；②Provider Webhook 审计（append-only，事件级去重在 0036 业务表）；③冻结 PAY-SM 支付事件类型 + 财务事件账本（BigInt/digest/idempotency）。**无通用领域事件总线**（`EventEmitter`/`EventBus` 0 命中）。Social 发布/订阅 Core 事件为 **PROPOSED**。
- **队列**：BullMQ/Redis 真实依赖在，但只有文件扫描一个专用队列、无常驻 Worker、投递 sink NOOP；原生板块**应复用同一 Redis/BullMQ 基础设施**（PROPOSED 模块内队列），而非另起一套。
- **订阅/额度**：PLAN_CATALOG/BILLING_HISTORY 仍 0 命中；订阅/用量为 `INTERNAL_SIMULATION`/`NOT_PRICED`，费用 OBSERVATION_ONLY。**原生板块功能授权应复用 Core 订阅权益判定**（PROPOSED 需服务端 social feature 注册）；真实计费未就绪，登记风险。
- **8+12 接口**：8 个 `exists_verified` **全部仍有效**（原生板块同源后更直接，无需桥接）；12 个 `proposed` 中 **2 个需调整**（`POST /internal/auth/verify`、`CORS 显式配置` 在"同源原生板块"目标下不再必要，降级为"仅独立进程场景备选"），其余 10 个维持（详见 §4）。

---

## 1) 事件契约：Core 真实机制 + Social 原生板块发布/订阅设计

### 1.1 Core 三套真实事件机制（逐项核实）

| 机制 | 状态 | 源码路径:行 | 类/方法/接口/枚举 | 证据 | 实际运行 / 限制 |
|---|---|---|---|---|---|
| 通知 Outbox（入队 + dedupe 幂等） | IMPLEMENTED_NOT_VERIFIED | `apps/api/src/ops/ops.notification.ts:73-95`；`ops/ops.types.ts:134-175` | `NotificationCenterService.enqueue()`；`OutboxEntry{dedupeKey,scope,principalId,type,sourceId,status,attempts,lastError}`；scope∈BUYER/MERCHANT/PLATFORM（`:120`） | `findByDedupeKey()` 命中即返回原条目；`NotificationEnqueueInput.type` 为自由字符串（`:171`，**无事件类型枚举**） | 默认 `OPS_OUTBOX_MODE=memory`（`ops/outbox-mode.ts:12-16`）；写入 `InMemoryOutboxRepository`（`ops.module.ts:92`）；测试文件存在未实跑 |
| Outbox 状态机 + 重试 + 死信 | IMPLEMENTED_NOT_VERIFIED | `ops/ops.constants.ts:89-95`；`ops/ops.notification.ts:149-258`；`infrastructure/db/0031_ops_outbox_persistence.sql:21-134` | status∈PENDING/SENT/DEAD_LETTER；`MAX_OUTBOX_ATTEMPTS=3`；`OUTBOX_RELAY_MAX_BATCH=100`；`gcos_ops_outbox_claim`/`gcos_ops_outbox_mark`（SECURITY DEFINER） | claim=`SKIP LOCKED`+generation 单调+lease 栅栏；mark 用 lease owner 栅栏；SENT 终态不可回退，`retryOutbox` 仅 PENDING/DEAD_LETTER | DB 层持久化证据存在（0031），但**投递 sink 是 NOOP**（`noop-notification.sink.ts:6-14`：`NO email/SMS/HTTP/webhook`，仅 `LOCAL_DELIVERED`）；无常驻 worker 消费 claim/mark（Grep 仅静态测试命中） |
| Outbox 事务性入队（业务写 + outbox 同事务） | IMPLEMENTED_NOT_VERIFIED | `ops/ops.notification.ts:131-143`；`ops/adapters/postgres-outbox-writer.ts:8-16,67-85` | `enqueueWithBusinessTransaction()`；`INSERT ... ON CONFLICT (dedupe_key) DO NOTHING` | `withTenant(pool,{tenantId,userId},fn)` 同事务；writer 只 INSERT 不提交 | 仅 `OPS_OUTBOX_MODE=postgres|shadow` + 注入 DATABASE_POOL 时可用；默认不走 |
| Provider Webhook 审计（append-only + 事件去重） | PARTIAL | `apps/api/src/providers/provider-webhook.service.ts:84-167`；`providers/adapters/postgres-webhook-audit.store.ts:8-26,91-113`；`infrastructure/db/0054_phase36_webhook_audit.sql:44,80` | 审计表 `public.provider_webhook_audit`；`processingStatus∈.../DUPLICATE_SUPPRESSED`；eventType 自由字符串（`:117`）；`authoritative=false`，只存 payload SHA-256 | 每次 intake 写一行审计；事件级去重在 0036 业务事件表（非审计表）；append-only 触发器（0054:80），无 UPDATE/DELETE；PG 模式用租户事务或 fail-closed PLATFORM 分支 | `WEBHOOK_AUDIT_PERSISTENCE_MODE` 默认 memory（`webhook-audit-persistence-mode.ts:18-26`）；`PROVIDER_NOT_CONFIGURED` 默认；真实 Provider 未接；本次未连生产 |
| 支付事件类型枚举（**冻结契约**） | EXISTS_VERIFIED（契约）/ BLOCKED_EXTERNAL（改） | `apps/api/src/payment-intake/payment-event-normalizer.ts:1-42`；`packages/contracts/src/payment-state-machine.ts`（冻结） | `PAYMENT_EVENT_TYPES`、`canonicalEventKey`、`PaymentEventType`；别名映射 `payment_intent.succeeded→PROVIDER_SUCCEEDED` 等（`:32-42`） | 消费 PAY-SM 契约，不重定义；L1 身份=(provider,external_event_id)，L2 digest 用冻结 `canonicalEventKey` | 冻结契约**不得改**；Social 不得新增支付事件类型或第二套支付状态机 |
| 财务事件账本（idempotency/digest） | IMPLEMENTED_NOT_VERIFIED | `apps/api/src/financial-ledger/domain/financial-event.ts:1-60` | `FinancialEventInput{eventType,sourceDomain,idempotencyScope,idempotencyKey,digest,payloadSha256}`；`SourceDomain∈ORDER/PAYMENT/REFUND/PROVIDER/SETTLEMENT/FEE/RECONCILIATION`；`evaluateEventDigest()→DUPLICATE_NOOP/FINANCIAL_IDEMPOTENCY_CONFLICT` | digest 与 payloadSha256 均要求 64 位 hex；关键 idempotency 断言（`:47-56`） | 仅金融域；未发现 Social 可订阅的对外事件出口 |
| 通用领域事件总线 / pub-sub | NOT_IMPLEMENTED | 全 src Grep `EventEmitter`/`EventBus`/`@nestjs/event-emitter`/`publishEvent`/`subscribe(` | 无 | `package.json` 无 `@nestjs/event-emitter`；事件传递靠 HTTP/direct call/outbox，非内存 EventBus | Social 无现成 event bus 可订阅 |

### 1.2 三种状态判定（事件契约）
- **源码存在**：通知 Outbox 全链路、Webhook 审计 PG adapter、PAY-SM 事件类型、财务事件账本均在权威源码中（路径见上表）。
- **测试通过**：存在测试文件 `ops/tests/notification-outbox.test.ts`、`outbox-platform.test.ts`、`outbox-mode-routing.test.ts`、`providers/adapters/postgres-webhook-audit.store.test.ts`、`providers/webhook-audit-persistence-mode.test.ts`、`payment-intake/phase36-async-closure.test.ts`；**本次未实跑，不等同通过**。
- **实际运行**：默认 memory + NOOP sink，未切 `OPS_OUTBOX_MODE`/`WEBHOOK_AUDIT_PERSISTENCE_MODE`，未连生产 → **生产实际事件投递/审计落库态 UNKNOWN**。

### 1.3 Social 作为原生板块如何发布/订阅 Core 事件（PROPOSED，未实现）

> 原生板块 = 同一个 Nest App、同一 `/api/v1` 前缀、同一 `gcos_session`、同一 PG(public schema, tenant GUC)。因此 Social **不需要跨进程 M2M 桥接**；事件协作优先走进程内直接调用 + 复用 Outbox/审计模式。

- **PROPOSED — 事件命名约定**：采用 `social.<aggregate>.<event>` 点分小写（例 `social.post.published`、`social.comment.created`、`social.moderation.decided`），与 PAY-SM 别名风格（`payment_intent.*`）一致；**不复用/不新增 PAYMENT_* 事件类型**（冻结契约）。
- **PROPOSED — 载荷归属**：Social 事件载荷由 Social 板块自有表持久化（post/comment 等），Outbox 只携带 `type`+`scope`+`principalId`+`sourceId`（复用 `OutboxEntry`/`NotificationEnqueueInput`，`ops.types.ts:134-175`），`sourceId` 指回 Social 聚合 ID；**大载荷不塞 outbox**，仅引用。
- **PROPOSED — 幂等与去重**：复用 `dedupeKey`（通知 outbox）/`eventId`+`UNIQUE(tenant_id,event_id)`（用量）/`canonicalEventKey` 风格 digest（财务），确保重复发布不重复消费。
- **PROPOSED — 发布路径**：Social 服务内注入复用 `NotificationCenterService` 风格的 producer（同 `enqueueWithBusinessTransaction` 模式，业务写 + outbox INSERT 同事务），投递 sink 需由平台实现真实投递（**当前 NOOP，属 BLOCKED_EXTERNAL**）。
- **PROPOSED — 订阅路径**：因无通用 EventBus，Social "订阅" Core 事件建议二选一：①进程内直接调用 Core service（同源原生板块，推荐，无网络）；②若需异步，复用 Outbox + 新增受控 worker（当前无常驻 worker，PROPOSED）。**具体订阅哪些 Core 事件 UNKNOWN**（Core 无对外领域事件出口）。
- **UNKNOWN**：Social 事件是否需 enters 财务账本（`SourceDomain` 无 SOCIAL 值，需平台裁决是否扩展，禁改冻结契约）；事件消费的 at-least-once/exactly-once 语义（当前投递 NOOP，无法验证）。

---

## 2) 队列复用：真实配置与默认模式

| 项 | 状态 | 证据 | 结论 |
|---|---|---|---|
| BullMQ + ioredis 依赖 | EXISTS_VERIFIED | `apps/api/package.json`：bullmq `^5.21.0`、ioredis `^5.4.1` | 真实依赖在 |
| 唯一成型队列 = 文件扫描 | EXISTS_VERIFIED（模式）/ PARTIAL（运行） | `apps/api/src/files/scan-queue.ts:40-60`：`new Queue(FILE_SCAN_QUEUE='gcos-file-scan')`，确定性 `jobId` 幂等，`attempts=3`、`exponential backoff 5000ms`、`removeOnComplete=1000/removeOnFail=5000`、`lazyConnect:true`；`packages/shared/src/file-scan.ts:9,12-24`（载荷含 tenantId/jobId） | 只证明 producer 模式可用 |
| Redis 用途二：限流 | EXISTS_VERIFIED / BLOCKED_EXTERNAL | `common/rate-limit/rate-limit.module.ts:20-40`（`lazyConnect:false,enableOfflineQueue:false`，fail-closed）；`health/health.service.ts:28` 报 `redis:'skipped'` | 真实连通性 UNKNOWN |
| 默认模式 / 门控 | EXISTS_VERIFIED | 队列本身无 memory/postgres 开关；outbox 有 `OPS_OUTBOX_MODE=memory` 默认（`ops/outbox-mode.ts:13`）；投递 sink 恒 NOOP（`ops.notification.ts:1-2` 注释）；`health` redis skipped | 未切流、NOOP 投递；非生产就绪 |
| 常驻 Worker / 通用队列工厂 | NOT_IMPLEMENTED | Grep：无 `@nestjs/schedule`/`CronExpression`/`setInterval` 常驻调度；worker 为 run-once 端点（`payment-intake/runtime/recovery-runtime.controller.ts:21`）；无通用 queue factory | 无现成 worker 可挂 Social 任务 |

**原生板块结论（PROPOSED）**：Social 应**复用同一 Redis/BullMQ 基础设施**（同一 `REDIS_HOST/REDIS_PORT`，同进程内 Queue），以模块内专用队列名（如 `gcos-social-post`）隔离，沿用 `jobId` 确定性幂等 + `attempts=3` + 指数退避 + 载荷带 `tenantId` 的模式；**不自建新消息中间件**。任务状态 PG 持久化、常驻 worker 均为 PROPOSED（当前无通用方案、投递 NOOP）。真实 Redis 连通性为 `BLOCKED_EXTERNAL/UNKNOWN`，需在目标环境核验后才可视为可用。

---

## 3) 订阅与额度：真实状态 + 原生板块功能授权

| 项 | 状态 | 证据（路径:行） | 原生板块含义 |
|---|---|---|---|
| 订阅 5→8 态状态机 | IMPLEMENTED_NOT_VERIFIED（源码+测试文件） | `unified/subscription.ts:13-26,121-148,178-211`；`subscription-lifecycle.test.ts:63-281`；`infrastructure/db/0053_phase33_subscription_lifecycle.sql:68-77` | 状态机可复用；13 事件；未实跑 |
| Feature Entitlement 判定 | IMPLEMENTED_NOT_VERIFIED | `unified/subscription.ts:329-374`（`evaluateEntitlement()`）；`subscription.service.ts:280-297` | **原生板块功能授权应复用此判定**，`GET /merchant/subscription/entitlement?feature=social.*` |
| 套餐来源 / 服务端目录 | NOT_IMPLEMENTED | `PLAN_CATALOG`/`BILLING_HISTORY` 全仓源码+SQL 0 命中；feature 来自 createTrial DTO（`subscription.service.ts:62-72`） | **风险**：无服务端目录则"商户是否购买 Social"无权威裁决；需 PROPOSED social feature 注册 |
| 用量记录 + 幂等 | IMPLEMENTED_NOT_VERIFIED | `usage-metering.ts:1-100`（eventId 去重）；`postgres-unified.repository.ts:272-285`（`UNIQUE(tenant_id,event_id)` + `ON CONFLICT DO NOTHING`） | 原生板块可上报 Social 用量（eventId 幂等）；默认 memory |
| 配额 / 账单 | PARTIAL / NOT_PRICED | `usage-metering.ts:102-144`（`limit` 由请求方传，仅读数不扣减；`UsageBill.chargeStatus='NOT_PRICED'`） | **无原子扣减、无真实账单**，不能当收费能力 |
| 持久化模式 | PARTIAL | `unified/unified-persistence-mode.ts:15-25`（`SUBSCRIPTION_PERSISTENCE_MODE` 默认 memory）；`unified.module.ts:45-71`（fail-closed，无 dual write） | 默认 memory，未 cutover |
| 费用引擎 | IMPLEMENTED_NOT_VERIFIED / OBSERVATION_ONLY | `fees/fee-policy.ts:2-245`（BigInt bps，无硬编码费率）；`fees/fees.module.ts` 默认 InMemory；`0052_phase33_fee_rules.sql` PG 未接线 | 非收费、非收款、非结算 |

**PROPOSED — 原生板块功能授权**：Social 入口/路由在渲染与写操作前调用 `evaluateEntitlement(tenantId, 'social.<feature>', now)`，复用 Core `SubscriptionService.entitlement()`（同源直接调用，无需网络/桥接）；未授权按 `NOT_ENTITLED/PAST_DUE/INACTIVE_SUBSCRIPTION` 拒绝。**前置条件（PROPOSED）**：平台需在套餐快照注册 social feature——当前无服务端目录，是主要风险。

**风险登记（真实计费未就绪）**：
1. `PLAN_CATALOG`/`BILLING_HISTORY`/独立模块套餐 0 命中 → 无法判定购买、无法计价（NOT_IMPLEMENTED）。
2. 订阅/用量 `NOT_PRICED`、费用 OBSERVATION_ONLY、默认 memory → 任何"收费"表述均为 Mock/Simulation，禁包装成真实支付能力。
3. 禁止 Social 自建支付/订阅/商户资金体系；若收费必须经 PROPOSED 服务端目录 + Payment Core（冻结 PAY-SM），须安全评审。

---

## 4) API 契约回归核实（原生板块目标）

### 4.1 8 个 `exists_verified` 接口：全部仍有效

来源 `03_GCOS_SOCIAL_API_CONTRACT.yaml` §一。逐一回核源码（本次）：

| # | operationId / 路径 | 源码核验 | 原生板块结论 |
|---|---|---|---|
| 1 | `authMeGet` `GET /auth/me` | `auth/auth.controller.ts:15,76` `@Get('me')` 存在 | **仍有效**；同源共用 `gcos_session`，更直接（无需桥接） |
| 2 | `merchantSubscriptionCurrent` `GET /merchant/subscription` | `unified/subscription.controller.ts:37-51` | **仍有效**；caveat 不变（memory/NOT_PRICED/feature 来自 DTO） |
| 3 | `merchantSubscriptionCreateTrial` `POST /merchant/subscription` | `:58` | **仍有效**（商户自助 intent、NOT_PRICED；Social 变更走平台治理） |
| 4 | `merchantSubscriptionEntitlement` `GET /merchant/subscription/entitlement` | `:130-146` | **仍有效**；原生板块授权核心复用点 |
| 5 | `merchantUsageRecordEvent` `POST /merchant/usage/events` | `usage.controller.ts:23-36` | **仍有效**；eventId 幂等，默认 memory |
| 6 | `merchantUsageQuota` `GET /merchant/usage/quota` | `:38-56` | **仍有效**；limit 请求方传、仅读数 |
| 7 | `merchantReportsOverview` `GET /merchant/reports/overview` | `reporting.controller.ts:18-26` | **仍有效**（语义为经营概览，非 Social 数据源） |
| 8 | `providerWebhookIntake` `POST /provider-webhooks` | `provider-webhook.controller.ts:8` | **仍有效**（PROVIDER_NOT_CONFIGURED、审计默认 memory） |

结论：8 个接口的 controller/`@ApiOperation` 均仍在权威源码中，**无一失效**；原生板块同源后鉴权从"需考虑桥接"简化为"直接共用会话"，有效性只增不减。

### 4.2 12 个 `proposed` 接口：2 个需调整，10 个维持

| # | proposed 项 | 原生板块调整 | 理由 |
|---|---|---|---|
| 1-7 | `socialPostsCreate/Get/Update/Delete`、`socialFeedList`、`socialModerationDecision`、`socialScheduleCreate` | **维持 PROPOSED**（新增 7 个） | Social 业务 CRUD/审核/排期 Core 侧 0 实现，与板块形态无关 |
| 8 | `POST /internal/auth/verify`（身份桥接） | **调整：降级/移除**（同源原生板块不需要） | 约束修正为原生板块同进程同源，直接共用 `gcos_session`+`req.auth`；仅"独立服务进程"备选场景保留，当前 NOT_IMPLEMENTED |
| 9 | 服务端 `PLAN_CATALOG` + social feature 注册 | **维持 PROPOSED（升为首要前置）** | 功能授权/计费的权威来源缺失 |
| 10 | CORS 显式配置 | **调整：降级/移除**（同源无需跨域） | 原生板块同源相对路径 `/api/v1`（next.config rewrite），不涉及跨域；仅独立前端包场景才需，当前全 src `enableCors` 0 命中 |
| 11 | 独立 BullMQ Queue + 常驻 Worker | **维持 PROPOSED（表述调整）** | "独立"改为"模块内专用队列，复用同一 Redis/BullMQ 基础设施"，非另起中间件 |
| 12 | 统一分页约定 + OpenAPI 生成物刷新 | **维持 PROPOSED** | 无统一 page/limit；`openapi.json` merchantSubscription* 命中 0（疑滞后） |

调整净结果：原生板块目标下 `proposed` 从 12 项收敛为 **10 项必需 + 2 项场景备选（身份桥接、CORS）**。

### 4.3 共用网关与鉴权（原生板块）
- 网关：`apps/web/next.config.mjs:2,7-8` rewrite `/api/:path*` → `API_UPSTREAM`（默认 `http://127.0.0.1:3102`）；API 全局前缀 `api/v1`（`config.ts:24`、`main.ts:24`）。Social 模块 API 挂在同一 AppModule（`app.module.ts` imports）即自动共用前缀与 rewrite。
- 鉴权：`SessionGuard` + `gcos_session` httpOnly Cookie；商户 `MerchantRoleGuard`/`@RequireMerchantPermission`；平台 `PlatformGuard`/`CommercialPlatformGuard`；CSRF `CsrfGuard`；MFA 全局 interceptor（`main.ts:75-80`、`app.module.ts:44`）。原生板块 Social 路由复用同一套守卫，**不新签会话、不新设认证入口**。
- 追踪/幂等：`RequestIdMiddleware`（`app.module.ts:84`）全局挂载 `x-request-id`+`Idempotency-Key`；`AllExceptionsFilter` 统一错误信封。Social 沿用。

---

## 5) 无独立门户核实（NOT_IMPLEMENTED + 搜索证据）

搜索范围：`apps/api/src`、`apps/web/src`、`apps/web/next.config.mjs`、`.env.example`（排除 `.next`/`node_modules` 构建产物）。

| 核查项 | 结果 | 证据 |
|---|---|---|
| Social 独立服务端口 | **无** | `.env.example` 端口仅 `API_PORT=3001`/`WEB_PORT=3000`/`POSTGRES_PORT`/`REDIS_PORT`/`MINIO_PORT`/`CLAMAV_PORT`；无 `SOCIAL_*PORT`；`main.ts:53` 仅 `app.listen(config.port)` 单端口 |
| Social 独立 API Base URL | **无** | `.env.example:14` 唯一 `NEXT_PUBLIC_API_BASE_URL=http://localhost:3001/api/v1`；`next.config.mjs:2` 唯一 `API_UPSTREAM`，rewrite 单一 `/api/:path*` |
| Social 独立认证/会话入口 | **无** | 全 src `social` 精确 grep 命中仅 `public-website.dto.ts:44`（SEO/social metadata）、`site-settings.ts:154`（social link url）、`website.controller.ts:273`（站点 SEO/social 设置）；无 `/social/auth`、无 `socialSession`、无独立 login controller |
| Social 独立 Nest Module / controller | **无** | `app.module.ts:40-74` imports 全量模块清单无 SocialModule；`@Controller(` grep 无 social 业务 controller |
| 全仓 social 字样（业务实现） | 仅站点 SEO 社交链接 | 见上；与"社交板块"无关 |

**结论**：`NOT_IMPLEMENTED` — 源码中不存在任何 Social 独立服务/端口/Base URL/认证入口配置痕迹。此与"原生业务板块"约束一致：Social 应作为 Core 同源模块集成；独立仓库仅开发隔离，不应产出独立生产门户（除非创始人另行授权，标 PROPOSED）。

---

## 6) 证据覆盖与局限

- 覆盖：F（队列/Outbox/Webhook/事件/Worker）、G（前缀/网关/鉴权/信封/分页/CORS）、H（订阅/权益/用量/额度/费用）相关源码 + 6 个 Migration（0031/0044/0052/0053/0054）+ 交付物 03 API 契约 YAML + 9 份既有报告交叉核对。
- 局限：
  1. **本次未运行任何测试**；凡"测试通过"均为测试文件存在，未实跑，不等于通过或生产就绪。
  2. **未连生产/真实 Redis/Provider/资金**，切流态与真实连通性均 UNKNOWN。
  3. OpenAPI 生成物疑滞后（`openapi.json` merchantSubscription* 命中 0），operationId 以源码 `@ApiOperation` 为准。
  4. `specific 订阅哪些 Core 事件`、`social feature 命名/注册`、`事件 at-least-once 语义` 无源码证据，标 UNKNOWN。
  5. 未触碰 phase36-37 目录；未修改任何文件（本报告为唯一新增交付物）。

---

## 7) UNKNOWN 清单（禁止猜测）
1. 目标环境 `OPS_OUTBOX_MODE`/`WEBHOOK_AUDIT_PERSISTENCE_MODE`/`SUBSCRIPTION_PERSISTENCE_MODE` 实际取值与是否 cutover — UNKNOWN（源码默认 memory）。
2. Redis/BullMQ 真实连通性（health 报 `redis:'skipped'`）— UNKNOWN/BLOCKED_EXTERNAL。
3. Outbox `gcos_ops_outbox_claim/mark` 是否有常驻 worker 实际调用 — UNKNOWN（仅静态测试命中）。
4. 所有测试文件是否真实通过 — UNKNOWN（本次未实跑）。
5. Core 对外领域事件出口（Social 可订阅哪些事件）— UNKNOWN（无通用 EventBus/对外事件 API）。
6. Social feature 的命名与在套餐快照中的注册状态 — UNKNOWN（无 PLAN_CATALOG，feature 来自 DTO）。
7. Social 事件是否需进入财务账本（`SourceDomain` 无 SOCIAL 值）— UNKNOWN，需平台裁决，禁改冻结契约。
8. 事件投递/消费 at-least-once vs exactly-once 语义（当前 sink NOOP）— UNKNOWN。
9. 独立前端/独立门户是否未来获授权 — UNKNOWN（当前 NOT_IMPLEMENTED，与原生板块约束一致）。
10. OpenAPI 生成物是否反映最新 operationId — UNKNOWN（疑滞后，已建议刷新）。

---

> 一句话：原生板块目标下，Social 应与 Core **同源共用 `/api/v1`、同一会话与鉴权、同一 Redis/BullMQ 基础设施**；无独立门户（NOT_IMPLEMENTED，证据见 §5）；事件协作复用 Outbox 幂等/审计模式但无通用事件总线且投递 NOOP（PROPOSED，运行态 UNKNOWN）；订阅权益可复用但缺服务端套餐目录、真实计费未就绪（PROPOSED + 风险登记）；8 个 exists_verified 接口全部仍有效，12 个 proposed 收敛为 10 必需 + 2 场景备选（身份桥接/CORS 降级）。
