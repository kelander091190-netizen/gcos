# Social 集成只读盘点 · 领域 I（前端集成）与 J（部署与运行环境）

> 任务：GCOS-CORE-SOCIAL-INTEGRATION-BASELINE-001
> 角色：social-frontend-researcher（READ_ONLY）
> 唯一权威源：`E:\AI智能\2026-11-27-22-41-29\GCOS_WORKSPACE_20261127`（bash 用 `E:/...`）
> 口径：仅静态读取源码与本地制度文件；未连接生产、未启动服务、未部署、未修改任何文件。
> 状态分类中 `IMPLEMENTED_AND_VERIFIED` 指"能力实现被本盘点的真实源码行直接核实"，**不等于运行态/生产就绪**；凡依赖未运行外部系统者标 `IMPLEMENTED_NOT_VERIFIED`；无证据一律 `UNKNOWN`。

---

## 1) 范围与方法（实际读取路径清单）

### 1.1 领域 I — 前端集成（apps/web/src 现行源码；旧 UI 已归档，未采纳）
| # | 实际读取路径 | 用途 |
|---|---|---|
| 1 | `apps/web/src/app/layout.tsx` | 根布局 |
| 2 | `apps/web/src/app/dashboard/layout.tsx` | 商户后台布局 |
| 3 | `apps/web/src/app/platform/(console)/layout.tsx` | 平台后台布局 |
| 4 | `apps/web/src/app/(buyer)/layout.tsx`、`apps/web/src/app/(marketing)/layout.tsx` | 买家/营销路由分组 |
| 5 | `apps/web/src/components/layout/ConsoleShell.tsx` | 控制台外壳（菜单渲染、工作区切换、响应式、沉浸式） |
| 6 | `apps/web/src/config/navigation.ts` | 菜单注册唯一来源 |
| 7 | `apps/web/src/middleware.ts` | 会话 Cookie 跳转守卫 |
| 8 | `apps/web/src/lib/api-client.ts` | API 传输层 / CSRF / resolveApiBase |
| 9 | `apps/web/src/lib/use-api-list.ts` | 数据列表/详情/查询 hooks |
| 10 | `apps/web/src/lib/api-endpoints.ts` | API 端点白名单（节选 1–410、374–2000 行区） |
| 11 | `apps/web/src/lib/capability.ts`、`apps/web/src/components/ui/Capability.tsx` | 能力状态标识系统 |
| 12 | `apps/web/src/lib/errors.ts` | 错误目录、权限态识别、request_id |
| 13 | `apps/web/src/components/ui/primitives.tsx`、`ResourceState.tsx`、`AsyncButton.tsx` | UI 原语/四态/写操作按钮 |
| 14 | `apps/web/src/app/dashboard/reports/page.tsx`、`apps/web/src/app/platform/(console)/system/page.tsx`（节选） | 真实页面复用范式 |
| 15 | `apps/web/src/app/globals.css`、`apps/web/tailwind.config.ts` | 主题与设计 Token |
| 16 | `apps/web/next.config.mjs`、`apps/web/package.json`、`apps/web/tsconfig.json` | 构建/脚本/依赖 |
| 17 | `docs/frontend-handoff/01_ARCHITECTURE.md`、`README.md`（节选） | 契约规则交叉核对（仅作佐证，不作为完成依据） |
| 18 | 全量 `find apps/web/src/app -type f` | 路由分组与页面清单核实 |

### 1.2 领域 J — 部署与运行环境
| # | 实际读取路径 | 用途 |
|---|---|---|
| 1 | `.env.example` | 环境变量清单 |
| 2 | `package.json`、`pnpm-workspace.yaml`、`apps/web/package.json`、`apps/api/package.json`、`apps/worker/package.json` | 脚本与依赖 |
| 3 | `infrastructure/docker/docker-compose.dev.yml`、`docker-compose.test.yml`、`docker-compose.test.secrets.yml` | 数据库/Redis/测试托管 |
| 4 | `infrastructure/docker/docker-compose.security.yml`（services 节选） | MinIO/ClamAV 托管 |
| 5 | `apps/api/src/main.ts`、`apps/api/src/config.ts` | bootstrap / CORS / ValidationPipe / prefix |
| 6 | `apps/api/src/app.module.ts` | 模块注册 |
| 7 | `apps/api/src/health/{health.controller.ts,health.service.ts,health.module.ts}` | 健康端点 |
| 8 | `apps/api/src/common/{request-id.middleware.ts,all-exceptions.filter.ts,security-headers.ts}`（节选） | 日志关联/错误信封/响应头 |
| 9 | `apps/worker/src/{main.ts,connections.ts,minio.ts}` | Worker / Redis / MinIO |
| 10 | `scripts/health-check.mjs` | 健康探针脚本 |
| 11 | `README.md` | 启动方式 |
| 12 | `I:/GCOS/BACKUP_CONFIG.json`（只读）、`docs/second-unified-implementation/GCOS_BACKUP_AND_RESTORE_VERIFICATION.md` | 备份与恢复制度 |
| 13 | `E:/AI智能/2026-11-27-22-41-29/GCOS_BACKUP_SYSTEM`（目录清单，只读） | 备份程序所在 |
| 14 | Grep：`enableCors`、`API_UPSTREAM|3102`、`process.env.*`、全仓 `social` 关键字、`Dockerfile|compose|k8s|helm|nginx|pm2` | 负向证据核实 |

