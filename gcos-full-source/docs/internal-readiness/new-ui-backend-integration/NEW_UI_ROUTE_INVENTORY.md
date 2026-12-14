# NEW UI ROUTE INVENTORY（新版 UI 页面路由清单）

来源：用户确认 ZIP `GCOS_DUAL_ADMIN_FRONTEND_SOURCE_COMPLETE_...zip`（SHA `e1c78d84…`）
提取口径：`src/app/**/page.tsx`，剥离 route group 后共 **81 条唯一路由**（商户 34 / 平台 24 / 官网 buyer 等其他 23）。

## 商户后台（34）

`/dashboard`、`/dashboard/customers`、`/dashboard/disputes`、`/dashboard/files`、`/dashboard/fulfillment`、`/dashboard/fulfillment/[orderNo]`、`/dashboard/notifications`、`/dashboard/orders`、`/dashboard/orders/[orderNo]`、`/dashboard/products`、`/dashboard/products/[id]`、`/dashboard/products/[id]/edit`、`/dashboard/products/new`、`/dashboard/refunds`、`/dashboard/reports`、`/dashboard/settings`、`/dashboard/settings/account`、`/dashboard/settings/identity`、`/dashboard/settings/profile`、`/dashboard/settings/provider`、`/dashboard/settings/team`、`/dashboard/settlement`、`/dashboard/store`、`/dashboard/tickets`、`/dashboard/transactions`、`/dashboard/website`、`/dashboard/website/editor`、`/dashboard/website/editor/[pageId]`、`/dashboard/website/editor/[pageId]/pages`、`/dashboard/website/editor/[pageId]/publish`、`/dashboard/website/editor/[pageId]/versions`、`/dashboard/website/quick`、`/dashboard/website/template`、`/dashboard/website/templates`

## 平台后台（24）

`/platform`、`/platform/audit`、`/platform/disputes`、`/platform/disputes/[id]`、`/platform/identity/cases`、`/platform/ledger`、`/platform/login`、`/platform/merchants`、`/platform/merchants/[id]`、`/platform/notifications`、`/platform/orders`、`/platform/orders/[orderNo]`、`/platform/products`、`/platform/reconciliation`、`/platform/refunds`、`/platform/reports`、`/platform/risk`、`/platform/roles`、`/platform/settings`、`/platform/stores`、`/platform/system`、`/platform/tickets`、`/platform/tickets/[id]`、`/platform/users`

## 其他（23）

官网 `(marketing)`：首页、登录、注册、帮助、FAQ、联系、法律页；
买家端 `(buyer)`：店铺、商品详情、购物车、下单、支付、订单、退款、争议、通知、支持、W3 公开页。

## 与正式项目冲突

新旧重叠路由 71 条（同一 URL 两套页面代码）。合入时以新版 UI 完整替换 `apps/web/src`，旧源码归档至 `docs/internal-readiness/new-ui-backend-integration/retired-old-ui-src/`，不得两套并存造成路由冲突。
