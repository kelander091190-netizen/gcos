# 03 — 买家 / 商户 / 平台三端 UI 与真实 API 接线盘点

- 工作包：`GCOS-CORE-COMMERCE-TRANSACTION-SYSTEM-COMPLETION`（P0，任务 #68）
- 角色：frontend-lead（只读盘点）；基线 HEAD `cb31952c24cb1d11064865a30fb5cb539fafd9d5`（`delivery/full-source-20261214`）
- 权威工作区：`E:\AI智能\2026-11-27-22-41-29\GCOS_WORKSPACE_20261127`；GitHub 副本禁反向覆盖
- 盘点时间：2026-12-15（UTC+8）；方法：逐文件读取源码 + `API_PATHS` 键解析 + `SimpleTablePageView` realMode 映射核对 + 全仓 grep
- **本阶段只读**：未修改任何源码；本文列出的问题均为待办，不代表已修复，也不代表任何能力 PASS。
- 交叉引用：Store.slug / Website.slug 的领域边界以 `06_W3_STORE_IDENTITY_BOUNDARY.md` 为权威，本文只核对前端消费侧。

## 0. 真实性分类口径

| 标记 | 含义 |
|---|---|
| `REAL_API` | 页面直接调用已登记的 `API_PATHS` 端点（或 `REAL_ENDPOINTS` 白名单端点），有 loading/error/empty 四态与 request_id；**不等于业务已验收** |
| `REAL_API_PARTIAL` | 有真实读端点，但写操作冻结 / 字段未完整接线 / 路径为硬编码字符串未走契约键 |
| `STATIC_EXAMPLE` | 展示本地数组或 `cfg.rows` / `cfg.stats` 示例值；仅在 `DEMO_MODE` 或显式标注「示例/示意」时才允许 |
| `NOT_IMPLEMENTED` | 页面明确声明未接数据源，且不展示任何替代记录 |
| `BLOCKED` / `BLOCKED_EXTERNAL` | 后端能力/迁移/外部依赖阻塞，前端 fail-closed 不渲染假状态 |
| `MOCK_ONLY` | 只走模拟支付/模拟 Provider，明确不得显示为真实资金动作 |
| `OBSERVATION_ONLY` | 只读观察，不构成资金结论或可执行动作 |
| `PERMISSION_DENIED` | 有会话/凭据拒绝态（401/403/权限不足），不伪装为空数据 |

`SimpleTablePageView` 的门禁事实（`components/domain/SimpleTablePageView.tsx:160-180`）：
`realMode = !DEMO_MODE && Boolean(REAL_ENDPOINTS[cfg.title])`；表格行在 realMode 下取服务端字段，否则取 `cfg.rows` 示例行；
`cfg.stats` 在 realMode 下只显示文字「以服务端返回为准」，**不会显示真实统计数字**（`:196-200`）；
无真实端点时提示「此页面尚无经核实的真实后端列表接口…」（`:179-181`），示例态标「示例数据」（`:234`）。

---

## 1. 买家端（公开店铺 / 交易 / 数字交付）