---

## 2) 领域逐项能力表

### I — 前端集成

| 能力项 | 状态分类 | 源码路径:行号 | 组件名/路由/环境变量 | 证据 | 当前限制 |
|---|---|---|---|---|---|
| Next.js App Router 路由结构 | IMPLEMENTED_AND_VERIFIED | `apps/web/src/app/layout.tsx:10-20`；全量 `find app -type f` | `(buyer)/`、`(marketing)/`、`dashboard/`、`platform/(console)/`、`portal` | 根布局仅注入 globals.css 与 metadata；`page.tsx` 文件定义路由，动态段 `[slug]`/`[id]` 存在 | 契约固定 77 页（Frontend Handoff）；未运行验证 |
| 商户后台 Layout | IMPLEMENTED_AND_VERIFIED | `apps/web/src/app/dashboard/layout.tsx:1-5` | `ConsoleShell workspace="merchant"` | 直接包裹 `<ConsoleShell>`，无额外逻辑 | 无独立商户外壳文件 |
| 平台后台 Layout | IMPLEMENTED_AND_VERIFIED | `apps/web/src/app/platform/(console)/layout.tsx:1-5` | `ConsoleShell workspace="platform"` | 同上，仅 workspace 不同 | `/platform/login` 位于 console 分组之外，不套壳 |
| 买家/营销分组 | IMPLEMENTED_AND_VERIFIED | `apps/web/src/app/(buyer)/layout.tsx:9-73`；`(marketing)/layout.tsx:4-12` | BuyerLayout / MarketingLayout | 买家轻量无侧栏、可 guest 下单；营销用 SiteHeader/Footer | 与控制台完全两套视觉，不可直接互用布局 |
| 菜单注册方式 | IMPLEMENTED_AND_VERIFIED | `apps/web/src/config/navigation.ts:17-30,32-84,86-133,135-142`；`ConsoleShell.tsx:50,110-130` | `merchantNav` / `platformNav` / `siteNav`；字段 `label/href/icon/badge/cap/children` | 静态数组为唯一菜单源，`ConsoleShell` 按 `NavGroup→items` 渲染；`href` 同时用于 active 判定（`ConsoleShell.tsx:123`） | 注释 `navigation.ts:12-15` 明确"不得新增非契约路由"；`cap` 仅为元数据，**未发现任何按角色/能力过滤菜单的代码** |
| 前端权限控制（会话守卫） | PARTIAL | `apps/web/src/middleware.ts:9-30` | `gcos_session`、`gcos_platform_session`、`NEXT_PUBLIC_DEMO_MODE` | 非 Demo 模式下 `/dashboard/**`、`/platform/**` 无 Cookie 重定向到 `/login` 或 `/platform/login?next=...`；`:6` 明示"前端只读 Cookie 是否存在，权限由 API 服务端守卫裁决" | 仅存在性检查，无角色/租户判定；Cookie 签发/校验属 A 组，本盘点未核实 |
| UI 组件库 | IMPLEMENTED_AND_VERIFIED | `apps/web/src/components/ui/primitives.tsx:10-232`；`ResourceState.tsx:12-121`；`AsyncButton.tsx:11-77`；`Capability.tsx:9-108`；`components/domain/ApiTable.tsx`；`components/layout/PageHeader.tsx` | Button/Card/CardHeader/CardBody/Badge/Dot/Input/Field/Skeleton/Stat/Muted、LoadingState/ErrorState/EmptyState/PermissionDeniedState/ResourceState、AsyncButton、CapabilityBadge/CapabilityBanner/EmptyHint、ApiTable | 页面通过 `@/components/ui/*` 直接 import 复用（如 `dashboard/reports/page.tsx:4-9`） | 自研本地组件集，非 npm 组件库；无跨应用包导出 |
| 主题系统 / 设计规范 | IMPLEMENTED_AND_VERIFIED | `apps/web/tailwind.config.ts:3-66`；`apps/web/src/app/globals.css:5-23` | 品牌 `brand.500=#8b6cff`、`ink`、`surface`、`up=#f2646e`（红涨）、`down=#2dd4a8`、`--font-sans` | Token 化 Tailwind 配置 + CSS 变量；`docs/frontend-handoff/README.md:102-115` 有 12 条强制规则 | 规范文档与源码存在少量漂移（如文档提 `api-result.ts/requestApi()`，现行源码为 `api-client.ts/apiRequest()`），以源码为准 |
| API Client | IMPLEMENTED_AND_VERIFIED | `apps/web/src/lib/api-client.ts:32-56,69-135,138-194` | `API_BASE=/api/v1`、`credentials:'include'`、`cache:'no-store'`、`API_UPSTREAM`、`NEXT_PUBLIC_API_BASE`、`NEXT_PUBLIC_DEMO_MODE`、`MAX_API_RETRIES=3`、`csrfHeaders()`/`buyerCsrfHeaders()` | 统一返回 `ApiResult<T>`，4xx 不重试、5xx/429/网络最多 3 次；`resolveApiBase()` 浏览器保持同源相对路径以透传 httpOnly Cookie，RSC 用 `API_UPSTREAM` 绝对地址 | 写操作需调用方显式带 `csrfHeaders()`；Demo 模式仅显式 `NEXT_PUBLIC_DEMO_MODE=true` 生效 |
| 状态管理 | IMPLEMENTED_AND_VERIFIED（仅本地状态） | `apps/web/src/lib/use-api-list.ts:47-182,189-254` | `useApiList` / `useApiDetail` / `useApiPostDetail`（`loading/error/empty/ready` 四态） | 使用 React `useState/useRef/useCallback`；`package.json` 无 Redux/Zustand/MobX | 无全局状态层；跨页共享需自行设计 |
| 错误处理 | IMPLEMENTED_AND_VERIFIED | `apps/web/src/lib/errors.ts:37-183`；`api-client.ts:58-125`；`ResourceState.tsx:25-53` | `ERROR_CATALOG`、`TRANSPORT_ERRORS`、`isPermissionDenied()`、`describeError()`、`request_id` | 错误按 20 类目录呈现并展示 `request_id`；`HTTP_401/403`、`TENANT_ACCESS_DENIED` 等映射为权限态且不伪装空数据 | 未知码走 `UNKNOWN_ERROR`，不猜测 |
| 响应式规范 | PARTIAL | `ConsoleShell.tsx:57-63,149-178,183-249`；`tailwind.config.ts`；`apps/web/src/lib/w3/responsive.ts` | `md:flex`、`sm:flex`、`lg:block`、移动侧栏遮罩、W3 沉浸式 `h-screen overflow-hidden` | 控制台侧栏 `md` 以下隐藏并提供移动抽屉；W3 编辑器隐藏外壳让位画布 | 未找到独立的响应式设计规范文档，仅有实现层断点 |
| Social 原生菜单模块（商户/平台） | NOT_IMPLEMENTED | `config/navigation.ts:32-142`（无 Social 项）；`api-endpoints.ts` 无 social tag；全仓 `social` 命中仅 W3 `social_links` 区块与站点 SEO `socialLinks` | 无 | 全量路由/菜单/端点中均无 Social 业务模块；`social_links` 只是建站区块（如 `apps/api/src/website/block-registry.ts:335`） | 需按契约变更流程新增，见第 3/4 节 |
| 独立路由模块支持（动态注册/插件式） | NOT_IMPLEMENTED | `config/navigation.ts:11-15`；`ConsoleShell.tsx:20-27`（硬编码 `workspaceMeta`） | 无 | 菜单为编译期静态数组；无插件发现/动态路由注册代码；新增顶层路由会脱离 middleware 的 `/dashboard|/platform` matcher | 若 Social 独立顶层路由（如 `/social/**`），`middleware.ts:28-30` 不匹配，需自行补会话守卫 |
| 独立前端包支持（微前端/Module Federation） | NOT_IMPLEMENTED | `apps/web/package.json:13-35`；`docs/frontend-handoff/README.md:104` | 无 | 依赖中无 module federation / 微前端框架；强制规则 1 禁止以 React18/Vite 作正式运行时 | 采用独立包将偏离现行运行时与同源 Cookie 链路 |
| 同应用内独立业务模块可行性 | IMPLEMENTED_AND_VERIFIED（存在既有范式） | `nav.ts:135-142`；`ConsoleShell.tsx:43,53,249`；`app/dashboard/website/**` | `siteNav` / 沉浸式路由 `/dashboard/website/editor/*` | W3 作为独立业务模块嵌在商户后台：独立子导航 + 独立外壳行为 + 独立 lib/w3 目录，但仍在同一 Next 应用与 ConsoleShell 内 | 证明"同应用内独立模块"是本项目已采用的方式 |
| 租户与权限一致性（前端侧） | PARTIAL | `docs/frontend-handoff/README.md:108-110`；`api-client.ts:173-189`；`errors.ts:161-174`；`api-endpoints.ts:91-94` | `csrfHeaders`、错误码 `TENANT_ACCESS_DENIED`、端点白名单 | 前端不信任客户端 `tenantId`；权限最终由后端 Guard + RLS 执行（文档规则 5/6 与 middleware 注释一致） | 服务端 RLS/Guard 的实际强度属 A/C/D 组范围，本盘点未核实，不能据此宣称一致 |

