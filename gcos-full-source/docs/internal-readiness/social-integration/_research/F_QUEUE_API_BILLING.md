# F/G/H 领域只读盘点：队列后台、API 规范、订阅额度体系

> 任务：GCOS-CORE-SOCIAL-INTEGRATION-BASELINE-001 · 领域 F（消息队列与后台任务）/ G（API 规范）/ H（订阅与额度体系）
> 性质：**READ_ONLY**。未修改任何源码/Migration/DB/配置，未连接生产库/真实 Provider/真实资金/真实消息中间件，未触碰 `phase36-37` 目录。
> 唯一权威源：`E:\AI智能\2026-11-27-22-41-29\GCOS_WORKSPACE_20261127`（源码，非 GitHub 副本）。
> 证据口径：区分 **源码存在 / 测试通过 / 实际运行**。本次仅做源码静态阅读，**未运行任何测试、未做运行期 cutover**；凡“测试通过”若为仓库测试文件所称而非本次实跑，标注为“测试文件存在，未实跑”。无证据者标 `UNKNOWN`。

---

## 1) 范围与方法（实际读取路径清单）

### F 领域
- `apps/api/src/ops/persistence/ops-persistence-mode.ts`、`ops/outbox-mode.ts`、`ops/ops.notification.ts`、`ops/ops.constants.ts`、`ops/ops.module.ts`
- `apps/api/src/ops/adapters/postgres-outbox-writer.ts`、`ops/adapters/noop-notification.sink.ts`
- `apps/api/src/files/scan-queue.ts`、`packages/shared/src/file-scan.ts`
- `apps/api/src/common/rate-limit/rate-limit.module.ts`、`rate-limit/rate-limit.store.ts`（文件存在）
- `apps/api/src/payment-intake/runtime/recovery-runtime.module.ts`、`runtime/recovery-orchestrator.ts`、`runtime/recovery-runtime.controller.ts`、`payment-intake/alert-outbox.relay.ts`、`payment-worker.ts`（Grep）
- `apps/api/src/financial-ledger/workers/ledger-recovery.worker.ts`、`financial-ledger.module.ts`（Grep）
- `apps/api/src/providers/webhook-audit-persistence-mode.ts`、`providers/adapters/postgres-webhook-audit.store.ts`、`providers/provider-webhook.service.ts`（Grep）
- `infrastructure/db/0031_ops_outbox_persistence.sql`、`0054_phase36_webhook_audit.sql`
- `apps/api/src/health/health.service.ts`、`apps/api/package.json`

### G 领域
- `apps/api/src/main.ts`、`app.module.ts`、`config.ts`
- `apps/api/src/common/request-id.middleware.ts`、`all-exceptions.filter.ts`、`api-error.ts`
- `apps/api/src/common/rate-limit/rate-limit.module.ts`、`redis-rate-limit.store.ts`（Grep）
- `apps/api/src/reporting/reporting.controller.ts`、`reporting/reporting.dto.ts`
- Grep `@Controller(` 全量 controller 路径；`packages/shared/src/response.ts`；`docs/unified-completion/contracts/openapi.json`（生成物）；`packages/contracts/openapi.m1a1.yaml` / `openapi.m1a2.yaml`

### H 领域
- `apps/api/src/unified/subscription.ts`、`subscription.service.ts`、`subscription.controller.ts`、`subscription-lifecycle.test.ts`
- `apps/api/src/unified/usage-metering.ts`、`usage.service.ts`、`usage.controller.ts`、`unified-persistence-mode.ts`、`unified.module.ts`
- `apps/api/src/unified/postgres-unified.repository.ts`（Grep）
- `apps/api/src/fees/fee-policy.ts`、`fee-snapshot.service.ts`、`fees.module.ts`、`fee-snapshot.port.ts`
- `apps/api/src/common/api-error.ts`（订阅/用量/事故错误码）
- `infrastructure/db/0044_subscription_usage_and_incident.sql`、`0052_phase33_fee_rules.sql`、`0053_phase33_subscription_lifecycle.sql`
- `packages/contracts/src/payment-state-machine.ts`（冻结，仅 Grep 未修改）

---

## 2) 逐领域能力表

### F 领域：消息队列与后台任务

