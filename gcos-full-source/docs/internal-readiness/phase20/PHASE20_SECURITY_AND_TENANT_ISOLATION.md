# Phase 20 安全与租户隔离报告

## 1. 身份与授权边界

- B-02 / B-03 均挂 `BuyerSessionGuard`；状态变更另挂 `BuyerCsrfGuard` 与 `RateLimitGuard`。
- Buyer Principal 与 Merchant `req.auth` 保持分离；没有用平台/商户身份冒充买家。
- 新增 `BUYER_ORDER_NOT_FOUND` / `BUYER_CART_NOT_FOUND` 为 API-local 错误码，不改共享冻结词汇。

## 2. internal orderId 不外泄

- `BuyerOrderResolverService` 只在服务端调用 DEFINER 函数取得 internal orderId。
- `/buyer/orders/:orderNo/refund-requests` 的响应只返回退款视图；无 orderId / tenantId / buyerRef / email。
- 前端退款 API 与页面只持有展示订单号 `GC-YYYYMMDD-XXXXXXXX`。
- 订单页的权威履约面板只渲染状态、事实模式、权益数量与服务状态，不渲染 internal id。

## 3. trust anchor 约束

两个 DEFINER reader 均要求：

```
buyer_ref matches active guest principal
email_digest = sha256(normalized email from active buyer_session)
anchor_state = 'ACTIVE'
order_no matches GC-YYYYMMDD-XXXXXXXX
```

任一条件失败返回 NULL / 404；SQL 输入正则非法时直接抛错。Session email 不能单独代替 trust anchor；攻击者没有 victim 的 buyerRef 时无法命中他人订单。

## 4. 购物车恢复边界

- 客户端不传 buyerId、tenantId、storeId、金额或状态。
- 候选由 `buyer_cart_access` + `buyer_session` + active refs 服务端推导。
- linked identity 仅由 `buyer_identity_link` 服务端查询扩展 refs。
- claim 后仍由 `BuyerScopedCartService` 做常规所有权鉴权；无静默合并。

## 5. RLS / DEFINER / 最小权限

- 0043 四张新表均 ENABLE + FORCE RLS，策略以 `app.tenant_id` 绑定。
- `gcos_app` 获得最小 DML：service_order_event 只读+追加；其他表按用途授权。
- 两个 reader revoke PUBLIC / gcos_test_app，只 grant gcos_app。
- PG Repository / Adapter 全部通过 `withTenant` 设置 GUC；fake-pool 测试断言 `SELECT set_config($1,$2,true)` 出现在写事务中。

## 6. 冻结与回归

- session.guard / platform.guard / PAY-SM 三哈希 3/3 未变。
- 安全相关全量回归通过：API 970 passed / 171 skipped / 0 failed。
- 未输出任何密钥、Token、密码、真实身份资料或生产连接串。

## 7. 未闭合

- 0043 未执行，DEFINER 权限与 RLS 尚未获得运行态证明。
- 生产 MFA enforce 未授权。
- 真实 Provider 验签、retrieve 回查、退款与对账未闭合。
- 本阶段未做 authenticated 生产浏览器验收；无真实资金或真实身份资料。
