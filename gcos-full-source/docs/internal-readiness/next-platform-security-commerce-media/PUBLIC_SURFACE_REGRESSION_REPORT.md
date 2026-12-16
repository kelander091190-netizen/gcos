# PUBLIC_SURFACE_REGRESSION_REPORT — 官方公共首页与 `/t/:slug` 公开面边界回归

- 任务：`GCOS-NEXT-PLATFORM-SECURITY-COMMERCE-AND-MEDIA-CLOSURE-001` 回归守卫 · WP-2（只读核查）
- 负责人：w3-lead
- 性质：**只读核查**，未改任何源码/页面/配置；未改 `apps/web/src/app/**`；未改 `public/official/**`
- 快照时间：2026-12-16 13:24:21 +08:00（并行改动仍在进行；`/t/:slug` 后端由 media-backend 于本轮并行落地，见 §2.4）
- 证据：`evidence/w3/*`（`public_surface_adjacent_hashes.tsv`、`kernel_files_hashes.tsv`、`tsc_web_no_emit.log`、`vitest_web.log`、`tsc_meta.txt`、`vitest_meta.txt`）

## 1. 官方公共首页渲染路径（从路由入口到 Renderer）

### 1.1 React 官方首页 `/`（`(marketing)` 路由组）

| 环节 | 文件:行号 | 关键符号 |
|---|---|---|
| 根布局 | `apps/web/src/app/layout.tsx:10` | `RootLayout`（`<html lang="zh-CN">`，metadata） |
| 路由组布局 | `apps/web/src/app/(marketing)/layout.tsx:4` | `MarketingLayout` → `SiteHeader` / `SiteFooter`（`components/marketing/*`） |
| 页面入口 | `apps/web/src/app/(marketing)/page.tsx:13` | `HomePage()`（Server Component，静态 JSX；锚点承载定位/功能/流程/套餐） |
| Renderer | — | 该页**不使用** W3 `SiteRenderer`；为纯 React 服务端渲染（`SiteRenderer` 仅被 `/w/[slug]`、编辑器版本预览调用，见 §1.2） |

核查：`grep SiteRenderer|@/lib/w3|@/components/w3 apps/web/src/app/(marketing)/page.tsx` → **0 命中**；`(marketing)/page.tsx`、`(marketing)/layout.tsx`、`app/layout.tsx` 与克隆 **IDENTICAL**（`evidence/w3/public_surface_adjacent_hashes.tsv`）。即官方公共首页完全不依赖 W3 内核，本轮改动不会经由它回归。

### 1.2 官方静态站复刻 `/official/index.html`（`public/` 静态资源）

- 文件：`apps/web/public/official/index.html`（85,111 B，SHA-256 `d418c62c…`）；引用同目录 `style.css`/`v2.css`/`cms.css`/`site-static.css`/`site-static.js`/`logo.svg`（均以 `/official/...` 绝对路径引用，`grep` 实证）。
- 提供方式：Next.js 对 `public/` 的静态文件服务（`/official/index.html`），**不经过 `app/` 的任何 page/route**（`apps/web/src` 中 `grep official` 0 命中；`app/` 下无 `official` 目录）。
- 边界：`data-gcos-official-replica="true"` `data-demo="true"`；7 个文件哈希与历史基线 7/7 MATCH（见 `W3_KERNEL_INTEGRITY_REPORT.md §4`），本轮未改。

### 1.3 W3 公开站渲染链 `/w/[slug]`（作为对照，确认未被削弱）

```
app/layout.tsx:10 RootLayout
  └─ app/(buyer)/layout.tsx:9 BuyerLayout
       └─ app/(buyer)/w/[slug]/page.tsx:17 PublishedSitePage
            ├─:19 api.getPublicWebsite(slug)               // 成功后
            ├─:23 <PublicSiteResponsive …>                 // components/w3/PublicSiteResponsive.tsx:21
            │     └─:43 <PublicSiteView …>                 // components/w3/PublicSite.tsx:77 PublicSiteView
            │           └─:126 const ctx: RenderContext { mode:'public', … }
            │           └─:148 <SiteRenderer blocks={page.blocks} ctx={ctx} />
            │                 // lib/w3/render.tsx:1649 export function SiteRenderer
            │                 // :1667 data-w3-mode={ctx.mode}
            └─:42 失败且 slug===DEMO_SITE.slug → demoData()（PublicSite.tsx:140-145 显示「演示站点」横幅）
```
子页变体：`app/(buyer)/w/[slug]/[pageSlug]/page.tsx`（同链，`PublicSiteView` → `SiteRenderer`）。
公开店铺页：`app/(buyer)/s/[slug]/page.tsx:12 StorePage` → `getPublicStoreProducts`（`/public/stores/:slug/products`），与 W3 渲染器无关。