| 能力项 | 状态分类 | 源码路径:行号 | 类名/方法名/API路径/错误码 | 证据 | 当前限制 |
|---|---|---|---|---|---|
| Redis + BullMQ 队列基础设施（单一专用队列：文件扫描） | IMPLEMENTED_NOT_VERIFIED | `apps/api/src/files/scan-queue.ts:1-79`；`packages/shared/src/file-scan.ts:9` | `ScanQueueService.enqueue()`；队列名 `FILE_SCAN_QUEUE='gcos-file-scan'` | bullmq `^5.21.0`/ioredis `^5.4.1` 在 `apps/api/package.json`；`new Queue(...).add('scan', data, { jobId: data.jobId })`；`defaultJobOptions`: attempts=3、exponential backoff 5000ms、removeOnComplete=1000、removeOnFail=5000；`lazyConnect:true` 构造期不开 socket | **仅文件扫描一个专用队列**；无通用任务队列工厂；无独立 Social Queue；本次未连接真实 Redis，未实跑 |
| 队列任务幂等（确定性 jobId） | IMPLEMENTED_NOT_VERIFIED | `apps/api/src/files/scan-queue.ts:56-60`；`packages/shared/src/file-scan.ts:12-24` | `jobId: data.jobId`（由 file+attempt+version 派生） | BullMQ 同名 jobId 去重，生产者重试不重复入队 | 仅覆盖文件扫描场景；多租户上下文靠 `FileScanJobData.tenantId` 随任务载荷携带（`:14`），非框架级 tenant 隔离 |
| 限流走 Redis（ioredis 复用） | IMPLEMENTED_NOT_VERIFIED | `apps/api/src/common/rate-limit/rate-limit.module.ts:20-40`；`redis-rate-limit.store.ts` | `RedisRateLimitStore` / Lua `INCR+PEXPIRE` 滑动窗口 | `lazyConnect:false, enableOfflineQueue:false`，Redis 故障 fail-closed 抛错 | 依赖真实 Redis；`health.ready()` 报 `redis:'skipped'`（`health/health.service.ts:28`），实际连通性 UNKNOWN |
| Outbox 入队（内存默认） + dedupeKey 去重 | IMPLEMENTED_NOT_VERIFIED | `apps/api/src/ops/ops.notification.ts:73-95`；`ops/outbox-mode.ts:12-20` | `NotificationCenterService.enqueue()`；`OPS_OUTBOX_MODE` 默认 `memory` | `findByDedupeKey()` 命中即返回原条目，不重复入队；`OUTBOX_MODE` ∈ memory/shadow/postgres | 默认 memory；dedupe 依赖 `InMemoryOutboxRepository`（`ops.module.ts:92`）；Postgres 模式另走 writer |
| Outbox 原子写（业务写 + outbox INSERT 同事务） | IMPLEMENTED_NOT_VERIFIED | `apps/api/src/ops/ops.notification.ts:131-143`；`ops/adapters/postgres-outbox-writer.ts:8-16,67-85` | `enqueueWithBusinessTransaction()`；`INSERT ... ON CONFLICT (dedupe_key) DO NOTHING` | `withTenant(pool, params, fn)` 同事务写业务 + outbox（`:137-140`）；writer 只 INSERT，不提交/回滚 | 仅在 `OPS_OUTBOX_MODE=postgres/shadow` 且注入 `DATABASE_POOL` 时可用；默认 memory 不走此路径 |
| Outbox PG 持久化与 fenced claim / dead-letter（DB 层） | PARTIAL | `infrastructure/db/0031_ops_outbox_persistence.sql:21-49,53-134` | 表 `public.ops_outbox_entry`；函数 `gcos_ops_outbox_claim` / `gcos_ops_outbox_mark`（`SECURITY DEFINER`） | claim 用 `SKIP LOCKED` + generation 单调 + lease；mark 用 lease owner 栅栏，防陈旧 worker 回写；status∈PENDING/SENT/DEAD_LETTER；attempts 上限→DEAD_LETTER | **源码/Migration 层存在，但 API 进程只有 enqueue/writer，未发现常驻 worker 调用 claim/mark**（Grep 仅命中静态测试 `phase2-outbox-migration.static.test.ts:29`）；投递 sink 仍 NOOP |
| Outbox 投递（失败重试 / 死信 / 手动 relay） | PARTIAL | `apps/api/src/ops/ops.notification.ts:149-258`；`ops/adapters/noop-notification.sink.ts:6-14` | `attemptDelivery()`、`retryOutbox()`、`relayOutbox()`；错误码 `OPS_STATE_CONFLICT`/`OPS_NOT_FOUND`；sink=`LOCAL_DELIVERED` | `MAX_OUTBOX_ATTEMPTS=3`、`OUTBOX_RELAY_MAX_BATCH=100`（`ops.constants.ts:92,95`）；SENT 为终态不可回退；批量 relay 服务端 clamp | **投递为 NOOP**：明确 `NO email/SMS/HTTP/webhook`（sink 注释 `:7`）；relay/retry 由平台手工 HTTP 触发，非真实外发 |
| 后台 Worker 运行时（generation fencing / T-reap / bounded tick） | PARTIAL | `apps/api/src/payment-intake/payment-worker.ts`（Grep :4-74）；`payment-intake/alert-outbox.relay.ts:26-74`；`runtime/recovery-orchestrator.ts:27-32` | `PaymentRecoveryWorker.tick()/tReap()`、`AlertOutboxRelay.relayOnce()`、`RecoveryOrchestrator.runOnce()`（`T_REAP_THEN_TICK_THEN_RELAY`） | claim 按 generation fence，崩溃 worker 不能完成陈旧 lease；外部 IO 在业务事务外（`:46`）；失败→RETRY_SCHEDULED/DEAD_LETTER | transport 为 `NoopAlertTransport`（`recovery-runtime.module.ts:32`）；无真实外发 |
| Worker 触发方式（run-once HTTP，非定时） | PARTIAL | `apps/api/src/payment-intake/runtime/recovery-runtime.controller.ts:12-39`；`app.module.ts:30,66` | `POST internal/payment-events/worker/run-once`（`x-gcos-internal-token` 定时常量比较鉴权） | `RecoveryRuntimeModule` 已挂载进 `AppModule` | **是被动 run-once 端点，不是 cron/scheduler**；无 `@nestjs/schedule`（package.json 无此依赖）、无 `CronExpression`、无 `setInterval` 常驻调度（Grep 无命中） |
| 财务恢复 Worker | PARTIAL | `apps/api/src/financial-ledger/workers/ledger-recovery.worker.ts:19-33`；`financial-ledger.module.ts:41` | `LedgerRecoveryWorker.evaluate()` | 确定性分类；拒绝自动修复部分结算状态 | DB leasing/generation 由 0024 DEFINER 函数提供（注释 `:15-17`），运行时调用链 UNKNOWN |
| Webhook 接收与审计 PG | PARTIAL | `apps/api/src/providers/provider-webhook.controller.ts:8`；`provider-webhook.service.ts:141-167`；`adapters/postgres-webhook-audit.store.ts:8-26,91-113`；`infrastructure/db/0054_phase36_webhook_audit.sql:44` | `provider-webhooks`；审计 `WEBHOOK_AUDIT_PERSISTENCE_MODE` 默认 memory；表 `public.provider_webhook_audit`（append-only，DEL 触发拦截） | 事件级去重在 0036 业务事件表，审计为 append-only 多行（重放=2 行）；PG 模式写入租户事务或 PLATFORM fail-closed 分支；`authoritative=false`，仅存 payload SHA-256 | 默认 memory，`WEBHOOK_AUDIT_PERSISTENCE_MODE` 未切；本次未连生产库；真实 Provider 未配置（`PROVIDER_NOT_CONFIGURED`） |
| 任务状态/持久化总开关 | PARTIAL（多开关，默认 memory/shadow） | `ops/persistence/ops-persistence-mode.ts:16-25`；`ops/outbox-mode.ts:12-19`；`providers/webhook-audit-persistence-mode.ts:18-26`；`apps/api/src/config.ts`（无相关 env 读取） | `OPS_PERSISTENCE_MODE`=memory 默认(三态 memory/shadow/postgres)；`OPS_OUTBOX_MODE`=memory 默认；`WEBHOOK_AUDIT_PERSISTENCE_MODE`=memory 默认 | 非法值 fail-closed 抛错（`*_INVALID`）；`OPS_PERSISTENCE_MODE` 只切 `OpsAtomicService` 与 `OPS_READ_STORE`（`ops.module.ts:98-103`），六类 Repository Port 仍 useExisting 内存（`:88-95`） | **默认均 memory；未做 cutover**。审计/平台 admin 无 shadow 双写；即使切 postgres 仍存在内存读权威（历史 Phase31 审计结论，非本次实跑） |