| # | 页面 / 路由 | 源码 | API key / endpoint | 真实性 | 证据与说明 |
|---|---|---|---|---|---|
| B1 | 公开店铺 `/s/[slug]` | `apps/web/src/app/(buyer)/s/[slug]/page.tsx` | `order.public_stores_slug_products_get` → `/public/stores/:slug/products`（`lib/api-endpoints.ts:264`），经 `lib/w3/api.ts:727 getPublicStoreProducts` | `REAL_API` | `:30` 调用；`force-dynamic`；live/empty/error 三态，错误显示 code + request_id；金额优先服务端 `display_amount`，否则 `presentMoney`，无 `/100` |
| B2 | 商品详情 `/s/[slug]/products/[id]` | `apps/web/src/app/(buyer)/s/[slug]/products/[id]/page.tsx` | `order.public_stores_slug_products_id_get` → `/public/stores/:slug/products/:id`（`:265`），经 `lib/w3/api.ts:768 getPublicProduct` | `REAL_API` | `:31` 调用；失败态显示 `res.error.code`/`request_id`；原 ITEMS mock 与虚构承诺已删；保留 `/checkout/{slug}/{id}` 入口 |
| B3 | 购物车 `/cart/[cartId]` | `apps/web/src/app/(buyer)/cart/[cartId]/page.tsx` | `buyer.buyer_carts_cartId_get` `:37`、`..._items_productId_patch` `:41`、`..._items_productId_delete` `:40` | `REAL_API` | 读 `:69-70`、改数量 `:112-113`、删除 `:127-128`（带 `expectedVersion`）；`DEMO_MODE` 下不发请求（`:62`） |
| B4 | 购物车恢复 `/cart/recover` | `apps/web/src/app/(buyer)/cart/recover/page.tsx` | `buyer.buyer_carts_recover_get` `:43`、`..._cartId_claim_post` `:44` | `REAL_API` | 邮箱查询 `:33-34`、领取 `:51-52`；演示态显式标注 |
| B5 | Checkout `/checkout/[slug]/[productId]` | `apps/web/src/app/(buyer)/checkout/[slug]/[productId]/page.tsx`、`components/buyer/CheckoutForm.tsx` | 商品：B2 的 `getPublicProduct`（页面 `:23`）；提交：`buyer.buyer_carts_prepare_post` `/buyer/carts/prepare` `:42`、`buyer.buyer_checkout_post` `/buyer/checkout` `:45` | `REAL_API` | 无本地商品表；金额只在服务端返回 `amounts` 时展示（CheckoutForm `:92-107`）；成功后跳 `/pay/{orderNo}` |
| B6 | 支付页 `/pay/[orderNo]` | `apps/web/src/app/(buyer)/pay/[orderNo]/page.tsx`、`components/buyer/PayPanel.tsx` | `order.public_orders_orderNo_pay_post` → `/public/orders/:orderNo/pay` `:261` | `MOCK_ONLY` + `BLOCKED` | 页面传 `amount/currency/productName = null`（`:11`），权威值需 `POST /public/orders/:orderNo/query`（`:262`）且持 accessToken，本页不持有（`:5-6`）；PayPanel `:39` 模拟支付、`:65` MOCK_ONLY 明示 |
| B7 | 支付结果 | 同上 `PayPanel` 的 `mock_done` 分支 | 同上 | `MOCK_ONLY` | 只显示「已模拟（非真实）」，不进入真实收款/履约结论 |
| B8 | 支付争议 `/pay/[orderNo]/dispute` | `apps/web/src/app/(buyer)/pay/[orderNo]/dispute/page.tsx`、`components/buyer/DisputeForm.tsx` | `ops.buyer_ops_disputes_post` → `/buyer/ops/disputes` `:202` | `REAL_API` | 页面仅传 `orderNo` 给表单（`:3-5`）；表单 `:31` 真实提交 |
| B9 | 订单列表 `/orders` | `apps/web/src/app/(buyer)/orders/page.tsx` | `buyer.buyer_orders_get` → `/buyer/orders` `:49` | `REAL_API` | `:66-67`；401→登录引导、错误→request_id+重试；`:4-7` 明确禁止静态示例订单 |
| B10 | 订单详情 / 数字下载 `/order/[orderNo]` | `apps/web/src/app/(buyer)/order/[orderNo]/page.tsx` | `order.public_orders_orderNo_query_post` `:262`；`..._download_url_post` `:260` | `REAL_API` / `PERMISSION_DENIED` | 查询 `:104-105`（body 携带订单凭据）、下载 `:132-133`；`can_download` 为 false 时明确「未授权」（`:286-304`），不存在独立「数字商品库」页 |
| B11 | 买家数字商品库 / 我的下载 | **无独立路由**（`apps/web/src/app/(buyer)` 下无 library/downloads 目录） | — | `NOT_IMPLEMENTED` | 下载能力仅挂靠 B10 订单详情；任务书 12.1 所列「数字商品库」缺入口 |
| B12 | 服务订单（买家侧） | **无独立路由**；商户侧见 M6/M7 | — | `NOT_IMPLEMENTED` | 未见买家服务订单列表/详情/验收页；ORD-007 只在商户侧做只读判定 |
| B13 | 退款 `/refunds` | `apps/web/src/app/(buyer)/refunds/page.tsx` | `refund.buyer_refunds_refundId_get`，经 `fillPath` 按退款单号查询 | `REAL_API` + 冻结 | 文件头 `:5-7` 明示后端无「买家退款列表」端点故不伪造列表；`:61-62` 查询；`:97-100` 退款资金操作冻结（422 `REFUND_AUTHORITATIVE_EVIDENCE_MISSING`） |
| B14 | 售后工单列表 `/support/tickets` | `apps/web/src/app/(buyer)/support/tickets/page.tsx` | 无 | `NOT_IMPLEMENTED` | 已删除 TICKETS 假工单；主体 `EmptyHint` + Badge `NOT_IMPLEMENTED`；保留「新建工单」入口 |
| B15 | 新建工单 `/support/new` | `apps/web/src/app/(buyer)/support/new/page.tsx` | `ops.buyer_ops_tickets_post` → `/buyer/ops/tickets` `:210`（后端 `buyer-ops.controller.ts:206 @Post('tickets')`） | `REAL_API` | 真实提交；成功页明示「列表页尚未接入查询接口（NOT_IMPLEMENTED）」 |
| B16 | 买家通知 `/notifications` | `apps/web/src/app/(buyer)/notifications/page.tsx` | `ops.buyer_ops_notifications_get` | `REAL_API` | `useApiList`；`DEMO_MODE` 显式提示，不冒充真实数据 |