> 以上 `/w`、`/s` 路由与其依赖的 `PublicSite*.tsx`、`render.tsx`、`public-website.*` 均在与克隆的逐字节比对中 **IDENTICAL**（见 `evidence/w3/kernel_files_hashes.tsv`）。

## 2. `/t/:slug` 新增公开入口的路由冲突与隔离核查

### 2.1 路由面：无冲突

- 前端新页面：`apps/web/src/app/t/[slug]/page.tsx`（`ONLY_E`，新增）。`app/` 一级目录：`(buyer)`、`(marketing)`、`dashboard`、`platform`、`portal`、`robots.txt`、`sitemap.xml`、`t`。
- 既有公开路由前缀为 `/`、`/login`、`/register`、`/help`、`/help/faq`、`/contact`、`/legal/[doc]`、`/s/[slug]`、`/s/[slug]/products/[id]`、`/w/[slug]`、`/w/[slug]/[pageSlug]`；**无任何 `/t` 前缀或 catch-all（`[...` / `[[...` 目录 0 命中）** → `/t/:slug` 为独立一级段，不与 `/s`、`/w`、官方首页冲突。逐条枚举见 §6。
- `middleware.ts` 的 `config.matcher` 仅 `["/dashboard/:path*", "/platform/:path*"]` → `/t/:slug` **不被鉴权重定向拦截**（匿名可达）；`middleware.ts` 与克隆一致（`public_surface_adjacent_hashes` 未列，此处为独立核对，且 §5 diff 未含该文件）。
- `next.config.mjs` 仅 rewrite `/api/:path*` → 不与 `/t` 冲突。
- `robots.txt`/`sitemap.xml`（`app/robots.txt/route.ts`、`app/sitemap.xml/route.ts`）只列静态路由 `['/', '/help', '/help/faq', '/contact']`（`lib/seo/static-seo.ts:57`），**不含 `/t/`**；且 `/t/[slug]` 页面 `metadata.robots = { index:false, follow:false }`（`t/[slug]/page.tsx:23`），不会被搜索收录。二者与克隆 IDENTICAL。
- 后端新控制器：`apps/api/src/media/media-public.controller.ts` `@Controller('t')` + `@Get(':slug')`（全局前缀 `/api/v1`，`main.ts:24` `app.setGlobalPrefix(config.prefix)`）→ `GET /api/v1/t/:slug`；已注册进 `media.module.ts:34`（`controllers: [MediaController, MediaPublicController, PlatformMediaController]`）。此前快照（13:18）尚无该控制器，13:24 复核已由 media-backend 落地。

### 2.2 未复用 / 未污染 W1/W2/W3 渲染上下文

- `apps/web/src/app/t/[slug]/page.tsx:1-6` 仅 import `next` 的 `Metadata` 与 `@/lib/public-tracking`；**不 import** `SiteRenderer`、`PublicSite*`、`@/lib/w3/*`、`@/components/w3/*`，也不使用 `RenderContext`；不承载 dashboard/merchant 布局；页面为自建最小 `<main>` DOM（`:77-106`）。
- 不写 W3 的 page/draft/release 数据；不调用 `/website/*`；不读取 `cookies/headers` 会话信息（`grep credentials|localStorage|sessionStorage` 0 命中；phaseI 测试断言 `page` 文本不含 `credentials`、`components/media/MediaKit`、`components/layout/PageHeader`、`platformGet`、`_blank`）。
- 不新增 W3 渲染分支：`lib/w3/render.tsx`、`registry.ts`、`PublicSite*.tsx` 等 52 项内核文件哈希全部 IDENTICAL。

### 2.3 匿名最小信息原则（可能被泄漏的字段逐一枚举）

前端 `public-tracking.ts` / `t/[slug]/page.tsx`：