> F 三种状态判定：**源码存在**＝上述大量类/函数/Migration 均在权威源码中；**测试通过**＝存在测试文件（如 `notification-outbox.test.ts`、`outbox-platform.test.ts`、`outbox-mode-routing.test.ts`、`recovery-runtime.test.ts`、`alert-outbox-worker.test.ts`、`phase36-async-closure.test.ts`），但**本次未实跑，不等同通过**；**实际运行**＝默认配置 memory + NOOP sink，未切 cutover，**生产实际运行态 UNKNOWN**（health report redis skipped）。

### G 领域：API 规范

| 能力项 | 状态分类 | 源码路径:行号 | 类名/方法名/API路径/错误码 | 证据 | 当前限制 |
|---|---|---|---|---|---|
| 全局 API 前缀 + 版本 | IMPLEMENTED_AND_VERIFIED | `apps/api/src/main.ts:24`；`config.ts:24,31` | `app.setGlobalPrefix(config.prefix)`；`API_PREFIX` 默认 `api/v1`，`API_VERSION` 默认 `0.1.0-m1a1` | 源码直读 | 前缀由 env 决定；无资源级版本协商（如 Accept header） |
| 请求/响应统一信封 | IMPLEMENTED_AND_VERIFIED | `packages/shared/src/response.ts`（`ok()`）；`main.ts:28`；`common/all-exceptions.filter.ts:51` | 成功 `{ok:true,data,request_id}`；失败 `{error:{code,message,request_id,retryable}}`；`err(code,message,requestId,retryable)` | Controller 普遍 `return ok(data, req.requestId)` | 错误码类型 `ErrorCode` 为 frozen shared 子集 |
| 错误码体系（frozen shared + API 本地扩展） | IMPLEMENTED_AND_VERIFIED | `apps/api/src/common/api-error.ts:9-223` | `ApiErrorCode`；`apiError()`；400→VALIDATION_ERROR，其它 HttpException→NOT_SUPPORTED；5xx retryable=true | 扩展含 `OPS_*`/`FLAG_*`/`PROVIDER_*`/`SUBSCRIPTION_NOT_FOUND`/`SUBSCRIPTION_STATE_CONFLICT`/`USAGE_INVALID`/`INCIDENT_*` 等；注释声明不改 frozen `@gcos/shared`/`@gcos/contracts` | 非 JSON 的异常消息无法保留语义码；`NotSupported` 兜底可能掩盖语义 |
| 请求追踪 ID + 幂等键（分离） | IMPLEMENTED_AND_VERIFIED | `apps/api/src/common/request-id.middleware.ts:18-57`；`app.module.ts:4,84` | `x-request-id`（trace，可入站传递）/ `Idempotency-Key`（8-128 字符 `[A-Za-z0-9._:-]`）；错误码 `IDEMPOTENCY_KEY_INVALID` | 中间件 `consumer.apply(RequestIdMiddleware).forRoutes('*')`；trace 明确不复用为幂等键（`:24-27`）；响应回写 `x-request-id`/`x-idempotency-key` | 幂等键仅生成/校验，业务幂等由各服务 dedupeKey/UNIQUE 约束落地 |
| 认证 / 授权 / CSRF / MFA | IMPLEMENTED_AND_VERIFIED（结构存在） | `main.ts:20-28,75-80`；`app.module.ts:44,75-79`；各 controller `@UseGuards`/`@RequireMerchantPermission` | `SessionGuard`、`MerchantRoleGuard`、`CsrfGuard`、`MFA_ENFORCEMENT_INTERCEPTOR`、`PlatformGuard`/`CommercialPlatformGuard` | `ValidationPipe({whitelist:true,transform:true,forbidNonWhitelisted:true})`；`securityHeaders`；cookieParser | 具体认证语义属领域 A/C，本组不展开；会话 cookie 为主，Bearer 仅历史端点（`main.ts:38-49`） |
| API 文档 Swagger + operationId | IMPLEMENTED_NOT_VERIFIED | `apps/api/src/main.ts:30-51`；`reporting.controller.ts:19-22,42-45,53-56`；`subscription.controller.ts:41,58,77,96,116,134,152,167`；`usage.controller.ts:26,41,61` | `SwaggerModule.setup(\`${prefix}/docs\`)`；operationId 例：`merchantReportsOverview`/`platformReportsOverview`/`platformOpsGovernance`/`merchantSubscriptionCurrent`/`merchantUsageRecordEvent` 等 | Controller 源码 `@ApiOperation({operationId})` 齐备 | **生成物滞后**：`docs/unified-completion/contracts/openapi.json` 中 `merchantSubscription*` 命中数为 0；`packages/contracts/openapi.m1a1.yaml`/`m1a2.yaml` 为早期产物。生成物是否含 H/G 新端点 UNKNOWN，需重新生成核对 |
| controller 路径核实（真实存在） | IMPLEMENTED_AND_VERIFIED | Grep `@Controller(` 全量 | 关键：`merchant/reports`（`reporting.controller.ts:13`）、`platform`（`reporting.controller.ts:31`）、`platform/ops`（`ops/platform-ops.controller.ts:47`、`ops/feature-flag.controller.ts:22`）、`website`/`public/websites`（`website.controller.ts:47`、`public-website.controller.ts:17`）、`merchant/subscription`（`subscription.controller.ts:32`）、`merchant/usage`（`usage.controller.ts:18`）、`provider-webhooks`（`provider-webhook.controller.ts:8`） | `@Controller` 装饰器直读 | `merchant/reports/overview` 有前端 2×400 缺陷修复记录（任务 #17），本组未复测 |
| 分页 / 筛选规范 | PARTIAL | `apps/api/src/reporting/reporting.dto.ts:14-64`；`usage.service.ts:53-77` | `from`/`to` UTC 半开区间 `[from,to)`、`currency∈{USD,CNY,EUR}`；usage 用 `from/to/limit/metrics` | `ReportUtcRangeConstraint` 校验 `from<to`；`whitelist` 拒绝注入 tenant/scope/actor | **无统一 page/limit/offset 分页约定**；各域自定义窗口查询；排序/游标分页规范 UNKNOWN |
| 请求限流 | IMPLEMENTED_NOT_VERIFIED | `rate-limit/rate-limit.module.ts:17-41`；`rate-limit/rate-limit.guard.ts`（存在）；`rate-limit-rule.ts` | 全局 `RateLimitModule` + `RATE_LIMIT_STORE`；`requireRateLimitKeySecret()`（`config.ts:27`） | Redis 滑动窗口 Lua；信任代理头需 `trustProxySetting()` 显式配置（`main.ts:23`） | 依赖真实 Redis，健康探针报 skipped；各端点实际规则阈值 UNKNOWN |
| CORS | NOT_IMPLEMENTED（未见显式配置） | `apps/api/src/main.ts`（全文件）；Grep `enableCors|cors\(` 全 src 无命中 | 无 `app.enableCors()` / `cors()` | 全源码 Grep 0 命中 | 若 Social 前端跨域接入，需在网关层或 Core 显式配置；当前无源码证据 |

