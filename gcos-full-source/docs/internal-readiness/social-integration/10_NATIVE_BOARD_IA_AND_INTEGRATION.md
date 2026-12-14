# 10 · GCOS Social 原生板块页面 IA 与集成路径（前端补充盘点）

- 任务：`GCOS-CORE-SOCIAL-INTEGRATION-BASELINE-001`（创始人产品约束修正后补充）
- 角色：social-frontend-researcher · 性质：**严格 READ_ONLY** · 唯一权威源：`E:\AI智能\2026-11-27-22-41-29\GCOS_WORKSPACE_20261127`（bash 用 `E:/...`）
- 新约束：GCOS Social 是 GCOS 全球商业操作系统**内部原生业务板块**，不是独立应用 / 独立 SaaS / 需要商户二次登录的外部系统。独立工作区与独立 GitHub 仓库仅用于开发期代码隔离、协作与审计。
- 口径：全部结论以当前 `apps/web/src`（新版 ConsoleShell/Tailwind）真实源码为准；旧 UI 归档不采信；`PROPOSED` 项 Core 侧 0 实现；无法从源码确认者标 `UNKNOWN`，不猜测。
- 与既有交付物关系：本报告第 6/7 节的 IA 与权限矩阵须与 `02_GCOS_SOCIAL_INTEGRATION_CONTRACT.md` §7、`03_GCOS_SOCIAL_API_CONTRACT.yaml` §x-proposed 一致，均为 `PROPOSED`。

---

## 1) 商户后台 / 平台后台真实页面与路由全景（真实文件计数）

计数方法：`find apps/web/src/app -name page.tsx -type f`，逐目录统计，不引用历史报告（历史文档称 77 页，与当前源码不符，见"局限"）。

| 分组 | 真实 page.tsx 数 | 目录 | 说明 |
|---|---|---|---|
| 商户后台 `/dashboard/**` | **35** | `apps/web/src/app/dashboard/` | 含 `layout.tsx` 1 个（共 36 文件） |
| 平台后台 `/platform/(console)/**` | **27** | `apps/web/src/app/platform/(console)/` | 分组路由，不进入 URL |
| 平台登录 `/platform/login` | 1 | `apps/web/src/app/platform/login/` | 独立于应用壳，不套 ConsoleShell |
| 平台合计 `/platform/**` | **28** | `apps/web/src/app/platform/` | 含 `layout.tsx` 1 个（共 29 文件） |
| 买家端 `(buyer)/**` | 15 | `apps/web/src/app/(buyer)/` | guest 可浏览下单 |
| 营销站 `(marketing)/**` | 7 | `apps/web/src/app/(marketing)/` | 官网/登录/注册/帮助/法务 |
| 门户 `portal` | 1 | `apps/web/src/app/portal/page.tsx` | — |
| **全 app 合计** | **86** | — | 35+28+15+7+1 = 86 |

### 1.1 商户后台 35 个页面（原始文件清单）
```
dashboard/page.tsx
dashboard/customers/page.tsx
dashboard/disputes/page.tsx
dashboard/files/page.tsx
dashboard/fulfillment/page.tsx                 dashboard/fulfillment/[orderNo]/page.tsx
dashboard/notifications/page.tsx
dashboard/orders/page.tsx                      dashboard/orders/[orderNo]/page.tsx
dashboard/products/page.tsx                    dashboard/products/new/page.tsx
dashboard/products/[id]/page.tsx               dashboard/products/[id]/edit/page.tsx
dashboard/refunds/page.tsx
dashboard/reports/page.tsx
dashboard/settings/page.tsx                    dashboard/settings/account/page.tsx
dashboard/settings/identity/page.tsx           dashboard/settings/profile/page.tsx
dashboard/settings/provider/page.tsx           dashboard/settings/subscription/page.tsx
dashboard/settings/team/page.tsx
dashboard/settlement/page.tsx
dashboard/store/page.tsx
dashboard/tickets/page.tsx
dashboard/transactions/page.tsx
dashboard/website/page.tsx                     dashboard/website/quick/page.tsx
dashboard/website/template/page.tsx            dashboard/website/templates/page.tsx
dashboard/website/editor/page.tsx              dashboard/website/editor/[pageId]/page.tsx
dashboard/website/editor/[pageId]/pages/page.tsx
dashboard/website/editor/[pageId]/publish/page.tsx
dashboard/website/editor/[pageId]/versions/page.tsx
```
目录结构 35 个（含根 `dashboard`）：概览 1；交易 7（商品 4 / 订单 2 / 履约 2 / 文件 1，部分计数交叉）；客户与售后 4；资金与数据 3；店铺与建站 9；设置 8。动态段用 Next App Router `[param]` 约定（`[orderNo]`、`[id]`、`[pageId]`）。

