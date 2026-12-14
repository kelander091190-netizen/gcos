# Phase 23 买家商业闭环报告

## 结果

`BUYER_COMMERCE: PASS_WITH_GAPS`

## PASS 证据

1. B-01 公开店铺：`GET /public/stores/gcos-demo-store` 200。
2. 公开商品列表：`GET /public/stores/gcos-demo-store/products` 200，含虚构商品 `01M9D8RAXA9B1KEBK1RAHC8ZB2`。
3. 商品详情：公开 API 200；浏览器 `/s/gcos-demo-store/products/...` PASS。
4. W3 商品卡：发布页 `/w/p23-site-1796815495` 命中真实商品名、金额和购买入口。
5. Checkout：`/checkout/gcos-demo-store/...` PASS。
6. 订单：`POST /public/orders` 201，订单号 `GC-20261209-C789E5B5`，status `pending_payment`。
7. Mock 支付：`POST /public/orders/{orderNo}/pay` 201，status `paid`，entitlement `active`。
8. 买家查询与下载链接：均 201；下载链接只在高熵访问凭据授权后返回。
9. 复验：API 重启后同一订单查询仍为 `paid`。
10. Buyer Session 创建 200；`GET /buyer/carts/recover` 200，返回候选/冲突策略/mode。

## BLOCKED

- B-02：按 `RefundRequestDto`（`reason` + `amount`）提交合法请求，仍返回 `INTERNAL_ERROR`。根因是 `gcos_buyer_order_resolve_internal` 在隔离库不存在；Migration 0043 未获执行授权。
- B-03：`GET /buyer/orders/{orderNo}/fulfillment` 返回 `INTERNAL_ERROR`。根因是 `gcos_buyer_fulfillment_view` 不存在；Migration 0043 未获执行授权。
- B-05/M-14：Buyer Session 和 cart recover 路由可用，但跨设备 Claim、正式账号绑定、并发 Claim 与审计未取得完整 E2E 证据，`buyer_identity_link` 当前也非 FORCE RLS 表。

## 安全边界

买家订单查询使用 `order_no + access_token`；错误 token 返回 403 `ORDER_INVALID_ACCESS`，没有泄露订单详情。买家身份字段不接受客户端指定 buyerRef/appUserId。
