# GCOS 前端独立真实性审计

GENERATED_AT: 2026-12-10T00:25:27+08:00

```text
FRONTEND_SOURCE_PRESENT: PASS
FRONTEND_API_CONTRACT_PRESENT: PASS
FRONTEND_FULL_INTERACTION_MATRIX: NOT_PERFORMED_IN_THIS_TASK
FRONTEND_COMMERCIAL_READINESS: NOT_READY
```

源码与契约：77 page.tsx、46 Controller、247 OpenAPI paths、276 operations、201 页面—API 映射。以上证明页面与契约存在，不证明页面功能完成。

Merchant Console: PARTIAL — API E2E 2xx 和重启读回 200 存在；无浏览器点击全矩阵；团队邀请 token 为隔离模拟。
Platform Console: PARTIAL — 平台登录 201、权限/审计静态测试存在；非生产 SSO/MFA enforce；ops_ticket/ops_dispute 未 FORCE RLS。
W3 Visual Builder: PARTIAL — w3/public/templates 200；D2 全浏览器矩阵未重跑；W2 运行态 UNVERIFIED。
Buyer Storefront/Checkout/Orders: PARTIAL_WITH_BLOCKED_LINKS — 订单/支付/查询/购物车 2xx；退款 422、身份 401、服务履约 BLOCKED_0043、Mock 支付。
Official Website: SOURCE_AND_STATIC_ONLY — 无完整浏览器点击、移动端复验、真实表单投递和通知证据。

页面存在不等于功能完成；本次没有全量浏览器扫描，不能给出“无空按钮/无死链接”PASS；没有浏览器侧逐页刷新和重新登录复验；没有全页面桌面/移动端截图矩阵。