### 1.2 平台后台 27 个（console 分组）+ 1 登录（原始文件清单）
```
platform/(console)/page.tsx                    platform/(console)/audit/page.tsx
platform/(console)/disputes/page.tsx           platform/(console)/disputes/[id]/page.tsx
platform/(console)/identity/cases/page.tsx
platform/(console)/incidents/page.tsx          platform/(console)/incidents/[id]/page.tsx
platform/(console)/ledger/page.tsx
platform/(console)/merchants/page.tsx          platform/(console)/merchants/[id]/page.tsx
platform/(console)/notifications/page.tsx      platform/(console)/ops/tasks/page.tsx
platform/(console)/orders/page.tsx             platform/(console)/orders/[orderNo]/page.tsx
platform/(console)/products/page.tsx           platform/(console)/reconciliation/page.tsx
platform/(console)/refunds/page.tsx            platform/(console)/reports/page.tsx
platform/(console)/risk/page.tsx               platform/(console)/roles/page.tsx
platform/(console)/settings/page.tsx           platform/(console)/settings/feature-flags/page.tsx
platform/(console)/stores/page.tsx             platform/(console)/system/page.tsx
platform/(console)/tickets/page.tsx            platform/(console)/tickets/[id]/page.tsx
platform/(console)/users/page.tsx
platform/login/page.tsx                        ← 不套 ConsoleShell
```

---

## 2) 导航机制（真实路径 / 注册方式 / 结构 / 过滤逻辑）

| 项 | 结论 | 源码证据 |
|---|---|---|
| 配置文件 | `apps/web/src/config/navigation.ts`（唯一菜单源） | 文件内 `merchantNav` / `platformNav` / `siteNav` 三个导出常量 |
| 注册方式 | 静态常量数组；由 `ConsoleShell` 按 `workspace` 读取，**无动态注册 / 无插件发现** | `components/layout/ConsoleShell.tsx:13-15` import；`:20-27` `workspaceMeta` 硬编码映射 `merchant→merchantNav`、`platform→platformNav`、`site→[{title:"建站",items:siteNav}]` |
| 菜单项结构 | `interface NavItem { label; href; icon; badge?; cap?; children? }`；分组 `interface NavGroup { title; items: NavItem[] }` | `config/navigation.ts:17-30` |
| 渲染与高亮 | `groups.map → NavLink`；active 判定 `pathname === item.href || (item.href !== meta.home && pathname.startsWith(item.href))` | `ConsoleShell.tsx:110-130,120-126` 与 `:258-291` `NavLink` |
| 工作区切换 | 侧栏按钮展开 `Object.keys(workspaceMeta)`，跳转各 `home`（`/dashboard`、`/platform`、`/dashboard/website`） | `ConsoleShell.tsx:65-107` |
| 按角色/权限过滤 | **不存在**。菜单对所有人一视同仁全量渲染；`cap` 只是能力状态元数据（供 `CapabilityBadge` 展示），非权限断言；全仓 grep 无 `usePermission/PermissionContext/AuthContext/useAuth/hasPermission` | `navigation.ts:11-15` 注释声明"菜单项 cap 用于 UI 收敛标识"；`ConsoleShell.tsx:119-126` 无过滤分支；第 4 节 grep 证据 |
| 非契约路由约束 | 注释明确"不得新增非契约路由；契约外功能以页面内 Tab 承载" | `config/navigation.ts:11-15` |

---

## 3) Layout / 组件库 / 主题 / API Client