### J — 部署与运行环境

| 能力项 | 状态分类 | 源码路径:行号 | 组件名/路由/环境变量 | 证据 | 当前限制 |
|---|---|---|---|---|---|
| Next.js 部署方式 | PARTIAL | `apps/web/package.json:5-11`；`apps/web/next.config.mjs:2-10` | `dev/start/build/typecheck/lint/test`；`WEB_PORT`、`NEXT_DIST_DIR`、`API_UPSTREAM` | `next start -p ${WEB_PORT:-3000}`；`rewrites()/api/:path* → ${API_UPSTREAM}/api/:path*` | 无 Web 容器化；构建期 `API_UPSTREAM` 必须显式设置，否则固化默认值（文档 `docs/frontend-handoff/01_ARCHITECTURE.md:46`） |
| NestJS 部署方式 | PARTIAL | `apps/api/package.json:5-12`；`apps/api/src/main.ts:12-55`；`apps/api/src/config.ts:19-36` | `start=node dist/main.js`；`API_PORT`、`API_PREFIX`、`API_VERSION`、`NODE_ENV`、`RATE_LIMIT_KEY_SECRET` | bootstrap 设置 securityHeaders/cookieParser/trust proxy/global prefix/ValidationPipe/AllExceptionsFilter/Swagger(`/api/v1/docs`)/listen | 无 API 容器化；`RATE_LIMIT_KEY_SECRET` 缺失会 fail startup |
| CORS 契约 | NOT_IMPLEMENTED | `apps/api/src/main.ts:12-55`（全量 grep `enableCors`/`cors:` 零命中） | 无 CORS 配置 | API 未调用 `enableCors()`；前端通过同源 rewrite 规避跨域 | **独立域名的 Social 前端无法直接调用 Core API**；需新增显式 CORS（允许凭证 + 精确白名单）或保持同源代理 |
| Docker / Compose | PARTIAL | `infrastructure/docker/docker-compose.dev.yml:1-41`；`docker-compose.test.yml:1-56`；`docker-compose.test.secrets.yml:1-66`；`docker-compose.security.yml:11-65` | postgres:16.6-alpine、redis:7.4-alpine、minio/minio + minio/mc、clamav/clamav:1.4 | 仅基础设施 compose（含 healthcheck、命名卷、隔离网络、Docker secrets） | 全仓**无 Dockerfile**（apps/web、apps/api、apps/worker 均无）；无 web/api/worker 应用镜像；无生产 compose |
| 数据库 | IMPLEMENTED_NOT_VERIFIED | `.env.example:16-21`；`infrastructure/db/0001..0055_*.sql`；`apps/api/src/app.module.ts:8,43` | `POSTGRES_*`、`APP_DB_*`、`TEST_DATABASE_URL`（fail-closed `/gcos_test`） | compose 启动 PG16；Migration 文件至 0055；`DatabaseModule` 注册 | 本盘点未连接 DB；`docs/frontend-handoff/01_ARCHITECTURE.md:75` 记载 0028/0042/0043 未执行/未登记；生产数据未纳入备份（见下） |
| Redis / 队列 | IMPLEMENTED_NOT_VERIFIED | `docker-compose.dev.yml:23-37`；`apps/worker/src/connections.ts:4-15`；`apps/worker/src/main.ts:3-27` | `REDIS_HOST/PORT`、`WORKER_CONCURRENCY`、`SCAN_JOB_ATTEMPTS`、`NOTIFICATION_RELAY_ENABLED` | Redis 7.4 compose + ioredis/BullMQ；Worker 有 start/close 与 relay 开关 | 健康端点不检查 Redis（见健康行）；relay 默认关闭 |
| MinIO | IMPLEMENTED_NOT_VERIFIED | `docker-compose.security.yml:11-44`；`apps/worker/src/minio.ts:4-19`；`.env.example:61-68` | `MINIO_ENDPOINT/PORT/USE_SSL/ROOT_USER/ROOT_PASSWORD/BUCKET` | compose 含 minio + mc 初始化（开启 bucket versioning）；S3 SDK 从 env 读凭证 | 未运行验证；bucket 私有、凭证仅 env，仓库无真实密钥 |
| Worker | IMPLEMENTED_NOT_VERIFIED | `apps/worker/package.json:5-12`；`apps/worker/src/main.ts:6-26` | `dev/start/build`；`GCOS_P9_RELAY_INTERVAL_MS` | 日志声明 health + file-scan + notification-relay 三类；SIGTERM/SIGINT 优雅关闭 | 真实派发未核实；relay 为 opt-in |
| 环境变量契约 | PARTIAL | `.env.example:1-89`；`apps/web/src/lib/api-client.ts:32-33,49`；`apps/web/next.config.mjs:2`；`apps/api/src/config.ts:20-35`；`apps/web/src/middleware.ts:13` | 见第 5 节对齐清单 | 变量集中在 `.env.example`，含 NOOP/mock 显式声明（`:39-55`） | **漂移**：`.env.example:14` 写 `NEXT_PUBLIC_API_BASE_URL`，源码实际读 `NEXT_PUBLIC_API_BASE`/`API_UPSTREAM`；`.env.example` 无 `API_UPSTREAM`，其默认值 `127.0.0.1:3102` 与 `API_PORT=3001` 不一致 |
| 日志与关联 ID | IMPLEMENTED_NOT_VERIFIED | `apps/api/src/common/request-id.middleware.ts:31-57`；`all-exceptions.filter.ts:48`；`apps/worker/src/main.ts:5-6` | `x-request-id`、`x-idempotency-key`、`Logger` | 全路由注入关联 ID 并回写响应头；未处理异常记 Logger | 无集中式日志系统；`x-request-id` 明确不作幂等键 |
| 监控 / 指标 / 告警 | NOT_IMPLEMENTED | `apps/web/src/app/platform/(console)/system/page.tsx:1-40`；各 `package.json` 依赖表 | 无 | 系统运维页明确标注 `NOOP / INTERNAL_SIMULATION`，示例指标"未接真实探针" | 无 Prometheus/Grafana/OpenTelemetry；不可作为健康证明 |
| 健康检查 | PARTIAL | `apps/api/src/health/health.controller.ts:11-21`；`health.service.ts:13-30`；`scripts/health-check.mjs:6-19`；`api-endpoints.ts:91-94` | `GET /health/live`、`GET /health/ready` | live 恒 `ok:true`；ready 返回 `dependencies:{ database:'skipped', redis:'skipped' }` 且注释 `:4-7` 说明无业务表/迁移时不宣称真实连接 | **ready 未做真实依赖探测**；health-check 脚本仅探测 live |
| 备份 / 恢复制度 | PARTIAL | `I:/GCOS/BACKUP_CONFIG.json:1-102`；`docs/second-unified-implementation/GCOS_BACKUP_AND_RESTORE_VERIFICATION.md:19-119`；`E:/.../GCOS_BACKUP_SYSTEM`（目录） | `mode=RUNNABLE_RECOVERY_MIRROR`、`retention=1`、`hashAlgorithm=SHA256`、`sourceRoot=E:...`、`backupRoot=I:\GCOS` | 制度文件与备份程序存在；历史记录有 CRC + 12/12 恢复抽样 PASS、非破坏性 | 仅**源码/文档镜像**；`:98-99` 明示不含真实密钥、不含生产数据库数据；`:107` 全量恢复演练 NOT_RUN；本盘点未执行备份/恢复 |