**买家端缺口**：B11 数字商品库、B12 服务订单无页面入口；B6 支付页因缺订单访问凭据无法展示权威金额与商品名（已 fail-closed，但闭环需补凭据传递方案，且不得把 accessToken 放进 URL）。

---

## 2. 商户端（商品 / 订单 / 支付 / 履约 / 文件 / 服务 / 退款 / 争议 / 资金）

| # | 页面 / 路由 | 源码 | API key / endpoint | 真实性 | 证据与说明 |
|---|---|---|---|---|---|
| M1 | 商品列表 `/dashboard/products` | `app/dashboard/products/page.tsx` | `useApiList(DEMO_MODE ? null : "/products")` | `REAL_API`（演示态 `STATIC_EXAMPLE`） | `:18-32`；价格在映射时用 `formatMoney(minor, currency)`，无 `/100`；`DEMO_MODE` 用 `lib/mock-data.products` |
| M2 | 商品详情 `/dashboard/products/[id]` | `app/dashboard/products/[id]/page.tsx` | `product.products_id_get` → `/products/:id` | `REAL_API` | `useApiDetail` |
| M3 | 商品编辑 / 新建 | `app/dashboard/products/[id]/edit/page.tsx`、`new/page.tsx`、`components/domain/ProductForm.tsx` | GET `/products/:id`、PATCH `/products/:id`；`store.store_get` → `/store/` | `REAL_API` | 初值 `minorToDecimalString`；PATCH 仅 `{name,description,amountMinor,pricingCurrency}`；POST 另含 `storeId/type/status`；保存后 `detail.reload()`；无权限/404 分别显示 |
| M4 | 订单列表 `/dashboard/orders` | `app/dashboard/orders/page.tsx` | `useApiList("/orders")` | `REAL_API`（演示态 `STATIC_EXAMPLE`） | `:30-47` 真实映射；`:49` `DEMO_MODE ? orders : realOrders`；导出按钮 disabled（`:69` 未接入） |
| M5 | 订单详情 `/dashboard/orders/[orderNo]` | `app/dashboard/orders/[orderNo]/page.tsx` | `order.orders_orderNo_get` | `REAL_API` | `useApiDetail`；履约区块标 `BLOCKED_MIGRATION_0043`（`:59`） |
| M6 | 履约中心 `/dashboard/fulfillment` | `app/dashboard/fulfillment/page.tsx` | 无履约读端点；`lib/mock-data.serviceStates` 状态机示意 | `STATIC_EXAMPLE` + `BLOCKED` | 卡片明示「仅示意，不代表具体订单当前状态」（`:36`），但 `i===2` 高亮为当前阶段（`:40`）；`:32` 写操作 BLOCKED |
| M7 | 履约详情 `/dashboard/fulfillment/[orderNo]` | `app/dashboard/fulfillment/[orderNo]/page.tsx` | 无；后端 `buyer-fulfillment.service.ts` 返回 `BLOCKED_MIGRATION_0043` | `BLOCKED` | 文件头 `:11-12`、CapabilityBanner `:34`、事件 `EmptyHint` `:61`、数据源 Badge `:81`；不显示假时间线 |
| M8 | 交易与支付 `/dashboard/transactions` | `app/dashboard/transactions/page.tsx`、`components/domain/TransactionLedgerView.tsx` | `merchant.merchant_transactions_get` → `/merchant/transactions`（`:166`） | `REAL_API` | 页面仅挂载组件（`:8-9`）；组件 `useApiList`（`:34-35`），契约键明示（`:271`） |
| M9 | 数字文件 `/dashboard/files` | `app/dashboard/files/page.tsx`、`lib/console-pages.ts:33 merchantFilesPage` | `SimpleTablePageView` realMode → `/files`（`SimpleTablePageView.tsx:35-38`） | `REAL_API` | 表格真实；`cfg.stats` 显示「以服务端返回为准」；示例行仅在非 realMode |
| M10 | 客户 `/dashboard/customers` | `app/dashboard/customers/page.tsx`、`lib/merchant-pages.ts:3 customersPage` | realMode → `/merchant/customers` | `REAL_API` | 同上门禁；`cfg.rows` 中 `$3,588.00` 等仅示例 |
| M11 | 退款 `/dashboard/refunds` | `app/dashboard/refunds/page.tsx` | `GET /merchant/refunds`（文件头 `:12`）、`ApiTable` | `REAL_API_PARTIAL` | 只读列表真实；写操作保持冻结（`:26`、`:37-41` 弹窗）；按钮「退款政策说明」无真实政策端点 |
| M12 | 争议 `/dashboard/disputes` | `app/dashboard/disputes/page.tsx`、`lib/console-pages.ts:10 merchantDisputesPage` | realMode → `/merchant/ops/disputes` | `REAL_API` | 示例行含 `DSP-2041/$158.00` 等（`:25-28`），仅在非 realMode 展示 |
| M13 | 工单 `/dashboard/tickets` | `app/dashboard/tickets/page.tsx`、`lib/console-pages.ts:63 merchantTicketsPage` | realMode → `/merchant/ops/tickets` | `REAL_API` | 示例行已换「示例工单-N」 |
| M14 | 服务 / 订阅 `/dashboard/settings/subscription` | `app/dashboard/settings/subscription/page.tsx` | `subscription.merchant_subscription_*`（get/events/post/transitions/entitlement） | `REAL_API_PARTIAL` | 标注 `NOT_LIVE`；契约端点已登记 |
| M15 | 资金观察 `/dashboard/settlement` | `app/dashboard/settlement/page.tsx` | 硬编码 `/merchant/settlement/center`（`:33`）、`/merchant/settlement/applications`（`:106`） | `REAL_API_PARTIAL` + `OBSERVATION_ONLY` | 路径未走 `API_PATHS`（契约治理缺口）；`:44 NOT_LIVE`、`:65 NOT_VERIFIED`；七状态显示「以服务端返回为准」而非真值 |
| M16 | 数据分析 `/dashboard/reports` | `app/dashboard/reports/page.tsx` | 硬编码 `/merchant/reports/overview?from&to`（`:18-25`） | `REAL_API_PARTIAL` | 真实 UTC 区间；路径未用 `API_PATHS.report.merchant_reports_overview_get` |
| M17 | 通知 `/dashboard/notifications` | `app/dashboard/notifications/page.tsx`、`lib/merchant-pages.ts:39 notificationsPage` | realMode → `/merchant/ops/notifications` | `REAL_API` | 与平台「通知管理」同名不同 cfg，端点各自正确 |
| M18 | 仪表盘 `/dashboard` | `app/dashboard/page.tsx` | `auth.auth_me_get`、`/orders`、`/products`、`/merchant/reports/overview?…` | `REAL_API`（演示态 `STATIC_EXAMPLE`） | `DEMO_MODE` 时用 `merchantStats` 假 GMV/订单数（`:81`、`lib/mock-data.ts:8-13`）；真实态统计取服务端 |

