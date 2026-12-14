# 完整前端页面、路由与交互清单

本文件基于 2026-12-09 当前源码重新核验的静态提取：页面清单来自 `docs/frontend-handoff/02_ROUTE_AND_PAGE_MANIFEST.csv`，页面—API 映射来自 `08_PAGE_API_MAPPING.csv`，RBAC 来自 `evidence/RBAC_PAGE_MATRIX.csv`。页面存在或 API 映射存在不等于运行态 PASS。

## 1. 总量

```text
PAGE_TSX: 77
PAGE_MANIFEST_ROWS: 77
PAGE_API_MAPPING_ROWS: 201
API_LIB_FUNCTIONS: 93
RBAC_PAGE_ROWS: 77
PAGE_SOURCE_PATHS_EXIST: 77/77
API_BASE: /api/v1
WEB_PROXY: /api/:path* -> API_UPSTREAM/api/:path*
```

工作空间分布：商户后台 26、平台管理后台 24、买家端/公开站点 15、GCOS 官网/认证 12。

实现状态分布（源码/文档提取口径，不重跑浏览器）：SOURCE_EXISTS+API_WIRED 33、SOURCE_EXISTS 29、SOURCE_EXISTS+GAPS 8、SOURCE_EXISTS+API_WIRED+GAPS 7。

## 2. 全量页面路由清单

