# Phase 16 三端端到端业务流程独立审计报告

任务：`GCOS-PHASE16-THREE-SIDE-E2E-INDEPENDENT-AUDIT`  
角色：独立审计员（只读）  
工作区：`GCOS_WORKSPACE_20261127`  
结论：`COMMERCIAL_RELEASE: NOT_READY`；本报告不把静态页面、单元测试或隔离 Mock 运行冒充真实商业验收。

## 1. 审计边界与方法

- 只读审计：未修改源码、配置、数据库、测试；未启动新服务；未重跑测试。结论来自源码调用链核对、状态机/枚举核对、Phase 13/14/15 既有证据。
- 权威 PRD：`baseline/m0/01_PRD/GCOS_Core_Product_Production_PRD_v2.2.md`。
- 真实边界：Provider 为 `mock`，`B_PATH_ENABLED=false`，`MOCK_PAYMENT_ENABLED=false` 默认关闭（`apps/api/src/providers/adapters/airwallex.capability-matrix.ts:56`、`apps/api/src/providers/provider-registry.ts:43-44`、`.env.example:10,52-53`）；无真实资金/KYC/KYB/Live Webhook。
- 浏览器 E2E 证据边界：Phase 15 真实 Edge headless + CDP，5 场景 16 检查，全部为 `@example.test` / `@example.invalid` 虚构账号，且只覆盖登录、商户首页、商品页、结算只读页、平台首页、登出（`docs/internal-readiness/phase15/PHASE15_AUTHENTICATED_BROWSER_ACCEPTANCE_REPORT.md:28-36`、`runtime/P15_AUTH_BROWSER.evidence.json`）。不代表交易类点击验收。
- 图标：`CODE` = 本次核对到代码调用链；`UT` = Phase 15 全量测试中对应测试文件 PASS（`PHASE15_TEST_GATE_REPORT.md:25-34`，1308 passed / 171 skipped / 0 failed）；`ISO_API` = Phase 13 隔离 PG16 进程内服务级 E2E 20/20 PASS（`docs/internal-readiness/phase13/runtime/P13_COMMERCE_FULL_LIFECYCLE_E2E.json`，非 HTTP 浏览器）；`ISO_BROWSER` = Phase 15 虚构账号真实浏览器；`ISO_PG` = Phase 15 隔离 PG 持久化/故障注入；`STATIC` = 静态展示或只读；`NOT_VERIFIED` = 无相应端到端证据。

## 2. 覆盖矩阵

状态列含义：`链接` 表示 Web→API→服务/存储调用链已在源码核实；`证据` 表示隔离运行证据级别；`浏览器E2E` 严格指 Phase 15 虚构账号浏览器点击证据。

### 2.1 买家端（12 条）

| ID | 流程 | Web 入口 | API 入口 | 链接 | 证据 | 浏览器E2E | 判定 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| B01 | 访问公开站点 | `/zh`、`/w/[slug]` | `GET /public/websites/:slug` | 部分：`/zh` 静态，`/w` 真实 API | ISO_API + Phase13 匿名浏览器 smoke | NOT_VERIFIED | PARTIAL |
| B02 | 浏览商品 | `/s/[slug]` | `GET /public/stores/:slug/products` | 是 | ISO_API（P13 E02） | NOT_VERIFIED | ISO_API |
| B03 | 搜索 | `/s/[slug]`（q/category） | `GET /public/stores/:slug/products?q&category` | 是 | 无独立搜索用例 | NOT_VERIFIED | CODE_ONLY |
| B04 | 商品详情 | `/s/[slug]/products/[id]` | `GET /public/stores/:slug/products/:id` | 是 | ISO_API（P13 E02） | NOT_VERIFIED | ISO_API |
| B05 | Cart | `/cart/[cartId]` | `POST /buyer/session`、`/buyer/carts/prepare`、`GET/PATCH/DELETE /buyer/carts/:cartId` | 是 | ISO_API（P13 E03） | NOT_VERIFIED | ISO_API |
| B06 | Quote | Checkout 页内部准备；无独立 `/quote` 页 | `POST /buyer/carts/prepare`（内部创建 Quote）、`POST /quotes`、`GET /quotes/:id/history` | 是（API 直连入口未接 Web） | ISO_API（P13 E03-E05） | NOT_VERIFIED | ISO_API / API_ONLY 部分 |
| B07 | Checkout | `/checkout/[slug]/[productId]` | `POST /buyer/checkout` | 是 | ISO_API（P13 E06-E07） | NOT_VERIFIED | ISO_API |
| B08 | 支付状态 | `/pay/[orderNo]` | `POST /public/orders/:orderNo/pay|query` | 是 | ISO_API（P13 E08） | NOT_VERIFIED | ISO_API（Mock） |
| B09 | 订单 | `/orders`、`/order/[orderNo]` | `GET /buyer/orders`、`POST /public/orders/:orderNo/query|cancel` | 是 | ISO_API（P13 E11） | NOT_VERIFIED | ISO_API |
| B10 | 数字权益交付 | `/order/[orderNo]` | `POST /public/orders/:orderNo/download-url` | 是 | ISO_API（P13 E12-E13） | NOT_VERIFIED | ISO_API |
| B11 | 退款申请 | `/refunds` | `POST /orders/:orderId/refund-requests`、`GET/POST /buyer/refunds/:id` | 是 | UT，无隔离端到端 | NOT_VERIFIED | CODE_ONLY |
| B12 | 通知 | `/notifications` | `GET /buyer/ops/notifications[/unread]`、`POST .../:id/read` | 是 | UT + ISO_PG（outbox，非 UI） | NOT_VERIFIED | CODE_ONLY |

### 2.2 商户端（10 条）

