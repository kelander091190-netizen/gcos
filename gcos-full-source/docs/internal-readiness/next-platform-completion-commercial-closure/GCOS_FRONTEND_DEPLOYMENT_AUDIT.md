# GCOS 全站前端与部署只读审计

- 任务：`GCOS-NEXT-PLATFORM-COMPLETION-AND-COMMERCIAL-CLOSURE-001`
- 角色：social-frontend-researcher · 性质：**严格 READ_ONLY**（不改任何源码/Migration/配置/DB；不做 Git；不写 I 盘；不连生产/不部署；仅写本报告）
- 唯一权威源：`E:\AI智能\2026-11-27-22-41-29\GCOS_WORKSPACE_20261127`（bash 用 `E:/...`）；以当前 `apps/web/src`（新版 ConsoleShell/Tailwind）为准，旧 UI 归档不采信。
- 状态词：`IMPLEMENTED` / `PARTIALLY_IMPLEMENTED` / `NOT_IMPLEMENTED` / `BLOCKED_EXTERNAL` / `BLOCKED_AUTH`。`PROPOSED` 为建议未实现。
- 证据口径：静态源码逐文件读取 + 全仓 grep/find；构建退出码与官方首页哈希为**引用上一轮真实证据并注明日期**，本轮未重跑、未连生产。

---

## 0) 状态计数（本报告逐项判定）

| 状态 | 项数 |
|---|---|
| IMPLEMENTED | 25 |
| PARTIALLY_IMPLEMENTED | 7 |
| NOT_IMPLEMENTED | 2 |
| BLOCKED_EXTERNAL | 1 |
| BLOCKED_AUTH | 0 |
| **合计** | **35** |

---

## 1) 前端 API 配置

| # | 核验项 | 状态 | 源码位置 | 证据与说明 |
|---|---|---|---|---|
| 1.1 | 统一 `/api/v1` 前缀 | IMPLEMENTED | `apps/web/src/lib/api-client.ts:32`（`API_BASE = process.env.NEXT_PUBLIC_API_BASE ?? '/api/v1'`）；`apps/web/next.config.mjs:7-9`；`apps/api/src/main.ts:24`（`app.setGlobalPrefix(config.prefix)`）；`apps/api/src/config.ts:24`（`API_PREFIX` 默认 `api/v1`） | 浏览器相对 base + Next rewrite `/api/:path*` → `${API_UPSTREAM}/api/:path*`；服务端与后端前缀一致 |
| 1.2 | `API_UPSTREAM` / `NEXT_PUBLIC_API_BASE` 双运行时解析 | IMPLEMENTED | `api-client.ts:47-56`（`resolveApiBase()`）；`next.config.mjs:2`；公开追踪页另有独立 `resolveApiBase()` `app/t/[slug]/page.tsx:26-34` | 浏览器保持相对路径以透传 httpOnly Cookie；RSC/服务端用 `API_UPSTREAM` 绝对地址；无 upstream 时 fail-closed（NETWORK_ERROR），不伪造数据。公开页无 Cookie 透传（见 1.6） |
| 1.3 | `credentials:'include'` | IMPLEMENTED | `api-client.ts:72-77`（fetch 选项含 `credentials:'include'`） | 所有经 api-client 的同源请求自动带会话 Cookie；公开端点用同一 client 但服务端无会话可带（后端 Guard 决定） |
| 1.4 | `cache:'no-store'` | IMPLEMENTED | `api-client.ts:75`；`app/t/[slug]/page.tsx:42`；公开页 `app/(buyer)/s/[slug]/page.tsx:11`、`w/[slug]/page.tsx:10` 均 `export const dynamic='force-dynamic'` | 统一禁用缓存；公开追踪页显式 `cache:'no-store'` + `revalidate=0` |
| 1.5 | `request_id` 在 UI 可见 | IMPLEMENTED | `app/(buyer)/s/[slug]/page.tsx:42`、`checkout/[slug]/[productId]/page.tsx:34`、`order/[orderNo]/page.tsx:234`、`w/[slug]/page.tsx:54`、`lib/errors.ts:176-183`；`components/ui/ResourceState.tsx:41-43`（`request_id:` 展示） | 错误态普遍展示 code + request_id；api-client 保留服务端 `request_id`（`:112-118`、`:138`），裸对象端点补 `request_id:'server'`（非服务端真值时如实标 server） |
| 1.6 | 公开 `/t/[slug]` 匿名、无凭据/无后台 bundle | IMPLEMENTED | `app/t/[slug]/page.tsx:8-24,36-64,77-105`；`lib/public-tracking.ts:14-120`；`docs/internal-readiness/next-platform-security-commerce-media/PUBLIC_SURFACE_REGRESSION_REPORT.md:70-85`（2026-12-16 证据） | 服务端 fetch 仅 `cache:'no-store'` + accept JSON，**无 credentials/Cookie 透传**；只取 `destination_path` 等 4 键；slug 正则 `^[0-9a-z]{10}$`；跳转目标白名单拒绝 scheme/`//`/`..`/查询串；不渲染 id/tenant/lead/order；错误态不显示 request_id/内部原因；不引入 MediaKit/PageHeader/dashboard 组件 |
| 1.7 | 统一 ApiResult 信封与裸对象兼容 | IMPLEMENTED | `api-client.ts:13-29,104-151` | 新控制器 `{ok:true,data,request_id}` 原样返回；历史买家裸对象包装成 `{ok:true,data:raw,request_id:'server'}`；失败接受两种错误信封形状，保留语义码不退化成 HTTP_<status> |
| 1.8 | CSRF 双提交 | IMPLEMENTED | `api-client.ts:198-214`（`csrfHeaders` 读 `gcos_csrf`、`buyerCsrfHeaders` 读 `gcos_buyer_csrf`） | 商户与买家分离，写请求需调用方显式传入；`x-csrf-token` 头回传 |
| 1.9 | 5xx/网络重试、4xx 不重试 | IMPLEMENTED | `api-client.ts:35-36,153-169`（`shouldRetry`/`apiGetWithRetry`，最多 3 次） | 只读请求重试；写操作不经重试入口 |
| 1.10 | `.env.example` 中 `NEXT_PUBLIC_API_BASE_URL` 与源码不一致 | PARTIALLY_IMPLEMENTED | `.env.example:14`（`NEXT_PUBLIC_API_BASE_URL=http://localhost:3001/api/v1`）；`api-client.ts:32`（实际读 `NEXT_PUBLIC_API_BASE`）；`next.config.mjs:2`（`API_UPSTREAM` 默认 `http://127.0.0.1:3102`） | 样例变量名不被前端源码读取；默认 upstream(3102) 与样例 API_PORT(3001) 不一致；隔离构建必须显式设置 `API_UPSTREAM`（`docs/frontend-handoff/01_ARCHITECTURE.md:46`）。不影响源码正确性，但易导致误配 |