**商户端缺口**：无「服务订单」独立页（仅 M6/M7 履约与 M14 订阅）；资金观察的结算状态七项为 `NOT_VERIFIED` 占位，未展示真实 Provider 事实。

---

## 3. 平台端（订单 / 异常 / 退款 / 争议 / 审计 / 对账差异）

| # | 页面 / 路由 | 源码 | API key / endpoint | 真实性 | 证据与说明 |
|---|---|---|---|---|---|
| P1 | 平台概览 `/platform` | `app/platform/(console)/page.tsx` | `platform.platform_dashboard_get` → `/platform/dashboard`（`:52`） | `REAL_API` | 文件头 `:6-11` 明示已移除 `platformMerchants/trustCases` 与硬编码 Stat；不再有静态漏斗 |
| P2 | 订单列表 `/platform/orders` | `app/platform/(console)/orders/page.tsx`、`lib/admin-pages.ts:66 transactionsPage` | realMode「交易管理」→ `/platform/orders` | `REAL_API` | `SimpleTablePageView`；示例行 `txn_*` 与 `$` 金额仅非 realMode；`cfg.stats` 非真值 |
| P3 | 订单详情 `/platform/orders/[orderNo]` | `app/platform/(console)/orders/[orderNo]/page.tsx` | `platform.platform_orders_orderNo_detail_get` → `/platform/orders/:orderNo/detail`（`:286`） | `REAL_API` + `PERMISSION_DENIED` 边界 | `useApiDetail`（`:13`）；`:33` 明示平台不代商户改单 |
| P4 | 异常 / 事故中心 `/platform/incidents` | `app/platform/(console)/incidents/page.tsx` | `incident.platform_ops_incidents_get`（`:42`）、`..._post`（`:32`） | `REAL_API` | 列表+创建均真实，写需 CSRF（`:10`） |
| P5 | 事故详情 `/platform/incidents/[id]` | `app/platform/(console)/incidents/[id]/page.tsx` | `incident.platform_ops_incidents_id_get`（`:16`）、`..._transitions_post`（`:42`） | `REAL_API` | 只显示服务端字段，失败显示 request_id（`:48`） |
| P6 | 退款审批 `/platform/refunds` | `app/platform/(console)/refunds/page.tsx` | `refund.platform_refunds_get`（`:24`）、`..._review_post`/`..._decision_post`/`..._resolve_unknown_post`（`:40-42`） | `REAL_API` | step-up 二次验证；`resolve-unknown` 需 evidenceSha256；不伪造资金结论 |
| P7 | 争议列表 `/platform/disputes` | `app/platform/(console)/disputes/page.tsx` | `ops.platform_ops_disputes_get`（`:16`） | `REAL_API` | 页面声明「只展示真实争议记录」（`:13`） |
| P8 | 争议详情 `/platform/disputes/[id]` | `app/platform/(console)/disputes/[id]/page.tsx` | `ops.platform_ops_disputes_id_get`（`:14`）+ `..._under_review_post`/`..._resolve_post`/`..._close_post`（`:41-43`） | `REAL_API` | 终态不可变，非法流转交服务端拒绝（`:50`） |
| P9 | 审计 `/platform/audit` | `app/platform/(console)/audit/page.tsx`、`lib/admin-pages.ts:192 auditPage` | realMode「权限审计」→ `/platform/audit` | `REAL_API` | 示例行 `8,420` 等仅在非 realMode；真实态 stats 为「以服务端返回为准」 |
| P10 | 对账 / 差异 `/platform/reconciliation` | `app/platform/(console)/reconciliation/page.tsx`、`components/domain/ReconciliationDifferencesPanel.tsx` | 「财务账本」realMode → `/platform/ledger`（`:32`）；`observation.platform_reconciliation_differences_get` → `/platform/reconciliation/differences`（面板 `:54`） | `REAL_API` + `OBSERVATION_ONLY` + `NOT_LIVE` | tenantId 必须显式输入，未选不发请求（面板 `:52-60`）；`:35-36` 标 OBSERVATION_ONLY / NOT_LIVE；差异不等于资金划拨 |
| P11 | 财务账本 `/platform/ledger` | `app/platform/(console)/ledger/page.tsx`、`lib/console-pages.ts:190 platformLedgerPage` | realMode「财务账本」→ `/platform/ledger` | `REAL_API` | 示例行 `LE-77120/$1,284.00` 仅非 realMode |
| P12 | 运维任务 `/platform/ops/tasks` | `app/platform/(console)/ops/tasks/page.tsx` | 仅有 `ops.platform_ops_outbox_get` → `/platform/ops/outbox`（`:29`） | `BLOCKED` | 不存在 `/platform/ops/tasks`；不展示假任务，提供 outbox/audit 真实入口 |
| P13 | 商户 / 店铺 / 商品 / 用户 / 角色 / 通知 / 风险 / 报表 | `platform/(console)/{merchants,stores,products,users,roles,notifications,risk,reports}/page.tsx` | `useApiList` 或 `SimpleTablePageView` realMode → `/platform/merchants`、`/platform/stores`、`/platform/products`、`/platform/ops/users`、`/platform/ops/notifications`、`/platform/risk`、`/platform/dashboard` | `REAL_API` | 商户页 `:21-30` `DEMO_MODE ? platformMerchants : realMerchants`；其余按 `cfg.title` 命中 `REAL_ENDPOINTS` |

