# Phase 20 业务链路证据

## 场景 1 — B-01 公开站商品购买入口

源码链路：

`PublicWebsiteService.resolvePublished()` → `website.store_id JOIN store.slug` → `PublicWebsiteView.store_slug` → `buildPublicRenderContext()` → `ProductCard` 购买链接。

证据：

- API 测试：`public-website.controller.test.ts` 4/4。
- Web 静态测试：`phase20-buyer-static.test.ts` 中 B-01 断言通过。
- 构建：Web production build PASS，`/w/[slug]` 与商品卡 renderer 编译通过。

边界：公开 DTO 仍不包含 tenant_id / store_id；购买链接使用 store slug，不把 website slug 当店铺 slug。真实 seed 站点浏览器点击 E2E 未执行。

## 场景 2 — B-05 跨设备购物车恢复

源码链路：

`GET /buyer/carts/recover` → `BuyerCartRecoveryService.allowedBuyerRefs()` → `buyer_cart_access + buyer_session` → active cart + public store slug → 候选列表。  
`POST /buyer/carts/recover/:cartId/claim` → 校验 refs → 更新会话锚点 → 返回既有 `BuyerCartViewResponse`。

证据：

- `phase20-buyer-services.test.ts`：无 anchor 时候选为 0、拒绝客户端 buyerId、非法 cartId 在写前失败。
- `phase20-http-contracts.test.ts`：recover 为 GET + session，claim 为 POST + CSRF。
- Web 静态测试：恢复页仅调用 `recoverBuyerCarts` / `claimBuyerCart`，不传 buyerId。

边界：策略为 `EXPLICIT_SELECTION_ONLY`；不静默合并；过期会话锚点不在本阶段恢复范围。

## 场景 3 — B-02 退款申请安全映射

源码链路：

退款页展示订单号 → `POST /buyer/orders/:orderNo/refund-requests` → `BuyerOrderResolverService` → `gcos_buyer_order_resolve_internal` → `RefundService.requestRefund`。

证据：

- resolver 单测：DEFINER snake_case payload 映射为 camelCase，email digest 绑定，无 email fail-closed。
- route metadata 测试：POST + session + CSRF + rate limit。
- Web 静态测试：退款 API 路径为 `/buyer/orders/...`，页面不再要求内部订单 ID。
- 原退款控制器兼容路由测试 4/4 通过。

边界：PAY-SM / DR-REF 未修改；真实 Provider 退款未授权。

## 场景 4 — B-03 权威履约视图

源码链路：

`GET /buyer/orders/:orderNo/fulfillment` → `BuyerFulfillmentService` → `gcos_buyer_fulfillment_view` → 订单页 `SERVER_AUTHORITATIVE` 面板。

证据：

- service 单测：权威 payload 映射、未知信模式回退、无 anchor 时 404。
- route metadata 测试：session-bound GET，不要求 CSRF。
- Web 静态测试：订单页调用 `getBuyerFulfillment(orderNo)`，不出现 internal orderId。

边界：页面不根据订单状态推断履约；`paymentFactMode` 只允许 MOCK_ONLY / UNKNOWN。

## 场景 5 — Fulfillment / MerchantEntityBinding 持久化

源码链路：

mode reader → module factory → memory 或 postgres repository/adapter → `withTenant` 设置 `app.tenant_id` → 0043 表。

证据：

- `phase20-persistence.test.ts`：默认 memory、非法值 fail-closed、PG upsert 在事务内 set_config、SQL 指向 0043 表。
- full API suite：fulfillment.test.ts 9/9；identity persistence tests PASS。
- Migration 0043 静态结构审查通过。

边界：0043 未执行；无 PG16 运行态；默认未切流；`FulfillmentOrderAuthority` 仍 MOCK_ONLY。