| 项 | 结论 | 源码证据 |
|---|---|---|
| 商户 Layout | `app/dashboard/layout.tsx:1-5` → `<ConsoleShell workspace="merchant">` | 3 行组件，无额外逻辑 |
| 平台 Layout | `app/platform/(console)/layout.tsx:1-5` → `<ConsoleShell workspace="platform">` | 同上 |
| 统一外壳 | `components/layout/ConsoleShell.tsx`（"use client"）：侧栏 + 移动端抽屉 + 顶栏 + 全局搜索 + 通知 + 工作区切换 + 商业状态 `NOT_READY`；W3 编辑器路由 `/dashboard/website/editor/` 触发 `immersive` 隐藏顶栏与侧栏 | `ConsoleShell.tsx:1-256`；`:43` immersive 判定；`:53,61,183-249` 条件渲染 |
| 买家 / 营销 Layout | `app/(buyer)/layout.tsx:9-73`（轻量无侧栏、guest checkout）；`app/(marketing)/layout.tsx:4-12`（SiteHeader/Footer） | — |
| 组件库来源 | **自建 UI 原语 + Tailwind**；`package.json` 无 shadcn/radix/antd/mui/chakra/headlessui 依赖。原语在 `components/ui/primitives.tsx`（Button/Card/CardHeader/CardBody/Badge/Dot/Input/Field/Skeleton/Stat/Muted）、`ResourceState.tsx`（四态）、`AsyncButton.tsx`（写操作）、`Capability.tsx`、`DataTable.tsx`、`Modal.tsx`、`Tabs.tsx`、`CopyButton.tsx` | `apps/web/package.json:13-35`；`components/ui/*` 文件清单；`primitives.tsx:10-232` |
| 主题系统 | Tailwind token 化：`tailwind.config.ts:3-66` 品牌 `brand.500=#8b6cff`、`ink`、`surface`、`up=#f2646e`（红涨）、`down=#2dd4a8`、阴影/圆角/动画；`app/globals.css:5-23` CSS 变量 `--font-sans` 与全局底色 | 无主题切换 / 暗色模式代码（grep 未发现），标 `NOT_IMPLEMENTED` |
| API Client | `apps/web/src/lib/api-client.ts`：统一 `ApiResult<T>`；浏览器 base `/api/v1`（`API_BASE`，`:32`），`credentials:'include'`、`cache:'no-store'`（`:72-77`）；服务端 RSC 用 `API_UPSTREAM` 绝对地址（`resolveApiBase():47-56`）；写请求 `csrfHeaders()`/`buyerCsrfHeaders()` 双提交（`:173-189`）；同源 rewrite 见 `apps/web/next.config.mjs:7-9` | 端点白名单 `lib/api-endpoints.ts:1-5`（由契约生成，"前端只允许调用此处声明的路径，不得发明 API"） |
| 数据 hooks | `lib/use-api-list.ts`：`useApiList` / `useApiDetail` / `useApiPostDetail`，四态 `loading/error/empty/ready`，5xx/网络最多重试 3 次，4xx 不重试（`:1-8,47-254`） | — |
| 页面复用范式 | 典型页面 `app/dashboard/reports/page.tsx:4-9,23-61`：PageHeader + CapabilityBanner + ResourceState + ApiTable + useApiDetail；与 `02 契约 §7` 推荐完全一致 | — |

---

## 4) 权限接入（前端如何做路由 / 菜单 / 按钮级控制，与后端 RBAC 对齐）