| # | 页面 | 路由 | 工作空间 | 使用者角色 | 用途 | 主要功能 | API数 | 当前实现状态 | 真实数据来源 | 缺失功能 | 源码定位 |
| ---: | --- | --- | --- | --- | --- | --- | ---: | --- | --- | --- | --- |
| 1 | apps/web/src/app/[locale]/contact/page.tsx | /{locale}/contact | GCOS 官网/认证 | GUEST/AUTH_USER | 业务页面（需按组件与 API 映射补充） | 页面源码存在；功能以页面组件与 API 映射为准 | 0 | SOURCE_EXISTS | STATIC_CONTENT | NONE_DETECTED | apps/web/src/app/[locale]/contact/page.tsx |
| 2 | apps/web/src/app/[locale]/help/faq/page.tsx | /{locale}/help/faq | GCOS 官网/认证 | GUEST/AUTH_USER | 业务页面（需按组件与 API 映射补充） | 页面源码存在；功能以页面组件与 API 映射为准 | 0 | SOURCE_EXISTS | STATIC_CONTENT | NONE_DETECTED | apps/web/src/app/[locale]/help/faq/page.tsx |
| 3 | apps/web/src/app/[locale]/help/page.tsx | /{locale}/help | GCOS 官网/认证 | GUEST/AUTH_USER | 业务页面（需按组件与 API 映射补充） | 页面源码存在；功能以页面组件与 API 映射为准 | 0 | SOURCE_EXISTS | STATIC_CONTENT | NONE_DETECTED | apps/web/src/app/[locale]/help/page.tsx |
| 4 | apps/web/src/app/[locale]/legal/[doc]/page.tsx | /{locale}/legal/{doc} | GCOS 官网/认证 | GUEST/AUTH_USER | 业务页面（需按组件与 API 映射补充） | 页面源码存在；功能以页面组件与 API 映射为准 | 0 | SOURCE_EXISTS | STATIC_CONTENT | NONE_DETECTED | apps/web/src/app/[locale]/legal/[doc]/page.tsx |
| 5 | apps/web/src/app/[locale]/page.tsx | /{locale} | GCOS 官网/认证 | GUEST/AUTH_USER | 业务页面（需按组件与 API 映射补充） | 页面源码存在；功能以页面组件与 API 映射为准 | 0 | SOURCE_EXISTS | STATIC_CONTENT | NONE_DETECTED | apps/web/src/app/[locale]/page.tsx |
| 6 | apps/web/src/app/cart/[cartId]/page.tsx | /cart/{cartId} | 买家端/公开站点 | BUYER/GUEST | 买家购物车 | 页面源码存在；功能以页面组件与 API 映射为准 | 5 | SOURCE_EXISTS+API_WIRED | /buyer/carts/{param} ; /buyer/carts/{param}/cancel ; /buyer/carts/{param}/items/{param} ; /buyer/carts/{param}/items/{param}?{param} ; /buyer/session | NONE_DETECTED | apps/web/src/app/cart/[cartId]/page.tsx |
| 7 | apps/web/src/app/cart/recover/page.tsx | /cart/recover | 买家端/公开站点 | BUYER/GUEST | 跨设备购物车恢复与显式 Claim | 页面源码存在；功能以页面组件与 API 映射为准 | 3 | SOURCE_EXISTS+API_WIRED+GAPS | /buyer/carts/recover ; /buyer/carts/recover/{param}/claim ; /buyer/session | Buyer Master ID 全链绑定 401；显式 Claim 可用 | apps/web/src/app/cart/recover/page.tsx |
| 8 | apps/web/src/app/checkout/[slug]/[productId]/page.tsx | /checkout/{slug}/{productId} | 买家端/公开站点 | BUYER/GUEST | 公开商品 Checkout | 页面源码存在；功能以页面组件与 API 映射为准 | 4 | SOURCE_EXISTS+API_WIRED | /buyer/carts/prepare ; /buyer/checkout ; /buyer/session ; /public/stores/{param}/products/{param} | NONE_DETECTED | apps/web/src/app/checkout/[slug]/[productId]/page.tsx |
| 9 | apps/web/src/app/contact/page.tsx | /contact | GCOS 官网/认证 | GUEST/AUTH_USER | 联系页 | 页面源码存在；功能以页面组件与 API 映射为准 | 0 | SOURCE_EXISTS | STATIC_CONTENT | NONE_DETECTED | apps/web/src/app/contact/page.tsx |
| 10 | apps/web/src/app/dashboard/customers/page.tsx | /dashboard/customers | 商户后台 | MERCHANT_OWNER/STAFF/FINANCE | 客户列表与购买历史 | 页面源码存在；功能以页面组件与 API 映射为准 | 3 | SOURCE_EXISTS+API_WIRED | /auth/logout ; /auth/me ; /merchant/customers | NONE_DETECTED | apps/web/src/app/dashboard/customers/page.tsx |
| 11 | apps/web/src/app/dashboard/disputes/page.tsx | /dashboard/disputes | 商户后台 | MERCHANT_OWNER/STAFF/FINANCE | 争议处理 | 页面源码存在；功能以页面组件与 API 映射为准 | 2 | SOURCE_EXISTS+API_WIRED+GAPS | /auth/logout ; /auth/me | 争议证据关联/决策/审计未全链验证 | apps/web/src/app/dashboard/disputes/page.tsx |
| 12 | apps/web/src/app/dashboard/files/page.tsx | /dashboard/files | 商户后台 | MERCHANT_OWNER/STAFF/FINANCE | 数字文件与扫描状态 | 页面源码存在；功能以页面组件与 API 映射为准 | 7 | SOURCE_EXISTS+API_WIRED | /auth/logout ; /auth/me ; /files ; /files/{param} ; /files/{param}/download-url ; /files/{param}/rescan ; /products{param} | NONE_DETECTED | apps/web/src/app/dashboard/files/page.tsx |
| 13 | apps/web/src/app/dashboard/fulfillment/[orderNo]/page.tsx | /dashboard/fulfillment/{orderNo} | 商户后台 | MERCHANT_OWNER/STAFF/FINANCE | 商户经营总览与关键指标 | 页面源码存在；功能以页面组件与 API 映射为准 | 2 | SOURCE_EXISTS+API_WIRED+GAPS | /auth/logout ; /auth/me | 数字服务履约 BLOCKED_MIGRATION_0043；数字权益事实可读 | apps/web/src/app/dashboard/fulfillment/[orderNo]/page.tsx |
| 14 | apps/web/src/app/dashboard/fulfillment/page.tsx | /dashboard/fulfillment | 商户后台 | MERCHANT_OWNER/STAFF/FINANCE | 履约状态与权益事实 | 页面源码存在；功能以页面组件与 API 映射为准 | 2 | SOURCE_EXISTS+API_WIRED+GAPS | /auth/logout ; /auth/me | 数字服务履约 BLOCKED_MIGRATION_0043；数字权益事实可读 | apps/web/src/app/dashboard/fulfillment/page.tsx |
| 15 | apps/web/src/app/dashboard/notifications/page.tsx | /dashboard/notifications | 商户后台 | MERCHANT_OWNER/STAFF/FINANCE | 通知中心 | 页面源码存在；功能以页面组件与 API 映射为准 | 2 | SOURCE_EXISTS+API_WIRED | /auth/logout ; /auth/me | NONE_DETECTED | apps/web/src/app/dashboard/notifications/page.tsx |
| 16 | apps/web/src/app/dashboard/orders/[orderNo]/page.tsx | /dashboard/orders/{orderNo} | 商户后台 | MERCHANT_OWNER/STAFF/FINANCE | 商户经营总览与关键指标 | 页面源码存在；功能以页面组件与 API 映射为准 | 3 | SOURCE_EXISTS+API_WIRED | /auth/logout ; /auth/me ; /orders/{param} | NONE_DETECTED | apps/web/src/app/dashboard/orders/[orderNo]/page.tsx |
| 17 | apps/web/src/app/dashboard/orders/page.tsx | /dashboard/orders | 商户后台 | MERCHANT_OWNER/STAFF/FINANCE | 商户订单列表、筛选、分页与导出 | 页面源码存在；功能以页面组件与 API 映射为准 | 4 | SOURCE_EXISTS+API_WIRED | /auth/logout ; /auth/me ; /orders/page{param} ; /orders{param} | NONE_DETECTED | apps/web/src/app/dashboard/orders/page.tsx |
| 18 | apps/web/src/app/dashboard/page.tsx | /dashboard | 商户后台 | MERCHANT_OWNER/STAFF/FINANCE | 商户经营总览与关键指标 | 页面源码存在；功能以页面组件与 API 映射为准 | 5 | SOURCE_EXISTS+API_WIRED | /auth/logout ; /auth/me ; /merchant/overview ; /orders{param} ; /products{param} | NONE_DETECTED | apps/web/src/app/dashboard/page.tsx |
| 19 | apps/web/src/app/dashboard/products/[id]/edit/page.tsx | /dashboard/products/{id}/edit | 商户后台 | MERCHANT_OWNER/STAFF/FINANCE | 商户经营总览与关键指标 | 页面源码存在；功能以页面组件与 API 映射为准 | 3 | SOURCE_EXISTS+API_WIRED | /auth/logout ; /auth/me ; /products/{param} | NONE_DETECTED | apps/web/src/app/dashboard/products/[id]/edit/page.tsx |
| 20 | apps/web/src/app/dashboard/products/[id]/page.tsx | /dashboard/products/{id} | 商户后台 | MERCHANT_OWNER/STAFF/FINANCE | 商户经营总览与关键指标 | 页面源码存在；功能以页面组件与 API 映射为准 | 5 | SOURCE_EXISTS+API_WIRED | /auth/logout ; /auth/me ; /files ; /files/{param}/download-url ; /products/{param} | NONE_DETECTED | apps/web/src/app/dashboard/products/[id]/page.tsx |
| 21 | apps/web/src/app/dashboard/products/new/page.tsx | /dashboard/products/new | 商户后台 | MERCHANT_OWNER/STAFF/FINANCE | 商户经营总览与关键指标 | 页面源码存在；功能以页面组件与 API 映射为准 | 3 | SOURCE_EXISTS+API_WIRED | /auth/logout ; /auth/me ; /store | NONE_DETECTED | apps/web/src/app/dashboard/products/new/page.tsx |
| 22 | apps/web/src/app/dashboard/products/page.tsx | /dashboard/products | 商户后台 | MERCHANT_OWNER/STAFF/FINANCE | 商户商品管理 | 页面源码存在；功能以页面组件与 API 映射为准 | 4 | SOURCE_EXISTS+API_WIRED | /auth/logout ; /auth/me ; /products/{param}/status ; /products{param} | NONE_DETECTED | apps/web/src/app/dashboard/products/page.tsx |
| 23 | apps/web/src/app/dashboard/refunds/page.tsx | /dashboard/refunds | 商户后台 | MERCHANT_OWNER/STAFF/FINANCE | 退款申请与处理 | 页面源码存在；功能以页面组件与 API 映射为准 | 5 | SOURCE_EXISTS+API_WIRED+GAPS | /auth/logout ; /auth/me ; /merchant/refunds ; /merchant/refunds${orderNo ?  ; /merchant/refunds/{param} | 退款权威 binding/settlement evidence 缺失；E2E 422，完整审批链未闭合 | apps/web/src/app/dashboard/refunds/page.tsx |
| 24 | apps/web/src/app/dashboard/reports/page.tsx | /dashboard/reports | 商户后台 | MERCHANT_OWNER/STAFF/FINANCE | 经营数据报表 | 页面源码存在；功能以页面组件与 API 映射为准 | 2 | SOURCE_EXISTS+API_WIRED | /auth/logout ; /auth/me | NONE_DETECTED | apps/web/src/app/dashboard/reports/page.tsx |
| 25 | apps/web/src/app/dashboard/settings/account/page.tsx | /dashboard/settings/account | 商户后台 | MERCHANT_OWNER/STAFF/FINANCE | 商户经营总览与关键指标 | 页面源码存在；功能以页面组件与 API 映射为准 | 2 | SOURCE_EXISTS+API_WIRED | /auth/logout ; /auth/me | NONE_DETECTED | apps/web/src/app/dashboard/settings/account/page.tsx |
| 26 | apps/web/src/app/dashboard/settings/identity/page.tsx | /dashboard/settings/identity | 商户后台 | MERCHANT_OWNER/STAFF/FINANCE | 商户经营总览与关键指标 | 页面源码存在；功能以页面组件与 API 映射为准 | 2 | SOURCE_EXISTS+API_WIRED | /auth/logout ; /auth/me | NONE_DETECTED | apps/web/src/app/dashboard/settings/identity/page.tsx |
| 27 | apps/web/src/app/dashboard/settings/page.tsx | /dashboard/settings | 商户后台 | MERCHANT_OWNER/STAFF/FINANCE | 商户经营总览与关键指标 | 页面源码存在；功能以页面组件与 API 映射为准 | 4 | SOURCE_EXISTS+API_WIRED | /auth/logout ; /auth/me ; /merchant/kyb/status ; /merchant/kyb/submissions | NONE_DETECTED | apps/web/src/app/dashboard/settings/page.tsx |
| 28 | apps/web/src/app/dashboard/settings/profile/page.tsx | /dashboard/settings/profile | 商户后台 | MERCHANT_OWNER/STAFF/FINANCE | 商户经营总览与关键指标 | 页面源码存在；功能以页面组件与 API 映射为准 | 4 | SOURCE_EXISTS+API_WIRED | /auth/logout ; /auth/me ; /merchant/profile | NONE_DETECTED | apps/web/src/app/dashboard/settings/profile/page.tsx |
| 29 | apps/web/src/app/dashboard/settings/provider/page.tsx | /dashboard/settings/provider | 商户后台 | MERCHANT_OWNER/STAFF/FINANCE | 商户经营总览与关键指标 | 页面源码存在；功能以页面组件与 API 映射为准 | 2 | SOURCE_EXISTS+API_WIRED | /auth/logout ; /auth/me | NONE_DETECTED | apps/web/src/app/dashboard/settings/provider/page.tsx |
| 30 | apps/web/src/app/dashboard/settings/team/page.tsx | /dashboard/settings/team | 商户后台 | MERCHANT_OWNER/STAFF/FINANCE | 团队邀请与成员权限 | 页面源码存在；功能以页面组件与 API 映射为准 | 10 | SOURCE_EXISTS+API_WIRED+GAPS | /auth/logout ; /auth/me ; /merchant/team/invitations ; /merchant/team/invitations/{param}/cancel ; /merchant/team/invitations/{param}/resend ; /merchant/team/members ; /merchant/team/members/{param}/remove ; /merchant/team/members/{param}/role ; /merchant/team/permissions | 邀请通知为 SUPPRESSED/LOCAL_DELIVERED，非真实邮件 | apps/web/src/app/dashboard/settings/team/page.tsx |
| 31 | apps/web/src/app/dashboard/settlement/page.tsx | /dashboard/settlement | 商户后台 | MERCHANT_OWNER/STAFF/FINANCE | 结算观察与申请 | 页面源码存在；功能以页面组件与 API 映射为准 | 4 | SOURCE_EXISTS+API_WIRED | /auth/logout ; /auth/me ; /merchant/settlement/applications ; /merchant/settlement/center | NONE_DETECTED | apps/web/src/app/dashboard/settlement/page.tsx |
| 32 | apps/web/src/app/dashboard/store/page.tsx | /dashboard/store | 商户后台 | MERCHANT_OWNER/STAFF/FINANCE | 店铺资料与公开状态 | 页面源码存在；功能以页面组件与 API 映射为准 | 8 | SOURCE_EXISTS+API_WIRED | /auth/logout ; /auth/me ; /store ; /store/{param} ; /store/{param}/pause ; /store/{param}/publish ; /store/{param}/resume | NONE_DETECTED | apps/web/src/app/dashboard/store/page.tsx |
| 33 | apps/web/src/app/dashboard/tickets/page.tsx | /dashboard/tickets | 商户后台 | MERCHANT_OWNER/STAFF/FINANCE | 售后工单 | 页面源码存在；功能以页面组件与 API 映射为准 | 2 | SOURCE_EXISTS+API_WIRED+GAPS | /auth/logout ; /auth/me | 完整状态流转未浏览器 E2E 验证 | apps/web/src/app/dashboard/tickets/page.tsx |
| 34 | apps/web/src/app/dashboard/transactions/page.tsx | /dashboard/transactions | 商户后台 | MERCHANT_OWNER/STAFF/FINANCE | 交易与财务观察 | 页面源码存在；功能以页面组件与 API 映射为准 | 4 | SOURCE_EXISTS+API_WIRED | /auth/logout ; /auth/me ; /merchant/review-status ; /merchant/transactions | NONE_DETECTED | apps/web/src/app/dashboard/transactions/page.tsx |
| 35 | apps/web/src/app/dashboard/website/page.tsx | /dashboard/website | 商户后台 | MERCHANT_OWNER/STAFF/FINANCE | W1/W2/W3 统一建站工作台 | 页面源码存在；功能以页面组件与 API 映射为准 | 0 | SOURCE_EXISTS+GAPS | STATIC_CONTENT | W3 编辑器 D2 全矩阵未在 Phase24 重跑 | apps/web/src/app/dashboard/website/page.tsx |
| 36 | apps/web/src/app/help/faq/page.tsx | /help/faq | GCOS 官网/认证 | GUEST/AUTH_USER | 帮助中心 | 页面源码存在；功能以页面组件与 API 映射为准 | 0 | SOURCE_EXISTS | STATIC_CONTENT | NONE_DETECTED | apps/web/src/app/help/faq/page.tsx |
| 37 | apps/web/src/app/help/page.tsx | /help | GCOS 官网/认证 | GUEST/AUTH_USER | 帮助中心 | 页面源码存在；功能以页面组件与 API 映射为准 | 0 | SOURCE_EXISTS | STATIC_CONTENT | NONE_DETECTED | apps/web/src/app/help/page.tsx |
| 38 | apps/web/src/app/legal/[doc]/page.tsx | /legal/{doc} | GCOS 官网/认证 | GUEST/AUTH_USER | 业务页面（需按组件与 API 映射补充） | 页面源码存在；功能以页面组件与 API 映射为准 | 0 | SOURCE_EXISTS | STATIC_CONTENT | NONE_DETECTED | apps/web/src/app/legal/[doc]/page.tsx |
| 39 | apps/web/src/app/login/page.tsx | /login | GCOS 官网/认证 | GUEST/AUTH_USER | 商户登录 | 页面源码存在；功能以页面组件与 API 映射为准 | 1 | SOURCE_EXISTS+API_WIRED | /auth/login | NONE_DETECTED | apps/web/src/app/login/page.tsx |
| 40 | apps/web/src/app/notifications/page.tsx | /notifications | 买家端/公开站点 | BUYER/GUEST | 买家通知 | 页面源码存在；功能以页面组件与 API 映射为准 | 0 | SOURCE_EXISTS | STATIC_CONTENT | NONE_DETECTED | apps/web/src/app/notifications/page.tsx |
| 41 | apps/web/src/app/order/[orderNo]/page.tsx | /order/{orderNo} | 买家端/公开站点 | BUYER/GUEST | 买家订单查询 | 页面源码存在；功能以页面组件与 API 映射为准 | 3 | SOURCE_EXISTS+API_WIRED | /public/orders/{param}/cancel ; /public/orders/{param}/download-url ; /public/orders/{param}/query | NONE_DETECTED | apps/web/src/app/order/[orderNo]/page.tsx |
| 42 | apps/web/src/app/orders/page.tsx | /orders | 买家端/公开站点 | BUYER/GUEST | 买家订单中心 | 页面源码存在；功能以页面组件与 API 映射为准 | 2 | SOURCE_EXISTS+API_WIRED | /buyer/orders ; /public/orders/{param}/cancel | NONE_DETECTED | apps/web/src/app/orders/page.tsx |
| 43 | apps/web/src/app/page.tsx | /page.tsx | GCOS 官网/认证 | GUEST/AUTH_USER | 业务页面（需按组件与 API 映射补充） | 页面源码存在；功能以页面组件与 API 映射为准 | 0 | SOURCE_EXISTS | STATIC_CONTENT | NONE_DETECTED | apps/web/src/app/page.tsx |
| 44 | apps/web/src/app/pay/[orderNo]/dispute/page.tsx | /pay/{orderNo}/dispute | 买家端/公开站点 | BUYER/GUEST | 支付争议提交 | 页面源码存在；功能以页面组件与 API 映射为准 | 0 | SOURCE_EXISTS | STATIC_CONTENT | NONE_DETECTED | apps/web/src/app/pay/[orderNo]/dispute/page.tsx |
| 45 | apps/web/src/app/pay/[orderNo]/page.tsx | /pay/{orderNo} | 买家端/公开站点 | BUYER/GUEST | Mock 支付入口 | 页面源码存在；功能以页面组件与 API 映射为准 | 2 | SOURCE_EXISTS+API_WIRED | /public/orders/{param}/pay ; /public/orders/{param}/query | NONE_DETECTED | apps/web/src/app/pay/[orderNo]/page.tsx |
| 46 | apps/web/src/app/platform/audit/page.tsx | /platform/audit | 平台管理后台 | PLATFORM_OWNER/ADMIN/SUPPORT/VIEWER | 平台审计查询 | 页面源码存在；功能以页面组件与 API 映射为准 | 0 | SOURCE_EXISTS | STATIC_CONTENT | NONE_DETECTED | apps/web/src/app/platform/audit/page.tsx |
| 47 | apps/web/src/app/platform/disputes/[id]/page.tsx | /platform/disputes/{id} | 平台管理后台 | PLATFORM_OWNER/ADMIN/SUPPORT/VIEWER | 平台运营总览 | 页面源码存在；功能以页面组件与 API 映射为准 | 0 | SOURCE_EXISTS+GAPS | STATIC_CONTENT | 争议证据关联/决策/审计未全链验证 | apps/web/src/app/platform/disputes/[id]/page.tsx |
| 48 | apps/web/src/app/platform/disputes/page.tsx | /platform/disputes | 平台管理后台 | PLATFORM_OWNER/ADMIN/SUPPORT/VIEWER | 争议处理 | 页面源码存在；功能以页面组件与 API 映射为准 | 0 | SOURCE_EXISTS+GAPS | STATIC_CONTENT | 争议证据关联/决策/审计未全链验证 | apps/web/src/app/platform/disputes/page.tsx |
| 49 | apps/web/src/app/platform/identity/cases/page.tsx | /platform/identity/cases | 平台管理后台 | PLATFORM_OWNER/ADMIN/SUPPORT/VIEWER | KYC/KYB 身份审核 | 页面源码存在；功能以页面组件与 API 映射为准 | 0 | SOURCE_EXISTS | STATIC_CONTENT | NONE_DETECTED | apps/web/src/app/platform/identity/cases/page.tsx |
| 50 | apps/web/src/app/platform/ledger/page.tsx | /platform/ledger | 平台管理后台 | PLATFORM_OWNER/ADMIN/SUPPORT/VIEWER | 财务账本观察 | 页面源码存在；功能以页面组件与 API 映射为准 | 0 | SOURCE_EXISTS | STATIC_CONTENT | NONE_DETECTED | apps/web/src/app/platform/ledger/page.tsx |
| 51 | apps/web/src/app/platform/login/page.tsx | /platform/login | 平台管理后台 | PLATFORM_OWNER/ADMIN/SUPPORT/VIEWER | 平台登录 | 页面源码存在；功能以页面组件与 API 映射为准 | 1 | SOURCE_EXISTS+API_WIRED | /platform/auth/login | NONE_DETECTED | apps/web/src/app/platform/login/page.tsx |
| 52 | apps/web/src/app/platform/merchants/[id]/page.tsx | /platform/merchants/{id} | 平台管理后台 | PLATFORM_OWNER/ADMIN/SUPPORT/VIEWER | 平台运营总览 | 页面源码存在；功能以页面组件与 API 映射为准 | 20 | SOURCE_EXISTS+API_WIRED | /platform/audit?limit={param} ; /platform/auth/me ; /platform/dashboard ; /platform/ledger ; /platform/ledger/projection${suffix ?  ; /platform/merchant-reviews ; /platform/merchant-reviews/{param}/decide ; /platform/merchants/{param} ; /platform/merchants/{param}/status ; /platform/merchants?search={param} ; /platform/orders/{param}/detail ; /platform/orders?status={param} ; /platform/products ; /platform/refunds${tenantId ?  ; /platform/refunds/{param}/decision ; /platform/refunds/{param}/resolve-unknown ; /platform/refunds/{param}/review ; /platform/refunds/{param}/submit ; /platform/risk ; /platform/stores | NONE_DETECTED | apps/web/src/app/platform/merchants/[id]/page.tsx |
| 53 | apps/web/src/app/platform/merchants/page.tsx | /platform/merchants | 平台管理后台 | PLATFORM_OWNER/ADMIN/SUPPORT/VIEWER | 商户准入与状态管理 | 页面源码存在；功能以页面组件与 API 映射为准 | 0 | SOURCE_EXISTS | STATIC_CONTENT | NONE_DETECTED | apps/web/src/app/platform/merchants/page.tsx |
| 54 | apps/web/src/app/platform/notifications/page.tsx | /platform/notifications | 平台管理后台 | PLATFORM_OWNER/ADMIN/SUPPORT/VIEWER | 平台运营总览 | 页面源码存在；功能以页面组件与 API 映射为准 | 0 | SOURCE_EXISTS | STATIC_CONTENT | NONE_DETECTED | apps/web/src/app/platform/notifications/page.tsx |
| 55 | apps/web/src/app/platform/orders/[orderNo]/page.tsx | /platform/orders/{orderNo} | 平台管理后台 | PLATFORM_OWNER/ADMIN/SUPPORT/VIEWER | 平台运营总览 | 页面源码存在；功能以页面组件与 API 映射为准 | 0 | SOURCE_EXISTS | STATIC_CONTENT | NONE_DETECTED | apps/web/src/app/platform/orders/[orderNo]/page.tsx |
| 56 | apps/web/src/app/platform/orders/page.tsx | /platform/orders | 平台管理后台 | PLATFORM_OWNER/ADMIN/SUPPORT/VIEWER | 平台订单观察 | 页面源码存在；功能以页面组件与 API 映射为准 | 0 | SOURCE_EXISTS | STATIC_CONTENT | NONE_DETECTED | apps/web/src/app/platform/orders/page.tsx |
| 57 | apps/web/src/app/platform/page.tsx | /platform | 平台管理后台 | PLATFORM_OWNER/ADMIN/SUPPORT/VIEWER | 平台运营总览 | 页面源码存在；功能以页面组件与 API 映射为准 | 0 | SOURCE_EXISTS | STATIC_CONTENT | NONE_DETECTED | apps/web/src/app/platform/page.tsx |
| 58 | apps/web/src/app/platform/products/page.tsx | /platform/products | 平台管理后台 | PLATFORM_OWNER/ADMIN/SUPPORT/VIEWER | 平台商品观察 | 页面源码存在；功能以页面组件与 API 映射为准 | 0 | SOURCE_EXISTS | STATIC_CONTENT | NONE_DETECTED | apps/web/src/app/platform/products/page.tsx |
| 59 | apps/web/src/app/platform/reconciliation/page.tsx | /platform/reconciliation | 平台管理后台 | PLATFORM_OWNER/ADMIN/SUPPORT/VIEWER | 对账观察 | 页面源码存在；功能以页面组件与 API 映射为准 | 0 | SOURCE_EXISTS | STATIC_CONTENT | NONE_DETECTED | apps/web/src/app/platform/reconciliation/page.tsx |
| 60 | apps/web/src/app/platform/refunds/page.tsx | /platform/refunds | 平台管理后台 | PLATFORM_OWNER/ADMIN/SUPPORT/VIEWER | 平台退款审批 | 页面源码存在；功能以页面组件与 API 映射为准 | 20 | SOURCE_EXISTS+API_WIRED | /platform/audit?limit={param} ; /platform/auth/me ; /platform/dashboard ; /platform/ledger ; /platform/ledger/projection${suffix ?  ; /platform/merchant-reviews ; /platform/merchant-reviews/{param}/decide ; /platform/merchants/{param} ; /platform/merchants/{param}/status ; /platform/merchants?search={param} ; /platform/orders/{param}/detail ; /platform/orders?status={param} ; /platform/products ; /platform/refunds${tenantId ?  ; /platform/refunds/{param}/decision ; /platform/refunds/{param}/resolve-unknown ; /platform/refunds/{param}/review ; /platform/refunds/{param}/submit ; /platform/risk ; /platform/stores | NONE_DETECTED | apps/web/src/app/platform/refunds/page.tsx |
| 61 | apps/web/src/app/platform/reports/page.tsx | /platform/reports | 平台管理后台 | PLATFORM_OWNER/ADMIN/SUPPORT/VIEWER | 平台运营总览 | 页面源码存在；功能以页面组件与 API 映射为准 | 0 | SOURCE_EXISTS | STATIC_CONTENT | NONE_DETECTED | apps/web/src/app/platform/reports/page.tsx |
| 62 | apps/web/src/app/platform/risk/page.tsx | /platform/risk | 平台管理后台 | PLATFORM_OWNER/ADMIN/SUPPORT/VIEWER | 风险事件与 SLA | 页面源码存在；功能以页面组件与 API 映射为准 | 0 | SOURCE_EXISTS+GAPS | STATIC_CONTENT | Risk/SLA 未持久化接线，仅领域/测试证据 | apps/web/src/app/platform/risk/page.tsx |
| 63 | apps/web/src/app/platform/roles/page.tsx | /platform/roles | 平台管理后台 | PLATFORM_OWNER/ADMIN/SUPPORT/VIEWER | 平台角色与权限 | 页面源码存在；功能以页面组件与 API 映射为准 | 0 | SOURCE_EXISTS | STATIC_CONTENT | NONE_DETECTED | apps/web/src/app/platform/roles/page.tsx |
| 64 | apps/web/src/app/platform/settings/page.tsx | /platform/settings | 平台管理后台 | PLATFORM_OWNER/ADMIN/SUPPORT/VIEWER | 平台设置 | 页面源码存在；功能以页面组件与 API 映射为准 | 20 | SOURCE_EXISTS+API_WIRED | /platform/audit?limit={param} ; /platform/auth/me ; /platform/dashboard ; /platform/ledger ; /platform/ledger/projection${suffix ?  ; /platform/merchant-reviews ; /platform/merchant-reviews/{param}/decide ; /platform/merchants/{param} ; /platform/merchants/{param}/status ; /platform/merchants?search={param} ; /platform/orders/{param}/detail ; /platform/orders?status={param} ; /platform/products ; /platform/refunds${tenantId ?  ; /platform/refunds/{param}/decision ; /platform/refunds/{param}/resolve-unknown ; /platform/refunds/{param}/review ; /platform/refunds/{param}/submit ; /platform/risk ; /platform/stores | NONE_DETECTED | apps/web/src/app/platform/settings/page.tsx |
| 65 | apps/web/src/app/platform/stores/page.tsx | /platform/stores | 平台管理后台 | PLATFORM_OWNER/ADMIN/SUPPORT/VIEWER | 平台运营总览 | 页面源码存在；功能以页面组件与 API 映射为准 | 0 | SOURCE_EXISTS | STATIC_CONTENT | NONE_DETECTED | apps/web/src/app/platform/stores/page.tsx |
| 66 | apps/web/src/app/platform/system/page.tsx | /platform/system | 平台管理后台 | PLATFORM_OWNER/ADMIN/SUPPORT/VIEWER | 平台运营总览 | 页面源码存在；功能以页面组件与 API 映射为准 | 0 | SOURCE_EXISTS | STATIC_CONTENT | NONE_DETECTED | apps/web/src/app/platform/system/page.tsx |
| 67 | apps/web/src/app/platform/tickets/[id]/page.tsx | /platform/tickets/{id} | 平台管理后台 | PLATFORM_OWNER/ADMIN/SUPPORT/VIEWER | 平台运营总览 | 页面源码存在；功能以页面组件与 API 映射为准 | 0 | SOURCE_EXISTS+GAPS | STATIC_CONTENT | 完整状态流转未浏览器 E2E 验证 | apps/web/src/app/platform/tickets/[id]/page.tsx |
| 68 | apps/web/src/app/platform/tickets/page.tsx | /platform/tickets | 平台管理后台 | PLATFORM_OWNER/ADMIN/SUPPORT/VIEWER | 工单处理 | 页面源码存在；功能以页面组件与 API 映射为准 | 0 | SOURCE_EXISTS+GAPS | STATIC_CONTENT | 完整状态流转未浏览器 E2E 验证 | apps/web/src/app/platform/tickets/page.tsx |
| 69 | apps/web/src/app/platform/users/page.tsx | /platform/users | 平台管理后台 | PLATFORM_OWNER/ADMIN/SUPPORT/VIEWER | 平台用户管理 | 页面源码存在；功能以页面组件与 API 映射为准 | 20 | SOURCE_EXISTS+API_WIRED | /platform/audit?limit={param} ; /platform/auth/me ; /platform/dashboard ; /platform/ledger ; /platform/ledger/projection${suffix ?  ; /platform/merchant-reviews ; /platform/merchant-reviews/{param}/decide ; /platform/merchants/{param} ; /platform/merchants/{param}/status ; /platform/merchants?search={param} ; /platform/orders/{param}/detail ; /platform/orders?status={param} ; /platform/products ; /platform/refunds${tenantId ?  ; /platform/refunds/{param}/decision ; /platform/refunds/{param}/resolve-unknown ; /platform/refunds/{param}/review ; /platform/refunds/{param}/submit ; /platform/risk ; /platform/stores | NONE_DETECTED | apps/web/src/app/platform/users/page.tsx |
| 70 | apps/web/src/app/refunds/page.tsx | /refunds | 买家端/公开站点 | BUYER/GUEST | 买家退款申请 | 页面源码存在；功能以页面组件与 API 映射为准 | 0 | SOURCE_EXISTS | STATIC_CONTENT | NONE_DETECTED | apps/web/src/app/refunds/page.tsx |
| 71 | apps/web/src/app/register/page.tsx | /register | GCOS 官网/认证 | GUEST/AUTH_USER | 商户注册 | 页面源码存在；功能以页面组件与 API 映射为准 | 1 | SOURCE_EXISTS+API_WIRED | /auth/register | NONE_DETECTED | apps/web/src/app/register/page.tsx |
| 72 | apps/web/src/app/s/[slug]/page.tsx | /s/{slug} | 买家端/公开站点 | BUYER/GUEST | 公开店铺 | 页面源码存在；功能以页面组件与 API 映射为准 | 2 | SOURCE_EXISTS+API_WIRED | /public/stores/{param} ; /public/stores/{param}/products${suffix ?  | NONE_DETECTED | apps/web/src/app/s/[slug]/page.tsx |
| 73 | apps/web/src/app/s/[slug]/products/[id]/page.tsx | /s/{slug}/products/{id} | 买家端/公开站点 | BUYER/GUEST | 公开商品详情 | 页面源码存在；功能以页面组件与 API 映射为准 | 3 | SOURCE_EXISTS+API_WIRED | /buyer/carts/prepare ; /buyer/session ; /public/stores/{param}/products/{param} | NONE_DETECTED | apps/web/src/app/s/[slug]/products/[id]/page.tsx |
| 74 | apps/web/src/app/support/new/page.tsx | /support/new | 买家端/公开站点 | BUYER/GUEST | 新建售后支持请求 | 页面源码存在；功能以页面组件与 API 映射为准 | 0 | SOURCE_EXISTS | STATIC_CONTENT | NONE_DETECTED | apps/web/src/app/support/new/page.tsx |
| 75 | apps/web/src/app/support/tickets/page.tsx | /support/tickets | 买家端/公开站点 | BUYER/GUEST | 售后工单列表 | 页面源码存在；功能以页面组件与 API 映射为准 | 0 | SOURCE_EXISTS | STATIC_CONTENT | NONE_DETECTED | apps/web/src/app/support/tickets/page.tsx |
| 76 | apps/web/src/app/w/[slug]/[pageSlug]/page.tsx | /w/{slug}/{pageSlug} | 买家端/公开站点 | BUYER/GUEST | W3 发布页面 | 页面源码存在；功能以页面组件与 API 映射为准 | 0 | SOURCE_EXISTS+GAPS | STATIC_CONTENT | W3 编辑器 D2 全矩阵未在 Phase24 重跑 | apps/web/src/app/w/[slug]/[pageSlug]/page.tsx |
| 77 | apps/web/src/app/w/[slug]/page.tsx | /w/{slug} | 买家端/公开站点 | BUYER/GUEST | W3 发布站点入口 | 页面源码存在；功能以页面组件与 API 映射为准 | 0 | SOURCE_EXISTS+GAPS | STATIC_CONTENT | W3 编辑器 D2 全矩阵未在 Phase24 重跑 | apps/web/src/app/w/[slug]/page.tsx |

## 3. 逐页 RBAC 与凭据

| 页面路由 | 工作空间 | 最小页面角色 | 认证 Cookie/Credential | 后端强制点 | 前端禁止行为 |
| --- | --- | --- | --- | --- | --- |
| /{locale}/contact | 官网/认证 | GUEST/AUTHENTICATED | PUBLIC 或 gcos_session | apps/api Guards + DB permissions (前端只隐藏 UI，不作为安全边界) | 不得仅凭隐藏按钮判定授权；不得本地计算权限或租户 |
| /{locale}/help/faq | 官网/认证 | GUEST/AUTHENTICATED | PUBLIC 或 gcos_session | apps/api Guards + DB permissions (前端只隐藏 UI，不作为安全边界) | 不得仅凭隐藏按钮判定授权；不得本地计算权限或租户 |
| /{locale}/help | 官网/认证 | GUEST/AUTHENTICATED | PUBLIC 或 gcos_session | apps/api Guards + DB permissions (前端只隐藏 UI，不作为安全边界) | 不得仅凭隐藏按钮判定授权；不得本地计算权限或租户 |
| /{locale}/legal/{doc} | 官网/认证 | GUEST/AUTHENTICATED | PUBLIC 或 gcos_session | apps/api Guards + DB permissions (前端只隐藏 UI，不作为安全边界) | 不得仅凭隐藏按钮判定授权；不得本地计算权限或租户 |
| /{locale} | 官网/认证 | GUEST/AUTHENTICATED | PUBLIC 或 gcos_session | apps/api Guards + DB permissions (前端只隐藏 UI，不作为安全边界) | 不得仅凭隐藏按钮判定授权；不得本地计算权限或租户 |
| /cart/{cartId} | 买家/公开 | BUYER_SESSION / GUEST（按 API） | buyer session / one-time access token / CSRF | apps/api Guards + DB permissions (前端只隐藏 UI，不作为安全边界) | 不得仅凭隐藏按钮判定授权；不得本地计算权限或租户 |
| /cart/recover | 买家/公开 | BUYER_SESSION / GUEST（按 API） | buyer session / one-time access token / CSRF | apps/api Guards + DB permissions (前端只隐藏 UI，不作为安全边界) | 不得仅凭隐藏按钮判定授权；不得本地计算权限或租户 |
| /checkout/{slug}/{productId} | 买家/公开 | BUYER_SESSION / GUEST（按 API） | buyer session / one-time access token / CSRF | apps/api Guards + DB permissions (前端只隐藏 UI，不作为安全边界) | 不得仅凭隐藏按钮判定授权；不得本地计算权限或租户 |
| /contact | 官网/认证 | GUEST/AUTHENTICATED | PUBLIC 或 gcos_session | apps/api Guards + DB permissions (前端只隐藏 UI，不作为安全边界) | 不得仅凭隐藏按钮判定授权；不得本地计算权限或租户 |
| /dashboard/customers | 商户 | MERCHANT_OWNER 或具备对应 MerchantPermission 的成员 | gcos_session + SessionGuard + MerchantRoleGuard | apps/api Guards + DB permissions (前端只隐藏 UI，不作为安全边界) | 不得仅凭隐藏按钮判定授权；不得本地计算权限或租户 |
| /dashboard/disputes | 商户 | MERCHANT_OWNER 或具备对应 MerchantPermission 的成员 | gcos_session + SessionGuard + MerchantRoleGuard | apps/api Guards + DB permissions (前端只隐藏 UI，不作为安全边界) | 不得仅凭隐藏按钮判定授权；不得本地计算权限或租户 |
| /dashboard/files | 商户 | MERCHANT_OWNER 或具备对应 MerchantPermission 的成员 | gcos_session + SessionGuard + MerchantRoleGuard | apps/api Guards + DB permissions (前端只隐藏 UI，不作为安全边界) | 不得仅凭隐藏按钮判定授权；不得本地计算权限或租户 |
| /dashboard/fulfillment/{orderNo} | 商户 | MERCHANT_OWNER 或具备对应 MerchantPermission 的成员 | gcos_session + SessionGuard + MerchantRoleGuard | apps/api Guards + DB permissions (前端只隐藏 UI，不作为安全边界) | 不得仅凭隐藏按钮判定授权；不得本地计算权限或租户 |
| /dashboard/fulfillment | 商户 | MERCHANT_OWNER 或具备对应 MerchantPermission 的成员 | gcos_session + SessionGuard + MerchantRoleGuard | apps/api Guards + DB permissions (前端只隐藏 UI，不作为安全边界) | 不得仅凭隐藏按钮判定授权；不得本地计算权限或租户 |
| /dashboard/notifications | 商户 | MERCHANT_OWNER 或具备对应 MerchantPermission 的成员 | gcos_session + SessionGuard + MerchantRoleGuard | apps/api Guards + DB permissions (前端只隐藏 UI，不作为安全边界) | 不得仅凭隐藏按钮判定授权；不得本地计算权限或租户 |
| /dashboard/orders/{orderNo} | 商户 | MERCHANT_OWNER 或具备对应 MerchantPermission 的成员 | gcos_session + SessionGuard + MerchantRoleGuard | apps/api Guards + DB permissions (前端只隐藏 UI，不作为安全边界) | 不得仅凭隐藏按钮判定授权；不得本地计算权限或租户 |
| /dashboard/orders | 商户 | MERCHANT_OWNER 或具备对应 MerchantPermission 的成员 | gcos_session + SessionGuard + MerchantRoleGuard | apps/api Guards + DB permissions (前端只隐藏 UI，不作为安全边界) | 不得仅凭隐藏按钮判定授权；不得本地计算权限或租户 |
| /dashboard | 商户 | MERCHANT_OWNER 或具备对应 MerchantPermission 的成员 | gcos_session + SessionGuard + MerchantRoleGuard | apps/api Guards + DB permissions (前端只隐藏 UI，不作为安全边界) | 不得仅凭隐藏按钮判定授权；不得本地计算权限或租户 |
| /dashboard/products/{id}/edit | 商户 | MERCHANT_OWNER 或具备对应 MerchantPermission 的成员 | gcos_session + SessionGuard + MerchantRoleGuard | apps/api Guards + DB permissions (前端只隐藏 UI，不作为安全边界) | 不得仅凭隐藏按钮判定授权；不得本地计算权限或租户 |
| /dashboard/products/{id} | 商户 | MERCHANT_OWNER 或具备对应 MerchantPermission 的成员 | gcos_session + SessionGuard + MerchantRoleGuard | apps/api Guards + DB permissions (前端只隐藏 UI，不作为安全边界) | 不得仅凭隐藏按钮判定授权；不得本地计算权限或租户 |
| /dashboard/products/new | 商户 | MERCHANT_OWNER 或具备对应 MerchantPermission 的成员 | gcos_session + SessionGuard + MerchantRoleGuard | apps/api Guards + DB permissions (前端只隐藏 UI，不作为安全边界) | 不得仅凭隐藏按钮判定授权；不得本地计算权限或租户 |
| /dashboard/products | 商户 | MERCHANT_OWNER 或具备对应 MerchantPermission 的成员 | gcos_session + SessionGuard + MerchantRoleGuard | apps/api Guards + DB permissions (前端只隐藏 UI，不作为安全边界) | 不得仅凭隐藏按钮判定授权；不得本地计算权限或租户 |
| /dashboard/refunds | 商户 | MERCHANT_OWNER 或具备对应 MerchantPermission 的成员 | gcos_session + SessionGuard + MerchantRoleGuard | apps/api Guards + DB permissions (前端只隐藏 UI，不作为安全边界) | 不得仅凭隐藏按钮判定授权；不得本地计算权限或租户 |
| /dashboard/reports | 商户 | MERCHANT_OWNER 或具备对应 MerchantPermission 的成员 | gcos_session + SessionGuard + MerchantRoleGuard | apps/api Guards + DB permissions (前端只隐藏 UI，不作为安全边界) | 不得仅凭隐藏按钮判定授权；不得本地计算权限或租户 |
| /dashboard/settings/account | 商户 | MERCHANT_OWNER 或具备对应 MerchantPermission 的成员 | gcos_session + SessionGuard + MerchantRoleGuard | apps/api Guards + DB permissions (前端只隐藏 UI，不作为安全边界) | 不得仅凭隐藏按钮判定授权；不得本地计算权限或租户 |
| /dashboard/settings/identity | 商户 | MERCHANT_OWNER 或具备对应 MerchantPermission 的成员 | gcos_session + SessionGuard + MerchantRoleGuard | apps/api Guards + DB permissions (前端只隐藏 UI，不作为安全边界) | 不得仅凭隐藏按钮判定授权；不得本地计算权限或租户 |
| /dashboard/settings | 商户 | MERCHANT_OWNER 或具备对应 MerchantPermission 的成员 | gcos_session + SessionGuard + MerchantRoleGuard | apps/api Guards + DB permissions (前端只隐藏 UI，不作为安全边界) | 不得仅凭隐藏按钮判定授权；不得本地计算权限或租户 |
| /dashboard/settings/profile | 商户 | MERCHANT_OWNER 或具备对应 MerchantPermission 的成员 | gcos_session + SessionGuard + MerchantRoleGuard | apps/api Guards + DB permissions (前端只隐藏 UI，不作为安全边界) | 不得仅凭隐藏按钮判定授权；不得本地计算权限或租户 |
| /dashboard/settings/provider | 商户 | MERCHANT_OWNER 或具备对应 MerchantPermission 的成员 | gcos_session + SessionGuard + MerchantRoleGuard | apps/api Guards + DB permissions (前端只隐藏 UI，不作为安全边界) | 不得仅凭隐藏按钮判定授权；不得本地计算权限或租户 |
| /dashboard/settings/team | 商户 | MERCHANT_OWNER 或具备对应 MerchantPermission 的成员 | gcos_session + SessionGuard + MerchantRoleGuard | apps/api Guards + DB permissions (前端只隐藏 UI，不作为安全边界) | 不得仅凭隐藏按钮判定授权；不得本地计算权限或租户 |
| /dashboard/settlement | 商户 | MERCHANT_OWNER 或具备对应 MerchantPermission 的成员 | gcos_session + SessionGuard + MerchantRoleGuard | apps/api Guards + DB permissions (前端只隐藏 UI，不作为安全边界) | 不得仅凭隐藏按钮判定授权；不得本地计算权限或租户 |
| /dashboard/store | 商户 | MERCHANT_OWNER 或具备对应 MerchantPermission 的成员 | gcos_session + SessionGuard + MerchantRoleGuard | apps/api Guards + DB permissions (前端只隐藏 UI，不作为安全边界) | 不得仅凭隐藏按钮判定授权；不得本地计算权限或租户 |
| /dashboard/tickets | 商户 | MERCHANT_OWNER 或具备对应 MerchantPermission 的成员 | gcos_session + SessionGuard + MerchantRoleGuard | apps/api Guards + DB permissions (前端只隐藏 UI，不作为安全边界) | 不得仅凭隐藏按钮判定授权；不得本地计算权限或租户 |
| /dashboard/transactions | 商户 | MERCHANT_OWNER 或具备对应 MerchantPermission 的成员 | gcos_session + SessionGuard + MerchantRoleGuard | apps/api Guards + DB permissions (前端只隐藏 UI，不作为安全边界) | 不得仅凭隐藏按钮判定授权；不得本地计算权限或租户 |
| /dashboard/website | 商户 | MERCHANT_OWNER 或具备对应 MerchantPermission 的成员 | gcos_session + SessionGuard + MerchantRoleGuard | apps/api Guards + DB permissions (前端只隐藏 UI，不作为安全边界) | 不得仅凭隐藏按钮判定授权；不得本地计算权限或租户 |
| /help/faq | 官网/认证 | GUEST/AUTHENTICATED | PUBLIC 或 gcos_session | apps/api Guards + DB permissions (前端只隐藏 UI，不作为安全边界) | 不得仅凭隐藏按钮判定授权；不得本地计算权限或租户 |
| /help | 官网/认证 | GUEST/AUTHENTICATED | PUBLIC 或 gcos_session | apps/api Guards + DB permissions (前端只隐藏 UI，不作为安全边界) | 不得仅凭隐藏按钮判定授权；不得本地计算权限或租户 |
| /legal/{doc} | 官网/认证 | GUEST/AUTHENTICATED | PUBLIC 或 gcos_session | apps/api Guards + DB permissions (前端只隐藏 UI，不作为安全边界) | 不得仅凭隐藏按钮判定授权；不得本地计算权限或租户 |
| /login | 官网/认证 | GUEST/AUTHENTICATED | PUBLIC 或 gcos_session | apps/api Guards + DB permissions (前端只隐藏 UI，不作为安全边界) | 不得仅凭隐藏按钮判定授权；不得本地计算权限或租户 |
| /notifications | 官网/认证 | GUEST/AUTHENTICATED | PUBLIC 或 gcos_session | apps/api Guards + DB permissions (前端只隐藏 UI，不作为安全边界) | 不得仅凭隐藏按钮判定授权；不得本地计算权限或租户 |
| /order/{orderNo} | 买家/公开 | BUYER_SESSION / GUEST（按 API） | buyer session / one-time access token / CSRF | apps/api Guards + DB permissions (前端只隐藏 UI，不作为安全边界) | 不得仅凭隐藏按钮判定授权；不得本地计算权限或租户 |
| /orders | 买家/公开 | BUYER_SESSION / GUEST（按 API） | buyer session / one-time access token / CSRF | apps/api Guards + DB permissions (前端只隐藏 UI，不作为安全边界) | 不得仅凭隐藏按钮判定授权；不得本地计算权限或租户 |
| /page.tsx | 官网/认证 | GUEST/AUTHENTICATED | PUBLIC 或 gcos_session | apps/api Guards + DB permissions (前端只隐藏 UI，不作为安全边界) | 不得仅凭隐藏按钮判定授权；不得本地计算权限或租户 |
| /pay/{orderNo}/dispute | 买家/公开 | BUYER_SESSION / GUEST（按 API） | buyer session / one-time access token / CSRF | apps/api Guards + DB permissions (前端只隐藏 UI，不作为安全边界) | 不得仅凭隐藏按钮判定授权；不得本地计算权限或租户 |
| /pay/{orderNo} | 买家/公开 | BUYER_SESSION / GUEST（按 API） | buyer session / one-time access token / CSRF | apps/api Guards + DB permissions (前端只隐藏 UI，不作为安全边界) | 不得仅凭隐藏按钮判定授权；不得本地计算权限或租户 |
| /platform/audit | 平台 | PLATFORM_ADMIN (最小)，敏感操作 OWNER/ADMIN | gcos_platform_session + PlatformGuard/CommercialPlatformGuard | apps/api Guards + DB permissions (前端只隐藏 UI，不作为安全边界) | 不得仅凭隐藏按钮判定授权；不得本地计算权限或租户 |
| /platform/disputes/{id} | 平台 | PLATFORM_ADMIN (最小)，敏感操作 OWNER/ADMIN | gcos_platform_session + PlatformGuard/CommercialPlatformGuard | apps/api Guards + DB permissions (前端只隐藏 UI，不作为安全边界) | 不得仅凭隐藏按钮判定授权；不得本地计算权限或租户 |
| /platform/disputes | 平台 | PLATFORM_ADMIN (最小)，敏感操作 OWNER/ADMIN | gcos_platform_session + PlatformGuard/CommercialPlatformGuard | apps/api Guards + DB permissions (前端只隐藏 UI，不作为安全边界) | 不得仅凭隐藏按钮判定授权；不得本地计算权限或租户 |
| /platform/identity/cases | 平台 | PLATFORM_ADMIN (最小)，敏感操作 OWNER/ADMIN | gcos_platform_session + PlatformGuard/CommercialPlatformGuard | apps/api Guards + DB permissions (前端只隐藏 UI，不作为安全边界) | 不得仅凭隐藏按钮判定授权；不得本地计算权限或租户 |
| /platform/ledger | 平台 | PLATFORM_ADMIN (最小)，敏感操作 OWNER/ADMIN | gcos_platform_session + PlatformGuard/CommercialPlatformGuard | apps/api Guards + DB permissions (前端只隐藏 UI，不作为安全边界) | 不得仅凭隐藏按钮判定授权；不得本地计算权限或租户 |
| /platform/login | 平台 | PLATFORM_ADMIN (最小)，敏感操作 OWNER/ADMIN | gcos_platform_session + PlatformGuard/CommercialPlatformGuard | apps/api Guards + DB permissions (前端只隐藏 UI，不作为安全边界) | 不得仅凭隐藏按钮判定授权；不得本地计算权限或租户 |
| /platform/merchants/{id} | 平台 | PLATFORM_ADMIN (最小)，敏感操作 OWNER/ADMIN | gcos_platform_session + PlatformGuard/CommercialPlatformGuard | apps/api Guards + DB permissions (前端只隐藏 UI，不作为安全边界) | 不得仅凭隐藏按钮判定授权；不得本地计算权限或租户 |
| /platform/merchants | 平台 | PLATFORM_ADMIN (最小)，敏感操作 OWNER/ADMIN | gcos_platform_session + PlatformGuard/CommercialPlatformGuard | apps/api Guards + DB permissions (前端只隐藏 UI，不作为安全边界) | 不得仅凭隐藏按钮判定授权；不得本地计算权限或租户 |
| /platform/notifications | 平台 | PLATFORM_ADMIN (最小)，敏感操作 OWNER/ADMIN | gcos_platform_session + PlatformGuard/CommercialPlatformGuard | apps/api Guards + DB permissions (前端只隐藏 UI，不作为安全边界) | 不得仅凭隐藏按钮判定授权；不得本地计算权限或租户 |
| /platform/orders/{orderNo} | 平台 | PLATFORM_ADMIN (最小)，敏感操作 OWNER/ADMIN | gcos_platform_session + PlatformGuard/CommercialPlatformGuard | apps/api Guards + DB permissions (前端只隐藏 UI，不作为安全边界) | 不得仅凭隐藏按钮判定授权；不得本地计算权限或租户 |
| /platform/orders | 平台 | PLATFORM_ADMIN (最小)，敏感操作 OWNER/ADMIN | gcos_platform_session + PlatformGuard/CommercialPlatformGuard | apps/api Guards + DB permissions (前端只隐藏 UI，不作为安全边界) | 不得仅凭隐藏按钮判定授权；不得本地计算权限或租户 |
| /platform | 平台 | PLATFORM_ADMIN (最小)，敏感操作 OWNER/ADMIN | gcos_platform_session + PlatformGuard/CommercialPlatformGuard | apps/api Guards + DB permissions (前端只隐藏 UI，不作为安全边界) | 不得仅凭隐藏按钮判定授权；不得本地计算权限或租户 |
| /platform/products | 平台 | PLATFORM_ADMIN (最小)，敏感操作 OWNER/ADMIN | gcos_platform_session + PlatformGuard/CommercialPlatformGuard | apps/api Guards + DB permissions (前端只隐藏 UI，不作为安全边界) | 不得仅凭隐藏按钮判定授权；不得本地计算权限或租户 |
| /platform/reconciliation | 平台 | PLATFORM_ADMIN (最小)，敏感操作 OWNER/ADMIN | gcos_platform_session + PlatformGuard/CommercialPlatformGuard | apps/api Guards + DB permissions (前端只隐藏 UI，不作为安全边界) | 不得仅凭隐藏按钮判定授权；不得本地计算权限或租户 |
| /platform/refunds | 平台 | PLATFORM_ADMIN (最小)，敏感操作 OWNER/ADMIN | gcos_platform_session + PlatformGuard/CommercialPlatformGuard | apps/api Guards + DB permissions (前端只隐藏 UI，不作为安全边界) | 不得仅凭隐藏按钮判定授权；不得本地计算权限或租户 |
| /platform/reports | 平台 | PLATFORM_ADMIN (最小)，敏感操作 OWNER/ADMIN | gcos_platform_session + PlatformGuard/CommercialPlatformGuard | apps/api Guards + DB permissions (前端只隐藏 UI，不作为安全边界) | 不得仅凭隐藏按钮判定授权；不得本地计算权限或租户 |
| /platform/risk | 平台 | PLATFORM_ADMIN (最小)，敏感操作 OWNER/ADMIN | gcos_platform_session + PlatformGuard/CommercialPlatformGuard | apps/api Guards + DB permissions (前端只隐藏 UI，不作为安全边界) | 不得仅凭隐藏按钮判定授权；不得本地计算权限或租户 |
| /platform/roles | 平台 | PLATFORM_ADMIN (最小)，敏感操作 OWNER/ADMIN | gcos_platform_session + PlatformGuard/CommercialPlatformGuard | apps/api Guards + DB permissions (前端只隐藏 UI，不作为安全边界) | 不得仅凭隐藏按钮判定授权；不得本地计算权限或租户 |
| /platform/settings | 平台 | PLATFORM_ADMIN (最小)，敏感操作 OWNER/ADMIN | gcos_platform_session + PlatformGuard/CommercialPlatformGuard | apps/api Guards + DB permissions (前端只隐藏 UI，不作为安全边界) | 不得仅凭隐藏按钮判定授权；不得本地计算权限或租户 |
| /platform/stores | 平台 | PLATFORM_ADMIN (最小)，敏感操作 OWNER/ADMIN | gcos_platform_session + PlatformGuard/CommercialPlatformGuard | apps/api Guards + DB permissions (前端只隐藏 UI，不作为安全边界) | 不得仅凭隐藏按钮判定授权；不得本地计算权限或租户 |
| /platform/system | 平台 | PLATFORM_ADMIN (最小)，敏感操作 OWNER/ADMIN | gcos_platform_session + PlatformGuard/CommercialPlatformGuard | apps/api Guards + DB permissions (前端只隐藏 UI，不作为安全边界) | 不得仅凭隐藏按钮判定授权；不得本地计算权限或租户 |
| /platform/tickets/{id} | 平台 | PLATFORM_ADMIN (最小)，敏感操作 OWNER/ADMIN | gcos_platform_session + PlatformGuard/CommercialPlatformGuard | apps/api Guards + DB permissions (前端只隐藏 UI，不作为安全边界) | 不得仅凭隐藏按钮判定授权；不得本地计算权限或租户 |
| /platform/tickets | 平台 | PLATFORM_ADMIN (最小)，敏感操作 OWNER/ADMIN | gcos_platform_session + PlatformGuard/CommercialPlatformGuard | apps/api Guards + DB permissions (前端只隐藏 UI，不作为安全边界) | 不得仅凭隐藏按钮判定授权；不得本地计算权限或租户 |
| /platform/users | 平台 | PLATFORM_ADMIN (最小)，敏感操作 OWNER/ADMIN | gcos_platform_session + PlatformGuard/CommercialPlatformGuard | apps/api Guards + DB permissions (前端只隐藏 UI，不作为安全边界) | 不得仅凭隐藏按钮判定授权；不得本地计算权限或租户 |
| /refunds | 官网/认证 | BUYER_SESSION / GUEST（按 API） | buyer session / one-time access token / CSRF | apps/api Guards + DB permissions (前端只隐藏 UI，不作为安全边界) | 不得仅凭隐藏按钮判定授权；不得本地计算权限或租户 |
| /register | 官网/认证 | GUEST/AUTHENTICATED | PUBLIC 或 gcos_session | apps/api Guards + DB permissions (前端只隐藏 UI，不作为安全边界) | 不得仅凭隐藏按钮判定授权；不得本地计算权限或租户 |
| /s/{slug} | 买家/公开 | BUYER_SESSION / GUEST（按 API） | PUBLIC 或 gcos_session | apps/api Guards + DB permissions (前端只隐藏 UI，不作为安全边界) | 不得仅凭隐藏按钮判定授权；不得本地计算权限或租户 |
| /s/{slug}/products/{id} | 买家/公开 | BUYER_SESSION / GUEST（按 API） | PUBLIC 或 gcos_session | apps/api Guards + DB permissions (前端只隐藏 UI，不作为安全边界) | 不得仅凭隐藏按钮判定授权；不得本地计算权限或租户 |
| /support/new | 官网/认证 | BUYER_SESSION / GUEST（按 API） | buyer session / one-time access token / CSRF | apps/api Guards + DB permissions (前端只隐藏 UI，不作为安全边界) | 不得仅凭隐藏按钮判定授权；不得本地计算权限或租户 |
| /support/tickets | 官网/认证 | BUYER_SESSION / GUEST（按 API） | buyer session / one-time access token / CSRF | apps/api Guards + DB permissions (前端只隐藏 UI，不作为安全边界) | 不得仅凭隐藏按钮判定授权；不得本地计算权限或租户 |
| /w/{slug}/{pageSlug} | 买家/公开 | BUYER_SESSION / GUEST（按 API） | PUBLIC 或 gcos_session | apps/api Guards + DB permissions (前端只隐藏 UI，不作为安全边界) | 不得仅凭隐藏按钮判定授权；不得本地计算权限或租户 |
| /w/{slug} | 买家/公开 | BUYER_SESSION / GUEST（按 API） | PUBLIC 或 gcos_session | apps/api Guards + DB permissions (前端只隐藏 UI，不作为安全边界) | 不得仅凭隐藏按钮判定授权；不得本地计算权限或租户 |

## 4. 页面—API 依赖全量索引

| # | 页面路由 | 页面组件 | API Path | HTTP | 所需权限（页面级） | API 当前状态 | 缺少的后端能力 |
| ---: | --- | --- | --- | --- | --- | --- | --- |
| 1 | /cart/{cartId} | apps/web/src/app/cart/[cartId]/page.tsx | /buyer/carts/{param}/cancel | GET | BUYER/GUEST | SOURCE_EXISTS+API_WIRED | NONE_DETECTED |
| 2 | /cart/{cartId} | apps/web/src/app/cart/[cartId]/page.tsx | /buyer/session | GET | BUYER/GUEST | SOURCE_EXISTS+API_WIRED | NONE_DETECTED |
| 3 | /cart/{cartId} | apps/web/src/app/cart/[cartId]/page.tsx | /buyer/carts/{param} | GET | BUYER/GUEST | SOURCE_EXISTS+API_WIRED | NONE_DETECTED |
| 4 | /cart/{cartId} | apps/web/src/app/cart/[cartId]/page.tsx | /buyer/carts/{param}/items/{param}?{param} | GET | BUYER/GUEST | SOURCE_EXISTS+API_WIRED | NONE_DETECTED |
| 5 | /cart/{cartId} | apps/web/src/app/cart/[cartId]/page.tsx | /buyer/carts/{param}/items/{param} | GET | BUYER/GUEST | SOURCE_EXISTS+API_WIRED | NONE_DETECTED |
| 6 | /cart/recover | apps/web/src/app/cart/recover/page.tsx | /buyer/carts/recover/{param}/claim | GET | BUYER/GUEST | SOURCE_EXISTS+API_WIRED+GAPS | Buyer Master ID 全链绑定 401；显式 Claim 可用 |
| 7 | /cart/recover | apps/web/src/app/cart/recover/page.tsx | /buyer/session | GET | BUYER/GUEST | SOURCE_EXISTS+API_WIRED+GAPS | Buyer Master ID 全链绑定 401；显式 Claim 可用 |
| 8 | /cart/recover | apps/web/src/app/cart/recover/page.tsx | /buyer/carts/recover | GET | BUYER/GUEST | SOURCE_EXISTS+API_WIRED+GAPS | Buyer Master ID 全链绑定 401；显式 Claim 可用 |
| 9 | /checkout/{slug}/{productId} | apps/web/src/app/checkout/[slug]/[productId]/page.tsx | /buyer/checkout | GET | BUYER/GUEST | SOURCE_EXISTS+API_WIRED | NONE_DETECTED |
| 10 | /checkout/{slug}/{productId} | apps/web/src/app/checkout/[slug]/[productId]/page.tsx | /buyer/session | GET | BUYER/GUEST | SOURCE_EXISTS+API_WIRED | NONE_DETECTED |
| 11 | /checkout/{slug}/{productId} | apps/web/src/app/checkout/[slug]/[productId]/page.tsx | /public/stores/{param}/products/{param} | GET | BUYER/GUEST | SOURCE_EXISTS+API_WIRED | NONE_DETECTED |
| 12 | /checkout/{slug}/{productId} | apps/web/src/app/checkout/[slug]/[productId]/page.tsx | /buyer/carts/prepare | GET | BUYER/GUEST | SOURCE_EXISTS+API_WIRED | NONE_DETECTED |
| 13 | /dashboard/customers | apps/web/src/app/dashboard/customers/page.tsx | /merchant/customers | GET | MERCHANT_OWNER/STAFF/FINANCE | SOURCE_EXISTS+API_WIRED | NONE_DETECTED |
| 14 | /dashboard/customers | apps/web/src/app/dashboard/customers/page.tsx | /auth/logout | GET | MERCHANT_OWNER/STAFF/FINANCE | SOURCE_EXISTS+API_WIRED | NONE_DETECTED |
| 15 | /dashboard/customers | apps/web/src/app/dashboard/customers/page.tsx | /auth/me | GET | MERCHANT_OWNER/STAFF/FINANCE | SOURCE_EXISTS+API_WIRED | NONE_DETECTED |
| 16 | /dashboard/disputes | apps/web/src/app/dashboard/disputes/page.tsx | /auth/logout | GET | MERCHANT_OWNER/STAFF/FINANCE | SOURCE_EXISTS+API_WIRED+GAPS | 争议证据关联/决策/审计未全链验证 |
| 17 | /dashboard/disputes | apps/web/src/app/dashboard/disputes/page.tsx | /auth/me | GET | MERCHANT_OWNER/STAFF/FINANCE | SOURCE_EXISTS+API_WIRED+GAPS | 争议证据关联/决策/审计未全链验证 |
| 18 | /dashboard/files | apps/web/src/app/dashboard/files/page.tsx | /files/{param}/download-url | GET | MERCHANT_OWNER/STAFF/FINANCE | SOURCE_EXISTS+API_WIRED | NONE_DETECTED |
| 19 | /dashboard/files | apps/web/src/app/dashboard/files/page.tsx | /files/{param} | GET | MERCHANT_OWNER/STAFF/FINANCE | SOURCE_EXISTS+API_WIRED | NONE_DETECTED |
| 20 | /dashboard/files | apps/web/src/app/dashboard/files/page.tsx | /files | GET | MERCHANT_OWNER/STAFF/FINANCE | SOURCE_EXISTS+API_WIRED | NONE_DETECTED |
| 21 | /dashboard/files | apps/web/src/app/dashboard/files/page.tsx | /products{param} | GET | MERCHANT_OWNER/STAFF/FINANCE | SOURCE_EXISTS+API_WIRED | NONE_DETECTED |
| 22 | /dashboard/files | apps/web/src/app/dashboard/files/page.tsx | /auth/logout | GET | MERCHANT_OWNER/STAFF/FINANCE | SOURCE_EXISTS+API_WIRED | NONE_DETECTED |
| 23 | /dashboard/files | apps/web/src/app/dashboard/files/page.tsx | /auth/me | GET | MERCHANT_OWNER/STAFF/FINANCE | SOURCE_EXISTS+API_WIRED | NONE_DETECTED |
| 24 | /dashboard/files | apps/web/src/app/dashboard/files/page.tsx | /files/{param}/rescan | GET | MERCHANT_OWNER/STAFF/FINANCE | SOURCE_EXISTS+API_WIRED | NONE_DETECTED |
| 25 | /dashboard/fulfillment/{orderNo} | apps/web/src/app/dashboard/fulfillment/[orderNo]/page.tsx | /auth/logout | GET | MERCHANT_OWNER/STAFF/FINANCE | SOURCE_EXISTS+API_WIRED+GAPS | 数字服务履约 BLOCKED_MIGRATION_0043；数字权益事实可读 |
| 26 | /dashboard/fulfillment/{orderNo} | apps/web/src/app/dashboard/fulfillment/[orderNo]/page.tsx | /auth/me | GET | MERCHANT_OWNER/STAFF/FINANCE | SOURCE_EXISTS+API_WIRED+GAPS | 数字服务履约 BLOCKED_MIGRATION_0043；数字权益事实可读 |
| 27 | /dashboard/fulfillment | apps/web/src/app/dashboard/fulfillment/page.tsx | /auth/logout | GET | MERCHANT_OWNER/STAFF/FINANCE | SOURCE_EXISTS+API_WIRED+GAPS | 数字服务履约 BLOCKED_MIGRATION_0043；数字权益事实可读 |
| 28 | /dashboard/fulfillment | apps/web/src/app/dashboard/fulfillment/page.tsx | /auth/me | GET | MERCHANT_OWNER/STAFF/FINANCE | SOURCE_EXISTS+API_WIRED+GAPS | 数字服务履约 BLOCKED_MIGRATION_0043；数字权益事实可读 |
| 29 | /dashboard/notifications | apps/web/src/app/dashboard/notifications/page.tsx | /auth/logout | GET | MERCHANT_OWNER/STAFF/FINANCE | SOURCE_EXISTS+API_WIRED | NONE_DETECTED |
| 30 | /dashboard/notifications | apps/web/src/app/dashboard/notifications/page.tsx | /auth/me | GET | MERCHANT_OWNER/STAFF/FINANCE | SOURCE_EXISTS+API_WIRED | NONE_DETECTED |
| 31 | /dashboard/orders/{orderNo} | apps/web/src/app/dashboard/orders/[orderNo]/page.tsx | /orders/{param} | GET | MERCHANT_OWNER/STAFF/FINANCE | SOURCE_EXISTS+API_WIRED | NONE_DETECTED |
| 32 | /dashboard/orders/{orderNo} | apps/web/src/app/dashboard/orders/[orderNo]/page.tsx | /auth/logout | GET | MERCHANT_OWNER/STAFF/FINANCE | SOURCE_EXISTS+API_WIRED | NONE_DETECTED |
| 33 | /dashboard/orders/{orderNo} | apps/web/src/app/dashboard/orders/[orderNo]/page.tsx | /auth/me | GET | MERCHANT_OWNER/STAFF/FINANCE | SOURCE_EXISTS+API_WIRED | NONE_DETECTED |
| 34 | /dashboard/orders | apps/web/src/app/dashboard/orders/page.tsx | /orders{param} | GET | MERCHANT_OWNER/STAFF/FINANCE | SOURCE_EXISTS+API_WIRED | NONE_DETECTED |
| 35 | /dashboard/orders | apps/web/src/app/dashboard/orders/page.tsx | /orders/page{param} | GET | MERCHANT_OWNER/STAFF/FINANCE | SOURCE_EXISTS+API_WIRED | NONE_DETECTED |
| 36 | /dashboard/orders | apps/web/src/app/dashboard/orders/page.tsx | /auth/logout | GET | MERCHANT_OWNER/STAFF/FINANCE | SOURCE_EXISTS+API_WIRED | NONE_DETECTED |
| 37 | /dashboard/orders | apps/web/src/app/dashboard/orders/page.tsx | /auth/me | GET | MERCHANT_OWNER/STAFF/FINANCE | SOURCE_EXISTS+API_WIRED | NONE_DETECTED |
| 38 | /dashboard | apps/web/src/app/dashboard/page.tsx | /orders{param} | GET | MERCHANT_OWNER/STAFF/FINANCE | SOURCE_EXISTS+API_WIRED | NONE_DETECTED |
| 39 | /dashboard | apps/web/src/app/dashboard/page.tsx | /products{param} | GET | MERCHANT_OWNER/STAFF/FINANCE | SOURCE_EXISTS+API_WIRED | NONE_DETECTED |
| 40 | /dashboard | apps/web/src/app/dashboard/page.tsx | /auth/logout | GET | MERCHANT_OWNER/STAFF/FINANCE | SOURCE_EXISTS+API_WIRED | NONE_DETECTED |
| 41 | /dashboard | apps/web/src/app/dashboard/page.tsx | /auth/me | GET | MERCHANT_OWNER/STAFF/FINANCE | SOURCE_EXISTS+API_WIRED | NONE_DETECTED |
| 42 | /dashboard | apps/web/src/app/dashboard/page.tsx | /merchant/overview | GET | MERCHANT_OWNER/STAFF/FINANCE | SOURCE_EXISTS+API_WIRED | NONE_DETECTED |
| 43 | /dashboard/products/{id}/edit | apps/web/src/app/dashboard/products/[id]/edit/page.tsx | /products/{param} | GET | MERCHANT_OWNER/STAFF/FINANCE | SOURCE_EXISTS+API_WIRED | NONE_DETECTED |
| 44 | /dashboard/products/{id}/edit | apps/web/src/app/dashboard/products/[id]/edit/page.tsx | /auth/logout | GET | MERCHANT_OWNER/STAFF/FINANCE | SOURCE_EXISTS+API_WIRED | NONE_DETECTED |
| 45 | /dashboard/products/{id}/edit | apps/web/src/app/dashboard/products/[id]/edit/page.tsx | /auth/me | GET | MERCHANT_OWNER/STAFF/FINANCE | SOURCE_EXISTS+API_WIRED | NONE_DETECTED |
| 46 | /dashboard/products/{id} | apps/web/src/app/dashboard/products/[id]/page.tsx | /files/{param}/download-url | GET | MERCHANT_OWNER/STAFF/FINANCE | SOURCE_EXISTS+API_WIRED | NONE_DETECTED |
| 47 | /dashboard/products/{id} | apps/web/src/app/dashboard/products/[id]/page.tsx | /products/{param} | GET | MERCHANT_OWNER/STAFF/FINANCE | SOURCE_EXISTS+API_WIRED | NONE_DETECTED |
| 48 | /dashboard/products/{id} | apps/web/src/app/dashboard/products/[id]/page.tsx | /files | GET | MERCHANT_OWNER/STAFF/FINANCE | SOURCE_EXISTS+API_WIRED | NONE_DETECTED |
| 49 | /dashboard/products/{id} | apps/web/src/app/dashboard/products/[id]/page.tsx | /auth/logout | GET | MERCHANT_OWNER/STAFF/FINANCE | SOURCE_EXISTS+API_WIRED | NONE_DETECTED |
| 50 | /dashboard/products/{id} | apps/web/src/app/dashboard/products/[id]/page.tsx | /auth/me | GET | MERCHANT_OWNER/STAFF/FINANCE | SOURCE_EXISTS+API_WIRED | NONE_DETECTED |
| 51 | /dashboard/products/new | apps/web/src/app/dashboard/products/new/page.tsx | /store | GET | MERCHANT_OWNER/STAFF/FINANCE | SOURCE_EXISTS+API_WIRED | NONE_DETECTED |
| 52 | /dashboard/products/new | apps/web/src/app/dashboard/products/new/page.tsx | /auth/logout | GET | MERCHANT_OWNER/STAFF/FINANCE | SOURCE_EXISTS+API_WIRED | NONE_DETECTED |
| 53 | /dashboard/products/new | apps/web/src/app/dashboard/products/new/page.tsx | /auth/me | GET | MERCHANT_OWNER/STAFF/FINANCE | SOURCE_EXISTS+API_WIRED | NONE_DETECTED |
| 54 | /dashboard/products | apps/web/src/app/dashboard/products/page.tsx | /products/{param}/status | GET | MERCHANT_OWNER/STAFF/FINANCE | SOURCE_EXISTS+API_WIRED | NONE_DETECTED |
| 55 | /dashboard/products | apps/web/src/app/dashboard/products/page.tsx | /products{param} | GET | MERCHANT_OWNER/STAFF/FINANCE | SOURCE_EXISTS+API_WIRED | NONE_DETECTED |
| 56 | /dashboard/products | apps/web/src/app/dashboard/products/page.tsx | /auth/logout | GET | MERCHANT_OWNER/STAFF/FINANCE | SOURCE_EXISTS+API_WIRED | NONE_DETECTED |
| 57 | /dashboard/products | apps/web/src/app/dashboard/products/page.tsx | /auth/me | GET | MERCHANT_OWNER/STAFF/FINANCE | SOURCE_EXISTS+API_WIRED | NONE_DETECTED |
| 58 | /dashboard/refunds | apps/web/src/app/dashboard/refunds/page.tsx | /merchant/refunds/{param} | GET | MERCHANT_OWNER/STAFF/FINANCE | SOURCE_EXISTS+API_WIRED+GAPS | 退款权威 binding/settlement evidence 缺失；E2E 422，完整审批链未闭合 |
| 59 | /dashboard/refunds | apps/web/src/app/dashboard/refunds/page.tsx | /merchant/refunds${orderNo ?  | GET | MERCHANT_OWNER/STAFF/FINANCE | SOURCE_EXISTS+API_WIRED+GAPS | 退款权威 binding/settlement evidence 缺失；E2E 422，完整审批链未闭合 |
| 60 | /dashboard/refunds | apps/web/src/app/dashboard/refunds/page.tsx | /auth/logout | GET | MERCHANT_OWNER/STAFF/FINANCE | SOURCE_EXISTS+API_WIRED+GAPS | 退款权威 binding/settlement evidence 缺失；E2E 422，完整审批链未闭合 |
| 61 | /dashboard/refunds | apps/web/src/app/dashboard/refunds/page.tsx | /auth/me | GET | MERCHANT_OWNER/STAFF/FINANCE | SOURCE_EXISTS+API_WIRED+GAPS | 退款权威 binding/settlement evidence 缺失；E2E 422，完整审批链未闭合 |
| 62 | /dashboard/refunds | apps/web/src/app/dashboard/refunds/page.tsx | /merchant/refunds | GET | MERCHANT_OWNER/STAFF/FINANCE | SOURCE_EXISTS+API_WIRED+GAPS | 退款权威 binding/settlement evidence 缺失；E2E 422，完整审批链未闭合 |
| 63 | /dashboard/reports | apps/web/src/app/dashboard/reports/page.tsx | /auth/logout | GET | MERCHANT_OWNER/STAFF/FINANCE | SOURCE_EXISTS+API_WIRED | NONE_DETECTED |
| 64 | /dashboard/reports | apps/web/src/app/dashboard/reports/page.tsx | /auth/me | GET | MERCHANT_OWNER/STAFF/FINANCE | SOURCE_EXISTS+API_WIRED | NONE_DETECTED |
| 65 | /dashboard/settings/account | apps/web/src/app/dashboard/settings/account/page.tsx | /auth/logout | GET | MERCHANT_OWNER/STAFF/FINANCE | SOURCE_EXISTS+API_WIRED | NONE_DETECTED |
| 66 | /dashboard/settings/account | apps/web/src/app/dashboard/settings/account/page.tsx | /auth/me | GET | MERCHANT_OWNER/STAFF/FINANCE | SOURCE_EXISTS+API_WIRED | NONE_DETECTED |
| 67 | /dashboard/settings/identity | apps/web/src/app/dashboard/settings/identity/page.tsx | /auth/logout | GET | MERCHANT_OWNER/STAFF/FINANCE | SOURCE_EXISTS+API_WIRED | NONE_DETECTED |
| 68 | /dashboard/settings/identity | apps/web/src/app/dashboard/settings/identity/page.tsx | /auth/me | GET | MERCHANT_OWNER/STAFF/FINANCE | SOURCE_EXISTS+API_WIRED | NONE_DETECTED |
| 69 | /dashboard/settings | apps/web/src/app/dashboard/settings/page.tsx | /merchant/kyb/status | GET | MERCHANT_OWNER/STAFF/FINANCE | SOURCE_EXISTS+API_WIRED | NONE_DETECTED |
| 70 | /dashboard/settings | apps/web/src/app/dashboard/settings/page.tsx | /auth/logout | GET | MERCHANT_OWNER/STAFF/FINANCE | SOURCE_EXISTS+API_WIRED | NONE_DETECTED |
| 71 | /dashboard/settings | apps/web/src/app/dashboard/settings/page.tsx | /auth/me | GET | MERCHANT_OWNER/STAFF/FINANCE | SOURCE_EXISTS+API_WIRED | NONE_DETECTED |
| 72 | /dashboard/settings | apps/web/src/app/dashboard/settings/page.tsx | /merchant/kyb/submissions | GET | MERCHANT_OWNER/STAFF/FINANCE | SOURCE_EXISTS+API_WIRED | NONE_DETECTED |
| 73 | /dashboard/settings/profile | apps/web/src/app/dashboard/settings/profile/page.tsx | /merchant/profile | GET | MERCHANT_OWNER/STAFF/FINANCE | SOURCE_EXISTS+API_WIRED | NONE_DETECTED |
| 74 | /dashboard/settings/profile | apps/web/src/app/dashboard/settings/profile/page.tsx | /auth/logout | GET | MERCHANT_OWNER/STAFF/FINANCE | SOURCE_EXISTS+API_WIRED | NONE_DETECTED |
| 75 | /dashboard/settings/profile | apps/web/src/app/dashboard/settings/profile/page.tsx | /auth/me | GET | MERCHANT_OWNER/STAFF/FINANCE | SOURCE_EXISTS+API_WIRED | NONE_DETECTED |
| 76 | /dashboard/settings/profile | apps/web/src/app/dashboard/settings/profile/page.tsx | /merchant/profile | GET | MERCHANT_OWNER/STAFF/FINANCE | SOURCE_EXISTS+API_WIRED | NONE_DETECTED |
| 77 | /dashboard/settings/provider | apps/web/src/app/dashboard/settings/provider/page.tsx | /auth/logout | GET | MERCHANT_OWNER/STAFF/FINANCE | SOURCE_EXISTS+API_WIRED | NONE_DETECTED |
| 78 | /dashboard/settings/provider | apps/web/src/app/dashboard/settings/provider/page.tsx | /auth/me | GET | MERCHANT_OWNER/STAFF/FINANCE | SOURCE_EXISTS+API_WIRED | NONE_DETECTED |
| 79 | /dashboard/settings/team | apps/web/src/app/dashboard/settings/team/page.tsx | /merchant/team/invitations/{param}/cancel | GET | MERCHANT_OWNER/STAFF/FINANCE | SOURCE_EXISTS+API_WIRED+GAPS | 邀请通知为 SUPPRESSED/LOCAL_DELIVERED，非真实邮件 |
| 80 | /dashboard/settings/team | apps/web/src/app/dashboard/settings/team/page.tsx | /merchant/team/permissions | GET | MERCHANT_OWNER/STAFF/FINANCE | SOURCE_EXISTS+API_WIRED+GAPS | 邀请通知为 SUPPRESSED/LOCAL_DELIVERED，非真实邮件 |
| 81 | /dashboard/settings/team | apps/web/src/app/dashboard/settings/team/page.tsx | /merchant/team/invitations | GET | MERCHANT_OWNER/STAFF/FINANCE | SOURCE_EXISTS+API_WIRED+GAPS | 邀请通知为 SUPPRESSED/LOCAL_DELIVERED，非真实邮件 |
| 82 | /dashboard/settings/team | apps/web/src/app/dashboard/settings/team/page.tsx | /merchant/team/invitations | GET | MERCHANT_OWNER/STAFF/FINANCE | SOURCE_EXISTS+API_WIRED+GAPS | 邀请通知为 SUPPRESSED/LOCAL_DELIVERED，非真实邮件 |
| 83 | /dashboard/settings/team | apps/web/src/app/dashboard/settings/team/page.tsx | /merchant/team/members | GET | MERCHANT_OWNER/STAFF/FINANCE | SOURCE_EXISTS+API_WIRED+GAPS | 邀请通知为 SUPPRESSED/LOCAL_DELIVERED，非真实邮件 |
| 84 | /dashboard/settings/team | apps/web/src/app/dashboard/settings/team/page.tsx | /auth/logout | GET | MERCHANT_OWNER/STAFF/FINANCE | SOURCE_EXISTS+API_WIRED+GAPS | 邀请通知为 SUPPRESSED/LOCAL_DELIVERED，非真实邮件 |
| 85 | /dashboard/settings/team | apps/web/src/app/dashboard/settings/team/page.tsx | /auth/me | GET | MERCHANT_OWNER/STAFF/FINANCE | SOURCE_EXISTS+API_WIRED+GAPS | 邀请通知为 SUPPRESSED/LOCAL_DELIVERED，非真实邮件 |
| 86 | /dashboard/settings/team | apps/web/src/app/dashboard/settings/team/page.tsx | /merchant/team/members/{param}/remove | GET | MERCHANT_OWNER/STAFF/FINANCE | SOURCE_EXISTS+API_WIRED+GAPS | 邀请通知为 SUPPRESSED/LOCAL_DELIVERED，非真实邮件 |
| 87 | /dashboard/settings/team | apps/web/src/app/dashboard/settings/team/page.tsx | /merchant/team/invitations/{param}/resend | GET | MERCHANT_OWNER/STAFF/FINANCE | SOURCE_EXISTS+API_WIRED+GAPS | 邀请通知为 SUPPRESSED/LOCAL_DELIVERED，非真实邮件 |
| 88 | /dashboard/settings/team | apps/web/src/app/dashboard/settings/team/page.tsx | /merchant/team/members/{param}/role | GET | MERCHANT_OWNER/STAFF/FINANCE | SOURCE_EXISTS+API_WIRED+GAPS | 邀请通知为 SUPPRESSED/LOCAL_DELIVERED，非真实邮件 |
| 89 | /dashboard/settlement | apps/web/src/app/dashboard/settlement/page.tsx | /merchant/settlement/center | GET | MERCHANT_OWNER/STAFF/FINANCE | SOURCE_EXISTS+API_WIRED | NONE_DETECTED |
| 90 | /dashboard/settlement | apps/web/src/app/dashboard/settlement/page.tsx | /merchant/settlement/applications | GET | MERCHANT_OWNER/STAFF/FINANCE | SOURCE_EXISTS+API_WIRED | NONE_DETECTED |
| 91 | /dashboard/settlement | apps/web/src/app/dashboard/settlement/page.tsx | /auth/logout | GET | MERCHANT_OWNER/STAFF/FINANCE | SOURCE_EXISTS+API_WIRED | NONE_DETECTED |
| 92 | /dashboard/settlement | apps/web/src/app/dashboard/settlement/page.tsx | /auth/me | GET | MERCHANT_OWNER/STAFF/FINANCE | SOURCE_EXISTS+API_WIRED | NONE_DETECTED |
| 93 | /dashboard/store | apps/web/src/app/dashboard/store/page.tsx | /store | GET | MERCHANT_OWNER/STAFF/FINANCE | SOURCE_EXISTS+API_WIRED | NONE_DETECTED |
| 94 | /dashboard/store | apps/web/src/app/dashboard/store/page.tsx | /store | GET | MERCHANT_OWNER/STAFF/FINANCE | SOURCE_EXISTS+API_WIRED | NONE_DETECTED |
| 95 | /dashboard/store | apps/web/src/app/dashboard/store/page.tsx | /auth/logout | GET | MERCHANT_OWNER/STAFF/FINANCE | SOURCE_EXISTS+API_WIRED | NONE_DETECTED |
| 96 | /dashboard/store | apps/web/src/app/dashboard/store/page.tsx | /auth/me | GET | MERCHANT_OWNER/STAFF/FINANCE | SOURCE_EXISTS+API_WIRED | NONE_DETECTED |
| 97 | /dashboard/store | apps/web/src/app/dashboard/store/page.tsx | /store/{param}/pause | GET | MERCHANT_OWNER/STAFF/FINANCE | SOURCE_EXISTS+API_WIRED | NONE_DETECTED |
| 98 | /dashboard/store | apps/web/src/app/dashboard/store/page.tsx | /store/{param}/publish | GET | MERCHANT_OWNER/STAFF/FINANCE | SOURCE_EXISTS+API_WIRED | NONE_DETECTED |
| 99 | /dashboard/store | apps/web/src/app/dashboard/store/page.tsx | /store/{param}/resume | GET | MERCHANT_OWNER/STAFF/FINANCE | SOURCE_EXISTS+API_WIRED | NONE_DETECTED |
| 100 | /dashboard/store | apps/web/src/app/dashboard/store/page.tsx | /store/{param} | GET | MERCHANT_OWNER/STAFF/FINANCE | SOURCE_EXISTS+API_WIRED | NONE_DETECTED |
| 101 | /dashboard/tickets | apps/web/src/app/dashboard/tickets/page.tsx | /auth/logout | GET | MERCHANT_OWNER/STAFF/FINANCE | SOURCE_EXISTS+API_WIRED+GAPS | 完整状态流转未浏览器 E2E 验证 |
| 102 | /dashboard/tickets | apps/web/src/app/dashboard/tickets/page.tsx | /auth/me | GET | MERCHANT_OWNER/STAFF/FINANCE | SOURCE_EXISTS+API_WIRED+GAPS | 完整状态流转未浏览器 E2E 验证 |
| 103 | /dashboard/transactions | apps/web/src/app/dashboard/transactions/page.tsx | /merchant/review-status | GET | MERCHANT_OWNER/STAFF/FINANCE | SOURCE_EXISTS+API_WIRED | NONE_DETECTED |
| 104 | /dashboard/transactions | apps/web/src/app/dashboard/transactions/page.tsx | /merchant/transactions | GET | MERCHANT_OWNER/STAFF/FINANCE | SOURCE_EXISTS+API_WIRED | NONE_DETECTED |
| 105 | /dashboard/transactions | apps/web/src/app/dashboard/transactions/page.tsx | /auth/logout | GET | MERCHANT_OWNER/STAFF/FINANCE | SOURCE_EXISTS+API_WIRED | NONE_DETECTED |
| 106 | /dashboard/transactions | apps/web/src/app/dashboard/transactions/page.tsx | /auth/me | GET | MERCHANT_OWNER/STAFF/FINANCE | SOURCE_EXISTS+API_WIRED | NONE_DETECTED |
| 107 | /login | apps/web/src/app/login/page.tsx | /auth/login | GET | GUEST/AUTH_USER | SOURCE_EXISTS+API_WIRED | NONE_DETECTED |
| 108 | /order/{orderNo} | apps/web/src/app/order/[orderNo]/page.tsx | /public/orders/{param}/cancel | GET | BUYER/GUEST | SOURCE_EXISTS+API_WIRED | NONE_DETECTED |
| 109 | /order/{orderNo} | apps/web/src/app/order/[orderNo]/page.tsx | /public/orders/{param}/download-url | GET | BUYER/GUEST | SOURCE_EXISTS+API_WIRED | NONE_DETECTED |
| 110 | /order/{orderNo} | apps/web/src/app/order/[orderNo]/page.tsx | /public/orders/{param}/query | GET | BUYER/GUEST | SOURCE_EXISTS+API_WIRED | NONE_DETECTED |
| 111 | /orders | apps/web/src/app/orders/page.tsx | /public/orders/{param}/cancel | GET | BUYER/GUEST | SOURCE_EXISTS+API_WIRED | NONE_DETECTED |
| 112 | /orders | apps/web/src/app/orders/page.tsx | /buyer/orders | GET | BUYER/GUEST | SOURCE_EXISTS+API_WIRED | NONE_DETECTED |
| 113 | /pay/{orderNo} | apps/web/src/app/pay/[orderNo]/page.tsx | /public/orders/{param}/pay | GET | BUYER/GUEST | SOURCE_EXISTS+API_WIRED | NONE_DETECTED |
| 114 | /pay/{orderNo} | apps/web/src/app/pay/[orderNo]/page.tsx | /public/orders/{param}/query | GET | BUYER/GUEST | SOURCE_EXISTS+API_WIRED | NONE_DETECTED |
| 115 | /platform/login | apps/web/src/app/platform/login/page.tsx | /platform/auth/login | GET | PLATFORM_OWNER/ADMIN/SUPPORT/VIEWER | SOURCE_EXISTS+API_WIRED | NONE_DETECTED |
| 116 | /platform/merchants/{id} | apps/web/src/app/platform/merchants/[id]/page.tsx | /platform/audit?limit={param} | GET | PLATFORM_OWNER/ADMIN/SUPPORT/VIEWER | SOURCE_EXISTS+API_WIRED | NONE_DETECTED |
| 117 | /platform/merchants/{id} | apps/web/src/app/platform/merchants/[id]/page.tsx | /platform/auth/me | GET | PLATFORM_OWNER/ADMIN/SUPPORT/VIEWER | SOURCE_EXISTS+API_WIRED | NONE_DETECTED |
| 118 | /platform/merchants/{id} | apps/web/src/app/platform/merchants/[id]/page.tsx | /platform/dashboard | GET | PLATFORM_OWNER/ADMIN/SUPPORT/VIEWER | SOURCE_EXISTS+API_WIRED | NONE_DETECTED |
| 119 | /platform/merchants/{id} | apps/web/src/app/platform/merchants/[id]/page.tsx | /platform/ledger | GET | PLATFORM_OWNER/ADMIN/SUPPORT/VIEWER | SOURCE_EXISTS+API_WIRED | NONE_DETECTED |
| 120 | /platform/merchants/{id} | apps/web/src/app/platform/merchants/[id]/page.tsx | /platform/ledger/projection${suffix ?  | GET | PLATFORM_OWNER/ADMIN/SUPPORT/VIEWER | SOURCE_EXISTS+API_WIRED | NONE_DETECTED |
| 121 | /platform/merchants/{id} | apps/web/src/app/platform/merchants/[id]/page.tsx | /platform/merchant-reviews | GET | PLATFORM_OWNER/ADMIN/SUPPORT/VIEWER | SOURCE_EXISTS+API_WIRED | NONE_DETECTED |
| 122 | /platform/merchants/{id} | apps/web/src/app/platform/merchants/[id]/page.tsx | /platform/merchant-reviews/{param}/decide | GET | PLATFORM_OWNER/ADMIN/SUPPORT/VIEWER | SOURCE_EXISTS+API_WIRED | NONE_DETECTED |
| 123 | /platform/merchants/{id} | apps/web/src/app/platform/merchants/[id]/page.tsx | /platform/merchants/{param} | GET | PLATFORM_OWNER/ADMIN/SUPPORT/VIEWER | SOURCE_EXISTS+API_WIRED | NONE_DETECTED |
| 124 | /platform/merchants/{id} | apps/web/src/app/platform/merchants/[id]/page.tsx | /platform/merchants/{param}/status | GET | PLATFORM_OWNER/ADMIN/SUPPORT/VIEWER | SOURCE_EXISTS+API_WIRED | NONE_DETECTED |
| 125 | /platform/merchants/{id} | apps/web/src/app/platform/merchants/[id]/page.tsx | /platform/merchants?search={param} | GET | PLATFORM_OWNER/ADMIN/SUPPORT/VIEWER | SOURCE_EXISTS+API_WIRED | NONE_DETECTED |
| 126 | /platform/merchants/{id} | apps/web/src/app/platform/merchants/[id]/page.tsx | /platform/orders/{param}/detail | GET | PLATFORM_OWNER/ADMIN/SUPPORT/VIEWER | SOURCE_EXISTS+API_WIRED | NONE_DETECTED |
| 127 | /platform/merchants/{id} | apps/web/src/app/platform/merchants/[id]/page.tsx | /platform/orders?status={param} | GET | PLATFORM_OWNER/ADMIN/SUPPORT/VIEWER | SOURCE_EXISTS+API_WIRED | NONE_DETECTED |
| 128 | /platform/merchants/{id} | apps/web/src/app/platform/merchants/[id]/page.tsx | /platform/products | GET | PLATFORM_OWNER/ADMIN/SUPPORT/VIEWER | SOURCE_EXISTS+API_WIRED | NONE_DETECTED |
| 129 | /platform/merchants/{id} | apps/web/src/app/platform/merchants/[id]/page.tsx | /platform/refunds${tenantId ?  | GET | PLATFORM_OWNER/ADMIN/SUPPORT/VIEWER | SOURCE_EXISTS+API_WIRED | NONE_DETECTED |
| 130 | /platform/merchants/{id} | apps/web/src/app/platform/merchants/[id]/page.tsx | /platform/refunds/{param}/decision | GET | PLATFORM_OWNER/ADMIN/SUPPORT/VIEWER | SOURCE_EXISTS+API_WIRED | NONE_DETECTED |
| 131 | /platform/merchants/{id} | apps/web/src/app/platform/merchants/[id]/page.tsx | /platform/refunds/{param}/resolve-unknown | GET | PLATFORM_OWNER/ADMIN/SUPPORT/VIEWER | SOURCE_EXISTS+API_WIRED | NONE_DETECTED |
| 132 | /platform/merchants/{id} | apps/web/src/app/platform/merchants/[id]/page.tsx | /platform/refunds/{param}/review | GET | PLATFORM_OWNER/ADMIN/SUPPORT/VIEWER | SOURCE_EXISTS+API_WIRED | NONE_DETECTED |
| 133 | /platform/merchants/{id} | apps/web/src/app/platform/merchants/[id]/page.tsx | /platform/refunds/{param}/submit | GET | PLATFORM_OWNER/ADMIN/SUPPORT/VIEWER | SOURCE_EXISTS+API_WIRED | NONE_DETECTED |
| 134 | /platform/merchants/{id} | apps/web/src/app/platform/merchants/[id]/page.tsx | /platform/risk | GET | PLATFORM_OWNER/ADMIN/SUPPORT/VIEWER | SOURCE_EXISTS+API_WIRED | NONE_DETECTED |
| 135 | /platform/merchants/{id} | apps/web/src/app/platform/merchants/[id]/page.tsx | /platform/stores | GET | PLATFORM_OWNER/ADMIN/SUPPORT/VIEWER | SOURCE_EXISTS+API_WIRED | NONE_DETECTED |
| 136 | /platform/refunds | apps/web/src/app/platform/refunds/page.tsx | /platform/audit?limit={param} | GET | PLATFORM_OWNER/ADMIN/SUPPORT/VIEWER | SOURCE_EXISTS+API_WIRED | NONE_DETECTED |
| 137 | /platform/refunds | apps/web/src/app/platform/refunds/page.tsx | /platform/auth/me | GET | PLATFORM_OWNER/ADMIN/SUPPORT/VIEWER | SOURCE_EXISTS+API_WIRED | NONE_DETECTED |
| 138 | /platform/refunds | apps/web/src/app/platform/refunds/page.tsx | /platform/dashboard | GET | PLATFORM_OWNER/ADMIN/SUPPORT/VIEWER | SOURCE_EXISTS+API_WIRED | NONE_DETECTED |
| 139 | /platform/refunds | apps/web/src/app/platform/refunds/page.tsx | /platform/ledger | GET | PLATFORM_OWNER/ADMIN/SUPPORT/VIEWER | SOURCE_EXISTS+API_WIRED | NONE_DETECTED |
| 140 | /platform/refunds | apps/web/src/app/platform/refunds/page.tsx | /platform/ledger/projection${suffix ?  | GET | PLATFORM_OWNER/ADMIN/SUPPORT/VIEWER | SOURCE_EXISTS+API_WIRED | NONE_DETECTED |
| 141 | /platform/refunds | apps/web/src/app/platform/refunds/page.tsx | /platform/merchant-reviews | GET | PLATFORM_OWNER/ADMIN/SUPPORT/VIEWER | SOURCE_EXISTS+API_WIRED | NONE_DETECTED |
| 142 | /platform/refunds | apps/web/src/app/platform/refunds/page.tsx | /platform/merchant-reviews/{param}/decide | GET | PLATFORM_OWNER/ADMIN/SUPPORT/VIEWER | SOURCE_EXISTS+API_WIRED | NONE_DETECTED |
| 143 | /platform/refunds | apps/web/src/app/platform/refunds/page.tsx | /platform/merchants/{param} | GET | PLATFORM_OWNER/ADMIN/SUPPORT/VIEWER | SOURCE_EXISTS+API_WIRED | NONE_DETECTED |
| 144 | /platform/refunds | apps/web/src/app/platform/refunds/page.tsx | /platform/merchants/{param}/status | GET | PLATFORM_OWNER/ADMIN/SUPPORT/VIEWER | SOURCE_EXISTS+API_WIRED | NONE_DETECTED |
| 145 | /platform/refunds | apps/web/src/app/platform/refunds/page.tsx | /platform/merchants?search={param} | GET | PLATFORM_OWNER/ADMIN/SUPPORT/VIEWER | SOURCE_EXISTS+API_WIRED | NONE_DETECTED |
| 146 | /platform/refunds | apps/web/src/app/platform/refunds/page.tsx | /platform/orders/{param}/detail | GET | PLATFORM_OWNER/ADMIN/SUPPORT/VIEWER | SOURCE_EXISTS+API_WIRED | NONE_DETECTED |
| 147 | /platform/refunds | apps/web/src/app/platform/refunds/page.tsx | /platform/orders?status={param} | GET | PLATFORM_OWNER/ADMIN/SUPPORT/VIEWER | SOURCE_EXISTS+API_WIRED | NONE_DETECTED |
| 148 | /platform/refunds | apps/web/src/app/platform/refunds/page.tsx | /platform/products | GET | PLATFORM_OWNER/ADMIN/SUPPORT/VIEWER | SOURCE_EXISTS+API_WIRED | NONE_DETECTED |
| 149 | /platform/refunds | apps/web/src/app/platform/refunds/page.tsx | /platform/refunds${tenantId ?  | GET | PLATFORM_OWNER/ADMIN/SUPPORT/VIEWER | SOURCE_EXISTS+API_WIRED | NONE_DETECTED |
| 150 | /platform/refunds | apps/web/src/app/platform/refunds/page.tsx | /platform/refunds/{param}/decision | GET | PLATFORM_OWNER/ADMIN/SUPPORT/VIEWER | SOURCE_EXISTS+API_WIRED | NONE_DETECTED |
| 151 | /platform/refunds | apps/web/src/app/platform/refunds/page.tsx | /platform/refunds/{param}/resolve-unknown | GET | PLATFORM_OWNER/ADMIN/SUPPORT/VIEWER | SOURCE_EXISTS+API_WIRED | NONE_DETECTED |
| 152 | /platform/refunds | apps/web/src/app/platform/refunds/page.tsx | /platform/refunds/{param}/review | GET | PLATFORM_OWNER/ADMIN/SUPPORT/VIEWER | SOURCE_EXISTS+API_WIRED | NONE_DETECTED |
| 153 | /platform/refunds | apps/web/src/app/platform/refunds/page.tsx | /platform/refunds/{param}/submit | GET | PLATFORM_OWNER/ADMIN/SUPPORT/VIEWER | SOURCE_EXISTS+API_WIRED | NONE_DETECTED |
| 154 | /platform/refunds | apps/web/src/app/platform/refunds/page.tsx | /platform/risk | GET | PLATFORM_OWNER/ADMIN/SUPPORT/VIEWER | SOURCE_EXISTS+API_WIRED | NONE_DETECTED |
| 155 | /platform/refunds | apps/web/src/app/platform/refunds/page.tsx | /platform/stores | GET | PLATFORM_OWNER/ADMIN/SUPPORT/VIEWER | SOURCE_EXISTS+API_WIRED | NONE_DETECTED |
| 156 | /platform/settings | apps/web/src/app/platform/settings/page.tsx | /platform/audit?limit={param} | GET | PLATFORM_OWNER/ADMIN/SUPPORT/VIEWER | SOURCE_EXISTS+API_WIRED | NONE_DETECTED |
| 157 | /platform/settings | apps/web/src/app/platform/settings/page.tsx | /platform/auth/me | GET | PLATFORM_OWNER/ADMIN/SUPPORT/VIEWER | SOURCE_EXISTS+API_WIRED | NONE_DETECTED |
| 158 | /platform/settings | apps/web/src/app/platform/settings/page.tsx | /platform/dashboard | GET | PLATFORM_OWNER/ADMIN/SUPPORT/VIEWER | SOURCE_EXISTS+API_WIRED | NONE_DETECTED |
| 159 | /platform/settings | apps/web/src/app/platform/settings/page.tsx | /platform/ledger | GET | PLATFORM_OWNER/ADMIN/SUPPORT/VIEWER | SOURCE_EXISTS+API_WIRED | NONE_DETECTED |
| 160 | /platform/settings | apps/web/src/app/platform/settings/page.tsx | /platform/ledger/projection${suffix ?  | GET | PLATFORM_OWNER/ADMIN/SUPPORT/VIEWER | SOURCE_EXISTS+API_WIRED | NONE_DETECTED |
| 161 | /platform/settings | apps/web/src/app/platform/settings/page.tsx | /platform/merchant-reviews | GET | PLATFORM_OWNER/ADMIN/SUPPORT/VIEWER | SOURCE_EXISTS+API_WIRED | NONE_DETECTED |
| 162 | /platform/settings | apps/web/src/app/platform/settings/page.tsx | /platform/merchant-reviews/{param}/decide | GET | PLATFORM_OWNER/ADMIN/SUPPORT/VIEWER | SOURCE_EXISTS+API_WIRED | NONE_DETECTED |
| 163 | /platform/settings | apps/web/src/app/platform/settings/page.tsx | /platform/merchants/{param} | GET | PLATFORM_OWNER/ADMIN/SUPPORT/VIEWER | SOURCE_EXISTS+API_WIRED | NONE_DETECTED |
| 164 | /platform/settings | apps/web/src/app/platform/settings/page.tsx | /platform/merchants/{param}/status | GET | PLATFORM_OWNER/ADMIN/SUPPORT/VIEWER | SOURCE_EXISTS+API_WIRED | NONE_DETECTED |
| 165 | /platform/settings | apps/web/src/app/platform/settings/page.tsx | /platform/merchants?search={param} | GET | PLATFORM_OWNER/ADMIN/SUPPORT/VIEWER | SOURCE_EXISTS+API_WIRED | NONE_DETECTED |
| 166 | /platform/settings | apps/web/src/app/platform/settings/page.tsx | /platform/orders/{param}/detail | GET | PLATFORM_OWNER/ADMIN/SUPPORT/VIEWER | SOURCE_EXISTS+API_WIRED | NONE_DETECTED |
| 167 | /platform/settings | apps/web/src/app/platform/settings/page.tsx | /platform/orders?status={param} | GET | PLATFORM_OWNER/ADMIN/SUPPORT/VIEWER | SOURCE_EXISTS+API_WIRED | NONE_DETECTED |
| 168 | /platform/settings | apps/web/src/app/platform/settings/page.tsx | /platform/products | GET | PLATFORM_OWNER/ADMIN/SUPPORT/VIEWER | SOURCE_EXISTS+API_WIRED | NONE_DETECTED |
| 169 | /platform/settings | apps/web/src/app/platform/settings/page.tsx | /platform/refunds${tenantId ?  | GET | PLATFORM_OWNER/ADMIN/SUPPORT/VIEWER | SOURCE_EXISTS+API_WIRED | NONE_DETECTED |
| 170 | /platform/settings | apps/web/src/app/platform/settings/page.tsx | /platform/refunds/{param}/decision | GET | PLATFORM_OWNER/ADMIN/SUPPORT/VIEWER | SOURCE_EXISTS+API_WIRED | NONE_DETECTED |
| 171 | /platform/settings | apps/web/src/app/platform/settings/page.tsx | /platform/refunds/{param}/resolve-unknown | GET | PLATFORM_OWNER/ADMIN/SUPPORT/VIEWER | SOURCE_EXISTS+API_WIRED | NONE_DETECTED |
| 172 | /platform/settings | apps/web/src/app/platform/settings/page.tsx | /platform/refunds/{param}/review | GET | PLATFORM_OWNER/ADMIN/SUPPORT/VIEWER | SOURCE_EXISTS+API_WIRED | NONE_DETECTED |
| 173 | /platform/settings | apps/web/src/app/platform/settings/page.tsx | /platform/refunds/{param}/submit | GET | PLATFORM_OWNER/ADMIN/SUPPORT/VIEWER | SOURCE_EXISTS+API_WIRED | NONE_DETECTED |
| 174 | /platform/settings | apps/web/src/app/platform/settings/page.tsx | /platform/risk | GET | PLATFORM_OWNER/ADMIN/SUPPORT/VIEWER | SOURCE_EXISTS+API_WIRED | NONE_DETECTED |
| 175 | /platform/settings | apps/web/src/app/platform/settings/page.tsx | /platform/stores | GET | PLATFORM_OWNER/ADMIN/SUPPORT/VIEWER | SOURCE_EXISTS+API_WIRED | NONE_DETECTED |
| 176 | /platform/users | apps/web/src/app/platform/users/page.tsx | /platform/audit?limit={param} | GET | PLATFORM_OWNER/ADMIN/SUPPORT/VIEWER | SOURCE_EXISTS+API_WIRED | NONE_DETECTED |
| 177 | /platform/users | apps/web/src/app/platform/users/page.tsx | /platform/auth/me | GET | PLATFORM_OWNER/ADMIN/SUPPORT/VIEWER | SOURCE_EXISTS+API_WIRED | NONE_DETECTED |
| 178 | /platform/users | apps/web/src/app/platform/users/page.tsx | /platform/dashboard | GET | PLATFORM_OWNER/ADMIN/SUPPORT/VIEWER | SOURCE_EXISTS+API_WIRED | NONE_DETECTED |
| 179 | /platform/users | apps/web/src/app/platform/users/page.tsx | /platform/ledger | GET | PLATFORM_OWNER/ADMIN/SUPPORT/VIEWER | SOURCE_EXISTS+API_WIRED | NONE_DETECTED |
| 180 | /platform/users | apps/web/src/app/platform/users/page.tsx | /platform/ledger/projection${suffix ?  | GET | PLATFORM_OWNER/ADMIN/SUPPORT/VIEWER | SOURCE_EXISTS+API_WIRED | NONE_DETECTED |
| 181 | /platform/users | apps/web/src/app/platform/users/page.tsx | /platform/merchant-reviews | GET | PLATFORM_OWNER/ADMIN/SUPPORT/VIEWER | SOURCE_EXISTS+API_WIRED | NONE_DETECTED |
| 182 | /platform/users | apps/web/src/app/platform/users/page.tsx | /platform/merchant-reviews/{param}/decide | GET | PLATFORM_OWNER/ADMIN/SUPPORT/VIEWER | SOURCE_EXISTS+API_WIRED | NONE_DETECTED |
| 183 | /platform/users | apps/web/src/app/platform/users/page.tsx | /platform/merchants/{param} | GET | PLATFORM_OWNER/ADMIN/SUPPORT/VIEWER | SOURCE_EXISTS+API_WIRED | NONE_DETECTED |
| 184 | /platform/users | apps/web/src/app/platform/users/page.tsx | /platform/merchants/{param}/status | GET | PLATFORM_OWNER/ADMIN/SUPPORT/VIEWER | SOURCE_EXISTS+API_WIRED | NONE_DETECTED |
| 185 | /platform/users | apps/web/src/app/platform/users/page.tsx | /platform/merchants?search={param} | GET | PLATFORM_OWNER/ADMIN/SUPPORT/VIEWER | SOURCE_EXISTS+API_WIRED | NONE_DETECTED |
| 186 | /platform/users | apps/web/src/app/platform/users/page.tsx | /platform/orders/{param}/detail | GET | PLATFORM_OWNER/ADMIN/SUPPORT/VIEWER | SOURCE_EXISTS+API_WIRED | NONE_DETECTED |
| 187 | /platform/users | apps/web/src/app/platform/users/page.tsx | /platform/orders?status={param} | GET | PLATFORM_OWNER/ADMIN/SUPPORT/VIEWER | SOURCE_EXISTS+API_WIRED | NONE_DETECTED |
| 188 | /platform/users | apps/web/src/app/platform/users/page.tsx | /platform/products | GET | PLATFORM_OWNER/ADMIN/SUPPORT/VIEWER | SOURCE_EXISTS+API_WIRED | NONE_DETECTED |
| 189 | /platform/users | apps/web/src/app/platform/users/page.tsx | /platform/refunds${tenantId ?  | GET | PLATFORM_OWNER/ADMIN/SUPPORT/VIEWER | SOURCE_EXISTS+API_WIRED | NONE_DETECTED |
| 190 | /platform/users | apps/web/src/app/platform/users/page.tsx | /platform/refunds/{param}/decision | GET | PLATFORM_OWNER/ADMIN/SUPPORT/VIEWER | SOURCE_EXISTS+API_WIRED | NONE_DETECTED |
| 191 | /platform/users | apps/web/src/app/platform/users/page.tsx | /platform/refunds/{param}/resolve-unknown | GET | PLATFORM_OWNER/ADMIN/SUPPORT/VIEWER | SOURCE_EXISTS+API_WIRED | NONE_DETECTED |
| 192 | /platform/users | apps/web/src/app/platform/users/page.tsx | /platform/refunds/{param}/review | GET | PLATFORM_OWNER/ADMIN/SUPPORT/VIEWER | SOURCE_EXISTS+API_WIRED | NONE_DETECTED |
| 193 | /platform/users | apps/web/src/app/platform/users/page.tsx | /platform/refunds/{param}/submit | GET | PLATFORM_OWNER/ADMIN/SUPPORT/VIEWER | SOURCE_EXISTS+API_WIRED | NONE_DETECTED |
| 194 | /platform/users | apps/web/src/app/platform/users/page.tsx | /platform/risk | GET | PLATFORM_OWNER/ADMIN/SUPPORT/VIEWER | SOURCE_EXISTS+API_WIRED | NONE_DETECTED |
| 195 | /platform/users | apps/web/src/app/platform/users/page.tsx | /platform/stores | GET | PLATFORM_OWNER/ADMIN/SUPPORT/VIEWER | SOURCE_EXISTS+API_WIRED | NONE_DETECTED |
| 196 | /register | apps/web/src/app/register/page.tsx | /auth/register | GET | GUEST/AUTH_USER | SOURCE_EXISTS+API_WIRED | NONE_DETECTED |
| 197 | /s/{slug} | apps/web/src/app/s/[slug]/page.tsx | /public/stores/{param} | GET | BUYER/GUEST | SOURCE_EXISTS+API_WIRED | NONE_DETECTED |
| 198 | /s/{slug} | apps/web/src/app/s/[slug]/page.tsx | /public/stores/{param}/products${suffix ?  | GET | BUYER/GUEST | SOURCE_EXISTS+API_WIRED | NONE_DETECTED |
| 199 | /s/{slug}/products/{id} | apps/web/src/app/s/[slug]/products/[id]/page.tsx | /buyer/session | GET | BUYER/GUEST | SOURCE_EXISTS+API_WIRED | NONE_DETECTED |
| 200 | /s/{slug}/products/{id} | apps/web/src/app/s/[slug]/products/[id]/page.tsx | /public/stores/{param}/products/{param} | GET | BUYER/GUEST | SOURCE_EXISTS+API_WIRED | NONE_DETECTED |
| 201 | /s/{slug}/products/{id} | apps/web/src/app/s/[slug]/products/[id]/page.tsx | /buyer/carts/prepare | GET | BUYER/GUEST | SOURCE_EXISTS+API_WIRED | NONE_DETECTED |

## 5. 三端入口与安全约束

- 商户后台：`/dashboard/**` + `gcos_session`；先 `GET /auth/me`，权限只做 UI 收敛。
- 平台后台：`/platform/**` + `gcos_platform_session`；与商户会话严格隔离。
- 买家/GUEST：`/cart/**`、`/checkout/**`、`/pay/**`、`/support/**`，写请求需 `x-csrf-token`。
- 公开站：`/s/**`、`/w/**`、`/{locale}/**`，只使用公开安全投影，不暴露 draft/internal ID。
- W3 编辑器：`/w/**` 使用统一 Website/Page/Block/Renderer/Version/Release/Publish 内核；未知 block 类型 fail-closed。

## 6. 结论

```text
FRONTEND_INVENTORY: SOURCE_EXTRACTED_RUNTIME_UNVERIFIED
PAGE_STATUS_NOT_UPGRADED: YES
BROWSER_E2E_RERUN: NOT_PERFORMED
```