## 2) 旧 API 地址 / 静态假数据 / 无效果按钮 / 旧 UI 残留

| # | 核验项 | 状态 | 源码位置 | 证据与说明 |
|---|---|---|---|---|
| 2.1 | 旧 API 地址 / axios / 旧 env 变量 | IMPLEMENTED（无残留） | 全仓 grep `apps/web/src`：`NEXT_PUBLIC_API_BASE_URL|axios|baseURL|API_URL` **0 命中**；字面 URL 仅 `lib/w3/demo.ts:210` 的 `https://example.com/...`（演示区块数据，非 API 地址） | 所有 API 访问走 `api-client.ts:72` 与 `app/t/[slug]/page.tsx:40` 两处 fetch；无硬编码外部 API 主机 |
| 2.2 | `lib/mock-data.ts` 是否被活跃页面引用 | IMPLEMENTED（无引用） | `apps/web/src/lib/mock-data.ts` 存在（6,658 B）；全仓 grep `from '...mock-data'`（排除测试）**0 命中**；`app/dashboard/products/[id]/edit/page.tsx:45`、`app/platform/(console)/page.tsx:6` 注释明示"不再读 lib/mock-data/原用 mock-data 已替换" | mock 数据文件遗留但未进入任何页面渲染路径；不构成假数据展示 |
| 2.3 | W3 演示站点回落边界 | IMPLEMENTED | `app/(buyer)/w/[slug]/page.tsx:11-56`；`components/w3/PublicSite.tsx:177`（`demoData()`） | 仅当 slug === `DEMO_SITE.slug` 且真实接口失败时回落演示内容；其它 slug 一律错误态 + request_id，"不展示任何替代内容"；不冒充真实站点 |
| 2.4 | 无效果按钮 | PARTIALLY_IMPLEMENTED | 全量扫描 51 个 `<button>`：7 个无直接 onClick/submit（`dashboard/page.tsx:102,207`、`dashboard/orders/page.tsx:174`、`dashboard/website/page.tsx:91`、`platform/(console)/page.tsx:91,119,153`） | 逐个核实：7 个均被 `<Link href=...>` 包裹（如 `dashboard/page.tsx:99-103`、orders:172-176、website:90-94、platform:149-155），点击可导航，**非无效果按钮**；其余 44 个均有 onClick/type=submit/form onSubmit。标注 PARTIAL 仅因无法在只读静态审计中对全部按钮做浏览器交互验证 |
| 2.5 | 旧 UI 残留（新版后台为 apps/web/src） | IMPLEMENTED（无残留） | `apps/web/src/app` 为唯一 App Router 源（115 个 page.tsx）；`apps/web/tsconfig.json:31-60` include 仅 `**/*.ts(x)` + 指定 `.next-*` 类型目录；无 `legacy`/`old`/`archive` 源目录参与编译 | 大量 `.next-*` 历史构建产物目录存在但不参与源码编译（`tsconfig.json:57-60` exclude `.next*`）；非旧 UI 源码残留 |
| 2.6 | 平台/系统页静态示例值 | PARTIALLY_IMPLEMENTED | `app/platform/(console)/system/page.tsx:1-40`：4 个 `Stat` 标 `(NOOP)`、值"示例 0.3%/示例 24/示例 健康/示例 通过"、`CapabilityBanner cap="OPS"`、`lib/capability.ts:76-81,192-197`（RUNTIME/OPS=`NOOP`） | 明确标注 NOOP/INTERNAL_SIMULATION、"未接真实探针·不代表已验证"；不充当健康证明，但属于静态示例值，不能计为真实运维能力 |
| 2.7 | 契约外页面注释与死链清理 | IMPLEMENTED | `app/platform/(console)/page.tsx:6-9` 注释：原 mock-data 与硬编码 Stat 已替换；原 "Trust 案件待分流/进入裁决台" 指向死链 `/platform/trust` 已移除；`navigation.ts:11-15` 禁非契约路由 | 无需二次登录、无死链入口残留在页面清单内 |