| 层级 | 真实机制 | 源码证据 | 状态 |
|---|---|---|---|
| 路由级 | `middleware.ts` Cookie 存在性跳转守卫：非 Demo 模式（`NEXT_PUBLIC_DEMO_MODE!=true`）下 `/dashboard/**`、`/platform/**` 无 `gcos_session` / `gcos_platform_session` 则重定向 `/login` 或 `/platform/login?next=...`；matcher `["/dashboard/:path*","/platform/:path*"]` | `apps/web/src/middleware.ts:9-30` | IMPLEMENTED_AND_VERIFIED（仅存在性，不做权限判断；`:5-6` 明示"前端只读 Cookie 是否存在，权限一律由 API 服务端守卫裁决"） |
| 菜单级 | **无过滤**，见第 2 节 | `config/navigation.ts:32-142`；`ConsoleShell.tsx:119-126` | NOT_IMPLEMENTED |
| 按钮级 | **无统一权限组件 / Hook / Context**。仅个别页面手写 UI 禁用：`settings/team/page.tsx:48` 对 `MERCHANT_OWNER` 显示"Owner 不可变更"（纯展示，服务端仍裁决）；其余写操作由 `AsyncButton` 统一 loading/错误呈现，不校验权限 | `app/dashboard/settings/team/page.tsx:44-60`；`components/ui/AsyncButton.tsx:11-77` | PARTIAL |
| 权限态呈现（已定义未接线） | `lib/errors.ts:161-174` `isPermissionDenied()` 识别 401/403/TENANT_ACCESS_DENIED 等；`components/ui/ResourceState.tsx:66-98` `PermissionDeniedState`。**grep 证实两者在页面/组件中 0 消费者**（仅定义处命中） | 全仓 grep `isPermissionDenied\|PermissionDeniedState` 仅命中定义行 `errors.ts:170`、`ResourceState.tsx:67` | PARTIAL（能力存在但未接入页面） |
| 服务端权威 | 角色取 `membership.role` 三态 `MERCHANT_OWNER/STAFF/FINANCE`；能力矩阵 `MerchantPermission`（READ/CREATE/UPDATE/DELETE/PUBLISH/REVIEW/REFUND/SETTLEMENT_*/MEMBER_MANAGE/SETTINGS_MANAGE）；`MERCHANT_ROLE_PERMISSIONS` OWNER 全量、STAFF 6 项、FINANCE 3 项；`hasMerchantPermission()` 裁决 | `apps/api/src/auth/merchant-permissions.ts:10-84`；`merchant-role.guard.ts:25,59,109` | IMPLEMENTED_AND_VERIFIED（后端） |
| 平台角色词表 | `PLATFORM_OWNER/ADMIN/SUPPORT/VIEWER`（DB enum 见 mfa-policy 注释）；`merchant-permissions.ts:1-9` 明禁把商户能力映射到平台角色词表 | `apps/api/src/auth/mfa-policy.ts:9-17`；`merchant-permissions.ts:1-9` | IMPLEMENTED_AND_VERIFIED（后端） |
| 前端与后端对齐方式 | 前端只做 UI 收敛：能力标识 `lib/capability.ts:13-267`（`CapabilityState=LIVE/SOURCE_EXTRACTED/DEMO/MOCK_ONLY/NOOP/BLOCKED/UNVERIFIED`，当前无 LIVE）；`components/ui/Capability.tsx:9-108` 徽标 / 横幅；契约规则"权限只用于 UI 收敛，最终由后端 Guard / 权限位 / RLS 执行" | `capability.ts:13-20,31-230`；`docs/frontend-handoff/README.md:108-110` | PARTIAL（对齐原则明确，前端强制执行机制缺失） |

**结论**：GCOS 现行前端不存在 usePermission / 权限 Context / 统一按钮级控制；权限唯一权威在后端 Guard + RLS，前端仅 Cookie 跳转 + 能力标识 + 个别手写禁用。Social 原生板块必须沿用该模式，不得在前端自建权限源。

---

## 5) Social 现状核实（全仓大小写不敏感搜索）

### 5.1 前端业务面：零命中
```
grep -rni "social" apps/web/src/app                 → ZERO HITS
grep -rni "social" apps/web/src/config              → ZERO HITS
grep -rni "social" apps/web/src/components/layout   → ZERO HITS
grep -rni "social" apps/web/src/components/ui       → ZERO HITS
grep -rni "social" apps/web/src/lib (排除 /w3/)     → ZERO HITS
find apps/web/src -iname "*social*"                 → ZERO 文件名
```
**明确结论：当前 GCOS 商户后台不存在任何 Social 板块页面 / 路由 / 菜单， Social 功能当前为 NOT_IMPLEMENTED。** 未发现任何可复用的 Social 前端代码，不得虚报已有页面或功能。

### 5.2 唯一命中：W3 建站"社交链接"区块与站点 SEO 设置（非 Social 业务板块）
- `apps/web/src/lib/w3/display.ts:97` — `social_links: { name:"社交链接", ... }`（建站区块展示名）
- `apps/web/src/lib/w3/presets.ts:235,298`、`registry.ts:565,1082`、`render.tsx:64,1181` — W3 区块类型 `social_links`
- `apps/api/src/website/block-registry.ts:335,598`、`site-settings.ts:18-221`、`website.dto.ts:184,232,366` — 站点 `socialLinks`（外部社交平台入口 / SEO 元数据）
以上均为**官网装修的"外链图标"能力**，与"GCOS Social 原生业务板块（内容 / 互动 / 审核）"无关。

