# GCOS Phase 12 · 官网与买家端完成报告

## 1. 判定

`WEBSITE_COMPLETENESS: PASS_WITH_GAPS`

## 2. 已有可复用能力

- 官网与五语言静态内容、法律文档、帮助页已有浏览器冒烟证据。
- 公开店铺 `apps/web/src/app/s/[slug]/page.tsx`、商品详情、购物车、报价、Checkout、订单中心、数字商品下载均连接正式 NestJS API 与 PostgreSQL。
- 订单访问凭证、限流、下载预签名与 category fail-closed 策略保持 Phase 1–11 冻结语义。

## 3. Phase 12 新增实施

1. **搜索与分类真实闭环**
   - API：`GET /api/v1/public/stores/:slug/products?q=&category=`。
   - 服务端：`apps/api/src/order/order.service.ts` 在 tenant/store RLS 与 category policy 之后追加参数化模糊搜索和分类过滤；`q` 限制 120 字符并转义 `%`、`_`、反斜杠。
   - Web：`listPublicProducts(slug, { q, category })`；店铺页新增搜索框、分类下拉、清除筛选和结果计数。
   - 测试：`P12_API_FILTER_TEST.log`（5/5）、`P12_WEB_ORDER_API_TEST.log`（6/6）。

2. **退款申请入口**
   - 新增 `apps/web/src/app/refunds/page.tsx` 与 `apps/web/src/lib/buyer-refund-api.ts`。
   - 复用既有 `POST /orders/:orderId/refund-requests`、`GET /buyer/refunds/:id`、`POST /buyer/refunds/:id/cancel`，带 BuyerSession CSRF 与 `Idempotency-Key`。
   - 页面明确标注 INTERNAL_SIMULATION / LOCAL_ONLY，不把退款申请当作真实 Provider 退款。

3. **消息通知入口**
   - 新增 `apps/web/src/app/notifications/page.tsx`。
   - 复用 `GET /buyer/ops/notifications(/unread)` 与 `POST /buyer/ops/notifications/:id/read`。
   - 明确 NOOP 投递边界：SENT 不表示真实邮件/短信已送达。

4. **买家 Shell 导航与移动端**
   - `buyer-shell.tsx` 增加订单、退款、通知、客服入口与 `.buyer-mobile-nav` 底部导航容器。
   - `globals.css` 增加响应式样式与统一 token。

## 4. 剩余缺口

- 支付仍为 Mock；Checkout 费用分栏尚未完整按 Phase 11 F1 蓝图重排。
- 买家账户中心仅建立 buyer session，未形成资料、身份链接与偏好设置页面。
- 店铺搜索分类依赖现有商品 category；分类管理仍受既有产品策略限制。
- 完整下单→支付→履约→退款的浏览器 E2E 仍未形成可重复自动化脚本。
- 数字服务履约进度页只有订单详情派生展示，尚无独立时间线。

## 5. 证据

- `runtime/P12_API_FILTER_TEST.log`
- `runtime/P12_WEB_ORDER_API_TEST.log`
- `runtime/P12_TYPECHECK.log`
- `runtime/P12_TEST.log`
- `docs/browser-smoke-results-20261206.json`