## 3) 客户端权威计算

| # | 核验项 | 状态 | 源码位置 | 证据与说明 |
|---|---|---|---|---|
| 3.1 | 金额只展示服务端值、不客户端计算 | IMPLEMENTED | `lib/utils.ts:9-19`（`formatMoney` 委托 `@gcos/shared presentMoney`，整数 minor + ISO 币种，小数位按 USD=2/JPY=0/KWD=3）；`app/(buyer)/s/[slug]/page.tsx:14-27`（优先 `display_amount`，回落 presentMoney，不可用显示"价格未提供"）；`docs/frontend-handoff/README.md:107` | 全仓 grep 客户端 `calculateTotal/computeTotal/reduce(*amount)` **0 命中**；仅 `components/media/MediaKit.tsx:105,120` 与 `lib/media-format.ts:139` 做展示型百分比（非金额权威） |
| 3.2 | 客户端不决定租户身份 | PARTIALLY_IMPLEMENTED | `app/dashboard/settings/profile/page.tsx:12,39`（`tenant_id` 仅展示服务端返回值）；`app/platform/(console)/disputes/[id]/page.tsx:16,55`、`components/domain/ReconciliationDifferencesPanel.tsx:48-54`（平台侧显式 tenantId 输入作为查询过滤参数）；`docs/frontend-handoff/README.md:109-110` | 契约禁止信任客户端 tenantId；商户侧仅展示、平台侧输入用于带作用域查询（由服务端裁决授权）。标 PARTIAL 因为存在客户端输入 tenantId 的表单入口，须依赖服务端 RLS/Guard 保证不越权；只读审计未验证这些端点的服务端校验强度 |
| 3.3 | 客户端不决定买家信任/支付状态 | PARTIALLY_IMPLEMENTED | `app/(buyer)/library/page.tsx:79,86,142,158`、`order/[orderNo]/page.tsx:68,318,350`、`orders/page.tsx:38,216`（支付成功仅服务端状态 + "不等于商户已收到款项"）；`components/domain/TransactionLedgerView.tsx:243`（前端不判断支付成功）；`components/buyer/PayPanel.tsx:277`（未配置后端时显示连接失败而非支付成功）；**但** `app/dashboard/orders/page.tsx:51` 用 `String(r.status ?? "PAID").toUpperCase()` | 买家侧信任文案总体正确、fail-closed；但商户订单列表 map 在服务端 `status` 缺失时默认 `PAID`（绿标"已支付"），`dashboard/page.tsx:54` 则用 `r.status === "paid" ? "PAID" : "PENDING_PAYMENT"`（缺失默认待付款）。前者把未知状态当作已支付展示，属客户端信任状态假设，建议改为 UNKNOWN/未知（见风险 5） |
| 3.4 | 履约/退款/权益不客户端放行 | IMPLEMENTED | `app/dashboard/fulfillment/[orderNo]/page.tsx:48`（"不会因订单存在就推断履约；支付成功不等于服务已交付"）；`app/dashboard/settings/account/page.tsx:56`（后端补齐前不提供可点击模拟操作）；`components/domain/AcceptanceEvaluator.tsx:50,93`、`app/dashboard/settings/tenant-lifecycle/page.tsx:67`（authoritative=false/UNVERIFIED 时 fail-closed）；`lib/capability.ts:102-108`（退款冻结语义） | 客户端未自建权威状态机，缺证据一律 UNVERIFIED/未知 |

