# GCOS 全站页面 / API / 权限静态映射

本文件由源码静态扫描生成，不执行业务、不写数据库。

- 路由数：75
- API controller 端点数：225
- 分组：buyer 12、merchant_console 25、platform_admin 24、public_marketing 12、w3_public_site 2

| 路由 | 分组 | API 客户端 | 表单 | 按钮 | 事件 | 加载/空/错误 | 权限线索 |
|---|---|---|---:|---:|---:|---|---|
| `/:locale` | public_marketing | — | 0 | 0 | 0 | -/-/- | public_or_client_only |
| `/:locale/contact` | public_marketing | — | 0 | 0 | 0 | -/-/- | public_or_client_only |
| `/:locale/help` | public_marketing | — | 0 | 0 | 0 | -/-/- | public_or_client_only |
| `/:locale/help/faq` | public_marketing | — | 0 | 0 | 0 | -/-/- | public_or_client_only |
| `/:locale/legal/:doc` | public_marketing | — | 0 | 0 | 0 | -/-/- | public_or_client_only |
| `/cart/:cartId` | buyer | buyer-cart-api, order-api | 0 | 8 | 8 | Y/Y/Y | public_or_client_only |
| `/checkout/:slug/:productId` | buyer | buyer-checkout-api, order-api | 1 | 3 | 3 | -/-/Y | public_or_client_only |
| `/contact` | public_marketing | — | 0 | 0 | 0 | -/-/- | public_or_client_only |
| `/dashboard` | merchant_console | auth-api, order-api | 0 | 0 | 0 | Y/Y/- | public_or_client_only |
| `/dashboard/customers` | merchant_console | auth-api, order-api | 0 | 1 | 1 | Y/Y/- | public_or_client_only |
| `/dashboard/disputes` | merchant_console | auth-api, ops-api | 0 | 1 | 1 | Y/Y/Y | public_or_client_only |
| `/dashboard/files` | merchant_console | auth-api | 0 | 6 | 6 | Y/Y/- | public_or_client_only |
| `/dashboard/fulfillment` | merchant_console | auth-api, fulfillment-api | 0 | 2 | 2 | Y/Y/Y | public_or_client_only |
| `/dashboard/fulfillment/:orderNo` | merchant_console | auth-api, fulfillment-api | 0 | 1 | 1 | Y/Y/Y | public_or_client_only |
| `/dashboard/notifications` | merchant_console | auth-api, notification-api | 0 | 1 | 1 | Y/Y/Y | public_or_client_only |
| `/dashboard/orders` | merchant_console | auth-api, order-api | 0 | 7 | 7 | Y/Y/- | public_or_client_only |
| `/dashboard/orders/:orderNo` | merchant_console | auth-api, order-api | 0 | 0 | 0 | Y/-/- | public_or_client_only |
| `/dashboard/products` | merchant_console | auth-api | 0 | 9 | 9 | Y/Y/- | public_or_client_only |
| `/dashboard/products/:id` | merchant_console | auth-api | 0 | 2 | 2 | Y/-/Y | public_or_client_only |
| `/dashboard/products/:id/edit` | merchant_console | auth-api | 0 | 0 | 0 | Y/-/- | public_or_client_only |
| `/dashboard/products/new` | merchant_console | auth-api | 0 | 0 | 0 | Y/Y/- | public_or_client_only |
| `/dashboard/refunds` | merchant_console | auth-api | 0 | 3 | 3 | Y/Y/Y | public_or_client_only |
| `/dashboard/reports` | merchant_console | auth-api, reporting-api | 0 | 1 | 1 | Y/Y/- | public_or_client_only |
| `/dashboard/settings` | merchant_console | auth-api | 1 | 1 | 1 | Y/Y/- | public_or_client_only |
| `/dashboard/settings/account` | merchant_console | auth-api | 0 | 0 | 0 | Y/-/- | public_or_client_only |
| `/dashboard/settings/identity` | merchant_console | auth-api, identity-api | 0 | 6 | 6 | Y/Y/Y | public_or_client_only |
| `/dashboard/settings/profile` | merchant_console | auth-api | 1 | 3 | 3 | Y/Y/Y | public_or_client_only |
| `/dashboard/settings/provider` | merchant_console | auth-api, provider-status-api | 0 | 1 | 1 | Y/Y/- | session_guard |
| `/dashboard/settlement` | merchant_console | auth-api, settlement-api | 0 | 1 | 0 | Y/Y/Y | public_or_client_only |
| `/dashboard/store` | merchant_console | auth-api | 1 | 3 | 3 | Y/Y/Y | public_or_client_only |
| `/dashboard/tickets` | merchant_console | auth-api, ops-api | 0 | 3 | 3 | Y/Y/Y | public_or_client_only |
| `/dashboard/transactions` | merchant_console | auth-api | 0 | 0 | 0 | Y/Y/Y | public_or_client_only |
| `/dashboard/website` | merchant_console | — | 0 | 0 | 0 | -/-/- | public_or_client_only |
| `/help` | public_marketing | — | 0 | 0 | 0 | -/-/- | public_or_client_only |
| `/help/faq` | public_marketing | — | 0 | 0 | 0 | -/-/- | public_or_client_only |
| `/legal/:doc` | public_marketing | — | 0 | 0 | 0 | -/-/- | public_or_client_only |
| `/login` | public_marketing | auth-api | 1 | 2 | 2 | Y/-/Y | public_or_client_only |
| `/notifications` | buyer | notification-api | 0 | 2 | 2 | Y/Y/Y | public_or_client_only |
| `/order/:orderNo` | buyer | buyer-order-api, order-api | 0 | 3 | 3 | -/-/Y | public_or_client_only |
| `/orders` | buyer | buyer-order-api, order-api | 0 | 2 | 2 | Y/Y/Y | public_or_client_only |
| `/page.tsx` | public_marketing | — | 0 | 0 | 0 | -/-/- | public_or_client_only |
| `/pay/:orderNo` | buyer | order-api | 0 | 3 | 3 | -/-/Y | public_or_client_only |
| `/pay/:orderNo/dispute` | buyer | ops-api | 0 | 3 | 3 | Y/Y/Y | public_or_client_only |
| `/platform` | platform_admin | platform-api | 0 | 0 | 0 | Y/-/Y | public_or_client_only |
| `/platform/audit` | platform_admin | platform-api | 0 | 1 | 1 | Y/Y/Y | public_or_client_only |
| `/platform/disputes` | platform_admin | ops-api | 0 | 1 | 1 | Y/Y/Y | public_or_client_only |
| `/platform/disputes/:id` | platform_admin | ops-api | 0 | 6 | 6 | Y/-/Y | public_or_client_only |
| `/platform/identity/cases` | platform_admin | identity-api | 0 | 3 | 3 | Y/Y/Y | public_or_client_only |
| `/platform/ledger` | platform_admin | platform-api | 0 | 1 | 1 | Y/Y/Y | public_or_client_only |
| `/platform/login` | platform_admin | platform-api | 1 | 2 | 2 | Y/-/Y | public_or_client_only |
| `/platform/merchants` | platform_admin | platform-api | 0 | 2 | 2 | Y/-/Y | public_or_client_only |
| `/platform/merchants/:id` | platform_admin | platform-api | 0 | 3 | 3 | Y/Y/Y | permission_check |
| `/platform/notifications` | platform_admin | notification-api | 0 | 4 | 4 | Y/Y/Y | public_or_client_only |
| `/platform/orders` | platform_admin | platform-api | 0 | 1 | 1 | Y/Y/Y | public_or_client_only |
| `/platform/orders/:orderNo` | platform_admin | platform-api | 0 | 0 | 0 | Y/-/Y | public_or_client_only |
| `/platform/products` | platform_admin | platform-api | 0 | 0 | 0 | Y/-/Y | public_or_client_only |
| `/platform/reconciliation` | platform_admin | reconciliation-api | 0 | 0 | 0 | Y/Y/Y | public_or_client_only |
| `/platform/refunds` | platform_admin | platform-api | 0 | 6 | 6 | Y/Y/Y | public_or_client_only |
| `/platform/reports` | platform_admin | reporting-api | 0 | 1 | 1 | Y/Y/- | public_or_client_only |
| `/platform/risk` | platform_admin | platform-api | 0 | 0 | 0 | Y/-/Y | public_or_client_only |
| `/platform/roles` | platform_admin | ops-api | 0 | 1 | 1 | Y/Y/Y | permission_check, platform_role |
| `/platform/settings` | platform_admin | ops-api, platform-api | 0 | 2 | 2 | Y/Y/Y | public_or_client_only |
| `/platform/stores` | platform_admin | platform-api | 0 | 0 | 0 | Y/-/Y | public_or_client_only |
| `/platform/system` | platform_admin | platform-api, system-status-api | 0 | 1 | 1 | Y/Y/- | public_or_client_only |
| `/platform/tickets` | platform_admin | ops-api | 0 | 1 | 1 | Y/Y/Y | public_or_client_only |
| `/platform/tickets/:id` | platform_admin | ops-api | 0 | 6 | 6 | Y/-/Y | public_or_client_only |
| `/platform/users` | platform_admin | ops-api, platform-api | 0 | 2 | 2 | Y/Y/Y | permission_check |
| `/refunds` | buyer | buyer-refund-api | 1 | 3 | 3 | -/-/Y | public_or_client_only |
| `/register` | public_marketing | auth-api | 1 | 1 | 1 | Y/-/Y | public_or_client_only |
| `/s/:slug` | buyer | order-api | 0 | 1 | 1 | Y/Y/Y | public_or_client_only |
| `/s/:slug/products/:id` | buyer | buyer-cart-api, order-api | 0 | 2 | 1 | Y/Y/Y | public_or_client_only |
| `/support/new` | buyer | ops-api | 0 | 1 | 1 | -/-/Y | public_or_client_only |
| `/support/tickets` | buyer | notification-api, ops-api | 0 | 3 | 3 | Y/Y/Y | public_or_client_only |
| `/w/:slug` | w3_public_site | — | 0 | 0 | 0 | -/-/- | public_or_client_only |
| `/w/:slug/:pageSlug` | w3_public_site | — | 0 | 0 | 0 | -/-/- | public_or_client_only |