**平台端缺口**：P12 因无端点 BLOCKED（诚实标注，可作为后端补口候选）；P10 差异查询依赖人工输入 tenantId，未做租户选择器/E2E 覆盖。

---

## 4. E-7 / 任务书 12.4：静态示例数据残留清单（本轮只盘点）

### 4.1 `lib/mock-data.ts`（唯一实际被页面 import 的示例源）

精确 grep `from '@/lib/mock-data'` 仅 5 个消费页：

| 文件 | 导入 | 当前使用方式 | 风险 |
|---|---|---|---|
| `app/dashboard/page.tsx:14` | `merchantStats, orders, …` | `DEMO_MODE ? merchantStats : realStats`（`:81`）、`DEMO_MODE ? orders : realOrders`（`:74`） | 真实态不展示；`merchantStats` 含 `$128,430.00` GMV / `1,284` 订单（`:8-13`），演示态明示 |
| `app/dashboard/orders/page.tsx:12` | `orders, statusLabel, statusTone` | `DEMO_MODE ? orders : realOrders`（`:49`） | 真实态不展示；订单示例含 `Lin Wei / $299.00 / ORD…`（`:33-40`） |
| `app/dashboard/products/page.tsx:12` | `products` | `DEMO_MODE ? products : realProducts` | 示例商品 `PRD-001…005`、价格 `$299.00` 等（`:70-77`） |
| `app/platform/(console)/merchants/page.tsx:13` | `platformMerchants` | `DEMO_MODE ? platformMerchants.map(…) : realMerchants`（`:30-32`） | 示例租户/品牌仍在（`:88-94`），已换 `example.invalid`，但 `Pixel Forge` 等仍具真实感 |
| `app/dashboard/fulfillment/page.tsx:11` | `serviceStates` | 状态机可视化「仅示意」，但 `i===2` 高亮在当前阶段（`:40`） | **无 DEMO_MODE 门控**；真实态也显示示意进度，属易误读的静态示例 |