## 4) 构建与依赖

| # | 核验项 | 状态 | 源码位置 | 证据与说明 |
|---|---|---|---|---|
| 4.1 | 构建/检查脚本齐备 | IMPLEMENTED | `apps/web/package.json:5-11`（dev/start/build/typecheck/lint/test）；根 `package.json:7-19`（typecheck/lint/test/build/verify:*） | `next build`、`tsc --noEmit`、`eslint src/**/*.{ts,tsx}`、`vitest run` 均有脚本 |
| 4.2 | web tsc exit 0 | IMPLEMENTED（引用证据） | `docs/internal-readiness/next-security-boundary-commerce-final/evidence/security/logs/web_tsc.log`；同轮 `FINAL_DELIVERY_REPORT.md:25`（日期 **2026-12-17**） | 上一轮实测 `apps/web` tsc 0；本轮未重跑（只读） |
| 4.3 | web vitest 20 files / 306 passed | IMPLEMENTED（引用证据） | `docs/internal-readiness/next-security-boundary-commerce-final/DEPENDENCY_SECURITY_REPORT.md:104`（实测 2026-12-16，`Test Files 20 passed (20)`, `Tests 306 passed (306)`, exit 0）；`FINAL_DELIVERY_REPORT.md:25`（2026-12-17） | 与任务书所述数字一致；注明日期，非本轮重跑 |
| 4.4 | `next build` exit 0 | IMPLEMENTED（引用证据） | `docs/internal-readiness/next-security-boundary-commerce-final/evidence/security/logs/web_next_build_distdir.log`；`next-platform-security-commerce-media/FINAL_IMPLEMENTATION_REPORT.md:47`（84s，`/platform/outbox`、`/platform/media`、`/t/[slug]` 在路由表） | 上一轮真实退出码 0；本轮只读未重跑 |
| 4.5 | 依赖安全 overrides | IMPLEMENTED（引用证据） | 根 `package.json:35-52`（pnpm.overrides 固定 cross-spawn/minimatch/body-parser/qs/multer/postcss/js-yaml/lodash/semver/tmp/webpack/ajv/vite 等版本）；`docs/internal-readiness/next-security-boundary-commerce-final/DEPENDENCY_SECURITY_REPORT.md`（2026-12-16） | 依赖漏洞修复已在 lockfile 落地；具体 CVE 结论见安全组报告，本审计不重复判定 |

## 5) 部署 / 运行环境