| ID | 流程 | Web 入口 | API 入口 | 链接 | 证据 | 浏览器E2E | 判定 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| M01 | 入驻 | `/register`；无 onboarding 表单页 | `POST /auth/register`；`PATCH /merchant/onboarding/draft`、`POST .../submit` 无 Web 入口 | 部分 | ISO_API（注册/建店，P13 E01） | NOT_VERIFIED | PARTIAL |
| M02 | 认证状态 | `/dashboard/settings/identity`、`/dashboard/settings/provider` | `GET /merchant/kyb/status`、`/merchant/identity/*`、`/merchant/onboarding/provider-status` | 是 | UT；INTERNAL_SIMULATION | NOT_VERIFIED | CODE_ONLY |
| M03 | 商户权限 | `/dashboard/settings/account`（只读） | `MerchantRoleGuard` + `MERCHANT_ROLE_PERMISSIONS` 全控制器复用 | 是（API 强制，Web 只读） | ISO_BROWSER（OWNER/STAFF/FINANCE 登录与页面） | PARTIAL | PARTIAL |
| M04 | 店铺与网站管理 | `/dashboard/store`、`/dashboard/website` | `/store[/:id][/publish|pause|resume]`、`/website/*` | 是 | ISO_API（P13 E01）+ W3 视觉 12/12 | PARTIAL（仅产品页） | ISO_API |
| M05 | 商品与服务管理 | `/dashboard/products*`、`/dashboard/fulfillment*` | `/products*`、`/merchant/fulfillment/*` | 是（服务履约内存态） | ISO_BROWSER（商品页）+ ISO_API（履约桥） | PARTIAL | PARTIAL |
| M06 | 订单履约 | `/dashboard/orders*`、`/dashboard/fulfillment/[orderNo]` | `GET /orders*`、`POST /merchant/fulfillment/orders/:orderNo/events` | 是 | ISO_API（P13 E09） | NOT_VERIFIED | ISO_API |
| M07 | 退款处理 | `/dashboard/refunds` | `GET/POST /merchant/refunds*` | 是 | UT | NOT_VERIFIED | CODE_ONLY |
| M08 | 结算状态 | `/dashboard/settlement` | `GET /merchant/settlement/center|applications` | 是 | ISO_BROWSER（FINANCE 只读） | PASS（只读页） | ISO_BROWSER |
| M09 | 报表 | `/dashboard/reports` | `GET /merchant/reports/overview` | 是 | UT | NOT_VERIFIED | CODE_ONLY |
| M10 | 运营工单 | `/dashboard/tickets`、`/dashboard/disputes`、`/dashboard/notifications` | `/merchant/ops/tickets|disputes|notifications` | 是 | ISO_PG（工单创建/重启可见/跨租户拒绝） | NOT_VERIFIED | ISO_PG |

### 2.3 平台管理员端（9 条）

| ID | 流程 | Web 入口 | API 入口 | 链接 | 证据 | 浏览器E2E | 判定 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| A01 | 商户治理 | `/platform/merchants*`、`/platform/stores`、`/platform/products` | `/platform/merchants*`、`/platform/merchant-reviews*` | 是 | UT | NOT_VERIFIED | CODE_ONLY |
| A02 | 权限管理 | `/platform/users`、`/platform/roles` | `/platform/ops/users|roles`、`POST .../:id/status|role` | 是 | UT + ISO_BROWSER（ADMIN/VIEWER 登录） | PARTIAL（仅首页） | CODE_ONLY |
| A03 | 退款审批 | `/platform/refunds` | `/platform/refunds/:id/review|decision|submit|resolve-unknown` | 是 | UT + ISO_API（退款策略 fail-closed） | NOT_VERIFIED | CODE_ONLY |
| A04 | 风险管理 | `/platform/risk` | `GET /platform/risk` | 是 | UT | NOT_VERIFIED | CODE_ONLY |
| A05 | 结算运营 | `/platform/ledger`、`/platform/reconciliation` | `/platform/ledger[/projection]`、`/platform/reconciliation`、`/platform/financial-observation` | 是（只读） | UT + ISO_PG 观察/对账 | NOT_VERIFIED | CODE_ONLY |
| A06 | 报表 | `/platform/reports` | `GET /platform/reports/overview`、`/platform/ops/governance` | 是 | UT | NOT_VERIFIED | CODE_ONLY |
| A07 | 系统状态 | `/platform/system` | `GET /health/live|ready`、`GET /platform/dashboard` | 是 | UT；部分文案为静态声明 | NOT_VERIFIED | CODE_ONLY / STATIC 部分 |
| A08 | 审计日志 | `/platform/audit` | `GET /platform/audit`、`GET /platform/ops/audit` | 是 | UT | NOT_VERIFIED | CODE_ONLY |
| A09 | Ops/Outbox 故障处理 | `/platform/notifications`、`/platform/tickets*`、`/platform/disputes*` | `/platform/ops/outbox[/relay|/:id/retry]`、`/platform/ops/tickets|disputes` | 是 | ISO_PG（15/15）+ Phase9 故障注入 | NOT_VERIFIED | ISO_PG |

汇总：买家 12 条、商户 10 条、平台 9 条，共 31 条。具备隔离运行证据：买家 9/12、商户 7/10、平台 2/9（严格浏览器 E2E 只覆盖商户商品页导航、结算只读页和平台首页登录，无完整交易链）。

## 3. 逐流程核实

### 3.1 买家端

**B01 访问公开站点**
- 入口：Web `/zh`（`apps/web/src/app/page.tsx:8`、`apps/web/src/app/[locale]/page.tsx:21`）、`/w/[slug]`（`apps/web/src/app/w/[slug]/page.tsx:11,20`）；API `GET /public/websites/:slug`（`apps/api/src/website/public-website.controller.ts:21`）。
- 角色与权限：公开匿名；发布态站点由服务端校验。
- 状态转换：Website 发布/回滚由商户侧 `POST /website/:id/publish|rollback` 控制（`apps/api/src/website/website.controller.ts:135,158`），公开读只取已发布版本。
- 持久化：`apps/web/src/lib/public-website-server.ts:23` 读 API；网站内核 PG（`apps/api/src/website/website.module.ts` 使用全局 `DATABASE_POOL`）。
- 异常路径： unpublished/unavailable 走 `public-unavailable.tsx`；服务端 `no-store` 防止缓存敏感内容。
- 实际验证：`/zh` 为静态本地化内容（`site-i18n` / `site-info-content`，无 API），`/w` 为真实 API；Phase13 匿名浏览器 smoke 4/4 PASS；Phase15 W3 12 组视觉 PASS。均为隔离/虚构站点，无真实交易。

**B02 浏览商品**
- 入口：`/s/[slug]`（`apps/web/src/app/s/[slug]/page.tsx:42,50`）；API `GET /public/stores/:slug/products`（`apps/api/src/order/public-order.controller.ts:27`）。
- 角色与权限：匿名；仅返回公开店铺。
- 状态转换：仅 `product.status='active'` 且文件 clean 的商品可发布/展示（`apps/api/src/store/store.service.ts:219-228`、`apps/api/src/product/product.service.ts:15-17`）。
- 持久化：公开读走 PG/RLS 约束的 `withTenant`（`apps/api/src/db/database.module.ts:48-56`）。
- 异常路径：店铺未发布、商品草稿/归档不展示；API 错误在页面 `AsyncError` 分支处理。
- 实际验证：ISO_API P13 E02 PASS；无浏览器点击证据。