### 5.3 契约层 PROPOSED 端点（Core 0 实现）
`docs/internal-readiness/social-integration/03_GCOS_SOCIAL_API_CONTRACT.yaml:191-229` 列出 `socialPostsCreate/Get/Update/Delete`、`socialFeedList`、`socialModerationDecision`、`socialScheduleCreate` 均为 `status: proposed`。前端 `api-endpoints.ts` 中无对应路径（grep social 零命中）。

---

## 6) 【PROPOSED】Social 原生板块页面 IA（信息架构）

> 全部为**建议设计**，Core 侧 0 实现。沿用 GCOS App Router 约定（`page.tsx` 定义路由、`[param]` 动态段、`(group)` 分组）、命名风格（中文 label + 英文 kebab-case href）与 `NavItem` 结构（label/href/icon/badge/cap）。与 `02 契约 §7`（`/dashboard/social/**`) 对齐。

### 6.1 建议菜单层级（商户后台，挂 `merchantNav` 新增一组）
```
{ title: "Social", items: [
  { label: "内容总览",   href: "/dashboard/social",              icon: LayoutDashboard, cap: "SOCIAL" },
  { label: "内容发布",   href: "/dashboard/social/posts/new",   icon: PenTool,        cap: "SOCIAL" },
  { label: "内容管理",   href: "/dashboard/social/posts",       icon: FileText,       cap: "SOCIAL" },
  { label: "互动与评论", href: "/dashboard/social/interactions",icon: MessageCircle,  cap: "SOCIAL" },
  { label: "排期日历",   href: "/dashboard/social/schedule",    icon: CalendarDays,   cap: "SOCIAL" },
  { label: "数据洞察",   href: "/dashboard/social/analytics",   icon: BarChart3,      cap: "SOCIAL" },
  { label: "板块设置",   href: "/dashboard/social/settings",    icon: Settings,       cap: "SOCIAL" },
]}
```
平台后台（挂 `platformNav` "治理与运维"组或新增 `Social 治理` 组，供运营审核）：
```
{ label: "内容审核", href: "/platform/social/moderation", icon: Gavel, cap: "SOCIAL" }
{ label: "违规处置", href: "/platform/social/cases",      icon: AlertTriangle, cap: "SOCIAL" }
```

### 6.2 建议页面清单与路由（PROPOSED）
| 路由 | 页面职责 | 复用 Core 组件 | 依赖端点（PROPOSED） |
|---|---|---|---|
| `/dashboard/social` | 板块总览（发布量/互动量/待审数，全部服务端口径） | PageHeader / Stat / CapabilityBanner / ResourceState | `GET /social/feed`（聚合） |
| `/dashboard/social/posts` | 内容列表（四态 + DataTable + 筛选） | useApiList / ApiTable / DataTable | `socialFeedList` |
| `/dashboard/social/posts/new` | 新建内容（AsyncButton 写操作 + CSRF） | AsyncButton / Field / csrfHeaders | `socialPostsCreate` |
| `/dashboard/social/posts/[id]` | 内容详情 | useApiDetail | `socialPostsGet` |
| `/dashboard/social/posts/[id]/edit` | 编辑（仿 `products/[id]/edit`） | useApiDetail + AsyncButton | `socialPostsUpdate` |
| `/dashboard/social/interactions` | 评论/互动管理 | useApiList / DataTable | PROPOSED（契约未列，UNKNOWN） |
| `/dashboard/social/schedule` | 定时发布日历 | 待定（依赖常驻调度器，当前无） | `socialScheduleCreate` |
| `/dashboard/social/analytics` | 板块数据洞察 | useApiDetail / Stat | PROPOSED（复用 `/merchant/reports/*` 需评审） |
| `/dashboard/social/settings` | 板块设置（仿 `settings/*` 页内 Tab 承载） | Card / Field / AsyncButton | PROPOSED |
| `/platform/social/moderation` | 平台内容审核队列 | useApiList / ApiTable | `socialModerationDecision` |
| `/platform/social/cases` | 违规处置详情（仿 `platform/(console)/incidents/[id]`） | useApiDetail / DetailScaffold | PROPOSED |