---

## 3) 关键问题逐条回答

**Q1. Social 最终如何作为 GCOS 原生菜单模块出现？**
以现有源码唯一可行路径：① 在 `apps/web/src/config/navigation.ts` 的 `merchantNav` 或 `platformNav` 增加一个 `NavGroup`（字段 `title`/`items`，每项 `label`/`href`/`icon`/可选 `badge`/`cap`，见 `:17-30`）；② 在 `app/dashboard/social/**` 或 `app/platform/(console)/social/**` 新增 `page.tsx`，自动继承对应 `layout.tsx` 的 `ConsoleShell`；③ 在 `apps/web/src/lib/api-endpoints.ts` 登记 Social 端点白名单；④ 如需要状态标识，在 `lib/capability.ts` 增加对应 `CAPABILITY` 项并在导航 `cap` 引用。注意 `navigation.ts:12-15` 要求"不得新增非契约路由"——新增原生菜单属于契约变更，必须先更新 02_ROUTE_AND_PAGE_MANIFEST.csv / 08_PAGE_API_MAPPING.csv 等契约材料（属团队决策，本盘点不代做）。

**Q2. 是否支持独立路由模块？**
部分支持但不完整：App Router 可在 `app/` 下新增任意路由分组（源码已用 `(buyer)`、`(marketing)`、`(console)`）；但**不存在插件式/动态路由注册**（`ConsoleShell.tsx:20-27` 的 `workspaceMeta` 为硬编码，`navigation.ts` 为静态数组）。若 Social 采用 `/social/**` 顶层独立路由，`middleware.ts:28-30` 的 matcher 不覆盖，将失去统一会话跳转保护，需自建同等守卫——与现有代码模式不符。

