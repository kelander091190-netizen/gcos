# 模块 E：购物车身份验证与显式认领

## 现状

- `BuyerCartRecoveryService.recover()`：从 `buyer_cart_access` + 活跃 `buyer_session` 解析候选，只返回服务端锚点；不信任客户端 buyerId/tenantId。
- `BuyerCartRecoveryService.claim()`： carts.get() 二次校验 buyer session、email、store public、cart 状态；不静默合并。
- Phase25 E2E 实测：
  - `POST /buyer/carts/prepare` 200；
  - `GET /buyer/carts/recover` 200；
  - 第二会话（仅相同邮箱、无已验证身份绑定）`POST /buyer/carts/recover/:cartId/claim` 404 `BUYER_CART_NOT_FOUND`。

这是设计上的 fail-closed：**相同邮箱字符串不能自动合并购物车**，本轮保留该行为。

## 缺口

- 邮箱验证 + 显式 Claim + 账户绑定审计的 `LINKED_IDENTITY` 路径仍需真实身份能力；Phase24/25 中 `/buyer/identity-links` 返回 401，未闭合。
- 认领前的商品价格/状态重验证由后续 Quote/Checkout 链路承担；claim 本身只做所有权与有效期校验。

## 本轮判定

```text
CART_IDENTITY_CLAIM: PARTIAL（fail-closed 与服务端恢复已验证；已验证身份认领 BLOCKED_AUTH）
```

不得用 localStorage 或邮箱字符串冒充认证。