**B03 搜索**
- 入口：`/s/[slug]` 输入 `q/category`；前端 `apps/web/src/lib/order-api.ts:123-127` 拼查询串；API 同 B02。
- 角色与权限：匿名。
- 状态转换：不改变业务状态。
- 持久化：只读 PG。
- 异常路径：空查询回退全部列表；无服务端硬失败证据。
- 实际验证：`CODE` 已核实；Phase13 E02 只验证浏览，未验证搜索过滤结果，`NOT_VERIFIED`。

**B04 商品详情**
- 入口：`/s/[slug]/products/[id]`（`apps/web/src/app/s/[slug]/products/[id]/page.tsx:34`）；API `GET /public/stores/:slug/products/:id`（`apps/api/src/order/public-order.controller.ts:41`）。
- 角色与权限：匿名；加入购物车需建立 Buyer Session（同文件:60-61）。
- 状态转换：`draft → active → archived`（`apps/api/src/product/product.service.ts:13-17`）。
- 持久化：PG；数字文件引用通过私有 MinIO + presigned URL。
- 异常路径：未发布/归档商品 404；CSRF/Session 缺失无法加购。
- 实际验证：ISO_API P13 E02 PASS；浏览器 `NOT_VERIFIED`。

**B05 Cart**
- 入口：`/cart/[cartId]`（`apps/web/src/app/cart/[cartId]/page.tsx:60,94`）；API `POST /buyer/session`、`POST /buyer/carts/prepare`（`apps/api/src/buyer/buyer-cart.controller.ts:29`）、`GET/PATCH/DELETE /buyer/carts/:cartId[/items]`（`apps/api/src/buyer/buyer-scoped-cart.controller.ts:62,75,93,111,133`）。
- 角色与权限：Buyer Session + CSRF（`apps/api/src/buyer/buyer-session.guard.ts`、`apps/api/src/buyer/buyer-csrf.guard.ts`）。
- 状态转换：Cart 有 version，变更递增；取消走 `/cancel`。
- 持久化：Cart 生产接线为 PG 适配器（`apps/api/src/cart/cart.module.ts:4-17`），内存适配器仅单测。
- 异常路径：版本冲突需重载；越权 cartId 被 BuyerScopedCartService 拒绝；重复加购按 productId 合并。
- 实际验证：ISO_API P13 E03 PASS；UT `buyer-scoped-cart.test.ts`、`buyer-cart-orchestration.test.ts`、`cart.postgres.integration.test.ts`；浏览器 `NOT_VERIFIED`。

**B06 Quote**
- 入口：Checkout 页 `prepareBuyerCheckout`（`apps/web/src/lib/buyer-checkout-api.ts:190`）；独立 API `POST /quotes`、`GET /quotes/:id/history`、`POST /quotes/:id/access/revoke`（`apps/api/src/quote/quote.controller.ts:40,73,97`）。无独立 Web Quote 页。
- 角色与权限：Buyer Session + CSRF；history 仅 Bearer credential（`quote.controller.ts:73-95`）。
- 状态转换：`active → consumed`，过期为 `expired`，撤销为 `cancelled`（`apps/api/src/quote/quote.service.ts:365-368`）。
- 持久化：PG，Quote 与 Access 同事务创建；价格快照冻结（`apps/api/src/quote/quote-snapshot-v2.ts`）。
- 异常路径：过期/改价需重新报价；重复消费拒绝；Bearer 凭据只走 Header，URL 不接受。
- 实际验证：ISO_API P13 E03-E05 PASS；UT `quote.controller.test.ts`、`quote.service.test.ts`；Web 仅通过 checkout 间接触达，`NOT_VERIFIED` 为独立用户流程。

**B07 Checkout**
- 入口：`/checkout/[slug]/[productId]`（`apps/web/src/app/checkout/[slug]/[productId]/page.tsx:96,97,112,145`）；API `POST /buyer/checkout`（`apps/api/src/buyer/buyer.controller.ts:111`）。
- 角色与权限：Buyer Session、CSRF、Bearer quote access、`Idempotency-Key`、RateLimit。
- 状态转换：Quote `active → consumed`；Order `pending_payment`；CheckoutAttempt 按指纹判定 `NEW/DUPLICATE/CONFLICT/PENDING`（`apps/api/src/order/checkout-attempt.ts:60-118`）。
- 持久化：单 PG 事务创建订单/明细/FeeLine/PaymentIntent 本地记录/Trust Anchor/履约桥（`apps/api/src/buyer/buyer-checkout.service.ts:120-`）。
- 异常路径：同 key 不同 fingerprint 一律 CONFLICT；pending 不自动重试，需显式恢复（`checkout-attempt.ts:17,98`）；唯一约束 `checkout_attempt_quote_success_uq` 防一笔 Quote 多订单。
- 实际验证：ISO_API P13 E06-E07 PASS（幂等重放同 orderId）；UT `buyer-checkout.runtime.integration.test.ts`、`checkout-attempt.test.ts`；浏览器 `NOT_VERIFIED`。

**B08 支付状态**
- 入口：`/pay/[orderNo]`（`apps/web/src/app/pay/[orderNo]/page.tsx:35,57,64`）；API `POST /public/orders/:orderNo/pay|query`（`apps/api/src/order/public-order.controller.ts:61,96`）。
- 角色与权限：订单 accessToken；无 Merchant Session。
- 状态转换：Order `pending_payment → paid | payment_failed | cancelled`（`apps/api/src/order/order.service.ts:38,509-526,603`）；支付事实另有 PaymentIntake 状态层。
- 持久化：PG；Mock 支付为正交的隔离路径，真实 Provider 未启用。
- 异常路径：重复 pay 幂等；金额/币种不符进入 `unknown_review` 并禁止交付（PRD B-004/FX-005）；失败不发放 entitlement（P13 E15）。
- 实际验证：ISO_API P13 E08-E09、E15-E16 PASS；`is_mock_payment` 在商户订单详情明确标注“模拟支付，非真实资金交易”（`apps/web/src/app/dashboard/orders/[orderNo]/page.tsx:106-148`）；浏览器 `NOT_VERIFIED`。