| # | 核验项 | 状态 | 源码位置 | 证据与说明 |
|---|---|---|---|---|
| 5.1 | Docker compose 样例 | PARTIALLY_IMPLEMENTED | `infrastructure/docker/docker-compose.dev.yml:4-41`（postgres:16.6-alpine + redis:7.4-alpine + healthcheck + 命名卷）；`docker-compose.security.yml:11-65`（minio + mc bucket versioning + clamav:1.4 + healthcheck）；`docker-compose.test.yml:29-56`、`docker-compose.test.secrets.yml:32-66`（隔离测试库 + fail-closed `TEST_*` + Docker secret） | 基础设施 compose 齐备；**全仓无 Dockerfile**（apps/web、api、worker）、无 k8s/helm/nginx/pm2 生产编排；应用以 `pnpm --filter ... start` 启动（`README.md:24-26`） |
| 5.2 | env 样例外部依赖边界 | IMPLEMENTED | `.env.example:5-89`（API/WEB/POSTGRES/REDIS/APP_DB/RATE_LIMIT_KEY_SECRET/MINIO/CLAMAV/SCAN_*/TEST_DATABASE_URL，NO real secrets） | 敏感值占位；运行时模式 memory/mock/noop 显式声明（`:39-55`）；测试库 fail-closed 仅 `/gcos_test`（`:82-89`） |
| 5.3 | PostgreSQL / Redis 依赖 | IMPLEMENTED（源码与样例） | `docker-compose.dev.yml:4-37`；`apps/api/src/db/*`、`apps/worker/src/connections.ts:4-15`（ioredis + BullMQ，`maxRetriesPerRequest:null`） | compose 有 healthcheck；应用侧 pg/ioredis 依赖已在 package.json 声明 |
| 5.4 | MinIO / ClamAV 真实可用性 | BLOCKED_EXTERNAL | `docker-compose.security.yml:11-65`（镜像与 healthcheck 存在）；`docs/internal-readiness/next-platform-completion-commercial-closure/GCOS_COMMERCE_RUNTIME_AUDIT.md:40`（真实扫描 worker "依赖真实 Redis/PG/MinIO/ClamAV → 实际运行 BLOCKED_EXTERNAL"）；`apps/api/src/health/health.service.ts:28`（`dependencies:{database:'skipped',redis:'skipped'}`） | 本审计不启动容器、不连外部服务；源码/镜像齐备 ≠ 真实可用；不可用时须标 BLOCKED_EXTERNAL，不得声称扫描/存储已真实工作 |
| 5.5 | 健康检查端点 | PARTIALLY_IMPLEMENTED | `apps/api/src/health/health.controller.ts:11-21`（`GET /health/live`、`/health/ready`）；`health.service.ts:13-30`（ready 依赖 `skipped`）；`scripts/health-check.mjs:6-19`（默认探测 `/api/v1/health/live`） | live 恒 live；ready 未做真实 DB/Redis 依赖探测，注释 `:4-7` 明示"No business tables/migrations exist yet"；不得视为生产健康证明 |
| 5.6 | 公开站点与后台 UI bundle 隔离 | IMPLEMENTED（引用证据） | `app/t/[slug]/page.tsx:8-16,77-105`（仅跳转页，不引入 console/MediaKit/dashboard 组件）；`docs/internal-readiness/next-platform-security-commerce-media/PUBLIC_SURFACE_REGRESSION_REPORT.md:25,70-85`（2026-12-16，`/t/:slug` 路由冲突与隔离核查） | `/t/[slug]` 无后台组件引用；公开 `/s/[slug]`、`/w/[slug]` 为独立 buyer 布局（`app/(buyer)/layout.tsx`）；不与 `/dashboard`、`/platform` 共享外壳 |
| 5.7 | 官方首页 `public/official/**` 未被后台替换 | IMPLEMENTED（引用证据） | `apps/web/public/official/` 7 文件（cms.css/index.html/logo.svg/site-static.css/site-static.js/style.css/v2.css）；`docs/internal-readiness/next-platform-security-commerce-media/W3_KERNEL_INTEGRITY_REPORT.md:13-15,91-107`（快照 **2026-12-16 13:24:21 +08**，7/7 SHA-256 与历史基线 MATCH，mtime 仍 2026-12-08）；`PUBLIC_SURFACE_REGRESSION_REPORT.md:22-26`（`apps/web/src` grep `official` 0 命中，static 服务不经 app page） | 上一轮 w3 只读验证 7/7 哈希一致、本轮未改；注明日期，非本轮重算哈希 |
| 5.8 | CORS 契约 | NOT_IMPLEMENTED | `apps/api/src/main.ts:12-55`（全量 grep `enableCors|cors:` **0 命中**）；`docs/internal-readiness/social-integration/02_GCOS_SOCIAL_INTEGRATION_CONTRACT.md:31,78` | 依赖同源 rewrite（next.config.mjs:7-9）；任何独立域前端/原生板块跨域直连须新增受控 CORS（PROPOSED，需评审） |
| 5.9 | 生产部署编排（容器化/TLS/域名/回滚） | NOT_IMPLEMENTED | 全仓 find `Dockerfile*|k8s|helm|nginx|pm2` 0 命中；`apps/web/next.config.mjs:4`（`NEXT_DIST_DIR` 支持构建目录切换，可作前端层回退）；`I:/GCOS/BACKUP_CONFIG.json:1-102`（源码镜像，retention=1/SHA256，**不含生产数据**） | 无生产编排证据；回滚仅源码/构建层可设计，生产库回滚不可从源码确认 → UNKNOWN/BLOCKED_EXTERNAL |