### H 领域：订阅与额度体系

| 能力项 | 状态分类 | 源码路径:行号 | 类名/方法名/API路径/错误码 | 证据 | 当前限制 |
|---|---|---|---|---|---|
| 订阅 5→8 态状态机（13 事件） | IMPLEMENTED_NOT_VERIFIED（源码+测试文件存在，本次未实跑） | `unified/subscription.ts:13-148,178-211`；`subscription-lifecycle.test.ts:63-281`；`infrastructure/db/0053_phase33_subscription_lifecycle.sql:68-77` | 5 legacy(TRIALING/ACTIVE/PAUSED/EXPIRED/CANCELED)+3(RENEWING/PAST_DUE/GRACE_PERIOD)；13 events；`transitionSubscription()` | `ALLOWED_TRANSITIONS`/`EVENT_TARGET` 白名单；0053 放宽 0044 CHECK 到 8 态；测试文件覆盖续费幂等/宽限期/升降级 | 纯 INTERNAL_SIMULATION；无金额字段；测试未实跑 |
| 套餐权益（Feature Entitlement）判定 | IMPLEMENTED_NOT_VERIFIED | `unified/subscription.ts:329-374`；`subscription.service.ts:280-297`；`subscription.controller.ts:130-146` | `evaluateEntitlement()`；`GET merchant/subscription/entitlement`；code=`ALLOWED/NOT_ENTITLED/PAST_DUE/GRACE_PERIOD/RENEWING...` | 权益来自 `PlanSnapshot.features/entitlements` + `ENTITLED_STATES`；后端权威，前端隐藏控件不产生权益 | 权益由客户端在 createTrial/planChange DTO 传入快照（`subscription.service.ts:62-72`），非服务端 PLAN_CATALOG 裁决；`PLAN_CATALOG` 全仓源码/SQL **不存在**（Grep 0 命中） |
| 订阅 API（读/建/迁移/续费/升降级/预览/事件） | IMPLEMENTED_AND_VERIFIED（路径结构存在） | `unified/subscription.controller.ts:32-176` | `merchant/subscription`(GET/POST)、`/transitions`、`/renewals`、`/plan-change`、`/entitlement`、`/plan-preview`、`/events`；operationId 见 G 表 | `@UseGuards(SessionGuard)`；写操作需 `SETTINGS_MANAGE`+`MerchantOwnerOnly`+CSRF | 所有响应带 `SUBSCRIPTION_SIMULATION={chargeStatus:'NOT_PRICED',monetaryEffect:'NONE'}`（`subscription.service.ts:35-39`） |
| 续费幂等（双层：eventKey + billingPeriodKey） | IMPLEMENTED_NOT_VERIFIED（纯函数+测试文件存在） | `unified/subscription.ts:217-323`；`subscription.service.ts:169-228` | `applyRenewal()`；code=`DUPLICATE_EVENT/DUPLICATE_PERIOD/STALE_PERIOD` | 事件级幂等键 `appliedRenewalKeys` + 期间级 `billingPeriodKey` + expiresAt 兜底；重复事件不改聚合、不二次授权 | 无真实扣费；`RENEW_SUCCEEDED` 仅为 intent 记录，付费须由集成方接 Payment Core（注释 `:4-7`） |
| 用量记录（append-only + eventId 幂等） | IMPLEMENTED_NOT_VERIFIED | `unified/usage-metering.ts:1-100`；`usage.service.ts:38-51`；`usage.controller.ts:23-36`；`postgres-unified.repository.ts:272-285` | `POST merchant/usage/events`；`RecordResult={RECORDED/DUPLICATE_IGNORED/REJECTED}` | 内存版按 eventId 去重；PG 版 `UNIQUE(tenant_id,event_id)` + `ON CONFLICT DO NOTHING`（`postgres-unified.repository.ts:283-285`） | 默认 memory（`SUBSCRIPTION_PERSISTENCE_MODE` 默认 memory，`unified.module.ts:55-59`）；PG 路径未 cutover |
| 额度/配额查询（QuotaDecision） | IMPLEMENTED_NOT_VERIFIED | `unified/usage-metering.ts:102-120`；`usage.controller.ts:38-56` | `GET merchant/usage/quota`；state=`OK/WARNING/EXCEEDED` | `used=sum(quantity)`，`limit` 由查询参数传入；warningThreshold 默认 0.8；`limit` 必填且 `/^[0-9]{1,12}$/` | **limit 来自请求方而非服务端套餐快照**；配额不自动阻断业务，仅读数；无原子扣减/预留 |
| 用量账单（未计价） | IMPLEMENTED_NOT_VERIFIED | `unified/usage-metering.ts:122-144`；`usage.controller.ts:58-71` | `GET merchant/usage/bill`；`UsageBill={chargeStatus:'NOT_PRICED',monetaryEffect:'NONE'}` | 按 metric 聚合 unitsByMetric | **无定价、无发票、无资金流**；`BILLING_HISTORY` 表/API 全仓源码不存在（Grep 0 命中） |
| 费用规则引擎（BigInt bps，版本化快照） | IMPLEMENTED_NOT_VERIFIED | `apps/api/src/fees/fee-policy.ts:2-245`；`fee-snapshot.service.ts:16-43`；`infrastructure/db/0052_phase33_fee_rules.sql:39-77` | `computeFee()`/`resolveActivePolicy()`/`computeBpsFeeMinor()`；表 `public.fee_snapshot` | 整数 minor + BigInt HALF_UP；无硬编码费率（2% 仅 candidate，需注入 feeBps=200）；`snapshotKey`=sha256；`FEE_EXCEEDS_ORDER`/`CAP_EXCEEDED` | **OBSERVATION_ONLY**：`mode='INTERNAL_SIMULATION'`、`factLabel='INTERNAL_SIMULATION_OBSERVATION_ONLY'`，非收费、非收款、非结算；`FEE_RULES` 仅作 0052 文件名出现，无独立规则表/管理 API |
| 费用快照持久化 | PARTIAL | `apps/api/src/fees/fees.module.ts:9-25`；`fees/in-memory-fee-snapshot.adapter.ts`、`postgres-fee-snapshot.adapter.ts`（文件存在） | `FEE_SNAPSHOT_REPOSITORY_PORT` 默认 `useExisting: InMemoryFeeSnapshotAdapter` | PG adapter(0052) 存在但注释明确“未接线，等待在线 cutover 授权” | 默认 memory；无 FeeSnapshot 的 controller/HTTP API（Grep controller 0 命中） |
| 退款 / 权益撤销（订单域，非订阅计费） | PARTIAL | `apps/api/src/refund/adapters/in-memory-entitlement-revocation.adapter.ts`、`postgres-entitlement-revocation.adapter.ts`（文件存在） | 订单退款权益撤销适配器 | 属订单退款作用域 | 与“订阅退款/退订退款”非同一流程；订阅退款能力 NOT_IMPLEMENTED |
| 支付状态机（冻结） | BLOCKED_EXTERNAL（冻结契约，禁改） | `packages/contracts/src/payment-state-machine.ts`（仅 Grep，未改） | payment-state-machine | 冻结契约，Social 不得建立并行支付状态机 | 订阅模块注释明确“never runs a second payment state machine”（`subscription.ts:5-7`） |
| 商户套餐读取 / 是否购买 Social / 独立收费模块 / 独立模块套餐 | NOT_IMPLEMENTED | 全仓 Grep `PLAN_CATALOG`/`BILLING_HISTORY`/独立 Social SKU：0 命中；`subscription.ts:1-11,35-39` | 无对应 API / 表 / 字段 | 现有 subscription 为内部套餐快照模拟，权益在 DTO 传入 | **无服务端套餐目录、无商户购买校验、无 Social 计费/扣款、无独立模块套餐**；不得与 Core 冲突自建 |
| 订阅/用量 PG 持久化开关 | PARTIAL | `unified/unified-persistence-mode.ts:12-25`；`unified.module.ts:31-71` | `SUBSCRIPTION_PERSISTENCE_MODE` 默认 memory | memory/postgres 二态，fail-closed，无 dual write；PG adapter 存在（`postgres-unified.repository.ts`） | 默认 memory；未 cutover；Postgres 集成测试文件存在（`unified-postgres.integration.test.ts`）但未实跑 |