**B09 订单**
- 入口：`/orders`、`/order/[orderNo]`（`apps/web/src/app/orders/page.tsx:36,73,91`；`apps/web/src/app/order/[orderNo]/page.tsx:39,82`）；API `GET /buyer/orders`（`apps/api/src/buyer/buyer-order-center.controller.ts:13`）、`POST /public/orders/:orderNo/query|cancel`（`public-order.controller.ts:96,75`）。
- 角色与权限：Buyer Session/订单 accessToken；仅本人订单。
- 状态转换：同上；取消仅允许 `pending_payment`。
- 持久化：PG（buyer_order_list 迁移，Phase13 已应用于隔离库）。
- 异常路径：跨买家 accessToken 拒绝；非 pending 取消失败；重复查询幂等。
- 实际验证：ISO_API P13 E11 PASS；UT `buyer-order-center.test.ts`、`buyer-order.service.test.ts`；浏览器 `NOT_VERIFIED`。

**B10 数字权益交付**
- 入口：`/order/[orderNo]` 下载按钮（`apps/web/src/app/order/[orderNo]/page.tsx:69`）；API `POST /public/orders/:orderNo/download-url`（`apps/api/src/order/public-order.controller.ts:117`）。
- 角色与权限：订单已支付 + entitlement active + 文件快照匹配（order.service.ts:684-742）。
- 状态转换：entitlement `active → revoked`（退款时由 `PostgresEntitlementRevocationAdapter` 执行）。
- 持久化：PG entitlement + MinIO presigned URL，短时效。
- 异常路径：未支付/权益撤销返回 `ORDER_NOT_PAID`；重复事件不重复交付（P13 E14）。
- 实际验证：ISO_API P13 E12-E14 PASS；浏览器 `NOT_VERIFIED`。访客认领 `POST /buyer/claim/request`、`/claim/:orderNo/confirm`（`apps/api/src/buyer/buyer.controller.ts:197,218`）存在但 Web 无入口（`API_ONLY`）。

**B11 退款申请**
- 入口：`/refunds`（`apps/web/src/app/refunds/page.tsx:48,68,79`）；API `POST /orders/:orderId/refund-requests`（`apps/api/src/refund/refund-buyer.controller.ts:36`）、`GET/POST /buyer/refunds/:id[/cancel]`（同文件:72,88）。
- 角色与权限：Buyer Session + CSRF（`OpsBuyerGate`）；商户/平台不能代买家申请。
- 状态转换：`REQUESTED → UNDER_REVIEW → APPROVED/REJECTED → PROCESSING → SUCCEEDED/FAILED/UNKNOWN/CANCELLED`（`apps/api/src/refund/refund.types.ts:4-21`）；终态不可再转。
- 持久化：PG `PostgresRefundRepository` + 不可变 audit（`apps/api/src/refund/refund.module.ts:49-51`）。
- 异常路径：同 idempotency key 不同请求拒绝（`refund.service.ts:150-162`）；UNKNOWN 必须凭权威证据解除，不能重复提交；Mock 结果 DUPLICATE/CONFLICT 单独处理（:290）。
- 实际验证：UT `refund/tests/refund-flow.test.ts`、`refund-controller.test.ts`、`refund-state-machine.test.ts`、`refund-unknown-containment.test.ts`；ISO_API P13 E18-E19 覆盖账务观察/策略 fail-closed，但不覆盖买家 UI 申请，`NOT_VERIFIED`。

**B12 通知**
- 入口：`/notifications`（`apps/web/src/app/notifications/page.tsx:22-23,40`）；API `GET /buyer/ops/notifications[/unread]`、`POST .../:id/read`（`apps/api/src/ops/buyer-ops.controller.ts:358,372,386`）。
- 角色与权限：`BuyerSessionGuard` + 买家侧 CSRF；principalId 服务端派生。
- 状态转换：Outbox `PENDING → SENT → DEAD_LETTER`（`apps/api/src/ops/ops.constants.ts:78-82`）；通知 `readAt` 单向前写。
- 持久化：Ops 业务默认 memory，Outbox 可 memory/shadow/postgres（`apps/api/src/ops/outbox-mode.ts:2-19`）；投递 sink 为 NOOP。
- 异常路径：SENT 不可倒退；retry/relay 受权限和批量上限约束；无真实邮件/SMS/HTTP 外发。
- 实际验证：UT `ops/tests/notification-outbox.test.ts`、`outbox-platform.test.ts`；ISO_PG P15 15/15 覆盖 outbox digest，非买家通知 UI，`NOT_VERIFIED`。

### 3.2 商户端

**M01 入驻**
- 入口：`/register`（`apps/web/src/app/register/page.tsx:27`）；API `POST /auth/register`（`apps/api/src/auth/auth.controller.ts:27`）；完整 onboarding API 在 `apps/api/src/merchant/onboarding.controller.ts:48,57,71`，Web 无对应表单。
- 角色与权限：注册创建 `MERCHANT_OWNER` + tenant + profile + session 单事务（`apps/api/src/auth/auth.service.ts:23-73`）。
- 状态转换：KYB `NOT_SUBMITTED/PENDING/APPROVED/REJECTED/NEEDS_INFO`（`apps/api/src/identity/identity.types.ts:8-18`）；展示状态另有 `SUBMITTED/RESUBMITTED`（:23-32）。
- 持久化：PG + RLS `withTenant`；Provider 状态仅展示。
- 异常路径：资料不完整只存 draft、Live 关闭；`provider` capability fail-closed（`onboarding.controller.ts:97-`）。
- 实际验证：ISO_API P13 E01（注册/建店/建品，服务级）；`onboarding.service.test.ts` UT；onboarding Web 流程 `NOT_VERIFIED`。

**M02 认证状态**
- 入口：`/dashboard/settings/identity`（`apps/web/src/app/dashboard/settings/identity/page.tsx:71,391`）、`/dashboard/settings/provider`（`apps/web/src/app/dashboard/settings/provider/page.tsx:68-74`）；API `GET /merchant/kyb/status`、`/merchant/identity/cases`、`/merchant/onboarding/provider-status`（`apps/api/src/identity/merchant-kyb.controller.ts:20`、`apps/api/src/identity/merchant-identity.controller.ts:89`、`apps/api/src/merchant/onboarding.controller.ts:85`）。
- 角色与权限：商户 Session；敏感身份资料按权限/审计访问。
- 状态转换：KYC/KYB 枚举见 `identity.types.ts:4-67`；所有验证标记为 `INTERNAL_SIMULATION`、`PROVIDER_VERIFICATION: NOT_PERFORMED`（:36-49）。
- 持久化：IdentityRepository 为 PG（`apps/api/src/identity/identity.module.ts:57-61`），实体绑定仍 InMemory（:61）。
- 异常路径：越权/缺 step-up 被拒绝；文件下载/导出写 access audit。
- 实际验证：UT `identity-domain.test.ts`、`identity-lifecycle.test.ts`、`platform-review.test.ts`；无真实 KYC/KYB，`NOT_VERIFIED`。