**Q3. 可否采用独立前端包？**
当前源码**不支持**（NOT_IMPLEMENTED）：`apps/web/package.json:13-35` 无微前端/Module Federation 依赖；`docs/frontend-handoff/README.md:104` 强制规则禁止以 React18/Vite 作正式运行时；且跨域独立包会触发 Q6 的 CORS/二次登录问题（`main.ts` 无 `enableCors`）。结论：技术上需新增大量基础设施，且偏离现有契约，不建议；是否允许属 UNKNOWN（需决策）。

**Q4. 可否采用同一前端应用内的独立业务模块？**
**可以，且最符合现有代码**（IMPLEMENTED_AND_VERIFIED 的既有范式）：W3 建站即如此——独立子导航 `siteNav`（`navigation.ts:135-142`）+ 独立外壳行为（`ConsoleShell.tsx:43` 沉浸式隐藏顶栏/侧栏）+ 独立 `lib/w3/*`、`components/w3/*` 目录，但仍在同一 Next 应用、同一 `ConsoleShell`、同一同源 API 链路内。Social 可复制该形态：`app/dashboard/social/**` + `config` 新增分组 + `lib/social/*` + `components/social/*`。

**Q5. 如何复用 GCOS UI 组件？**
页面级直接 import：`@/components/layout/PageHeader`、`@/components/ui/primitives`（Button/Card/Badge/Stat 等）、`@/components/ui/Capability`（CapabilityBanner/CapabilityBadge）、`@/components/ui/ResourceState`、`@/components/ui/AsyncButton`、`@/components/domain/ApiTable`，数据层用 `@/lib/use-api-list` 与 `@/lib/api-client`，错误用 `@/lib/errors`。实证见 `apps/web/src/app/dashboard/reports/page.tsx:4-9,23-61`。这些组件均为源码内本地模块，无跨包导出，因此独立前端包无法直接复用（需抽包，属新增工作）。