---

## 3) 关键问题逐条回答

### F：Social 能否复用当前队列基础设施？
- **可复用但需扩展**：唯一成型的生产级队列是文件扫描 BullMQ 队列（`files/scan-queue.ts`），依赖已在 `apps/api/package.json`（bullmq/ioredis）。它证明“Redis+BullMQ producer”模式可用，但**没有通用任务队列/队列工厂**。
- **独立 Queue？** 架构上 BullMQ 支持任意命名队列，但源码仅定义 `FILE_SCAN_QUEUE` 一个（`packages/shared/src/file-scan.ts:9`），Social Queue 为 `NOT_IMPLEMENTED / PROPOSED`。
- **独立 Worker？** 无常驻 BullMQ Worker；现有 worker 是 API 内 `run-once` 端点（payment）与 PG outbox 的 DEFINER claim/mark 函数（无实际消费进程）。Social 独立 Worker 为 `NOT_IMPLEMENTED / PROPOSED`。
- **多租户任务上下文？** 队列任务通过载荷携带 `tenantId`（`file-scan.ts:14`）；outbox 走 `withTenant(pool,{tenantId,userId})`（`ops.notification.ts:137`）。有“按载荷/事务传递”的租户上下文，**无框架级租户隔离**。
- **避免重复发布与事件丢失？** 生产者确定性 `jobId`（`scan-queue.ts:58`）+ outbox `dedupeKey`（`ops.notification.ts:76`）+ PG `ON CONFLICT (dedupe_key) DO NOTHING`（writer:13）+ webhook 事件级去重在 0036 业务表。机制存在；但默认 memory + NOOP sink，**“不丢失”未在生产链路验证**。
- **任务失败如何处理？** attempts 上限 3→DEAD_LETTER、bounded relay clamp 100、manual retry 仅 PENDING/DEAD_LETTER 且 SENT 不可回退（`ops.notification.ts:149-250`）；payment relay 失败→RETRY_SCHEDULED/DEAD_LETTER（`alert-outbox.relay.ts:55-71`）；BullMQ exponential backoff。机制齐备。
- **哪些仍用 InMemory？** `OPS_PERSISTENCE_MODE`/`OPS_OUTBOX_MODE`/`ACCOUNT_LIFECYCLE_PERSISTENCE_MODE`/`FULFILLMENT_PERSISTENCE_MODE`/`SUBSCRIPTION_PERSISTENCE_MODE`/`WEBHOOK_AUDIT_PERSISTENCE_MODE` 源码默认均 memory；六类 Ops Repository Port 恒绑内存（`ops.module.ts:88-95`）；费用快照默认内存（`fees.module.ts`）；投递/告警 transport 为 NOOP。
- **哪些已有 PG 持久化证据？** `ops_outbox_entry` + `gcos_ops_outbox_claim/mark`（0031）；`provider_webhook_audit` append-only（0054）；PG 版 Ops/Subscription/Usage/Incident/FeeSnapshot/ProviderBinding adapter 源码存在。**但“源码存在”≠“已切流/实际运行”**：本次无生产库连接，实际运行态 `UNKNOWN`；配置默认未切。