**M03 商户权限**
- 入口：`/dashboard/settings/account` 明确只读（`apps/web/src/app/dashboard/settings/account/page.tsx:9-13`）；API 侧 `MERCHANT_ROLE_PERMISSIONS`（`apps/api/src/auth/merchant-permissions.ts:5-67`）与 `MerchantRoleGuard`（`apps/api/src/auth/merchant-role.guard.ts:64-133`）。
- 角色与权限：OWNER 全量；STAFF=READ/CREATE/UPDATE/PUBLISH/REVIEW；FINANCE=READ/SETTLEMENT_READ/SETTLEMENT_REQUEST；无新增角色。
- 状态转换：角色来自 DB membership，不在 UI 改；tenant 必须 active。
- 持久化：PG membership + session；无商户成员管理页面。
- 异常路径：缺权限 403；ownerOnly 操作仅 OWNER；跨租户 tenantId 由 session 派生，不信任 body。
- 实际验证：ISO_BROWSER P15 owner/staff/finance 三场景 PASS（含 FINANCE 访问 `/dashboard/settlement` 未被拒）；UT `merchant-role.guard.test.ts`、`phase13/merchant-rbac` 相关测试；成员/角色变更 UI `NOT_VERIFIED`。

**M04 店铺与网站管理**
- 入口：`/dashboard/store`（`apps/web/src/app/dashboard/store/page.tsx:84,139,162`）、`/dashboard/website` → `WebsiteEditor`（`apps/web/src/app/dashboard/website/page.tsx:5-6`、`apps/web/src/components/website-editor/website-editor.tsx:82,88,99,181,242`）；API `/store*`（`apps/api/src/store/store.controller.ts:18-66`）、`/website*`（`apps/api/src/website/website.controller.ts:57-306`）。
- 角色与权限：SessionGuard + MerchantPermission.SETTINGS_MANAGE（store 控制器逐路由校验）。
- 状态转换：Store `is_public` 由 publish/pause/resume 切换，发布前服务端校验 profile + active 商品 + clean 文件（`store.service.ts:203-307`）；Website 有 draft/publish/unpublish/rollback。
- 持久化：PG；公开站点 `/w/[slug]` 读已发布版本。
- 异常路径：资料不全/无可用商品则发布失败；越权改 store id 被 tenant 校验拒绝。
- 实际验证：ISO_API P13 E01；P15 W3 4 站点×3 断点 12/12 PASS（虚构站点，真实 API 创建发布）；浏览器仅覆盖商品导航，store/editor 点击 `NOT_VERIFIED`。

**M05 商品与服务管理**
- 入口：`/dashboard/products*`（`apps/web/src/app/dashboard/products/page.tsx:64,96,131`）、`/dashboard/fulfillment*`（`apps/web/src/app/dashboard/fulfillment/page.tsx:36,155`）；API `/products*`（`apps/api/src/product/product.controller.ts:32-89`）、`/merchant/fulfillment/*`（`apps/api/src/fulfillment/fulfillment.controller.ts:24-127`）。
- 角色与权限：商品 CREATE/UPDATE/PUBLISH/DELETE 按矩阵；履约接口仅 `SessionGuard` + 服务内部 role 检查，非 MerchantRoleGuard。
- 状态转换：商品 `draft ↔ active ↔ archived`（`product.service.ts:13-17`）；服务订单 `NOT_STARTED → IN_PROGRESS → DELIVERED → COMPLETED`，非终态可到 BLOCKED/EXCEPTION/CANCELLED（`apps/api/src/fulfillment/fulfillment.state-machine.ts:9-23`）。
- 持久化：商品 PG；履约仓储 `InMemoryFulfillmentRepository` / `InMemoryFulfillmentOrderAuthority`（`apps/api/src/fulfillment/fulfillment.module.ts:19-20`）——进程重启不保留。
- 异常路径：发布 active 必须有数字文件；归档/非法状态转换拒绝；履约仅对 paid MOCK_ONLY binding 开放。
- 实际验证：ISO_BROWSER P15 owner `/dashboard/products` PASS；ISO_API P13 E09 履约桥 PASS；服务履约浏览器 `NOT_VERIFIED`。

**M06 订单履约**
- 入口：`/dashboard/orders`（`apps/web/src/app/dashboard/orders/page.tsx:103,197`）、`/dashboard/orders/[orderNo]`（同目录:46）、`/dashboard/fulfillment/[orderNo]`（`:46,95`）；API `GET /orders[/page][/:orderNo]`（`apps/api/src/order/order.controller.ts:21,45,74`）、`GET/POST /merchant/fulfillment/orders/:orderNo[/events]`（`fulfillment.controller.ts:98,111,127`）。
- 角色与权限：商户 Session + tenant 归属校验；财务角色只有 READ。
- 状态转换：订单支付态 + 服务订单四态（见 M05）。
- 持久化：订单 PG；服务订单事件内存态。
- 异常路径：跨租户订单不可见；事件写入非法转换拒绝；Mock 标注不可伪装真实资金。
- 实际验证：ISO_API P13 E09；UT `fulfillment.test.ts`、`order.controller.test.ts`；浏览器 `NOT_VERIFIED`。

**M07 退款处理**
- 入口：`/dashboard/refunds`（`apps/web/src/app/dashboard/refunds/page.tsx:50,60,83,103`）；API `GET/POST /merchant/refunds`、`GET /merchant/refunds/:id`（`apps/api/src/merchant/merchant-operations.controller.ts:28,39,56`）。
- 角色与权限：`MerchantPermission.REFUND`，仅 OWNER（`merchant-permissions.ts:39-67`）；商户只能申请，审批在平台。
- 状态转换：同 B11 的 9 态退款状态机。
- 持久化：PG 退款仓储 + audit + ledger 观察。
- 异常路径：金额超可退额/无权威绑定 fail-closed；同 key 重复请求幂等；STAFF/FINANCE 越权 403。
- 实际验证：UT `merchant/merchant-customers.test.ts`、`refund/tests/refund-policy-b.test.ts`、`refund-ledger-integration.test.ts`；无浏览器/隔离端到端商户退款操作，`NOT_VERIFIED`。

