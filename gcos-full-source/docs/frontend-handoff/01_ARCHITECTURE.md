# 01 GCOS 总体技术架构

证据来源：当前工作区 `apps/web`、`apps/api`、`packages`、`infrastructure/db` 源码，以及 `docs/internal-readiness/phase24/`。本文件只描述已核对事实；无法验证项标记 `UNVERIFIED`。

## 1. 版本基线

| 项目 | 声明版本 | 当前安装/观测版本 |
| --- | --- | --- |
| Next.js | `^15.1.3` | `15.5.29` |
| React | `^19.0.0` | `19.3.1` |
| TypeScript | `^5.7.2` | 以 lockfile 为准 |
| NestJS core/common | `^10.4.15` | `10.4.22` |
| class-validator | `^0.14.1` | `0.14.4` |
| pg | `^8.23.1` | `8.23.1` |
| ioredis | `^5.4.1` | `5.11.1` |
| BullMQ | `^5.21.0` | `5.81.6` |
| @aws-sdk/client-s3 | `^3.1175.0` | `3.1175.0` |
| PostgreSQL | 任务基线 16 | 隔离容器 `postgres:16.6` |
| Redis | 任务基线 7.4 | 隔离容器 `redis:7-alpine` |

## 2. 目录结构

```text
apps/web/         Next.js App Router 前端
  src/app/        路由与 page.tsx（77 个）
  src/components/ 共享 UI、MerchantShell、BuyerShell、W3 编辑器组件
  src/lib/        API 封装、类型、筛选、格式化、状态展示
apps/api/         NestJS 业务 API
  src/<domain>/   controller / service / dto / repository / domain
  src/db/         DATABASE_POOL、withTenant、RLS 上下文
  src/auth/       SessionGuard、MerchantRoleGuard、MFA、Step-up
  src/platform/   PlatformGuard、CommercialPlatformGuard、平台运营
packages/
  contracts/      冻结支付/金额/Webhook/响应契约
  shared/         ok/err envelope、错误码、ULID、金额与费用工具
  scan-core/      文件扫描核心抽象
infrastructure/db/ PostgreSQL Migration 与 V2 控制表
docs/internal-readiness/phase24/ 最终工程与运行证据
```

## 3. 前端入口与路由

- 路由方式：Next.js App Router，文件 `src/app/**/page.tsx` 定义路由；动态段用 `[param]`。
- 当前共 **77 个 `page.tsx`**，逐页清单见 `02_ROUTE_AND_PAGE_MANIFEST.csv`。
- 浏览器只访问 Next.js；`next.config.mjs` 将同源 `/api/:path*` rewrite 到 `${API_UPSTREAM}/api/:path*`。
- **构建期必须设置 `API_UPSTREAM=http://127.0.0.1:3102`**（隔离环境）。未设置时产物会固化默认 `http://localhost:3001`，导致公开页 500。
- 所有管理端请求统一走 `src/lib/api-result.ts` 的 `requestApi()`：base `/api/v1`、`credentials: include`、`cache: no-store`，返回 `ApiResult<T>`（成功 `{ok:true,data,request_id}` / 失败 `{ok:false,error}`）。
- 买家购物车等少数模块使用自定义 `call()` 封装，但同样访问 `/api/v1` 同源代理。
- 前端不得直接访问数据库、Provider 或内部对象存储。

## 4. 后端模块与服务关系

`apps/api/src/app.module.ts` 当前注册的核心模块：

`ConfigModule`、`RateLimitModule`、`DatabaseModule`、`MfaPolicyModule`、`HealthModule`、`AuthModule`、`MerchantModule`、`StoreModule`、`MinioModule`、`FileModule`、`ProductModule`、`OrderModule`、`PlatformModule`、`PlatformOperationsModule`、`WebsiteModule`、`QuoteModule`、`CartModule`、`BuyerModule`、`PaymentIntakeModule`、`FinancialLedgerModule`、`FinanceGovernanceModule`、`RefundModule`、`IdentityModule`、`OrderBindingModule`、`OpsModule`、`RecoveryRuntimeModule`、`FinancialObservationModule`、`FinancialRecoveryModule`、`ProvidersModule`、`SettlementModule`、`ReportingModule`。

模块关系要点：