### 6.3 生效前置条件（PROPOSED，非本盘点可实现）
`cap: "SOCIAL"` 须先在 `lib/capability.ts` 注册 `CAPABILITY.SOCIAL`（当前无，见 `capability.ts:31-230`）；菜单写入 `navigation.ts` 受"不得新增非契约路由"约束（`:11-15`），须先更新 02_ROUTE_AND_PAGE_MANIFEST.csv / 08_PAGE_API_MAPPING.csv 与团队决策；服务端端点须先登记 operationId 与 RBAC 能力位。**以上均为未发生的变更，Social 不得假定已存在。**

---

## 7) 【PROPOSED】菜单权限矩阵（与 GCOS 现有 RBAC 对齐）

依据真实后端词表：`MERCHANT_ROLE` OWNER/STAFF/FINANCE（`merchant-permissions.ts:26-32`）、`MerchantPermission` 能力位（`:10-22`）、`MERCHANT_ROLE_PERMISSIONS`（`:56-62`：OWNER 全量；STAFF=READ/CREATE/UPDATE/PUBLISH/REVIEW；FINANCE=READ/SETTLEMENT_READ/SETTLEMENT_REQUEST）、平台角色 `PLATFORM_OWNER/ADMIN/SUPPORT/VIEWER`（`mfa-policy.ts:9-17`）。

| 菜单 / 页面（PROPOSED） | 建议映射能力位 | MERCHANT_OWNER | MERCHANT_STAFF | MERCHANT_FINANCE | 平台角色（可见/可操作） |
|---|---|---|---|---|---|
| `/dashboard/social` 内容总览 | READ | 可见/可操作 | 可见/可操作 | 可见（只读） | VIEWER 及以上可见 |
| `/dashboard/social/posts` 内容管理 | READ / UPDATE / DELETE | 全操作 | 可见/编辑，不可删除 | 仅可见 | SUPPORT 及以上只读 |
| `/dashboard/social/posts/new` 发布 | CREATE + PUBLISH | 可发布 | 可发布（待 REVIEW） | 不可见 | 不适用 |
| `/dashboard/social/posts/[id]/edit` 编辑 | UPDATE | 可 | 可 | 不可见 | 不适用 |
| `/dashboard/social/interactions` 互动管理 | READ / REVIEW | 全操作 | 可审核互动 | 不可见 | SUPPORT 及以上只读 |
| `/dashboard/social/schedule` 排期 | CREATE / PUBLISH | 可 | 可（REVIEW 后） | 不可见 | 不适用 |
| `/dashboard/social/analytics` 洞察 | READ（+ 报表口径） | 可见 | 可见 | 可见（只读） | VIEWER 及以上可见 |
| `/dashboard/social/settings` 设置 | SETTINGS_MANAGE | 可改 | 不可见 | 不可见 | 不适用 |
| `/platform/social/moderation` 审核 | 平台写权限位 + MFA step-up | 不适用 | 不适用 | 不适用 | OWNER/ADMIN 可审；SUPPORT/VIEWER 只读或不可见 |
| `/platform/social/cases` 违规处置 | 平台写权限位 + 审计 | 不适用 | 不适用 | 不适用 | OWNER/ADMIN 可处置；SUPPORT/VIEWER 不可见 |

约束（来自真实源码，非建议）：
1. 商户能力**不得**映射到平台角色词表（`merchant-permissions.ts:1-9` 明禁）；两套矩阵分离。
2. FINANCE 仅 READ + 结算类能力，不应授予 Social 内容写权限（`:45-49`）。
3. 平台高风险操作（审核/处置）需 `PLATFORM_OWNER/ADMIN` + 写权限位 + MFA step-up（`high-risk-operation.registry.ts:210,216`）。
4. 前端矩阵仅 UI 收敛；真正的授权由服务端 Guard / 权限位 / RLS 执行，前端不得据此放行（契约规则 `docs/frontend-handoff/README.md:108-110`）。
5. 动态 `merchant_permission.permission_key`（0047）当前 `NOT_IMPLEMENTED`（未执行 Migration），不得假设可用（02 契约 §4）。

---

## 8) 独立仓库代码进入 GCOS 主工作区的技术路径评估