**M08 结算状态**
- 入口：`/dashboard/settlement`（`apps/web/src/app/dashboard/settlement/page.tsx:68`）；API `GET /merchant/settlement/center|applications`、`POST /merchant/settlement/applications`（`apps/api/src/settlement/settlement-center.controller.ts:27,44,59`）。
- 角色与权限：SETTLEMENT_READ / SETTLEMENT_REQUEST（FINANCE 可请求但不可执行资金动作）。
- 状态转换：七域只读契约 `provider_funds_status / fulfillment_status / dispute_status / observation_status / settlement_eligibility / settlement_request_status / payout_status`（`apps/api/src/settlement/types.ts:5-15`）；申请仅 `REQUESTED/REJECTED/CANCELLED`（同文件:63-67）。
- 持久化：PG；无钱包、无可提现余额、无主动 payout。
- 异常路径：`capabilityEnabled=false`、Provider funds 未验证、履约未完、退款/争议进行中、观察期未满均ineligible（`settlement-eligibility.policy.ts`）；`idempotency_key` 唯一冲突返回既有申请（`settlement-center.service.ts:120,177-197`）。
- 实际验证：ISO_BROWSER P15 finance 场景 PASS（只读页可达）；UT `settlement-center.service.test.ts`、`settlement-eligibility.policy.test.ts`；申请动作浏览器 `NOT_VERIFIED`。

**M09 报表**
- 入口：`/dashboard/reports`（`apps/web/src/app/dashboard/reports/page.tsx:41`）；API `GET /merchant/reports/overview`（`apps/api/src/reporting/reporting.controller.ts:18`）。
- 角色与权限：商户 Session + READ；金额标签区分 GMV 与 GCOS 收入。
- 状态转换：只读聚合，无状态迁移。
- 持久化：PG 只读 SQL（`apps/api/src/reporting/reporting-sql.ts`）。
- 异常路径：未认证 401（Phase13 API 负向证据）；缺数据渲染空态，`is_mock_refund` 明确标注（`dashboard/reports/page.tsx:180`）。
- 实际验证：UT `reporting.dto.test.ts`、`reporting-migrations.static.test.ts`；浏览器 `NOT_VERIFIED`。

**M10 运营工单**
- 入口：`/dashboard/tickets`、`/dashboard/disputes`、`/dashboard/notifications`；API `POST/GET /merchant/ops/tickets`、`/merchant/ops/disputes/:id/respond`、`/merchant/ops/notifications`（`apps/api/src/ops/merchant-ops.controller.ts:39,65,112,151,267`）。
- 角色与权限：`SessionGuard` → `req.auth.tenantId`，不接受客户端 tenantId。
- 状态转换：工单 `OPEN/ASSIGNED/IN_PROGRESS/WAITING_CUSTOMER/RESOLVED/CLOSED/REOPEN`；争议 `OPEN/EVIDENCE_REQUESTED/RESPONDED/UNDER_REVIEW/RESOLVED_*/CANCELLED/CLOSED`（`apps/api/src/ops/ops.constants.ts:30-73`）。
- 持久化：Ops 默认 memory；`postgres` 模式业务写+audit+outbox 单事务（`apps/api/src/ops/persistence/ops-persistence-mode.ts:12-21`、`ops-atomic.service.ts`）。
- 异常路径：跨租户拒绝；终态不可迁移；重复 idempotency key 返回既有结果（`postgres-ops-store.ts:163-190`）。
- 实际验证：ISO_PG P15 15/15（创建工单、重启可见、跨租户拒绝、PRE_COMMIT 硬杀无未解释提交）；浏览器 `NOT_VERIFIED`。

### 3.3 平台管理员端

所有平台端 API 均使用独立 `gcos_platform_session` cookie；`PlatformGuard` 通过 SECURITY DEFINER `gcos_platform_resolve_session` 取实时权限集，商户 cookie 不能认证平台（`apps/api/src/platform/platform.guard.ts:17-90`）。

**A01 商户治理**
- 入口：`/platform/merchants`、`/platform/merchants/[id]`、`/platform/stores`、`/platform/products`；API `GET /platform/merchants[/:id]`、`POST /platform/merchants/:id/status`、`GET /platform/stores|products`、`GET/POST /platform/merchant-reviews[/:tenantId/decide]`（`apps/api/src/platform/platform.controller.ts:36,43,53,67,74`；`apps/api/src/platform/platform-operations.controller.ts:87,103`）。
- 角色与权限：平台权限位（merchant:read / merchant:suspend 等），KYB 复核需 step-up（`platform/merchants/[id]/page.tsx:98,124`）。
- 状态转换：商户 status 由平台置位；KYB review 决策 `PENDING/APPROVED/REJECTED/NEEDS_INFO`。
- 持久化：PG；审计写入 platform audit。
- 异常路径：缺权限 403；弱密码/缺 step-up 拒绝；租户不存在 404。
- 实际验证：UT `platform.service.test.ts`、`commercial-v1.test.ts`、`platform-owner-bootstrap.test.ts`；浏览器仅 `/platform` 首页 PASS，治理动作 `NOT_VERIFIED`。

**A02 权限管理**
- 入口：`/platform/users`、`/platform/roles`；API `GET /platform/ops/users|roles`、`POST /platform/ops/users/:id/status|role`（`apps/api/src/ops/platform-ops.controller.ts:576,590,614,638`）。
- 角色与权限：UI 以 `platform:role:manage` 镜像隐藏按钮，真正授权在 PlatformGuard（`apps/web/src/app/platform/users/page.tsx:44-50`）；写操作 OWNER-only，最后一个活跃 OWNER 不可撤销（`apps/api/src/ops/ops.admin.service.ts:57-120`）。
- 状态转换：用户 `ACTIVE/SUSPENDED`、角色四值 `PLATFORM_OWNER/ADMIN/SUPPORT/VIEWER`（`apps/api/src/ops/ops.constants.ts:84-`）。
- 持久化：Ops 默认 memory（Phase 15 短暂切至隔离 PG 验证）；每次变更写审计。
- 异常路径：非 OWNER 写 403；最后 OWNER 降级/停用拒绝；理由长度 UI 校验。
- 实际验证：UT `ops/tests/platform-admin.test.ts`、`identity-cases-permission.static.test.ts`、`users-permission.static.test.ts`；ISO_BROWSER P15 ADMIN/VIEWER 首页 PASS；写操作 `NOT_VERIFIED`。

