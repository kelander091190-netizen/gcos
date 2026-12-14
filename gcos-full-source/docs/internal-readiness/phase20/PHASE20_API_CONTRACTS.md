# Phase 20 API 契约

## 1. 新增 / 修改端点

| 端点 | 方法 | Guard | 变更 | 说明 |
|---|---|---|---|---|
| `/buyer/orders/:orderNo/refund-requests` | POST | BuyerSessionGuard + BuyerCsrfGuard + RateLimitGuard | 新增 | B-02 展示订单号退款申请；服务端解析 internal orderId |
| `/buyer/orders/:orderNo/fulfillment` | GET | BuyerSessionGuard | 新增 | B-03 服务端权威履约视图 |
| `/buyer/carts/recover` | GET | BuyerSessionGuard | 新增 | B-05 列出服务端解析的购物车候选 |
| `/buyer/carts/recover/:cartId/claim` | POST | BuyerSessionGuard + BuyerCsrfGuard + RateLimitGuard | 新增 | B-05 显式认领一个购物车，不静默合并 |
| `/public/websites/:slug` | GET | 匿名 | 修改响应 | 新增 `store_slug`；不新增 tenant_id/store_id |
| `/orders/:orderId/refund-requests` | POST | BuyerSessionGuard + BuyerCsrfGuard + RateLimitGuard | 保留 | 原 PAY-008 兼容端点，语义未改 |

## 2. B-02 请求 / 响应边界

请求体沿用 `RefundRequestDto`：

```json
{
  "reason": "...",
  "amount": { "amount_minor": 1234, "currency": "CNY" }
}
```

Header：`Idempotency-Key`、`x-csrf-token`、Buyer Session Cookie。

路径参数为 `GC-YYYYMMDD-XXXXXXXX` 展示订单号。服务端流程：

1. `BuyerSessionGuard` 解析当前买家会话。
2. `BuyerOrderResolverService` 从 `buyer_session.email` 计算 email digest。
3. 调用 `public.gcos_buyer_order_resolve_internal(buyerRef, digest, orderNo)`。
4. 仅在 active trust anchor 命中时得到 internal orderId / tenantId。
5. 调用原 `RefundService.requestRefund`，PAY-SM / DR-REF 语义不变。

响应仅返回退款视图；**不返回 internal orderId、tenantId、buyerRef 或 email**。

## 3. B-03 响应结构

```ts
interface BuyerFulfillmentView {
  orderNo: string;
  orderStatus: string;
  paymentFactMode: 'MOCK_ONLY' | 'UNKNOWN';
  entitlements: ReadonlyArray<Record<string, unknown>>;
  serviceFulfillment: ReadonlyArray<Record<string, unknown>>;
  latestRefundStatus: string | null;
}
```

所有字段来自 `public.gcos_buyer_fulfillment_view` 的服务端 payload；前端不根据订单状态推断履约事实。

## 4. B-05 响应结构

```ts
interface BuyerCartRecoveryView {
  mode: 'SAME_BUYER' | 'LINKED_IDENTITY' | 'ANONYMOUS_SAME_SESSION';
  candidates: Array<{
    cartId: string;
    tenantId: string;
    storeSlug: string;
    status: string;
    updatedAt: string;
  }>;
  conflictStrategy: 'EXPLICIT_SELECTION_ONLY';
}
```

客户端不允许传 `buyerId`、`tenantId`、`storeId`、金额或状态。Claim 成功后返回既有 `BuyerCartViewResponse`。

## 5. 错误语义

| 场景 | 公共错误 |
|---|---|
| orderNo 格式错误 | `VALIDATION_ERROR` (422) |
| 无 active trust anchor / 非本人订单 | `BUYER_ORDER_NOT_FOUND` → B-02 映射为 `REFUND_NOT_FOUND` (404) |
| 无有效 Buyer Session | `BUYER_SESSION_INVALID` (401) |
| 缺 CSRF | `BUYER_CSRF_INVALID` (403) |
| 购物车候选不存在 | `BUYER_CART_NOT_FOUND` (404) |

新增错误码仅为 API-local additive extension；未改 `@gcos/shared` / `@gcos/contracts` 冻结错误词汇。