> 前提：独立仓库仅开发期隔离；最终产品为 GCOS 原生板块，须并入同一 Next.js 应用。当前工作区及父目录**未发现任何 SOC-1 / social 独立仓库目录**（`find E:/AI智能/2026-11-27-22-41-29 -maxdepth 2 -iname '*social*'` 零命中），因此依赖对比只能基于 GCOS 现有包声明，Social 侧依赖 **UNKNOWN**。

### 8.1 源码目录归属（建议）
- 商户板块：`apps/web/src/app/dashboard/social/**`（页面）、`apps/web/src/lib/social/*`（API/状态）、`apps/web/src/components/social/*`（组件）——仿 W3 的 `lib/w3/*` + `components/w3/*` 组织（`find apps/web/src` 证实存在）。
- 平台治理：`apps/web/src/app/platform/(console)/social/**`。
- 菜单注册：`config/navigation.ts` 增 `NavGroup`；能力标识：`lib/capability.ts` 增 `CAPABILITY.SOCIAL`。
- 服务端：Social API 模块按 `apps/api/src/app.module.ts:39-74` 注册范式接入；Migration 用独立编号空间 `S0001…`（02 契约 §1.5）。
- 路径别名：`apps/web/tsconfig.json:25-29` 仅 `@/* → ./src/*`，并入代码须改用该别名或相对路径；Social 仓库自有别名须改写（UNKNOWN：待 Social 仓库可见后核实）。

### 8.2 依赖冲突风险（基于真实 package.json）
| 项 | GCOS web 现状（`apps/web/package.json:13-35`） | 风险 |
|---|---|---|
| 框架 | `next ^15.1.3` / `react ^19.0.0` / `react-dom ^19.0.0` | 独立仓库若用 React 18 / Vite 将不兼容；契约规则 1 禁止以 React18/Vite 作正式运行时（`docs/frontend-handoff/README.md:104`） |
| UI | 自建 + Tailwind `^3.4.17` + `postcss`/`autoprefixer`，`clsx`/`tailwind-merge`/`lucide-react ^0.468` | 若 Social 引入 shadcn/Radix/antd/mui 或 Tailwind v4，需新增依赖并可能冲突 Token（自定义设计系统 `tailwind.config.ts:3-66`），标 **UNKNOWN** 待 Social 依赖清单 |
| workspace 包 | `@gcos/contracts`、`@gcos/shared`（`workspace:*`）；另有 `@gcos/scan-core`（API/worker 用） | `pnpm-workspace.yaml` 含 `apps/*`、`packages/*`；新增 Social app 需放 `apps/` 才能被 workspace 识别 |
| 版本管理 | 根 `packageManager: pnpm@10.28.2`、`engines.node>=22` | 独立仓库若用 npm/yarn 或 Node<22 需统一，UNKNOWN |
| 测试 | `vitest ^2.1.8`、`playwright-core`（根） | 测试栈不一致需对齐，UNKNOWN |

### 8.3 构建 / 部署方式
- **共用构建**：并入 `apps/web/src` 后由同一 `next build` 产出（`apps/web/package.json:8`）；由 `next start -p ${WEB_PORT:-3000}` 启动（`:7`）。不引入第二前端运行时，符合"原生板块、无二次登录"。
- **同源 API**：`next.config.mjs:7-9` rewrite `/api/:path*` → `${API_UPSTREAM}/api/:path*`；Social 端点登记到 `lib/api-endpoints.ts` 白名单后即走同源 Cookie（无 CORS 需求）。独立前端包因 Core 无 `enableCors`（0 命中）+ Cookie httpOnly，`BLOCKED`（02 契约 §7）。
- **构建期必填参数**：`API_UPSTREAM` 必须显式设置（隔离 E2E 用 `http://127.0.0.1:3102`），否则产物固化默认值导致公开页 500（`docs/frontend-handoff/01_ARCHITECTURE.md:46`；`next.config.mjs:2`）。
- 无 Dockerfile / k8s / nginx / pm2 配置（前次 I/J 盘点全仓核实），生产部署形态 **UNKNOWN**。