**A03 退款审批**
- 入口：`/platform/refunds`（`apps/web/src/app/platform/refunds/page.tsx:67-87`）；API `GET /platform/refunds`、`GET .../:id/result`、`POST .../review|decision|submit|resolve-unknown`（`apps/api/src/refund/platform-refund.controller.ts:39,66,80,102,129,163`）。
- 角色与权限：`platform:refund:read/decide/submit/resolve`；`resolve` 仅 dedicated bit，不走降级 alias（`apps/api/src/platform/commercial-platform.guard.ts:18-25`）。
- 状态转换：见 B11 的 9 态状态机；UNKNOWN 需权威证据解除。
- 持久化：PG 退款仓储 + audit + ledger posting。
- 异常路径：step-up 校验；generation 乐观并发；DUPLICATE/CONFLICT/UNKNOWN 分别处理；缺费用政策 fail-closed（P13 E19）。
- 实际验证：UT `refund/tests/refund-state-machine.test.ts`、`refund-controller.test.ts`、`refund-unknown-containment.test.ts`；ISO_API P13 E18-E19 为账务策略证据；平台浏览器审批 `NOT_VERIFIED`。

**A04 风险管理**
- 入口：`/platform/risk`（`apps/web/src/app/platform/risk/page.tsx:14`）；API `GET /platform/risk`（`apps/api/src/platform/platform-operations.controller.ts:56`）。
- 角色与权限：`platform:risk:read`；只读。
- 状态转换：无写状态；风险条目来自订单/退款/争议观察。
- 持久化：PG 只读投影。
- 异常路径：无配置/缺权限时 fail-closed 空列表或 403。
- 实际验证：UT `platform/commercial-v1.test.ts`、`financial-ledger/observation/*.test.ts`；浏览器 `NOT_VERIFIED`。

**A05 结算运营**
- 入口：`/platform/ledger`、`/platform/reconciliation`；API `/platform/ledger[/projection]`（`platform-operations.controller.ts:46,64`）、`/platform/reconciliation`、`/platform/financial-observation`（`apps/api/src/financial-ledger/observation/financial-observation.controller.ts:21,42`）。
- 角色与权限：`platform:ledger:read`，只读。
- 状态转换：无资金动作；Provider 事实以 observation/fact_mode 标注，禁止自算可提现金额。
- 持久化：PG ledger / reconciliation；memory observation adapter 用于本地模拟。
- 异常路径：缺权威绑定/未知币种进入 observation-only 或 review，不做自动结算；`ledger-recovery.worker.ts` 提供恢复路径。
- 实际验证：UT `postgres-reconciliation.test.ts`、`ledger-recovery.test.ts`、`reconciliation-read.test.ts`；ISO_PG 观察证据存在；无平台 payout 操作，`NOT_VERIFIED`。

**A06 报表**
- 入口：`/platform/reports`（`apps/web/src/app/platform/reports/page.tsx:38`）；API `GET /platform/reports/overview`、`/platform/ops/governance`（`apps/api/src/reporting/reporting.controller.ts:40,51`）。
- 角色与权限：平台权限位；未认证 401。
- 状态转换：只读聚合。
- 持久化：PG 只读。
- 异常路径：无数据空态；mock/live 事实分离。
- 实际验证：UT `reporting.dto.test.ts`；Phase13 API 负向证据 401；浏览器 `NOT_VERIFIED`。

**A07 系统状态**
- 入口：`/platform/system`（`apps/web/src/app/platform/system/page.tsx:98-125`）；API `GET /health/live|ready`（`apps/api/src/health/health.controller.ts:11,17`）、`GET /platform/dashboard`。
- 角色与权限：平台 Session；health 探针本身可匿名（需结合实际部署保护）。
- 状态转换：无业务状态迁移。
- 持久化：探针只读；页面部分标签为静态声明（如 `NOOP_NO_EXTERNAL_IO`、`NOT_SUPPORTED`，`apps/web/src/lib/system-status-api.ts:40-48`）。
- 异常路径：探针失败显示错误态；不能由页面文案推断真实通知/资金能力。
- 实际验证：UT `health.service.test.ts`、`security-wiring.test.ts`；浏览器 `NOT_VERIFIED`。

**A08 审计日志**
- 入口：`/platform/audit`（`apps/web/src/app/platform/audit/page.tsx:21`）；API `GET /platform/audit`（`apps/api/src/platform/platform.controller.ts:91`）、`GET /platform/ops/audit`（`apps/api/src/ops/platform-ops.controller.ts:690`）。
- 角色与权限：`platform:audit:read`；只读。
- 状态转换：append-only；无编辑/删除入口。
- 持久化：PG 审计表 + Ops audit（默认 memory，PG 模式原子写）。
- 异常路径：缺权限 403；筛选参数服务端白名单（`apps/web/src/app/platform/audit/audit-filters.test.ts`）。
- 实际验证：UT `audit-filters.test.ts`、`ops/audit` 相关测试；浏览器 `NOT_VERIFIED`。

**A09 Ops/Outbox 故障处理**
- 入口：`/platform/notifications`（`apps/web/src/app/platform/notifications/page.tsx:50,84,100`）；API `GET /platform/ops/outbox`、`POST /platform/ops/outbox/relay`、`POST /platform/ops/outbox/:id/retry`（`apps/api/src/ops/platform-ops.controller.ts:521,535,557`）。
- 角色与权限：`OUTBOX_READ=platform:dashboard:read`、`OUTBOX_MUTATE=platform:refund:decide`（`apps/api/src/ops/ops.constants.ts:20-21`）。
- 状态转换：`PENDING → SENT | DEAD_LETTER`，SENT 不可倒退；批量上限 100（`ops.constants.ts:78-88`）。
- 持久化：Outbox memory/shadow/postgres；worker 按 `OPS_OUTBOX_PERSISTENCE=postgres` 使用 PG fenced claim/mark + NOOP delivery（`apps/worker/src/worker.ts:69-95`、`apps/worker/src/notification-relay.ts:4-10`）。
- 异常路径：单条 retry、批量 relay、dead-letter；进程 PRE_COMMIT 硬杀不产生未解释提交；SENT 不等于真实送达。
- 实际验证：ISO_PG P15 15/15（含 PRE_COMMIT、outbox digest）；Phase9 故障注入 `docs/internal-readiness/phase9/OUTBOX_PROCESS_FAULT_INJECTION_REPORT.md`；UT `notification-outbox.test.ts`、`outbox-platform.test.ts`、`phase9-api-fault-hook.static.test.ts`；浏览器 `NOT_VERIFIED`。

## 4. 页面静态展示 vs 真实业务服务