**Q6. 如何保证不出现第二次登录？**
机制已实现：浏览器请求始终走相对路径 `/api/v1/**`（`api-client.ts:32,72-77`），Next.js `rewrites()` 将其同源代理到 `API_UPSTREAM`（`next.config.mjs:7-9`），`credentials:'include'` 自动携带 httpOnly 会话 Cookie（`gcos_session` / `gcos_platform_session`，`middleware.ts:9-10`）；`middleware.ts:20-25` 仅在 Cookie 缺失时重定向登录，Social 页面若置于 `/dashboard`、`/platform` 下即自动复用该守卫。因此**同应用模块天然不产生第二次登录**；若改为独立域名前端，则必须新增 CORS（允许凭证 + 精确 Origin 白名单）与跨站 Cookie（SameSite/域共享）契约，当前源码对此为 NOT_IMPLEMENTED。Cookie 的签发/续期/登出属 A 组（身份）范围，本盘点未核实，标 UNKNOWN。

**Q7. 如何保证租户和权限一致？**
前端侧原则是"只做 UI 收敛，不信任客户端 tenantId"（`docs/frontend-handoff/README.md:108-110`），权限态通过 `errors.ts:161-174` 的 `isPermissionDenied()` + `ResourceState.PermissionDeniedState`（`ResourceState.tsx:66-98`）呈现；写操作 CSRF 双提交（`api-client.ts:173-189`）。Social 后端必须接入 Core 同一 `DATABASE_POOL` + `withTenant()`/RLS 与既有 Guard（`app.module.ts` 各模块），并登记端点 operationId，才能继承租户/权限边界。服务端实现强度不在本 I/J 域，UNKNOWN（待 A/C/D 组结论）。