> 其余页面出现的 `orders/products/refunds/tickets` 字样是 API key/路径命名，**不是** mock-data 导入；已用精确 import grep 排除。

### 4.2 `lib/console-pages.ts` / `lib/admin-pages.ts` / `lib/merchant-pages.ts` 示例行

| 配置 | 定义行 | 示例数据残留 | 是否被消费 |
|---|---|---|---|
| `merchantDisputesPage` | `console-pages.ts:10` | `DSP-2041/ORD-88213/$158.00` 等 4 行（`:25-28`）、`涉及金额 $1,940`（`:21`） | 是（M12），真实态被服务端行替换 |
| `merchantTransactionsPage` | `console-pages.ts:91` | `成交额 $28,410.00`、退款额 `$1,940.00`、待结算 `$6,220.00`（`:98-100`）、`TXN-99012/$158.00`（`:104-107`） | **否（死配置）**；实际交易页走 `TransactionLedgerView`（M8） |
| `merchantIdentityPage` / `merchantProfilePage` / `merchantProviderPage` | `console-pages.ts:112/139/159` | `资料完整度 92%`（`:147`）等 | **否（死配置）**；实际页走真实 hooks |
| `platformLedgerPage` | `console-pages.ts:190` | `今日入账 $84,210`、LE-77120 等（`:196-206`） | 否（对账页用 P10 本地 `ledgerPage`，标题同为「财务账本」） |
| `platformReportsPage` | `console-pages.ts:211` | `今日 GMV $96,850`（`:218`）、GMV 行（`:224`） | 是（平台报表页） |
| `platformRolesPage` / `platformTicketsPage` | `console-pages.ts:232/253` | 示例角色/工单行 | 是 |
| `transactionsPage`（平台订单） | `admin-pages.ts:66` | `txn_*`、`1,200.00`、Mock Provider（`:76-82`） | 是（P2） |
| `financePage` | `admin-pages.ts:122` | `本月 GMV $1,284,930.00`、`GCOS 收入 $64,246.00`（`:127-128`）、`REC-*` 差异行（`:132-134`）；banner 写「金额全部为服务端返回值」（`:136`）与硬编码示例行自相矛盾 | **否（死配置）**；但它最像「对账差异」示例，审计时易被误引 |
| `compliancePage/storesPage/modProductsPage/disputesPage/riskPage/usersPage/plansPage/notificationsPage/auditPage` | `admin-pages.ts:15…192` | 各 4 行示例 + stats 数字（如 `注册用户 12,840` `:145`、`今日投递 3,420` `:180`）；部分 banner 自带 BLOCKED/UNVERIFIED 提示（`:101/:119/:155`） | 多数是（P9/P13），真实态行被替换、stats 显示「以服务端返回为准」 |