- 真实连接：Web 全部经同源 `/api/v1` 代理到 NestJS（`apps/web/next.config.mjs:10-12`）；业务 API 统一前缀 `api/v1`（`apps/api/src/main.ts:24`）。已核实连接真实业务服务的页面包括：`/s/*`、`/cart/*`、`/checkout/*`、`/pay/*`、`/orders*`、`/order/*`、`/refunds`、`/notifications`、`/w/*`、`/dashboard/*` 主要页面、`/platform/*` 主要页面。
- 静态/本地内容：`/` 仅 `redirect('/zh')`；`/zh|/en` 营销页、`/help`、`/faq`、`/legal/[doc]`、`/contact` 由 `site-i18n` / `site-info-content` 本地渲染，不调用业务 API（`apps/web/src/app/[locale]/page.tsx:21`）。
- 只读/声明型页面：`/dashboard/settings/account` 明示不开放邮箱/密码/MFA/成员角色管理（`apps/web/src/app/dashboard/settings/account/page.tsx:9-13`）；`/platform/system` 的 NOOP/资金声明是静态文案，不能当作外部系统事实。
- API 存在但无 Web 入口：商户 onboarding draft/submit/appeal、访客认领 `buyer/claim/*`、Quote 独立 history/revoke、Provider account 创建/绑定/激活、account-lifecycle 导出/关户、部分 MFA/安全端点。这些不构成用户可完成的 Web 端到端流程。
- 静态测试不等于运行验收：`apps/web/src/app/dashboard/customers/customers.static.test.ts`、`platform/roles/identity-cases-permission.static.test.ts` 等仅断言源码/静态属性；`website-w3-dnd.test.ts:56` 甚至断言编辑器不含 `fetch(` 以约束 DnD 层，不代表页面无 API。

## 5. 关键缺口（10 条以内）

1. 浏览器 E2E 覆盖严重不足：Phase 15 5/5 仅覆盖登录与首页/商品/结算只读页；31 条中 27 条完全无浏览器点击证据，31 条均无完整交易链浏览器验收。
2. 买家交易链缺浏览器 E2E：公开浏览→Cart→Quote→Checkout→Mock 支付→订单→下载→退款全链仅有 Phase13 隔离服务级 20/20，非浏览器/HTTP 用户流程。
3. 商户 onboarding draft/submit、Provider account 创建/绑定/激活、membership 角色管理均无 Web 表单入口，只有 API；用户无法在 UI 完成入驻与权限治理。
4. 服务履约与 Ops 工单/争议/通知默认内存态，进程重启不保留；仅短暂 `postgres` 模式在隔离库验证过。
5. 退款全链路（买家申请→商户处理→平台审批→Mock 提交→账务冲回）无隔离端到端运行证据，仅 UT 与账务策略片段。
6. 平台治理/权限/风险/报表/审计/系统状态全部缺浏览器操作证据；ADMIN/VIEWER 只验证到 `/platform` 首页。
7. 真实 Provider、KYC/KYB、Live Webhook、Payout、对账与资金事实均未授权/未验证；`is_mock_payment`、observation-only、fail-closed 是隔离语义。
8. 页面中存在静态能力声明（系统状态、账户只读页）与 API-only 端点，容易被误读为完整商业流程；需在验收口径中显式区分。
9. W3 高级编辑（多选/组合/受控自由定位）与完整键盘 tab-order 审计仍未关闭（Phase15 已知缺口），影响商户网站管理的可用性验收。
10. V2 Migration 控制表仍有 19 项未完整登记（4 项 current/baseline 缺失、15 项仅文件存在），影响持久化模式的长期可追溯性。

## 6. NOT_VERIFIED 流程清单

以下按“浏览器端到端用户流程”严格口径列为 `NOT_VERIFIED`；其中标注 `[ISO_API]` / `[ISO_PG]` 者仅有隔离服务级或持久化级证据，不得视为浏览器验收通过。

- 买家（12/12）：B01 公开站点完整流程 `[ISO_API/匿名smoke]`、B02 浏览商品 `[ISO_API]`、B03 搜索、B04 商品详情 `[ISO_API]`、B05 Cart `[ISO_API]`、B06 Quote `[ISO_API]`、B07 Checkout `[ISO_API]`、B08 支付状态 `[ISO_API]`、B09 订单 `[ISO_API]`、B10 数字权益交付 `[ISO_API]`、B11 退款申请、B12 通知。
- 商户（6/10 无任何浏览器证据）：M01 入驻完整表单流程 `[ISO_API 注册部分]`、M02 认证状态、M06 订单履约 `[ISO_API]`、M07 退款处理、M09 报表、M10 运营工单 `[ISO_PG]`。另 M03/M04/M05/M08 仅有 PARTIAL 浏览器证据（登录/商品导航/结算只读页），不构成完整流程验收。
- 平台（9/9）：A01 商户治理、A02 权限管理写操作、A03 退款审批、A04 风险管理、A05 结算运营、A06 报表、A07 系统状态、A08 审计日志、A09 Ops/Outbox 故障处理 `[ISO_PG/Phase9 故障注入]`。

已有浏览器证据但非完整交易：`M08 结算状态` 为 FINANCE 虚构账号只读页 PASS；`M05 商品列表` 为 OWNER 虚构账号导航 PASS。两者均不代表真实资金或生产权限。

## 7. 证据索引

- Phase 15：`docs/internal-readiness/phase15/PHASE15_FINAL_REPORT.md:4-16,82-98`；`PHASE15_AUTHENTICATED_BROWSER_ACCEPTANCE_REPORT.md:28-36`；`PHASE15_TEST_GATE_REPORT.md:25-34`；`runtime/P15_AUTH_BROWSER.evidence.json`；`runtime/P15_PERSISTENCE_TRANSITION.evidence.json`。
- Phase 13：`docs/internal-readiness/phase13/COMMERCE_END_TO_END_ACCEPTANCE_REPORT.md:5-13`；`PHASE13_BROWSER_E2E_EVIDENCE.md:5-13`；`runtime/P13_COMMERCE_FULL_LIFECYCLE_E2E.json`。
- Phase 14：`docs/internal-readiness/phase14/PHASE14_AUTHENTICATED_E2E_REPORT.md:5-32`（明确 `NOT_TESTED_NO_ISOLATED_CREDENTIALS`）。
- Phase 9：`docs/internal-readiness/phase9/OUTBOX_PROCESS_FAULT_INJECTION_REPORT.md`。
- 权威 PRD：`baseline/m0/01_PRD/GCOS_Core_Product_Production_PRD_v2.2.md`（P0 六条垂直流、F/H 资金与 FX、K0-K8 Gate）。

**最终判定**：代码链路基本齐备，隔离环境下商务主链与持久化故障路径有可信证据；但三端用户级端到端验收远未闭合，且真实资金/Provider/身份均未授权。`COMMERCIAL_RELEASE: NOT_READY`。
