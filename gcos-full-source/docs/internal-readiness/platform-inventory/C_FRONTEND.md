# C_FRONTEND — 全平台前端页面盘点（商户后台 + 平台后台 + 买家端）

- 任务：`GCOS-PLATFORM-INTEGRATION-AND-CAPABILITY-CLOSURE-001` 前端页面板块
- 性质：**只读盘点**，未修改任何源码；权威源 `E:/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127`
- 基线 HEAD：`1d5b58cda4935b05a58b68177f8ff899f2429ff7`；源码以 `apps/web/src`（ConsoleShell/Tailwind 新版）为准
- 盘点范围：`apps/web/src/app` 下 dashboard/**、platform/(console)/**、买家端 (buyer) 路由
- 口径：数据来源分「真实 API」「静态假数据」「诚实 BLOCKED/空态」三类；`SimpleTablePageView` 的表格行仅当 `REAL_ENDPOINTS[cfg.title]` 命中且非 DEMO 才走真实 API（`components/domain/SimpleTablePageView.tsx:161-178`），但其 `cfg.stats` 恒为静态示例（:195-199）。

---

## 0. 全局判定机制（先读）

| 机制 | 文件:行号 | 说明 |
|---|---|---|
| SimpleTablePageView 真假分流 | `components/domain/SimpleTablePageView.tsx:160-183` | `realMode = !DEMO_MODE && Boolean(REAL_ENDPOINTS[cfg.title])`；表格行走 `useApiList`，但 stats/cfg.rows 静态兜底 |
| 诚实兜底文案 | 同上 :179-183 | 无 spec 时明示「尚无经核实的真实后端列表接口」，不展示演示数据 |
| API 白名单 | `lib/api-endpoints.ts`（252 条唯一 path） | 页面应通过 `API_PATHS.*` 引用；硬编码 path 需人工核对 |
| 鉴权跳转 | `src/middleware.ts:12-33` | 仅 `/dashboard/*`、`/platform/*` 检查 cookie 存在，权限由服务端守卫裁决 |
| DEMO_MODE | `lib/api-client.ts:33` | `NEXT_PUBLIC_DEMO_MODE==='true'` 才启用演示分支，默认走真实 API |

---

## 1. 商户后台 dashboard/** 盘点

### 1.1 真实接线页（useApiDetail / useApiList / apiPost 直连）

| 路由 | 文件:行号 | 用途/角色 | 菜单入口 | 数据来源(API) | 状态/按钮 | 判定 |
|---|---|---|---|---|---|---|
| `/dashboard` | `app/dashboard/page.tsx:33,52,65,67` | 经营仪表盘/商户 | 概览 | GET /orders、/products、/merchant/reports/overview(本轮修400)、/auth/me | 真实；欢迎语来自 /auth/me；无静态 Stat | 真实接线 |
| `/dashboard/orders` | `app/dashboard/orders/page.tsx:30,31` | 订单列表/商户 | 交易 | GET /orders（map 后端字段） | 真实；分页/搜索客户端 | 真实接线(DEMO 分支用 mock) |
| `/dashboard/orders/[orderNo]` | `app/dashboard/orders/[orderNo]/page.tsx:24-25` | 订单详情 | 列表进入 | GET /orders/:orderNo | useApiDetail 真实 | 真实接线 |
| `/dashboard/products` | `app/dashboard/products/page.tsx:18,19` | 商品列表 | 交易 | GET /products | 真实(DEMO mock 分支) | 真实接线 |
| `/dashboard/products/[id]` | `app/dashboard/products/[id]/page.tsx:16` | 商品详情 | 列表进入 | GET /products/:id + ApiTable path=/files | 真实 | 真实接线 |
| `/dashboard/products/new` | `app/dashboard/products/new/page.tsx:9-11` | 新建商品 | 列表按钮 | POST /products（ProductForm :65） | 真实 | 真实接线 |
| `/dashboard/products/[id]/edit` | `app/dashboard/products/[id]/edit/page.tsx:6-7` | 编辑商品 | — | **入口读 `lib/mock-data` 的 products 找初始值**，写操作走 PATCH /products/:id | ⚠️ 静态假数据初始化 | **契约不匹配**：初始值来自 mock 而非 GET /products/:id，SRI 商品会 notFound |
| `/dashboard/refunds` | `app/dashboard/refunds/page.tsx:32` | 售后退款 | 客户与售后 | ApiTable GET /merchant/refunds | 真实 | 真实接线 |
| `/dashboard/fulfillment` | `app/dashboard/fulfillment/page.tsx:62` | 履约中心 | 交易 | ApiTable GET /merchant/fulfillment/orders + 只读验收判定 | 真实列表；写操作 BLOCKED(0043)；状态机图为示意 | 真实接线(写 BLOCKED) |
| `/dashboard/fulfillment/[orderNo]` | `.../[orderNo]/page.tsx:7-13` | 履约详情 | 列表进入 | 无读端点(BLOCKED_MIGRATION_0043) + 只读 acceptance/evaluate | 诚实 BLOCKED 空态 | 诚实限制 |
| `/dashboard/settlement` | `app/dashboard/settlement/page.tsx:33,106` | 收款结算 | 资金与数据 | GET /merchant/settlement/center + /applications | 真实；无提现/放款按钮 | 真实接线 |
| `/dashboard/reports` | `app/dashboard/reports/page.tsx:23,57` | 经营报表 | 资金与数据 | GET /merchant/reports/overview + /ops/governance | 真实字段 + REPORTING_MOCK_WARNING | 真实接线 |
| `/dashboard/transactions` | `app/dashboard/transactions/page.tsx:1` → `TransactionLedgerView.tsx:34` | 交易与财务 | 资金与数据 | GET /merchant/transactions | 真实 | 真实接线 |
| `/dashboard/store` | `app/dashboard/store/page.tsx:17,50` | 店铺设置 | 店铺与建站 | GET /store + PATCH /store/:id | 真实 | 真实接线 |
| `/dashboard/settings/profile` | `.../profile/page.tsx:15,40` | 商户资料 | 设置 | GET/PATCH /merchant/profile | 真实 | 真实接线 |
| `/dashboard/settings/identity` | `.../identity/page.tsx:22,61` | 身份认证 | 设置 | GET /merchant/kyb/status + /history | 真实 + INTERNAL_SIMULATION 标注 | 真实接线(模拟事实) |
| `/dashboard/settings/provider` | `.../provider/page.tsx:28-29,61` | Provider 账户 | 设置 | GET /merchant/provider-account + binding + /capabilities | 真实读 + 激活写(模拟) | 真实接线(Provider 模拟) |
| `/dashboard/settings/account` | `.../account/page.tsx:14,38-41` | 账户安全 | 设置 | GET /auth/me + MFA/会话 POST | 真实 | 真实接线 |
| `/dashboard/settings/team` | `.../team/page.tsx:19-20,54-59,84-107` | 团队权限 | 设置 | GET /merchant/team/members + invitations，PATCH role/remove，POST invite | 真实全 CRUD | 真实接线 |
| `/dashboard/settings/subscription` | `.../subscription/page.tsx:45-62,118-148` | 订阅与权益 | 设置 | GET /merchant/subscription + events + entitlement，POST transitions | 真实 + INTERNAL_SIMULATION/NOT_LIVE 标注 | 真实接线(计费模拟) |
| `/dashboard/settings/fee-simulation` | `.../fee-simulation/page.tsx` | 费率模拟 | 设置 | POST /merchant/fees/simulate | 真实(fail-closed)，INTERNAL_SIMULATION 明示 | 真实接线(模拟) |
| `/dashboard/settings/tenant-lifecycle` | `.../tenant-lifecycle/page.tsx` | 租户导出/关闭 | 设置 | GET closure-eligibility + POST export/closure-request | 真实(fail-closed)，deletionPerformed:false | 真实接线(未执行删除) |
| `/dashboard/settings/notification-preferences` | `.../notification-preferences/page.tsx` | 通知偏好 | 设置 | GET/PATCH /merchant/notification-preferences + POST unsubscribe | 真实(fail-closed)，进程内/未持久化明示 | 真实接线(未持久化) |
| `/dashboard/settings/page.tsx` | `app/dashboard/settings/page.tsx` | 设置总览 | 设置 | 无 API（纯导航聚合） | 静态卡片，状态文案写死（如「KYB 审核中」「5 名成员」） | ⚠️ 静态展示(导航页，非数据页) |

### 1.2 SimpleTablePageView 瘦页面（配置驱动）

| 路由 | cfg(文件) | cfg.title | 表格数据 | stats | 判定 |
|---|---|---|---|---|---|
| `/dashboard/customers` | merchant-pages.ts:3 `customersPage` | 客户管理 | 真实 GET /merchant/customers | 静态 | 表格真实/stats静态 |
| `/dashboard/disputes` | console-pages.ts:10 `merchantDisputesPage` | 争议处理 | 真实 GET /merchant/ops/disputes | 静态 | 表格真实/stats静态 |
| `/dashboard/files` | console-pages.ts:33 `merchantFilesPage` | 数字文件 | 真实 GET /files | 静态 | 表格真实/stats静态 |
| `/dashboard/notifications` | merchant-pages.ts:39 `notificationsPage` | 通知中心 | 真实 GET /merchant/ops/notifications | 静态(未读7等) | 表格真实/stats静态 |
| `/dashboard/tickets` | console-pages.ts:63 `merchantTicketsPage` | 售后工单 | 真实 GET /merchant/ops/tickets | 静态 | 表格真实/stats静态 |

### 1.3 建站 W1/W2/W3 与模板

| 路由 | 文件:行号 | 数据来源 | 判定 |
|---|---|---|---|
| `/dashboard/website` | `app/dashboard/website/page.tsx` | 静态 W1/W2/W3 介绍卡 + CapabilityBanner | 静态展示(入口导航页) |
| `/dashboard/website/quick` | `.../quick/page.tsx:18-35` | 真实 templateGallery() → GET /website/templates/gallery | 真实接线 |
| `/dashboard/website/template` | `.../template/page.tsx:18-35` | 真实 templateGallery() | 真实接线 |
| `/dashboard/website/templates` | `.../templates/page.tsx:177,315` | 真实 /website/templates + import，无数据时空态 | 真实接线 |
| `/dashboard/website/editor/**` | editor/page.tsx:1 等 | W3 内核（C 组 w3-lead 域，本盘点不深入） | W3 引擎，另见 ARCHITECTURE_EVIDENCE |

---

## 2. 平台后台 platform/(console)/** 盘点

### 2.1 真实接线页

| 路由 | 文件:行号 | 用途/角色 | 数据来源(API) | 按钮接线 | 判定 |
|---|---|---|---|---|---|
| `/platform` | `platform/(console)/page.tsx:52` | 平台总览 | GET /platform/dashboard | 真实；无 /platform/trust 死链(已修) | 真实接线 |
| `/platform/login` | `platform/login/page.tsx:8,29` | 平台登录 | POST /platform/auth/login | 真实 | 真实接线 |
| `/platform/merchants` | `.../merchants/page.tsx:19` | 商户管理 | GET /platform/merchants | 真实 | 真实接线 |
| `/platform/merchants/[id]` | `.../merchants/[id]/page.tsx:13,61` | 商户详情/状态变更 | GET /platform/merchants/:id + POST status(reason+confirmPassword) | 真实 | 真实接线 |
| `/platform/disputes` | `.../disputes/page.tsx:16` | 争议列表 | ApiTable GET /platform/ops/disputes | 真实 | 真实接线 |
| `/platform/disputes/[id]` | `.../disputes/[id]/page.tsx:14,41-43` | 争议裁决 | GET dispute/:id + POST under_review/resolve/close | 真实 | 真实接线 |
| `/platform/incidents` | `.../incidents/page.tsx:32,42` | 事故中心 | POST /platform/ops/incidents + list | 真实 | 真实接线 |
| `/platform/incidents/[id]` | `.../incidents/[id]/page.tsx:16,42` | 事故详情 | GET + POST transitions(reason) | 真实 | 真实接线 |
| `/platform/reconciliation` | `.../reconciliation/page.tsx:26,45` | 三方对账观察 | GET /platform/ledger + /differences | 只读 OBSERVATION_ONLY | 真实接线(只读) |
| `/platform/refunds` | `.../refunds/page.tsx:24,40-42` | 退款审批 | GET /platform/refunds + POST review/decision/resolve_unknown | 真实(confirmPassword) | 真实接线 |
| `/platform/orders/[orderNo]` | `.../orders/[orderNo]/page.tsx:13` | 订单观察详情 | GET /platform/orders/:orderNo | 真实 | 真实接线 |
| `/platform/settings` | `.../settings/page.tsx:23,77` | 平台设置 | GET/PUT /platform/ops/settings + Provider/Fee/Subscription 面板 | 真实写(reason+owner) | 真实接线 |
| `/platform/settings/feature-flags` | `.../feature-flags/page.tsx:27,62` | 功能开关 | GET/PUT /platform/ops/settings | 真实；非布尔键只读、reason≥3 | 真实接线 |
| `/platform/ops/tasks` | `.../ops/tasks/page.tsx:11,27` | 运维任务 | GET /platform/ops/outbox | 真实；无示例任务 | 真实接线 |
| `/platform/system` | `.../system/page.tsx:18-30` | 系统运维 | **无 API，4 个 Stat 全为「示例」** | NOOP/INTERNAL_SIMULATION 明示 | ⚠️ 静态假数据(已诚实标注) |
| `/platform/tickets/[id]` | `.../tickets/[id]/page.tsx:14,40-45` | 工单处理详情 | GET ticket + POST reply/assign/start/resolve/close/reopen | 真实 | 真实接线 |
| `/platform/reports` | `.../reports/page.tsx:5-7` | 运营报表 | cfg platformReportsPage(→/platform/dashboard) | stats 静态 + REPORTING_MOCK_WARNING | 表格真实/stats静态 |

### 2.2 平台 SimpleTablePageView 瘦页面

| 路由 | cfg(title) | 表格数据 | stats | 判定 |
|---|---|---|---|---|
| `/platform/audit` | auditPage「权限审计」(admin-pages.ts:192) | 真实 GET /platform/audit | 静态 | 表格真实/stats静态 |
| `/platform/identity/cases` | compliancePage「身份合规」(admin-pages.ts:15) | 真实 GET /platform/identity/cases | 静态 | 表格真实/stats静态 |
| `/platform/ledger` | platformLedgerPage「财务账本」(console-pages.ts:190) | 真实 GET /platform/ledger | 静态 | 表格真实/stats静态 |
| `/platform/notifications` | notificationsPage「通知管理」(admin-pages.ts:175) | 真实 GET /platform/ops/notifications | 静态(投递3420) | 表格真实/stats静态 |
| `/platform/orders` | transactionsPage「交易管理」(admin-pages.ts:66) | 真实 GET /platform/orders | 静态 | 表格真实/stats静态 |
| `/platform/products` | modProductsPage「商品监管」(admin-pages.ts:49) | 真实 GET /platform/products | 静态 | 表格真实/stats静态 |
| `/platform/risk` | riskPage「风险中心」(admin-pages.ts:104) | 真实 GET /platform/risk | 静态(可用评分0) | 表格真实/stats静态；评分未接(BLOCKED) |
| `/platform/roles` | platformRolesPage「角色权限」(console-pages.ts:232) | 真实 GET /platform/ops/users | 静态 | 表格真实/stats静态 |
| `/platform/stores` | storesPage「店铺监管」(admin-pages.ts:32) | 真实 GET /platform/stores | 静态 | 表格真实/stats静态 |
| `/platform/tickets` | platformTicketsPage「工单处理」(console-pages.ts:253) | 真实 GET /platform/ops/tickets | 静态 | 表格真实/stats静态 |
| `/platform/users` | usersPage「用户管理」(admin-pages.ts:139) | 真实 GET /platform/ops/users | 静态(注册12840) | 表格真实/stats静态 |

---

## 3. 买家端 (buyer)/** 盘点

| 路由 | 文件:行号 | 用途 | 数据来源(API) | 判定 |
|---|---|---|---|---|
| `/s/[slug]` | `app/(buyer)/s/[slug]/page.tsx:5,84` | 公开店铺页 | **本地 `CATALOG` 常量静态数组**（4 个商品） | ⚠️ 静态假数据冒充店铺 |
| `/s/[slug]/products/[id]` | `.../products/[id]/page.tsx` | 商品详情 | 需核（见 w3 public product） | 待核 |
| `/w/[slug]` | `app/(buyer)/w/[slug]/page.tsx:19` | 已发布网站 | 真实 GET /public/websites/:slug；演示站回退标注 | 真实接线 |
| `/w/[slug]/[pageSlug]` | `.../[pageSlug]/page.tsx` | 已发布站点子页 | 同 /w 内核 | 真实接线 |
| `/cart/[cartId]` | `cart/[cartId]/page.tsx:69,113,127` | 购物车 | GET /buyer/carts/:cartId + PATCH/DELETE items(expectedVersion) | 真实接线 |
| `/cart/recover` | `cart/recover/page.tsx:33,51` | 跨设备恢复 | GET /buyer/carts/recover + POST claim | 真实接线 |
| `/checkout/[slug]/[productId]` | `checkout/.../page.tsx:14` | 结算 | 真实 getPublicProduct → GET /public/stores/:slug/products/:id | 真实接线(无兜底) |
| `/pay/[orderNo]` | `pay/[orderNo]/page.tsx:5-9` → PayPanel | 支付页 | POST /orders/:orderNo/pay 真实，但 **amount="299.00"/productName 硬编码传入 PayPanel** | ⚠️ 契约不匹配：展示金额/商品名是硬编码，非服务端 |
| `/pay/[orderNo]/dispute` | `pay/[orderNo]/dispute/page.tsx` → DisputeForm | 支付争议 | POST /buyer/ops/disputes 真实 | 真实接线(表单) |
| `/order/[orderNo]` | `order/[orderNo]/page.tsx:104,132` | 买家订单详情 | POST /public/orders/:orderNo/query + download-url | 真实接线 |
| `/orders` | `orders/page.tsx:66` | 买家订单列表 | GET /buyer/orders | 真实接线(DEMO 空态) |
| `/refunds` | `refunds/page.tsx:61` | 退款查询 | GET /buyer/refunds/:id | 真实接线(DEMO 空态) |
| `/notifications` | `notifications/page.tsx:27-28` | 买家通知 | GET /buyer/ops/notifications | 真实接线 |
| `/support/new` | `support/new/page.tsx:31` | 新建工单 | POST /buyer/ops/tickets | 真实接线 |
| `/support/tickets` | `support/tickets/page.tsx:5-9` | 工单列表 | **本地 `TICKETS` 静态数组**，页脚标 UNVERIFIED | ⚠️ 静态假数据(已标 UNVERIFIED) |
| `/portal` | `app/portal/page.tsx:13` | 门户入口 | 本地 entries 数组静态导航 | 静态导航页 |

---

## 4. 问题分类清单

### 4.1 静态假数据冒充 API（B 类内部可修）
1. `app/(buyer)/s/[slug]/page.tsx:5,84` — CATALOG 常量冒充店铺商品；应接 GET /public/stores/:slug/products 或公开商品投影。
2. `app/dashboard/products/[id]/edit/page.tsx:6-7` — 从 `lib/mock-data` 取初始值；应接 GET /products/:id。
3. `app/(buyer)/pay/[orderNo]/page.tsx:5-9` — amount/productName 硬编码；应由订单查询端点返回。
4. `app/platform/(console)/system/page.tsx:18-30` — 4 个 Stat「示例」，已诚实标 NOOP（不算冒充，但不能当真实运维数据）。
5. 全部 `SimpleTablePageView` 页的 `cfg.stats`（cfg 文件 stats 数组）— 静态数字冒充统计；表格行虽真实，stats 仍假。涉及 merchant-pages.ts / admin-pages.ts / console-pages.ts 全部配置。
6. `app/dashboard/settings/page.tsx` — 设置总览静态状态文案（KYB 审核中/5 名成员等），导航页性质，非数据页。

### 4.2 死按钮 / 假按钮
1. 本轮盘点未发现「无 onClick 无 disabled 的纯装饰按钮」；履约详情 `.../[orderNo]/page.tsx:83-88` 的「推进到待验收/提交最终交付物」为 disabled 并明确 BLOCKED_MIGRATION_0043（诚实禁用，非死按钮）。
2. `app/(buyer)/support/tickets/page.tsx` 列表项 Link 全部指向 `/support/new`（新建），非对应工单详情 — **软死链**（点击不进入所展示工单）。

### 4.3 契约不匹配（调用路径 vs 后端）
1. 所有硬编码 path 均已在后端核验存在：`/merchant/fulfillment/orders`(fulfillment.controller.ts:82)、`/merchant/reports/ops/governance`(reporting.controller.ts:51)、`/merchant/kyb/history`(merchant-kyb.controller.ts:88)、`/merchant/provider-account/capabilities`(merchant-provider-account.controller.ts:70)、`/merchant/settlement/applications`(settlement-center.controller.ts:44) — **无幽灵端点**。
2. 本轮 5 个新 fail-closed 端点后端已建 controller：tenant-lifecycle(3)、fee-simulation:54、notification-preferences(3)、order-acceptance:30、usage:quota:38；前端 API_PATHS 已登记 — 契约对齐。
3. `/dashboard/products/[id]/edit` 依赖 mock 存在性判断，SRI 后端商品在编辑页会 404 — 前端契约缺陷。

### 4.4 无入口功能
1. **Social 入口**：全库 `find app -type d | grep -i social` = 0，`grep -rli Social config/` = 0 — team-lead 点名的 Social 入口**实际不存在**（无页面、无菜单）。
2. **Traffic 入口**：同样 0 命中 — **不存在**。
3. 8 个孤儿配置（定义但无页面引用）：`teamPage`、`disputesPage`、`financePage`、`plansPage`（admin-pages.ts）、`merchantTransactionsPage`、`merchantIdentityPage`、`merchantProfilePage`、`merchantProviderPage`（console-pages.ts）— 无入口死配置。
4. `/dashboard/notifications` 在 `merchantNav` 设置组与「通知中心」重复指向同一路由？核查：仅设置组一项 href=/dashboard/notifications，无重复菜单项。

### 4.5 重复页面
1. `/platform/orders`（交易管理，SimpleTable）与 `/platform/orders/[orderNo]`（详情）为列表/详情关系，非重复。
2. `/dashboard/reports` 与 `/platform/reports` 均为报表但角色不同（商户/平台），cfg 不同，非重复。
3. `admin-pages.ts` 的 `disputesPage`「工单争议」与 `platformTicketsPage`「工单处理」语义重叠，但前者未被引用（孤儿）。

---

## 5. 可内部修复项（供整合整改参考，均未在本轮执行）

| 优先级 | 项 | 修复动作 | 涉及文件 |
|---|---|---|---|
| 高 | `/s/[slug]` 静态 CATALOG | 接公开店铺商品 API；无数据时空态 | `app/(buyer)/s/[slug]/page.tsx` |
| 高 | `/pay/[orderNo]` 硬编码金额/商品名 | 由订单查询端点返回，前端不写死 | `app/(buyer)/pay/[orderNo]/page.tsx` |
| 高 | `products/[id]/edit` mock 初始化 | 改 GET /products/:id 取初始值 | `app/dashboard/products/[id]/edit/page.tsx` |
| 中 | 全部 cfg.stats 静态 | 接服务端汇总字段或统一标「示例」 | merchant-pages.ts / admin-pages.ts / console-pages.ts |
| 中 | `support/tickets` 静态列表 | 接 /buyer/ops/tickets 真实端点（后端若有） | `app/(buyer)/support/tickets/page.tsx` |
| 中 | 8 个孤儿配置 | 确认无引用后删除或补页面 | lib/*-pages.ts |
| 低 | `settings/page.tsx` 静态状态文案 | 接真实字段或标「示例」 | `app/dashboard/settings/page.tsx` |
| 说明 | Social/Traffic 入口不存在 | 若 PRD 要求需新建路由+菜单（当前无，UNKNOWN 是否属契约范围） | config/navigation.ts + 新页面 |

---

## 6. 边界声明
- 只读盘点：未修改任何源码/配置；未连生产/真实 Provider/资金；未跑测试。
- 未把静态数据判为真实 API，也未把诚实 BLOCKED/NOOP 误判为假数据冒充。
- Social/Traffic 入口为实测 0 命中，标 UNKNOWN 是否存在于 PRD 契约，不猜测。
- 后端端点存在性按 `@Controller` + `@Get/@Post` 装饰器组合核验（非字符串拼接）。