## 6) 证据覆盖与局限

- 覆盖：前端 API 配置 10 项（1.1–1.10）、旧数据/按钮/旧 UI 7 项（2.1–2.7）、客户端权威 4 项（3.1–3.4）、构建依赖 5 项（4.1–4.5）、部署环境 9 项（5.1–5.9），每项给真实文件:行号；工具为 Read/Grep/find 与全量 `<button>` 扫描脚本。
- 局限：①本轮严格只读，未重跑 tsc/vitest/next build、未启动容器、未连生产、未做浏览器交互；②构建退出码与官方 7/7 哈希为引用上一轮证据（注明 2026-12-16/17 日期）；③报告目录既有同任务其它角色报告，本审计不修改它们；④`BLOCKED_EXTERNAL` 项仅凭源码/镜像与既有证据判定，不声称真实外部服务可用；⑤状态计数以本报告 35 项逐项判定为准。

---

## 7) 最严重的 5 个前端 / 部署风险与建议

1. **商户订单列表把未知状态默认为"已支付"（客户端信任状态假设）** — `app/dashboard/orders/page.tsx:51` `String(r.status ?? "PAID").toUpperCase()`；对比 `dashboard/page.tsx:54` 用 PENDING_PAYMENT 兜底。影响：服务端缺字段/新状态被绿标"已支付"，误导资金与履约判断。**建议**：统一改为 `?? "UNKNOWN"` 并映射中性 Badge/文案，与 `errors.ts`/`ResourceState` 的 fail-closed 口径一致。（对应 3.3）

2. **公开 `/t/[slug]` 与 api-client 有两套 `resolveApiBase()`，公开页绕过统一 client** — `app/t/[slug]/page.tsx:26-34` vs `lib/api-client.ts:47-56`。影响：公开页不经过统一 `ApiResult`/重试/CSRF/request_id 归一化；两处 env 解析若漂移会出错（且公开页刻意不显示 request_id，属设计）。**建议**：抽取单一 `resolveApiBase()` 共享工具，公开页保留"无 credentials + no-store"特性但复用归一化；前后端契约测试覆盖两条路径。（对应 1.2/1.6）

3. **`.env.example` 变量名与源码不一致 + upstream 默认端口漂移** — `.env.example:14` 的 `NEXT_PUBLIC_API_BASE_URL` 源码不读取（实际 `NEXT_PUBLIC_API_BASE`/`API_UPSTREAM`），`next.config.mjs:2` 默认 3102 vs `.env.example:5` `API_PORT=3001`。影响：按样例复制配置可能导致公开页 500/连错上游。**建议**：统一样例与源码变量名，显式声明 `API_UPSTREAM` 构建期必填，并在启动脚本中做 fail-fast 校验。（对应 1.10）

4. **部署与可观测缺口：无应用容器化/生产编排、健康检查 ready 为 `skipped`、无集中监控** — 全仓无 Dockerfile/k8s；`health.service.ts:28` dependencies skipped；`platform/system/page.tsx:20-32` 全为 NOOP 示例。影响：无法据此宣称生产就绪；MinIO/ClamAV/Redis 不可用时只能标 `BLOCKED_EXTERNAL`，故障不可观测。**建议**：先补真实依赖探针（ready 检查 DB/Redis）与最小容器化/编排；将 NOOP 系统页接真实探针前保持显式标注。（对应 5.1/5.4/5.5/2.6）

5. **外部依赖与真实验收边界易被误读为完成** — MinIO/ClamAV 真实扫描 `BLOCKED_EXTERNAL`（`GCOS_COMMERCE_RUNTIME_AUDIT.md:40`）、社交 OAuth/真实发布全 `auth_mode='MOCK'`（`GCOS_MEDIA_IMPLEMENTATION_REPORT.md:53,157,210`）、mock-data 文件仍在但无引用（`lib/mock-data.ts`）。影响：把 Mock/Sandbox 当真实能力会虚报商业闭环。**建议**：在生产验收门禁中强制区分 `IMPLEMENTED` 与 `BLOCKED_EXTERNAL/MOCK_ONLY`，并对 `auth_mode='MOCK'`、NOOP sink、演示回落保持不可放行清单；清理无引用的 mock-data 文件需单独授权。（对应 2.2/2.3/5.4）