### G：Social 接入 Core 的建议接口（四类标注见第 4 节）
- 复用：`ok/err` 信封、`x-request-id`+`Idempotency-Key`、`AllExceptionsFilter` 错误码机制、Swagger operationId 约定、全局前缀 `api/v1`。
- 不宜直接复用：`merchant/reports`/`platform/ops`/`website` 等具体业务端点（语义不匹配）；`merchant/usage` 可复用但 limit 由请求方传入，需服务端套餐裁决。
- 需扩展（PROPOSED）：CORS（当前 `NOT_IMPLEMENTED`）、Social 专属 controller 路径、统一分页规范、OpenAPI 生成物刷新。
- 完全不存在：Social 的任何 CRUD/发布/审核/排期/互动 API。

### H：Social 是否可作为独立收费模块？
- **当前不可，且禁止自建冲突体系**。现有订阅是 INTERNAL_SIMULATION / NOT_PRICED / monetaryEffect NONE（`subscription.ts:4-7`、`subscription.service.ts:35-39`）；费用引擎是 OBSERVATION_ONLY（`fee-policy.ts:219-223`）。无服务端 PLAN_CATALOG、无计费/扣款、无 BILLING_HISTORY、无独立模块套餐。
- **如何读取商户套餐？** `GET api/v1/merchant/subscription`（operationId `merchantSubscriptionCurrent`），从 `req.auth.tenantId` 派生，返回 `Subscription.plan`（含 `features/entitlements/usageLimits`）。**默认 memory 存储**。
- **如何验证商户是否购买 Social？** `GET api/v1/merchant/subscription/entitlement?feature=...`（operationId `merchantSubscriptionEntitlement`），后端 `evaluateEntitlement()`。但 Social feature 值需先由平台写入套餐快照（当前快照来自 createTrial DTO，非服务端目录）→ 该能力 PARTIAL/需扩展。
- **如何提交 Social 用量？** `POST api/v1/merchant/usage/events`（operationId `merchantUsageRecordEvent`），带 `eventId`（幂等）、`metric`、`quantity`、`occurredAt`。可行；但默认 memory 且未计价。
- **是否有可复用额度账本？** 有 append-only `usage_event`（0044，PG `UNIQUE(tenant_id,event_id)`），是最接近的“用量账本”；但只是记录/聚合，不是资金账本，也不自动阻断。
- **是否有幂等扣减机制？** 记录幂等（eventId UNIQUE / dedupeKey）与续费幂等（eventKey+billingPeriodKey）齐备；**“扣减”语义不存在**——quota 是读取求和，`limit` 由请求方给，无原子预留/扣减。
- **是否支持独立模块套餐？** `NOT_IMPLEMENTED`（无 PLAN_CATALOG、无模块 SKU）。
- **尚未实现**：服务端套餐目录、商户购买校验目录、Social 计费/扣款、账单/发票、订阅退款、独立模块套餐、PG 持久化实际 cutover。