**结论（E-7）**：用户可见的 `DEMO_MODE`/示例态均已带标注；真实态表格行不混入示例。**但**死配置（尤其 `financePage` 与 `merchantTransactionsPage`）仍保留大额假 GMV/差异金额，且 `financePage.banner` 声称「金额全部为服务端返回值」，属于应清理或明确标 `UNUSED_STATIC_EXAMPLE` 的残留；`fulfillment` 状态机示意是当前唯一在非演示态也显示示例进度的页面。

---

## 5. `lib/w3/demo.ts` 机器标识边界与 slug 混用核查

### 5.1 demo 机器标识（与 06 号文档一致）

- `lib/w3/demo.ts:17 id: "demo-site-studio-koto"`、`:19 slug: "studio-koto"` 是**演示会话机器标识**，展示文案已中性化（`:18 name "示例站点"`、`:38 示例品牌视觉模板包`、`:203 示例主理人`、`:210 hello@example.invalid / —`）。
- 使用点：`app/(buyer)/w/[slug]/page.tsx:4,41-42` 与 `[pageSlug]/page.tsx` 仅在 API 不可达且 `slug===DEMO_SITE.slug` 时回落 `demoData()`；`components/w3/PublicSite.tsx:177-189 demoData()` 返回 `source:'demo'`，**不含 storeSlug**，因此不会生成真实结算入口。
- **边界理由**：若重命名这两个机器标识，必须同步改两个 `/w/[slug]` 页面与演示横幅判定；否则 `/w/studio-koto` 的演示回落链断裂或被误判为真实未发布站。本阶段不动。

### 5.2 Store.slug vs Website.slug（前端消费侧）

| 领域 | 前端路由 | slug 来源 | 消费点 |
|---|---|---|---|
| Store | `/s/{storeSlug}`、`/checkout/{storeSlug}/{productId}` | `public_store_index.slug` / `store.slug` | `s/[slug]/page.tsx:30`、`s/[slug]/products/[id]/page.tsx:31`、`checkout/[slug]/[productId]/page.tsx:23`、`components/buyer/CheckoutForm.tsx:142` 的 `storeSlug` |
| Website | `/w/{websiteSlug}`、`/w/{websiteSlug}/{pageSlug}` | `website.slug` | `w/[slug]/page.tsx:19,26`、`dashboard/website/page.tsx:134`、`dashboard/website/editor/page.tsx:148`、`PublicSite.tsx:103,154`、`TopBar.tsx:120` |
| 交叉投影 | `SiteSummary.storeSlug`（`lib/w3/api.ts:113-136` 解析 `store_slug`） | 来自服务端投影，**可能为 null** | `PublicSite.tsx:124 commerceEntryHref(data.storeSlug)`；为 null 时无购买链接 |