| 项 | 核查结果 | 证据 |
|---|---|---|
| 输入校验 | slug 须匹配 `/^[0-9a-z]{10}$/`，非法 slug **不发后端请求**直接 404 文案 | `lib/public-tracking.ts:18-22`；`t/[slug]/page.tsx:72-74` |
| 请求凭据 | 服务端组件 `fetch(base + '/t/' + slug, { cache:'no-store', headers:{accept:'application/json'} })`，**无 `credentials` / Cookie 透传**，不读请求头 | `t/[slug]/page.tsx:40-44` |
| 读取的响应字段 | **仅** `destination_path` / `destinationPath` / `destination` / `target_path`（`pickDestination` 仅取这 4 个键） | `public-tracking.ts:33-46` |
| 渲染的字段 | 仅 `view.message`（固定文案）、`view.label`（相对路径截断≤80）、`view.destination`（href） | `t/[slug]/page.tsx:80-103`；`destinationLabel:68-72` |
| 不渲染 / 不读取的字段 | `id`、`tenant_id`、`lead`、`order`、`campaign_id`、`merchant_id` 等**均不读取、不渲染**（`pickDestination` 白名单外字段被丢弃；phaseI 测试断言 `pickDestination({destination_path:'/p/1', id:'x', tenant_id:'t'}) === '/p/1'`） | `public-tracking.ts:33-46`；`phaseI-platform-security-media.test.ts:233-238` |
| 目标是否可携带敏感信息 | `isSafeDestination` 拒绝任何 scheme（含 http/https）、`//`、`..`、`\\`、控制字符、空白，且正则 `^\/(?!\/)(?!.*\.\.)[A-Za-z0-9\-._~/%]*$` **不允许 `?`/`#`** → 不能携带查询串/片段/token | `public-tracking.ts:27,55-65`；测试 `:211-226` |
| 错误态 | 4xx/404/410/403 → 统一「该链接不存在或已停用。」；5xx/0 → 「暂时无法解析」；**不显示错误码 / request_id / 内部原因** | `public-tracking.ts:97-131`；测试 `:241-249` |
| 开放重定向 | 200 但目标缺失或不安全 → `kind:'not_found'`，不渲染按钮（fail-closed） | `public-tracking.ts:116-126`；测试 `:251-270` |
| 后台 bundle | 不引入 MediaKit / PageHeader / dashboard 组件 | `t/[slug]/page.tsx:8-16`；phaseI 测试 `:283-295` |

后端 `/t/:slug`（新，`media-public.controller.ts` + `media-public-tracking.service.ts`）：

- 控制器类上**无 `@UseGuards(SessionGuard)`**（类声明仅 `@ApiTags('Media Public')` `@Controller('t')`），注释明确 "NO SessionGuard, NO cookies, NO credentials"。
- 响应体：`{ ok, data: { slug, destination_path, deduplicated }, request_id }` —— `PublicRedirectResult` 仅 3 个字段（`media-public-tracking.service.ts:20-24,218`）；**不返回** `id`/`tenant_id`/`merchant_id`/`campaign_id`/`channel_account_id`/`asset_id`（这些列虽在服务端 `SELECT` 用于逻辑，但未进入返回对象 `:127-130,218`）。
- 错误码：`MEDIA_PUBLIC_NOT_FOUND`(404) / `MEDIA_PUBLIC_GONE`(410，停用与过期不区分) / `MEDIA_PUBLIC_RATE_LIMITED`(429)；不区分「不存在/停用/过期」的内部原因。
- 存在 `X-RateLimit-*` 与 `Referrer-Policy: no-referrer`、`Cache-Control: no-store` 响应头。

**结论**：匿名 `/t/:slug` 仅输出「跳转目标 + 一个按钮」，不泄漏 tenant 内部标识、商家私有数据或内部 ID。**唯一对外可见的数据字段**是 `slug`（公开 slug，本就在 URL 中）与 `destination_path`（站点相对路径，白名单字符，不允许查询串/片段），二者属公开追踪链接的既定公开信息，不构成泄漏。

### 2.4 需要提示的 1 个边界观察（非泄漏，不越权修）

- `t/[slug]/page.tsx:26-34` 的 `resolveApiBase()`：优先 `API_UPSTREAM`，其次 `NEXT_PUBLIC_API_BASE`，否则返回相对 `/api/v1`。服务端 `fetch` 若拿到相对 URL 会抛错 → 被 `catch` 捕获 → `buildTrackingView({ok:false,status:0})` → 文案「暂时无法解析该链接，请稍后再试。」（**fail-closed，不泄漏**）。属部署配置注意项（服务端渲染需设置 `API_UPSTREAM` 或 `NEXT_PUBLIC_API_BASE` 才能成功解析），本轮未改，留 team-lead 裁决。

## 3. W3 店铺公开身份边界未被放宽（核查）

| 检查点 | 结论 | 证据 |
|---|---|---|
| 公开网站仍是「只读 current release + 已发布 + 非草稿」fail-closed | 未放宽 | `apps/api/src/website/public-website.service.ts:27`（"Draft blocks are never queried"）、`:19`、`:124`（`!is_public \| !current_release_id` → notPublic）、`:145`（`w.status='published'`）、`:148`（无 store_slug → notPublic）；该文件与克隆 IDENTICAL |
| `/w/[slug]` 未知 slug 不回落替代内容（仅 demo slug 回落且显「演示站点」） | 未变 | `(buyer)/w/[slug]/page.tsx:41-64` 与克隆 IDENTICAL；`PublicSite.tsx:140-145` 横幅 |
| `/s/[slug]` 公开店铺仍只走 `/public/stores/:slug/products` 且不回落示例 | 未变 | `(buyer)/s/[slug]/page.tsx` 与克隆 IDENTICAL |
| 本轮改动文件未触及 website 模块 / W3 路由 / 渲染器 | 是 | `evidence/w3/round_diff_vs_clone.tsv` 中 `apps/api/src/website` 0 行、`app/(buyer)/w` 0 行、`app/(buyer)/s` 0 行、`lib/w3` 0 行、`components/w3` 0 行 |
| 新增公开入口未暴露未发布页面/草稿/跨租户内容 | 是 | `/t/:slug` 仅以 slug 查已公开的 tracking link（`media-public-tracking.service.ts` 在 `withPlatformContext` 下按 slug 查并 `is_active`/`expires_at` 判定、`isSafeDestinationPath` 校验目标）；不读取 W3 page/release；返回仅 3 字段（§2.3） |