### 8.4 回滚方式（建议，PROPOSED）
- 源码级：并入提交采用单一原子变更（页面 + 导航项 + capability + 端点白名单），回滚即 revert 该提交；菜单项是静态数组，移除即下线入口（无需数据库变更）。
- 能力标识：先以 `cap: "SOCIAL"` + `CapabilityBanner` 标注 `BLOCKED/UNVERIFIED`，未就绪时不提供可点击写操作（仿 `settings/account/page.tsx:56` 做法）。
- 数据级：Social 自建表（独立编号空间 S0001…），回滚不触碰 Core 冻结迁移；Core 侧不新增依赖 Social 的字段。
- 构建产物：保留 `NEXT_DIST_DIR`（`apps/web/package.json`/`next.config.mjs:4`）切换到上一构建目录即可快速回退前端产物（当前存在多个 `.next-*` 历史目录，实证可切换）。
- 备份：按 `I:/GCOS/BACKUP_CONFIG.json`（只读，`retention=1`、`SHA256`、源码镜像）执行并入前后备份；该文件明确不含生产数据，生产库回滚 **UNKNOWN / NOT_IMPLEMENTED**。

---

## 9) 证据覆盖与局限

- 覆盖：真实 `find` 计数（86 页 / 35 商户 / 28 平台 / 15 买家 / 7 营销 / 1 门户）；导航 / Layout / UI / 主题 / API Client / hooks 逐文件读取；权限机制全仓 grep；Social 全仓大小写不敏感搜索（含文件名）；RBAC 后端矩阵；package.json / tsconfig / 契约文件。
- 局限：①本盘点仅静态源码，未启动应用、未连 DB、未运行 E2E；②历史文档 `01_ARCHITECTURE.md:44` 称 77 页，与真实 86 页不符，本报告以真实文件计数为准；③ Social 独立仓库不可见，依赖冲突与别名改写为 UNKNOWN；④ `PermissionDeniedState`/`isPermissionDenied` 仅定义未接线，不可据此声称前端权限态已实现；⑤ IA 与权限矩阵全部 PROPOSED，Core 侧 0 实现，不得冒充已交付功能。

## 10) UNKNOWN 清单
| 项 | 分类 | 原因 |
|---|---|---|
| Social 独立仓库是否存在及其 package.json / tsconfig / 依赖版本 | UNKNOWN | 工作区及父目录未发现 SOC-* / social 仓库目录 |
| Social 前端依赖是否与 GCOS Tailwind v3 / React19 / Next15 冲突 | UNKNOWN | 待 Social 依赖清单可见后逐项比对 |
| Social 仓库路径别名 / 构建脚本是否需改写 | UNKNOWN | 同上 |
| `cap: "SOCIAL"` 与 Social 端点 operationId 是否已注册 | NOT_IMPLEMENTED（已核实 Core 侧无） | `capability.ts:31-230` 无 SOCIAL；`api-endpoints.ts` grep social 零命中 |
| `PermissionDeniedState` / `isPermissionDenied` 是否计划接入 Social 页面 | UNKNOWN | 当前 0 消费者，属未来设计决策 |
| 动态 `merchant_permission.permission_key`（0047）是否可用 | NOT_IMPLEMENTED | Migration 0047 未执行（02 契约 §4） |
| 生产部署形态（容器编排 / 反向代理 / TLS / 域名） | UNKNOWN | 全仓无 Dockerfile / k8s / helm / nginx / pm2 |
| 生产数据库回滚 / 全量恢复演练 | UNKNOWN / NOT_IMPLEMENTED | `I:/GCOS/BACKUP_CONFIG.json` 为源码镜像，不含生产数据 |
| 互动 / 洞察 / 设置页面的具体端点 | UNKNOWN | `03_GCOS_SOCIAL_API_CONTRACT.yaml:191-229` 未列出对应 operationId |
| 平台 Social 治理的精确权限位与 MFA 等级 | UNKNOWN | 需安全评审；仅知通用高风险规则（`high-risk-operation.registry.ts:210,216`） |
| 主题切换 / 暗色模式 | NOT_IMPLEMENTED | 未发现相关代码 |

---

**一句话结论**：GCOS 商户后台当前 35 页、平台 28 页，导航为静态 `config/navigation.ts`、权限由后端 Guard/RLS 独占、前端无权限 Context；全仓确认 **无任何 Social 页面/路由/菜单（NOT_IMPLEMENTED）**；本报告给出的 `/dashboard/social/**` IA 与 RBAC 对齐矩阵均为 PROPOSED，Social 作为原生板块应以同应用模块并入、共用 Next.js build 与同源会话，独立仓库代码并入的依赖冲突细节待仓库可见后确认（UNKNOWN）。
