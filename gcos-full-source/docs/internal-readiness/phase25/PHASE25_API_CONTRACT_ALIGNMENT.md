# Phase 25 API 契约对齐报告（核心闭环范围）

证据：`runtime/P25_E2E_RESULTS.json`（每条含真实 HTTP status/body）、`runtime/browser/P25_BROWSER_REQUESTS.json`。
方法：以正式工作区当前 controller/DTO 为准，逐条核对 Method、Path、请求字段、响应结构、认证、权限、租户与错误码；不以路径字符串相同判定可用。

## 已验证端点

| 能力 | Method/Path | 结果 | 关键事实 |
| --- | --- | --- | --- |
| 商户注册/登录 | POST `/auth/register`, `/auth/login` | 201 | 租户从服务端派生；注册限流 10/h/IP 实测触发 429 |
| 店铺 | POST `/store`, POST `/store/:id/publish` | 201 | 发布需商户资料+扫描干净数字商品；`is_public=true` |
| 网站 | POST `/website`, GET `/website/:id/pages`, PATCH `/website/pages/:pageId/draft`, POST `/website/:id/publish`, GET `/website/:id/publish` | 201/200 | 版本/发布记录真实落库；公开渲染只读发布版本 |
| 商品 | POST `/products`, PATCH `/products/:id/status` | 201/200 | 分类准入 + 文件 attachable 校验；create-as-active 绕过已修复 |
| 公开目录 | GET `/public/stores/:slug`, `/products`, `/products/:id` | 200 | 下架后详情 404；列表来自真实 PG |
| 买家会话 | POST `/buyer/session` | 200 | 双 cookie + CSRF + 同源校验（Origin 必须匹配 API Host） |
| 下单 | POST `/buyer/orders` | 201 | 买家身份服务端派生；CSRF 失败实测 403 |
| Mock 支付 | POST `/public/orders/:orderNo/pay` | 201 | `is_mock_payment=true`；重放幂等、状态不回退 |
| 订单查询 | POST `/public/orders/:orderNo/query` | 201 | accessToken 服务端校验 |
| 交付下载 | POST `/public/orders/:orderNo/download-url` | 201 | 权益+订单 paid+文件 clean+快照一致；错误 token 403；未支付订单 403 |
| 买家订单/履约 | GET `/buyer/orders`, `/buyer/orders/:orderNo/fulfillment` | 200 | 服务履约显式 `BLOCKED_MIGRATION_0043` |
| 商户订单 | GET `/orders`, `/orders/:orderNo` | 200 | 返回本租户订单；浏览器可见真实订单行 |
| 购物车 | POST `/buyer/carts/prepare`, GET `/buyer/carts/recover`, POST `/buyer/carts/recover/:cartId/claim` | 200/404 | 跨会话仅邮箱相同认领被拒（设计 fail-closed） |
| 退款（B-02） | POST `/buyer/orders/:orderNo/refund-requests` | 422/404 | 合法顺序 422 冻结证据缺失；跨买家 404 |

## 负向与租户隔离

- 另一商户读取订单：404；另一商户修改商品：404。
- 错误下载凭据：403；未支付订单下载：403；跨买家退款：404。
- 分类策略缺失时公开目录 fail-closed（本轮以显式夹具补齐后验证）。

## 未覆盖

未对双后台报告中的 203 条前端端点逐条重跑运行态；沿用既有结构性映射结论（169 精确匹配，方法差异经抽查为推断误差）。不将未跑端点记为 MATCHED。