**结论**：本轮改动未放宽 W3 店铺公开身份边界；未发现草稿页、未发布页面或跨租户内容被暴露的新增路径。

## 4. `/t/[slug]` 与既有路由清单核对（无冲突机械核对）

顶层 `app/` 段（`ls apps/web/src/app/*/`）：`(buyer)`、`(marketing)`、`dashboard`、`platform`、`portal`、`robots.txt`、`sitemap.xml`、`t`。
- `(marketing)`：`/`、`/contact`、`/help`、`/help/faq`、`/legal/[doc]`、`/login`、`/register`
- `(buyer)`：`/cart/[cartId]`、`/cart/recover`、`/checkout/[slug]/[productId]`、`/disputes`、`/disputes/[id]`、`/disputes/new`、`/library`、`/notifications`、`/order/[orderNo]`、`/orders`、`/pay/[orderNo]`、`/pay/[orderNo]/dispute`、`/refunds`、`/s/[slug]`、`/s/[slug]/products/[id]`、`/support/new`、`/support/tickets`、`/w/[slug]`、`/w/[slug]/[pageSlug]`
- `t`：`/t/[slug]`（**新增，唯一**）；`dashboard`、`platform`、`portal` 为后台/入口段。
- catch-all 目录 `[...*` / `[[...*`：**0 命中**；`app/t` 下仅 `[slug]/page.tsx`。→ 无路由冲突。

## 5. WP-3 类型与构建回归（E 盘实测）

| 项 | 命令 | 时间 | 退出码 | 结果 |
|---|---|---|---:|---|
| TypeScript | `apps/web$ node_modules/.bin/tsc --noEmit -p tsconfig.json` | 2026-12-16T05:23:53Z（13:23:53 +08） | **0** | **0 error**（输出 0 行；日志 `evidence/w3/tsc_web_no_emit.log`，退出码 `evidence/w3/tsc_meta.txt`） |
| Vitest | `apps/web$ node_modules/.bin/vitest run` | 13:27:13 +08 最近重跑（`vitest_meta.txt` RUN_AT；13:24:10 首轮同结果） | **0** | **20 files passed / 299 tests passed**，0 failed（日志 `evidence/w3/vitest_web.log`） |

- vitest 20 个文件含 W3 内核 8 个测试（`phase27-productization` 7、`phase28-save-reliability` 6、`phase29-save-consistency` 9、`phase30-block-runtime` 6、`phase30-commerce-integrity` 38、`phase30-release-preview` 5、`phase30-template-center` 6、`phase30-visual-editing` 5）、`static-seo` 7、`phaseI-platform-security-media` 24 等，全部通过。
- 首轮（13:20）与重跑（13:24，并行改动后）结果一致：tsc=0、vitest 20/299 全绿。
- **说明**：本守卫**未修改** `apps/web/tsconfig.json`（未执行任何写操作）；观察到的 mtime 13:25:36 变化来自并行 `next build`（`.next-87-final-b3/`）自动追加 include，非 w3-lead 所为，按纪律不得提交、交 team-lead 统一处理。本守卫未执行 `next build`（不在本 WP 要求）。未发现本轮改动引入的类型错误或测试失败。

## 6. 未执行项（如实）

- `next build`：未执行（仅按要求跑了 `tsc --noEmit` 与 `vitest run`）。
- 浏览器 E2E / 真实 HTTP E2E：未执行（非本 WP 要求；由 qa-lead 负责）。
- 克隆中不存在 `apps/web/public/`，故 `official/**` 用历史基线哈希对照（见 `W3_KERNEL_INTEGRITY_REPORT.md §4`）。
- 本轮为多组并行；快照 13:24 后仍有并行改动，本报告结论对应快照时刻。

## 7. 边界声明

- 只读核查；只写本报告与 `evidence/w3/` 证据文件；未改任何源码/页面/配置/DB/Migration；未改 `apps/web/tsconfig.json`；未改 `apps/web/src/app/**`；未改 `apps/web/public/official/**`；未执行 Git 操作；未写 I 盘、未创建备份。