- Controller 只做 HTTP 编排；业务规则在 Service / Domain；数据访问经 Repository / Pool。
- 所有租户读取通过 `DATABASE_POOL` + `withTenant()` 设置 `SET LOCAL app.tenant_id`，依赖 PostgreSQL RLS / FORCE RLS。
- 受控 DEFINER 函数用于匿名或受限读者（公开店铺、公开网站、订单信任锚点、退款列表等）；`gcos_app` 不绕过 RLS。
- 财务治理模块只记录授权决定与账期状态；不写 Ledger、不移动资金。

## 5. API 基础路径与异常

- 全局前缀：`API_PREFIX` 默认 `api/v1`，即 `/api/v1/**`。
- Swagger：`/api/v1/docs`（源码由 `@nestjs/swagger` 动态生成；本交接包另提供静态提取契约）。
- 全局管道：`ValidationPipe({ whitelist: true, transform: true, forbidNonWhitelisted: true })`。
- 全局过滤器：`AllExceptionsFilter`，输出 `ErrorEnvelope`。
- 请求 ID：`RequestIdMiddleware` 对所有路由生效，响应 `request_id` 必须透传或展示给排障链路。

## 6. 数据库与缓存

- 主库：PostgreSQL 16，隔离库 `gcos_phase8_e2e_pg16_rt_001`，端口 `127.0.0.1:55432`。
- Migration 位于 `infrastructure/db/`；V2 Registry/Current/Attempt/Ledger 受控。**0028 / 0042 / 0043 未执行、未登记**。
- 应用角色 `gcos_app`：`rolsuper=false`、`rolbypassrls=false`。
- 缓存/队列：Redis + BullMQ。隔离 Redis `127.0.0.1:16379`。
- 对象存储：MinIO（S3 兼容），由 `MinioModule` / `file.service.ts` 处理；公开网站图片经授权代理流式返回，不暴露内部 object key。
- ClamAV：源码与队列抽象存在，但当前隔离环境无 `clamdscan` / `clamscan` / `mc` 与 Worker 容器，实际扫描 `BLOCKED`。

## 7. 身份认证

| 场景 | 凭据 | 后端守卫 | 前端注意 |
| --- | --- | --- | --- |
| 商户后台 | HttpOnly cookie `gcos_session` | `SessionGuard` + `MerchantRoleGuard` | `credentials: include`；不要自存 tenantId |
| 平台后台 | HttpOnly cookie `gcos_platform_session` | `PlatformGuard` / `CommercialPlatformGuard` | 与商户 cookie 严格隔离 |
| 买家/GUEST | buyer session + CSRF cookie | `BuyerSessionGuard` + `BuyerCsrfGuard` | 写操作需 `x-csrf-token` |
| Quote 历史 | `Authorization: Bearer <opaque>` | `@ApiBearerAuth('bearer')` | 单次凭据，不放 URL/query |
| MFA/Step-up | TOTP/recovery code | `MfaEnforcementInterceptor` + StepUpService | 商业 enforce 未授权；隔离为 shadow |

## 8. 文件上传与异步任务

- 文件上传走 `POST /files/**`，文件对象状态包括 `pending / quarantined / scanning / available / blocked / failed`。
- 扫描状态包括 `pending / scanning / clean / infected / error / skipped`。
- Outbox 状态 `PENDING / SENT / DEAD_LETTER`；最大尝试次数 3。
- 身份文件与商品文件管线保持隔离。

## 9. 当前运行约束

- 隔离 API：`NODE_ENV=development`、`MOCK_PAYMENT_ENABLED=true`、`MFA_ENFORCEMENT_MODE=shadow`、`GCOS_DB_PROFILE=development`。
- `AUTH_TOKEN_SIMULATION_DELIVERY=true` 仅用于隔离模拟令牌，不是真实邮件。
- 默认 Repository 模式仍为 `memory`（Ops/AccountLifecycle/Fulfillment/MerchantEntityBinding）；Phase24 隔离运行态对团队邀请与财务治理使用真实 PG 持久化并重启验证。
- 生产 DB、真实 Provider、真实资金、真实身份资料、生产邮件、云部署、在线 cutover、商业 MFA enforce 均未授权。
- Phase24 最终门禁 API 1009 passed / Web 269 passed / build 等全 PASS；`COMMERCIAL_RELEASE: NOT_READY`。