**Q8. 哪种集成方式最符合现有代码？**
**同一 Next 应用内的独立业务模块**（置于商户后台 `/dashboard/social/**`，平台治理页置于 `/platform/(console)/social/**`）：沿用 ConsoleShell 外壳、静态菜单注册、UI 原语、同源 API/CSRF、会话中间件、能力状态标识，零新增运行时与跨域契约。独立前端包/独立顶层路由均需新增未存在的机制，风险与成本显著更高。

---

## 4) 前端嵌入方案的真实源码依据与推荐（独立包 vs 同应用业务模块）

| 维度 | 独立前端包 | 同应用内独立业务模块（推荐） |
|---|---|---|
| 路由/布局 | 无现成入口；需自建 App Router 或 Vite（`docs/frontend-handoff/README.md:104` 禁止 Vite 作正式运行时） | `app/dashboard/layout.tsx:1-5` / `app/platform/(console)/layout.tsx:1-5` 直接继承 Shell |
| 菜单 | 无法写入 `navigation.ts`（静态数组、跨包不可见，`navigation.ts:32-142`） | 在 `merchantNav`/`platformNav` 增 `NavGroup`，契约更新后生效 |
| UI 组件复用 | 组件为本地 `@/components/ui/*`，无包导出；需抽包（`primitives.tsx:10-232`） | 直接 import，实证 `dashboard/reports/page.tsx:4-9` |
| API/会话 | 跨域需 CORS + 跨站 Cookie；`main.ts` 无 `enableCors()` → BLOCKED | 同源 rewrite（`next.config.mjs:7-9`）+ `credentials:'include'` + httpOnly Cookie → 无二次登录 |
| 租户/权限 | 前端独立守卫易漂移；服务端 RLS/Guard 仍需复用 | 由 Core API 统一裁决（`middleware.ts:6` 注释 + `README.md:108-110`） |
| 既有范式 | 无 | W3：`siteNav`（`navigation.ts:135-142`）+ 沉浸式 Shell（`ConsoleShell.tsx:43`）已验证为可行形态 |

**推荐**：Social 以"同应用业务模块"落地；开发期可在 `lib/social/*`、`components/social/*` 内保持独立目录以降低耦合，最终通过 `navigation.ts` 注册为原生菜单、通过 `api-endpoints.ts` 登记端点。独立包仅在团队正式批准契约变更并抽离 `@gcos/ui` 包后再评估（当前 UNKNOWN）。

---

## 5) 部署对齐清单与 UNKNOWN 清单

### 5.1 Social 独立开发 / 独立测试 / 最终接入 Core 的推荐路径（基于现有真实设施）
1. **独立开发**：后端在 `apps/api/src/` 新增 Social 模块并按 `app.module.ts:39-74` 注册；前端在 `apps/web/src/app/dashboard/social/**` 开发并复用 Shell/UI；使用**隔离** PG（参照 `docker-compose.test.yml` 的固定库名 `gcos_test` + fail-closed `TEST_*` 变量）、独立 Redis DB/队列前缀、独立 MinIO bucket；严禁连接生产。
2. **独立测试**：用现有 `RUN_DB_TESTS=1/RUN_S3_TESTS=1/RUN_SCAN_TESTS=1` 与 `TEST_DATABASE_URL`（`.env.example:79-89`）做真实集成门禁；Web 构建显式设置 `API_UPSTREAM`（`docs/frontend-handoff/01_ARCHITECTURE.md:46`）；健康预检用 `scripts/health-check.mjs` 指向 `/api/v1/health/live`。Mock/Memory/NOOP 一律如实标注（`capability.ts:13-20`）。
3. **最终接入**：端点写入 `api-endpoints.ts` 白名单并登记 operationId；菜单写入 `navigation.ts`；必要时 `capability.ts` 增状态项；保持 `/dashboard`、`/platform` 路由前缀以复用 `middleware.ts` 会话守卫；不引入新域名前端（避免 CORS 改造）。