---

## 4) Social 建议接口清单（严格四类标注，**均为建议，非已实现**）

> 说明：以下除标注“已存在”者外，全部为 **PROPOSED（未来扩展）或完全不存在**，不得被解读为已实现接口。

### 4.1 已存在可复用（真实 controller/方法，可直接对接）
- `GET /api/v1/merchant/subscription` → operationId `merchantSubscriptionCurrent`（`unified/subscription.controller.ts:37-51`）— 读取当前套餐/权益快照。
- `GET /api/v1/merchant/subscription/entitlement?feature=` → `merchantSubscriptionEntitlement`（`:130-146`）— 权益判定（需先有 Social feature 值）。
- `POST /api/v1/merchant/usage/events` → `merchantUsageRecordEvent`（`usage.controller.ts:23-36`）— 上报 Social 用量（带幂等 eventId）。
- `GET /api/v1/merchant/usage/quota` → `merchantUsageQuota`（`:38-56`）— 读配额用量。
- 全局约定：`OkResponse/ErrorEnvelope`（`packages/shared/src/response.ts`）、`x-request-id`+`Idempotency-Key`（`request-id.middleware.ts`）、`ApiError` 码表（`api-error.ts`）、Swagger `operationId` 命名风格。

### 4.2 已存在但不适合直接复用
- `GET /api/v1/merchant/reports/overview`（`reporting.controller.ts:18-26`）— 报表聚合，语义为交易/财务观察，非 Social 数据。
- `GET /api/v1/platform/ops/governance`（`reporting.controller.ts:51-60`）— 平台运维视图，非业务 API。
- `merchant/subscription` 的写端点（`/transitions`、`/renewals`、`/plan-change`）— 由商户 owner 操作且仅 intent/无扣费；Social 后台若需变更套餐，应走**平台侧**治理，不宜复用商户自助端点。
- `merchant/usage/bill` — chargeStatus 固定 `NOT_PRICED`，不可当真实账单。
- 文件扫描队列 `ScanQueueService`（`files/scan-queue.ts`）— 专用队列，不宜塞入 Social 任务。

### 4.3 需未来扩展（**PROPOSED**）
- `PROPOSED POST /api/v1/social/posts`、`GET/PATCH/DELETE /social/posts/{id}` — 内容 CRUD。
- `PROPOSED GET /api/v1/social/feed` — 信息流（需统一分页规范，见 4.3 分页）。
- `PROPOSED POST /api/v1/social/moderation/{id}/decision` — 审核（可复用 `platform/ops` 权限位风格）。
- `PROPOSED POST /api/v1/social/schedule` + `PROPOSED Worker` — 定时发布（依赖新增常驻调度器；当前无 cron）。
- `PROPOSED` 独立 BullMQ 队列 `gcos-social-*` + 独立 Worker（复用 `ScanQueueService` 的 attempts/backoff/jobId 幂等模式）。
- `PROPOSED` 服务端套餐目录（如 `PLAN_CATALOG` 等价物）与 `entitlement feature` 注册，使“是否购买 Social”由平台权威裁决，而非 DTO 传入。
- `PROPOSED` CORS 显式配置（`main.ts` 当前无 `enableCors()`）。
- `PROPOSED` 统一分页/筛选约定（page/limit 或 cursor），并刷新 OpenAPI 生成物纳入 Social operationId。
- `PROPOSED` 支付/计费对接：若 Social 独立收费，必须由集成方经 Payment Core 打通，**不得**新建支付状态机或资金体系。

