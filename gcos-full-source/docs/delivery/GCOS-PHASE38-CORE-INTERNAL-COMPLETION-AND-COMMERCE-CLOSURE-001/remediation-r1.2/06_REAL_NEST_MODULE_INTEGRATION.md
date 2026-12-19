# 06 — 真实 NestJS 模块集成

## 1. 与 R1.1 的区别

R1.1 的 `phase38-r1-1-real-module.integration.test.ts` 使用真实 PG Pool 和真实事务，但没有通过 NestJS `TestingModule` 装配业务模块，tenant GUC 由测试本地 helper 设置。R1.2 补齐真实模块装配，不再把 SQL 函数包装后称为模块集成。

## 2. 装配范围

文件集成测试使用：

- `Test.createTestingModule`
- `DatabaseModule`、`RateLimitModule`、`MinioModule`、`FileModule`、`UnifiedModule`
- 真实 `DATABASE_POOL` 覆盖为隔离 PG16 Pool
- S3 客户端与 bucket 用 stub 覆盖，仅用于让模块解析；被测业务逻辑仍为真实 `FileService`
- `SUBSCRIPTION_PERSISTENCE_MODE=postgres` 在 compile 前设置
- 显式断言 `BusinessMeteringBridge.isEnabled() === true`

### R1.2 排障结论：显式 DI token

在真实 NestJS 装配下发现 `FileService` 的 `scanQueue` / `quota` / `metering` 三个按类型注入的依赖全部为 `undefined`，而带 `@Inject()` 的 `DATABASE_POOL` / `S3_CLIENT` / `S3_BUCKET` 正常解析。根因是 vitest 使用的 esbuild 转译器不生成 TypeScript `design:paramtypes` 元数据，导致按类型注入失效——这在任何剥离元数据的运行/打包方式下都会让计量桥静默变成 no-op，属于 fail-open 风险。

修复：在 `FileService` 与 `DbQuotaEnforcementService` 的相应构造参数上加显式 `@Inject(ScanQueueService)` / `@Inject(FileQuotaService)` / `@Inject(BusinessMeteringBridge)` / `@Inject(SubscriptionService)` / `@Inject(DatabaseQuotaRepository)`。生产 `tsc` 构建本就生成元数据，此改动不改变生产行为，但使 DI 在 tsc 与 esbuild 下都确定解析，消除了计量桥 fail-open。

同时 `file_security_event` 是 0064 迁移声明的 append-only 表，测试清理不再对该表执行 DELETE（该删除会正确触发 `FILE_SECURITY_EVENT_DELETE_FORBIDDEN`），测试不绕过该安全触发器。

媒体计量测试通过真实 `BusinessMeteringBridge` 实例调用 worker 使用的计量入口，不直接调用 SQL 函数代替 Bridge；reservation 与 usage 从 PG 查询验证。

## 3. 覆盖点

- UnifiedModule 提供真实 DatabaseQuotaRepository、DbQuotaEnforcementService、BusinessMeteringBridge 与 QuotaExpiryWorkerService。
- FileModule 提供真实 FileService，验证预留、成功计量、确定失败释放与 fail closed。
- MediaModule 提供真实 MediaDistributionsService 与 MediaDistributionWorker，验证视频/帖子成功确认、终态失败释放、取消释放、对账成功计量与重复幂等。
- session / tenant context 通过真实服务层 principal 传入；platform worker 使用既有 platform context。
- RLS 跨租户隔离由独立 RLS 脚本与集成测试共同验证。

## 4. 边界

本轮未启动完整 HTTP server 做端到端请求；覆盖的是真实 NestJS 模块装配后的服务调用链。真实支付、生产部署与生产数据库迁移均不在授权范围内。