### 5.2 必须对齐的环境变量 / 契约
- **前端**：`API_UPSTREAM`（构建期必填，指向 Core API）、`NEXT_PUBLIC_API_BASE`（默认 `/api/v1`）、`NEXT_PUBLIC_DEMO_MODE`（生产必须非 `true`）、`WEB_PORT`、`NEXT_DIST_DIR`。注意 `.env.example:14` 的 `NEXT_PUBLIC_API_BASE_URL` 在源码中未被读取，属漂移项。
- **API**：`API_PORT`（`.env.example:5` 为 3001，隔离 E2E 常用 3102，必须与 `API_UPSTREAM` 一致）、`API_PREFIX=api/v1`、`API_VERSION`、`NODE_ENV`、`RATE_LIMIT_KEY_SECRET`（缺失即启动失败，`config.ts:25-27`）。
- **基础设施**：`POSTGRES_*`、`APP_DB_*`、`TEST_DATABASE_URL`、`REDIS_HOST/PORT`、`MINIO_*`、`CLAMAV_*`、`SCAN_*`、`WORKER_CONCURRENCY`、`NOTIFICATION_RELAY_ENABLED`、`MOCK_PAYMENT_ENABLED=false`、`PROVIDER_MODE=mock`。
- **健康端点**：`GET /api/v1/health/live`（脚本已用）与 `GET /api/v1/health/ready`；Social 若要真实就绪，必须补齐 ready 的 DB/Redis 依赖检查（当前 `health.service.ts:28` 为 `skipped`），否则不得宣称生产健康。
- **CORS 契约**：当前无 `enableCors()`；若坚持独立域前端，须新增显式凭证 CORS 与 Cookie SameSite/域策略并做安全审查；本盘点不建议。
- **错误/可观测**：Social 错误码须纳入 `ERROR_CATALOG`，响应保留 `request_id`（`request-id.middleware.ts:36`），写请求带 `x-csrf-token`（`api-client.ts:174-189`）。

### 5.3 UNKNOWN / 阻塞清单
| 项 | 分类 | 原因 |
|---|---|---|
| Social 业务菜单/路由/API/Capability 是否已在 Core 存在 | NOT_IMPLEMENTED（已核实不存在） | 全仓 `social` 命中仅 W3 `social_links` 与站点 `socialLinks` |
| Social Cookie 签发/租户绑定/权限位细节 | UNKNOWN | 属 A/C 组，本 I/J 域未核实 |
| 服务端 RLS/Guard 实际隔离强度 | UNKNOWN | 属 A/C/D 组 |
| 独立前端包是否被批准 | UNKNOWN | 需契约/架构决策；现行代码与强制规则不支持 |
| 生产部署形态（容器编排、反向代理、TLS、域名） | UNKNOWN | 全仓无 Dockerfile / k8s / helm / nginx / pm2 配置 |
| 监控/告警/集中日志 | NOT_IMPLEMENTED | 依赖表无相关库，系统页为 NOOP 示例 |
| `/health/ready` 真实依赖检查 | NOT_IMPLEMENTED | `health.service.ts:28` 明示 skipped |
| 生产数据库备份与全量恢复演练 | NOT_IMPLEMENTED / UNKNOWN | `GCOS_BACKUP_AND_RESTORE_VERIFICATION.md:98-99,107` 明示不含生产数据、未做全量演练 |
| 真实 Provider / 资金 / 邮件投递 | BLOCKED_EXTERNAL | `.env.example:57-59` 与 `capability.ts:94-99,173-184` 明示 mock/未授权（供 J 环境对齐参考） |
| 实际部署环境 `API_UPSTREAM` 取值 | UNKNOWN | 文档记载隔离 E2E 用 3102，`.env.example` 用 3001，需部署时统一 |

**一句话结论**：Core 前端已具备"同应用内独立业务模块 + 静态原生菜单注册 + 同源会话/API/UI 复用"的完整可复用链路，Social 以此方式接入最符合现有源码；独立前端包与顶层独立路由缺乏现成机制且会触发 CORS/二次登录风险；部署侧仅有基础设施 compose 与源码镜像备份，应用容器化、真实健康依赖检查、监控与生产数据备份均为未实现/UNKNOWN。