### 4.4 目前完全不存在（NOT_IMPLEMENTED）
- 任何 Social 领域 controller/service/repository（Grep `social` 无业务实现）。
- 服务端 `PLAN_CATALOG`、`BILLING_HISTORY`、`FEE_RULES`(规则管理) 表/API。
- 独立模块套餐、商户购买校验、Social 计费/扣款、订阅退款、真实账单/发票。
- 常驻定时任务调度器（`@nestjs/schedule`/cron）、通用任务队列工厂、Social 专属 Worker。
- CORS 配置。

---

## 5) 证据索引与 UNKNOWN 清单

### 证据索引（关键锚点）
- F：`ops/outbox-mode.ts:12-20`（OPS_OUTBOX_MODE 默认 memory）；`ops/persistence/ops-persistence-mode.ts:16-25`；`ops/ops.notification.ts:73-95,131-143,149-258`；`ops/adapters/postgres-outbox-writer.ts:8-16,67-85`；`ops/adapters/noop-notification.sink.ts:6-14`；`files/scan-queue.ts:40-60`；`packages/shared/src/file-scan.ts:9,12-24`；`infrastructure/db/0031_ops_outbox_persistence.sql:21-134`；`providers/webhook-audit-persistence-mode.ts:18-26`；`providers/adapters/postgres-webhook-audit.store.ts:8-26`；`infrastructure/db/0054_phase36_webhook_audit.sql:44`；`payment-intake/runtime/recovery-runtime.controller.ts:12-39`；`payment-intake/alert-outbox.relay.ts:26-74`；`health/health.service.ts:28`。
- G：`main.ts:20-51,75-80`；`config.ts:24,31`；`request-id.middleware.ts:18-57`；`all-exceptions.filter.ts:17-52`；`api-error.ts:9-223`；`reporting.controller.ts:13,18-60`；`reporting.dto.ts:14-64`；`rate-limit/rate-limit.module.ts:20-40`；`response.ts`（ok/err）；`docs/unified-completion/contracts/openapi.json`（merchantSubscription 命中 0）。
- H：`unified/subscription.ts:13-148,217-323,329-452`；`subscription.service.ts:35-39,62-72,169-297`；`subscription.controller.ts:32-176`；`subscription-lifecycle.test.ts:63-281`；`usage-metering.ts:1-144`；`usage.controller.ts:18-71`；`unified-persistence-mode.ts:12-25`；`unified.module.ts:31-71`；`postgres-unified.repository.ts:272-285`；`fees/fee-policy.ts:2-245`；`fees/fees.module.ts:9-25`；`infrastructure/db/0044_subscription_usage_and_incident.sql:23-141`；`0052_phase33_fee_rules.sql:39-112`；`0053_phase33_subscription_lifecycle.sql:68-77`。

### UNKNOWN 清单（无证据，禁止猜测）
1. 各 persistence mode / webhook-audit mode 在目标环境的**实际取值与是否 cutover** → `UNKNOWN`（默认源码 memory，未连生产配置）。
2. BullMQ/Redis、限流 Redis 的**真实连通性与生产运行态** → `UNKNOWN`（health 报 `redis:'skipped'`，本次未连中间件）。
3. PG outbox `gcos_ops_outbox_claim/mark` 是否有**常驻 worker 进程在实际调用** → `UNKNOWN`（源码仅见 API enqueue + 静态测试，未见消费进程）。
4. 所有标注“测试文件存在”的用例**是否真实通过** → `UNKNOWN`（本次未运行测试；测试通过≠生产就绪）。
5. OpenAPI 生成物（`openapi.json`/`openapi.m1*.yaml`）**是否反映最新 controller operationId** → `UNKNOWN`（`merchantSubscription*` 命中 0，疑滞后；需重新生成核对）。
6. Social 专属 feature 值在套餐快照中的**现状与命名** → `UNKNOWN`（无 PLAN_CATALOG，feature 来自 DTO）。
7. `merchant/reports/overview` 2×400 缺陷（任务 #17 已修复）的**当前运行态** → `UNKNOWN`（本组未复测）。
8. 各限流端点的**具体阈值与规则** → `UNKNOWN`（需读 `rate-limit-rule.ts` 逐路由配置 + 运行环境）。
9. 财务 LedgerRecoveryWorker 的 DB leasing/generation（0024 DEFINER）**运行时调用链** → `UNKNOWN`。

> 结论一句：F 的队列/Outbox/Webhook 机制“源码齐备、默认 memory+NOOP、PG 持久化有 Migration 证据但未切流”，G 的规范可复用但 CORS 缺失、OpenAPI 生成物疑滞后，H 的订阅/用量是 INTERNAL_SIMULATION 且无服务端套餐目录/计费能力——Social 可复用信封、幂等键、权益/用量 API 与队列幂等模式，但独立 Worker、独立 Queue、服务端套餐裁决、CORS 与任何真实收费能力均为 PROPOSED 或完全不存在。