- 全仓 `/s/${…}` 构造仅见于 B1/B2/B5 链路（5 处），参数是店铺 slug；`/w/${…}` 构造仅见于网站链路。**未发现把 Website.slug 当作店铺 slug 调用 `/public/stores/...`，也未发现反向误用**。
- 风险（继承 06 号文档）：`store_slug` 可为 null；前端当前降级为「无入口」是正确的，但需要 E2E 断言防止未来拼接旧值。

---

## 6. 后续真实接线改动清单（优先级；本阶段不改源码）

### P0 — 交易闭环缺口（建议集中实施批次优先）

1. **买家支付金额闭环（B6）**：为 `/pay/{orderNo}` 设计不泄露 accessToken 的权威金额获取路径（例如服务端 session 代理 `POST /public/orders/:orderNo/query`，或结算成功后一次性传递由服务端签发的查询结果），删除「金额未展示」降级。禁止把 token 放 URL/日志，禁止伪造金额。
2. **买家数字商品库与下载入口（B11）**：新增「我的数字商品」页，以买家订单/授权事实为数据源（可复用 B10 的 query + download-url 契约），补齐任务书 12.1 的数字交付入口；不得用示例商品填充。
3. **买家服务订单（B12）**：在 0043 迁移完成后新增服务订单列表/详情/验收只读页，接服务端读端点；在迁移未授权执行前维持 `BLOCKED`，不得上线假状态机。
4. **商户履约（M6/M7）**：消除非演示态的 `serviceStates` 高亮进度；改为 `BLOCKED_MIGRATION_0043` 统一态，待后端提供履约事件读端点后再接真实数据。
5. **退款写链冻结（B13/M11）**：保持 422 `REFUND_AUTHORITATIVE_EVIDENCE_MISSING` 语义；任何「退款成功」展示必须有 Provider + 权威证据链，禁止前端放宽。

### P1 — 契约治理与静态示例残留（E-7）

6. 清理或显式标注未消费配置：`lib/console-pages.ts:91 merchantTransactionsPage`、`112/139/159`、`lib/admin-pages.ts:122 financePage`、`85 disputesPage`、`158 plansPage`；尤其修正 `financePage:136`「金额全部为服务端返回值」与硬编码行的矛盾。
7. 将硬编码路径收敛到 `API_PATHS`：`dashboard/settlement/page.tsx:33,106`（`/merchant/settlement/center`、`/merchant/settlement/applications`）、`dashboard/reports/page.tsx:18-25`（`/merchant/reports/overview`）、`SimpleTablePageView REAL_ENDPOINTS`（多处裸路径）。
8. `platform/(console)/reconciliation`：把 tenantId 手工输入改为租户选择器（来自 `/platform/merchants` 真实列表），并补“未选租户不发请求”的 E2E 断言。
9. `platform/(console)/ops/tasks`：后端补端点后按四态接线；未补前保持 BLOCKED，不计 PASS。

### P2 — 页面完整性与回归

10. 为所有 `SimpleTablePageView` 消费页补“stats 不以静态数字冒充真实”的回归断言（真实态必须显示「以服务端返回为准」或服务端值）。
11. 对 B14 售后工单列表接入 `GET /buyer/ops/tickets`（需买家会话身份），并在接入后更新 B15 成功页文案；接入前维持 NOT_IMPLEMENTED。
12. 为 `/w/{websiteSlug}` 与 `/s/{storeSlug}` 的边界补 E2E：两者 slug 可不同、store_slug 为 null 时无结算入口、`/w/studio-koto` 演示横幅不可移除。

---

## 7. 结论与限制

- 三端主链（店铺/商品/购物车/Checkout/订单/下载/退款查询/争议/工单创建/商户商品订单交易/平台订单异常退款争议审计对账）**大多已真实接线且有 fail-closed 状态**；但「真实接线」不等于「业务闭环完成」，所有写操作仍受服务端冻结语义与 capability 约束。
- 真实缺口集中在：买家支付金额凭据（B6）、数字商品库（B11）、买家服务订单（B12）、商户履约（M7 迁移阻塞）、退款写链冻结、以及示例配置残留（§4）。
- 未做浏览器 E2E 与本轮源码验证（任务为只读盘点）；所有“REAL_API”结论来自源码调用与契约键静态核对，需 qa-lead 在集中实施阶段复验。
- 未修改 `apps/api`、`packages/shared`、任何冻结文件；未改源码、未 commit/push。
