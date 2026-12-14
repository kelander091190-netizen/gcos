# 后端模块、API、DTO 与数据库联合盘点

本文件只汇总当前源码与既有证据，不执行数据库、Migration、Provider 或生产环境操作。API 统计来自 `docs/frontend-handoff/evidence/api_inventory_raw.json`（源码静态提取）；运行态结论仅引用 Phase20/Phase24 既有报告，不创建新 PASS。

## 1. 证据基线与总量

```text
API_ENDPOINTS_SOURCE_EXTRACTED: 276
ROUTE_ENTRIES: 276
UNIQUE_METHOD_PATH: 276
CONTROLLER_SOURCES: 43
CONTROLLER_SOURCE_PATHS_EXIST: 43/43
OPENAPI_PATHS: 247
OPENAPI_SCHEMAS: 87
DTO_RAW_CLASSES: 132
SQL_TABLES_SOURCE_EXTRACTED: 126
API_CONTRACT_VERSION: 0.1.0-m1a1
OPENAPI_VERSION: 3.0.3
```

方法分布：DELETE 4、GET 118、PATCH 14、POST 139、PUT 1。

Guard 装饰器分布（按路由条目计数，仅静态装饰器统计，不代表运行态授权结果）：NO_DECORATOR_GUARD 170、MerchantRoleGuard 37、RateLimitGuard 13、BuyerSessionGuard, BuyerCsrfGuard, RateLimitGuard 11、SessionGuard 7、BuyerCsrfGuard 7、PlatformGuard 6、BuyerSessionGuard 5、SessionGuard, RateLimitGuard 4、CommercialPlatformGuard 4、BuyerSessionGuard, BuyerCsrfGuard 3、CsrfGuard 3、PlatformGuard, CsrfGuard 2、BuyerSessionGuard, SessionGuard, BuyerCsrfGuard, RateLimitGuard 1、BuyerSessionGuard, SessionGuard 1、SessionGuard, MerchantRoleGuard 1、CsrfGuard, MerchantRoleGuard 1。

## 2. 后端源码模块

`apps/api/src` 当前一级业务/支撑目录共 24 个：`auth`、`buyer`、`cart`、`common`、`db`、`files`、`financial-ledger`、`fulfillment`、`health`、`identity`、`merchant`、`ops`、`order`、`order-binding`、`payment-intake`、`platform`、`product`、`providers`、`quote`、`refund`、`reporting`、`settlement`、`store`、`website`。

`app.module.ts` 当前注册的核心模块来自 `docs/frontend-handoff/01_ARCHITECTURE.md`：ConfigModule、RateLimitModule、DatabaseModule、MfaPolicyModule、HealthModule、AuthModule、MerchantModule、StoreModule、MinioModule、FileModule、ProductModule、OrderModule、PlatformModule、PlatformOperationsModule、WebsiteModule、QuoteModule、CartModule、BuyerModule、PaymentIntakeModule、FinancialLedgerModule、FinanceGovernanceModule、RefundModule、IdentityModule、OrderBindingModule、OpsModule、RecoveryRuntimeModule、FinancialObservationModule、FinancialRecoveryModule、ProvidersModule、SettlementModule、ReportingModule。

## 3. Controller 与 API 清点

| Controller 源文件 | 路由数 | 示例方法/路径 | 源码路径存在 |
| --- | ---: | --- | --- |
| apps/api/src/auth/account-security.controller.ts | 11 | POST /auth/mfa/enroll; POST /auth/mfa/step-up/challenge; POST /auth/mfa/recovery/complete | YES |
| apps/api/src/auth/auth.controller.ts | 4 | POST /auth/login; POST /auth/logout; GET /auth/me | YES |
| apps/api/src/buyer/buyer-cart.controller.ts | 1 | POST /buyer/carts/prepare | YES |
| apps/api/src/buyer/buyer-fulfillment.controller.ts | 1 | GET /buyer/orders/:orderNo/fulfillment | YES |
| apps/api/src/buyer/buyer-order-center.controller.ts | 1 | GET /buyer/orders | YES |
| apps/api/src/buyer/buyer-scoped-cart.controller.ts | 7 | POST /buyer/carts/:cartId/items; POST /buyer/carts/:cartId/cancel; POST /buyer/carts/recover/:cartId/claim | YES |
| apps/api/src/buyer/buyer.controller.ts | 9 | POST /buyer/checkout; POST /buyer/claim/:orderNo/confirm; POST /buyer/orders | YES |
| apps/api/src/cart/cart.controller.ts | 7 | POST /carts/:cartId/items; POST /carts/:cartId/cancel; GET /carts/:cartId/checkout-input | YES |
| apps/api/src/files/file.controller.ts | 6 | POST /files/:id/confirm; GET /files/:id/download-url; GET /files/:id | YES |
| apps/api/src/financial-ledger/governance/finance-governance.controller.ts | 5 | POST /merchant/finance/approval-requests; POST /platform/finance/approvals/:applicationId/decide; GET /platform/finance/approvals/:applicationId | YES |
| apps/api/src/financial-ledger/observation/financial-observation.controller.ts | 2 | GET /platform/financial-observation; GET /platform/reconciliation | YES |
| apps/api/src/fulfillment/fulfillment.controller.ts | 7 | POST /merchant/fulfillment/orders; POST /merchant/fulfillment/service-profiles; GET /merchant/fulfillment/orders/:orderNo/events | YES |
| apps/api/src/health/health.controller.ts | 2 | GET /health/live; GET /health/ready | YES |
| apps/api/src/identity/account-lifecycle.controller.ts | 8 | POST /merchant/account-lifecycle/:tenantId/:userId/legal-hold; POST /merchant/account-lifecycle/close; GET /merchant/account-lifecycle/current | YES |
| apps/api/src/identity/identity-lifecycle.controller.ts | 9 | POST /merchant/identity/lifecycle/cases/:caseId/appeal; GET /merchant/identity/lifecycle/payout-eligibility; POST /merchant/identity/lifecycle/objects | YES |
| apps/api/src/identity/merchant-identity.controller.ts | 8 | GET /merchant/identity/access-audit; GET /merchant/identity/binding; GET /merchant/identity/cases/:caseId/history | YES |
| apps/api/src/identity/merchant-kyb.controller.ts | 5 | GET /merchant/kyb/history; POST /merchant/kyb/resubmit; GET /merchant/kyb/status | YES |
| apps/api/src/identity/platform-identity.controller.ts | 3 | GET /platform/identity/cases/:caseId/history; GET /platform/identity/cases; POST /platform/identity/cases/:caseId/decision | YES |
| apps/api/src/merchant/merchant-operations.controller.ts | 5 | GET /merchant/refunds/:refundId; GET /merchant/refunds; POST /merchant/refunds | YES |
| apps/api/src/merchant/merchant-team.controller.ts | 9 | POST /merchant/team/invitations/accept; PATCH /merchant/team/invitations/:invitationId/cancel; GET /merchant/team/invitations | YES |
| apps/api/src/merchant/merchant.controller.ts | 4 | GET /merchant/customers; GET /merchant/profile; GET /merchant/overview | YES |
| apps/api/src/merchant/onboarding.controller.ts | 8 | POST /merchant/onboarding/appeal; GET /merchant/onboarding/capability; GET /merchant/onboarding/csrf-token | YES |
| apps/api/src/ops/buyer-ops.controller.ts | 13 | POST /buyer/ops/disputes/:id/evidence; POST /buyer/ops/disputes/:id/cancel; POST /buyer/ops/disputes | YES |
| apps/api/src/ops/merchant-ops.controller.ts | 11 | POST /merchant/ops/tickets; GET /merchant/ops/disputes/:id; GET /merchant/ops/tickets/:id | YES |
| apps/api/src/ops/platform-ops.controller.ts | 28 | POST /platform/ops/tickets/:id/assign; GET /platform/ops/audit; POST /platform/ops/disputes/:id/close | YES |
| apps/api/src/order/order.controller.ts | 3 | GET /orders/:orderNo; GET /orders/; GET /orders/page | YES |
| apps/api/src/order/public-order.controller.ts | 8 | POST /public/orders/:orderNo/cancel; POST /public/orders; POST /public/orders/:orderNo/download-url | YES |
| apps/api/src/payment-intake/payment-internal.controller.ts | 3 | POST /internal/payment-events/; POST /internal/payment-events/worker/tick; POST /internal/payment-events/worker/treap | YES |
| apps/api/src/payment-intake/runtime/recovery-runtime.controller.ts | 1 | POST /internal/payment-events/worker/run-once | YES |
| apps/api/src/platform/platform-auth.controller.ts | 7 | POST /platform/auth/mfa/enroll; POST /platform/auth/mfa/step-up/challenge; POST /platform/auth/mfa/confirm | YES |
| apps/api/src/platform/platform-operations.controller.ts | 6 | POST /platform/merchant-reviews/:tenantId/decide; GET /platform/ledger; GET /platform/ledger/projection | YES |
| apps/api/src/platform/platform.controller.ts | 8 | GET /platform/audit; GET /platform/dashboard; GET /platform/merchants/:id | YES |
| apps/api/src/product/product.controller.ts | 6 | PATCH /products/:id/status; POST /products/; GET /products/:id | YES |
| apps/api/src/providers/merchant-provider-account.controller.ts | 5 | POST /merchant/provider-account/binding/activate; GET /merchant/provider-account/binding; GET /merchant/provider-account/capabilities | YES |
| apps/api/src/providers/provider-webhook.controller.ts | 1 | POST /provider-webhooks/:providerId | YES |
| apps/api/src/quote/quote.controller.ts | 4 | POST /quotes/:quoteId/consume; POST /quotes/; GET /quotes/:quoteId/history | YES |
| apps/api/src/refund/platform-refund.controller.ts | 6 | POST /platform/refunds/:refundId/decision; GET /platform/refunds/; POST /platform/refunds/:refundId/resolve-unknown | YES |
| apps/api/src/refund/refund-buyer.controller.ts | 4 | POST /buyer/refunds/:refundId/cancel; POST /orders/:orderId/refund-requests; POST /buyer/orders/:orderNo/refund-requests | YES |
| apps/api/src/reporting/reporting.controller.ts | 3 | GET /merchant/reports/ops/governance; GET /merchant/reports/overview; GET /merchant/reports/reports/overview | YES |
| apps/api/src/settlement/settlement-center.controller.ts | 3 | GET /merchant/settlement/applications; GET /merchant/settlement/center; POST /merchant/settlement/applications | YES |
| apps/api/src/store/store.controller.ts | 6 | POST /store/; GET /store/; POST /store/:id/pause | YES |
| apps/api/src/website/public-website.controller.ts | 2 | GET /public/websites/:slug; GET /public/websites/:slug/images/:fileId | YES |
| apps/api/src/website/website.controller.ts | 26 | POST /website/; POST /website/:websiteId/pages; DELETE /website/pages/:pageId | YES |

完整机器可读 API 契约：`docs/frontend-handoff/03_API_CONTRACT.json` / `.yaml`；OpenAPI 3.0.3，247 paths、276 operations、87 schemas。

### 3.1 全量路由索引（静态源码提取）

| # | Method | Path | Controller | Guards | Permissions |
| ---: | --- | --- | --- | --- | --- |
| 1 | POST | /auth/email-verification/confirm | apps/api/src/auth/account-security.controller.ts | RateLimitGuard | - |
| 2 | POST | /auth/email-verification/request | apps/api/src/auth/account-security.controller.ts | RateLimitGuard | - |
| 3 | POST | /auth/login | apps/api/src/auth/auth.controller.ts | RateLimitGuard | - |
| 4 | POST | /auth/logout | apps/api/src/auth/auth.controller.ts | SessionGuard | - |
| 5 | GET | /auth/me | apps/api/src/auth/auth.controller.ts | SessionGuard | - |
| 6 | POST | /auth/mfa/confirm | apps/api/src/auth/account-security.controller.ts | SessionGuard, RateLimitGuard | - |
| 7 | POST | /auth/mfa/enroll | apps/api/src/auth/account-security.controller.ts | SessionGuard | - |
| 8 | POST | /auth/mfa/recovery/complete | apps/api/src/auth/account-security.controller.ts | SessionGuard, RateLimitGuard | - |
| 9 | POST | /auth/mfa/recovery/request | apps/api/src/auth/account-security.controller.ts | RateLimitGuard | - |
| 10 | POST | /auth/mfa/step-up/challenge | apps/api/src/auth/account-security.controller.ts | SessionGuard, RateLimitGuard | - |
| 11 | POST | /auth/mfa/unbind | apps/api/src/auth/account-security.controller.ts | SessionGuard, RateLimitGuard | - |
| 12 | POST | /auth/password-reset/confirm | apps/api/src/auth/account-security.controller.ts | RateLimitGuard | - |
| 13 | POST | /auth/password-reset/request | apps/api/src/auth/account-security.controller.ts | RateLimitGuard | - |
| 14 | POST | /auth/register | apps/api/src/auth/auth.controller.ts | RateLimitGuard | - |
| 15 | POST | /auth/sessions/revoke-all | apps/api/src/auth/account-security.controller.ts | SessionGuard | - |
| 16 | GET | /buyer/carts/:cartId | apps/api/src/buyer/buyer-scoped-cart.controller.ts | BuyerSessionGuard | - |
| 17 | POST | /buyer/carts/:cartId/cancel | apps/api/src/buyer/buyer-scoped-cart.controller.ts | BuyerSessionGuard, BuyerCsrfGuard, RateLimitGuard | - |
| 18 | POST | /buyer/carts/:cartId/items | apps/api/src/buyer/buyer-scoped-cart.controller.ts | BuyerSessionGuard, BuyerCsrfGuard, RateLimitGuard | - |
| 19 | DELETE | /buyer/carts/:cartId/items/:productId | apps/api/src/buyer/buyer-scoped-cart.controller.ts | BuyerSessionGuard, BuyerCsrfGuard, RateLimitGuard | - |
| 20 | PATCH | /buyer/carts/:cartId/items/:productId | apps/api/src/buyer/buyer-scoped-cart.controller.ts | BuyerSessionGuard, BuyerCsrfGuard, RateLimitGuard | - |
| 21 | POST | /buyer/carts/prepare | apps/api/src/buyer/buyer-cart.controller.ts | BuyerSessionGuard, BuyerCsrfGuard, RateLimitGuard | - |
| 22 | GET | /buyer/carts/recover | apps/api/src/buyer/buyer-scoped-cart.controller.ts | BuyerSessionGuard | - |
| 23 | POST | /buyer/carts/recover/:cartId/claim | apps/api/src/buyer/buyer-scoped-cart.controller.ts | BuyerSessionGuard, BuyerCsrfGuard, RateLimitGuard | - |
| 24 | POST | /buyer/checkout | apps/api/src/buyer/buyer.controller.ts | BuyerSessionGuard, BuyerCsrfGuard, RateLimitGuard | - |
| 25 | POST | /buyer/claim/:orderNo/confirm | apps/api/src/buyer/buyer.controller.ts | BuyerSessionGuard, SessionGuard, BuyerCsrfGuard, RateLimitGuard | - |
| 26 | POST | /buyer/claim/request | apps/api/src/buyer/buyer.controller.ts | BuyerSessionGuard, BuyerCsrfGuard, RateLimitGuard | - |
| 27 | GET | /buyer/identity-links | apps/api/src/buyer/buyer.controller.ts | BuyerSessionGuard, SessionGuard | - |
| 28 | GET | /buyer/ops/disputes | apps/api/src/ops/buyer-ops.controller.ts | - | - |
| 29 | POST | /buyer/ops/disputes | apps/api/src/ops/buyer-ops.controller.ts | BuyerCsrfGuard | - |
| 30 | GET | /buyer/ops/disputes/:id | apps/api/src/ops/buyer-ops.controller.ts | - | - |
| 31 | POST | /buyer/ops/disputes/:id/cancel | apps/api/src/ops/buyer-ops.controller.ts | BuyerCsrfGuard | - |
| 32 | POST | /buyer/ops/disputes/:id/evidence | apps/api/src/ops/buyer-ops.controller.ts | BuyerCsrfGuard | - |
| 33 | GET | /buyer/ops/notifications | apps/api/src/ops/buyer-ops.controller.ts | - | - |
| 34 | POST | /buyer/ops/notifications/:id/read | apps/api/src/ops/buyer-ops.controller.ts | BuyerCsrfGuard | - |
| 35 | GET | /buyer/ops/notifications/unread | apps/api/src/ops/buyer-ops.controller.ts | - | - |
| 36 | GET | /buyer/ops/tickets | apps/api/src/ops/buyer-ops.controller.ts | - | - |
| 37 | POST | /buyer/ops/tickets | apps/api/src/ops/buyer-ops.controller.ts | BuyerCsrfGuard | - |
| 38 | GET | /buyer/ops/tickets/:id | apps/api/src/ops/buyer-ops.controller.ts | - | - |
| 39 | POST | /buyer/ops/tickets/:id/reopen | apps/api/src/ops/buyer-ops.controller.ts | BuyerCsrfGuard | - |
| 40 | POST | /buyer/ops/tickets/:id/reply | apps/api/src/ops/buyer-ops.controller.ts | BuyerCsrfGuard | - |
| 41 | GET | /buyer/orders | apps/api/src/buyer/buyer-order-center.controller.ts | BuyerSessionGuard | - |
| 42 | POST | /buyer/orders | apps/api/src/buyer/buyer.controller.ts | BuyerSessionGuard, BuyerCsrfGuard, RateLimitGuard | - |
| 43 | GET | /buyer/orders/:orderNo/fulfillment | apps/api/src/buyer/buyer-fulfillment.controller.ts | - | - |
| 44 | POST | /buyer/orders/:orderNo/refund-requests | apps/api/src/refund/refund-buyer.controller.ts | BuyerSessionGuard, BuyerCsrfGuard, RateLimitGuard | - |
| 45 | GET | /buyer/refunds/:refundId | apps/api/src/refund/refund-buyer.controller.ts | BuyerSessionGuard | - |
| 46 | POST | /buyer/refunds/:refundId/cancel | apps/api/src/refund/refund-buyer.controller.ts | BuyerSessionGuard, BuyerCsrfGuard | - |
| 47 | GET | /buyer/session | apps/api/src/buyer/buyer.controller.ts | BuyerSessionGuard | - |
| 48 | POST | /buyer/session | apps/api/src/buyer/buyer.controller.ts | - | - |
| 49 | POST | /buyer/session/logout | apps/api/src/buyer/buyer.controller.ts | BuyerSessionGuard, BuyerCsrfGuard | - |
| 50 | POST | /buyer/session/rotate | apps/api/src/buyer/buyer.controller.ts | BuyerSessionGuard, BuyerCsrfGuard | - |
| 51 | POST | /carts/ | apps/api/src/cart/cart.controller.ts | - | - |
| 52 | GET | /carts/:cartId | apps/api/src/cart/cart.controller.ts | - | - |
| 53 | POST | /carts/:cartId/cancel | apps/api/src/cart/cart.controller.ts | - | - |
| 54 | GET | /carts/:cartId/checkout-input | apps/api/src/cart/cart.controller.ts | - | - |
| 55 | POST | /carts/:cartId/items | apps/api/src/cart/cart.controller.ts | - | - |
| 56 | DELETE | /carts/:cartId/items/:productId | apps/api/src/cart/cart.controller.ts | - | - |
| 57 | PATCH | /carts/:cartId/items/:productId | apps/api/src/cart/cart.controller.ts | - | - |
| 58 | GET | /files/ | apps/api/src/files/file.controller.ts | - | - |
| 59 | GET | /files/:id | apps/api/src/files/file.controller.ts | - | - |
| 60 | POST | /files/:id/confirm | apps/api/src/files/file.controller.ts | - | - |
| 61 | GET | /files/:id/download-url | apps/api/src/files/file.controller.ts | - | - |
| 62 | POST | /files/:id/rescan | apps/api/src/files/file.controller.ts | - | - |
| 63 | POST | /files/upload-intent | apps/api/src/files/file.controller.ts | - | - |
| 64 | GET | /health/live | apps/api/src/health/health.controller.ts | - | - |
| 65 | GET | /health/ready | apps/api/src/health/health.controller.ts | - | - |
| 66 | POST | /internal/payment-events/ | apps/api/src/payment-intake/payment-internal.controller.ts | - | - |
| 67 | POST | /internal/payment-events/worker/run-once | apps/api/src/payment-intake/runtime/recovery-runtime.controller.ts | - | - |
| 68 | POST | /internal/payment-events/worker/tick | apps/api/src/payment-intake/payment-internal.controller.ts | - | - |
| 69 | POST | /internal/payment-events/worker/treap | apps/api/src/payment-intake/payment-internal.controller.ts | - | - |
| 70 | POST | /merchant/account-lifecycle/:tenantId/:userId/legal-hold | apps/api/src/identity/account-lifecycle.controller.ts | - | - |
| 71 | POST | /merchant/account-lifecycle/:tenantId/:userId/legal-hold/release | apps/api/src/identity/account-lifecycle.controller.ts | - | - |
| 72 | POST | /merchant/account-lifecycle/close | apps/api/src/identity/account-lifecycle.controller.ts | - | - |
| 73 | POST | /merchant/account-lifecycle/closure-request | apps/api/src/identity/account-lifecycle.controller.ts | - | - |
| 74 | GET | /merchant/account-lifecycle/current | apps/api/src/identity/account-lifecycle.controller.ts | - | - |
| 75 | POST | /merchant/account-lifecycle/export-request | apps/api/src/identity/account-lifecycle.controller.ts | - | - |
| 76 | POST | /merchant/account-lifecycle/grace | apps/api/src/identity/account-lifecycle.controller.ts | - | - |
| 77 | POST | /merchant/account-lifecycle/verify | apps/api/src/identity/account-lifecycle.controller.ts | - | - |
| 78 | GET | /merchant/customers | apps/api/src/merchant/merchant.controller.ts | MerchantRoleGuard | MerchantPermission.READ |
| 79 | POST | /merchant/finance/approval-requests | apps/api/src/financial-ledger/governance/finance-governance.controller.ts | SessionGuard, MerchantRoleGuard | MerchantPermission.SETTLEMENT_REQUEST |
| 80 | GET | /merchant/fulfillment/orders | apps/api/src/fulfillment/fulfillment.controller.ts | - | - |
| 81 | POST | /merchant/fulfillment/orders | apps/api/src/fulfillment/fulfillment.controller.ts | - | - |
| 82 | GET | /merchant/fulfillment/orders/:orderNo | apps/api/src/fulfillment/fulfillment.controller.ts | - | - |
| 83 | GET | /merchant/fulfillment/orders/:orderNo/events | apps/api/src/fulfillment/fulfillment.controller.ts | - | - |
| 84 | POST | /merchant/fulfillment/orders/:orderNo/events | apps/api/src/fulfillment/fulfillment.controller.ts | - | - |
| 85 | GET | /merchant/fulfillment/service-profiles | apps/api/src/fulfillment/fulfillment.controller.ts | - | - |
| 86 | POST | /merchant/fulfillment/service-profiles | apps/api/src/fulfillment/fulfillment.controller.ts | - | - |
| 87 | GET | /merchant/identity/access-audit | apps/api/src/identity/merchant-identity.controller.ts | - | - |
| 88 | GET | /merchant/identity/binding | apps/api/src/identity/merchant-identity.controller.ts | - | - |
| 89 | GET | /merchant/identity/cases | apps/api/src/identity/merchant-identity.controller.ts | - | - |
| 90 | POST | /merchant/identity/cases | apps/api/src/identity/merchant-identity.controller.ts | - | - |
| 91 | GET | /merchant/identity/cases/:caseId/history | apps/api/src/identity/merchant-identity.controller.ts | - | - |
| 92 | POST | /merchant/identity/lifecycle/cases/:caseId/appeal | apps/api/src/identity/identity-lifecycle.controller.ts | - | - |
| 93 | POST | /merchant/identity/lifecycle/cases/:caseId/kyc-submission | apps/api/src/identity/identity-lifecycle.controller.ts | - | - |
| 94 | POST | /merchant/identity/lifecycle/objects | apps/api/src/identity/identity-lifecycle.controller.ts | - | - |
| 95 | POST | /merchant/identity/lifecycle/objects/delete-request | apps/api/src/identity/identity-lifecycle.controller.ts | - | - |
| 96 | POST | /merchant/identity/lifecycle/objects/download-request | apps/api/src/identity/identity-lifecycle.controller.ts | - | - |
| 97 | GET | /merchant/identity/lifecycle/payout-eligibility | apps/api/src/identity/identity-lifecycle.controller.ts | - | - |
| 98 | GET | /merchant/identity/lifecycle/review-policy | apps/api/src/identity/identity-lifecycle.controller.ts | - | - |
| 99 | GET | /merchant/identity/lifecycle/subjects | apps/api/src/identity/identity-lifecycle.controller.ts | - | - |
| 100 | POST | /merchant/identity/lifecycle/subjects | apps/api/src/identity/identity-lifecycle.controller.ts | - | - |
| 101 | POST | /merchant/identity/persons | apps/api/src/identity/merchant-identity.controller.ts | - | - |
| 102 | GET | /merchant/identity/relationships | apps/api/src/identity/merchant-identity.controller.ts | - | - |
| 103 | POST | /merchant/identity/relationships | apps/api/src/identity/merchant-identity.controller.ts | - | - |
| 104 | GET | /merchant/kyb/history | apps/api/src/identity/merchant-kyb.controller.ts | - | - |
| 105 | POST | /merchant/kyb/resubmit | apps/api/src/identity/merchant-kyb.controller.ts | - | - |
| 106 | GET | /merchant/kyb/status | apps/api/src/identity/merchant-kyb.controller.ts | - | - |
| 107 | POST | /merchant/kyb/submissions | apps/api/src/identity/merchant-kyb.controller.ts | - | - |
| 108 | POST | /merchant/kyb/supplement | apps/api/src/identity/merchant-kyb.controller.ts | - | - |
| 109 | POST | /merchant/onboarding/appeal | apps/api/src/merchant/onboarding.controller.ts | CsrfGuard | - |
| 110 | GET | /merchant/onboarding/capability | apps/api/src/merchant/onboarding.controller.ts | - | - |
| 111 | GET | /merchant/onboarding/csrf-token | apps/api/src/merchant/onboarding.controller.ts | - | - |
| 112 | PATCH | /merchant/onboarding/draft | apps/api/src/merchant/onboarding.controller.ts | CsrfGuard | - |
| 113 | GET | /merchant/onboarding/provider-status | apps/api/src/merchant/onboarding.controller.ts | - | - |
| 114 | POST | /merchant/onboarding/provider-status/:tenantId | apps/api/src/merchant/onboarding.controller.ts | PlatformGuard, CsrfGuard | - |
| 115 | POST | /merchant/onboarding/review/:tenantId | apps/api/src/merchant/onboarding.controller.ts | PlatformGuard, CsrfGuard | - |
| 116 | POST | /merchant/onboarding/submit | apps/api/src/merchant/onboarding.controller.ts | CsrfGuard | - |
| 117 | GET | /merchant/ops/disputes | apps/api/src/ops/merchant-ops.controller.ts | - | - |
| 118 | GET | /merchant/ops/disputes/:id | apps/api/src/ops/merchant-ops.controller.ts | - | - |
| 119 | POST | /merchant/ops/disputes/:id/respond | apps/api/src/ops/merchant-ops.controller.ts | - | - |
| 120 | GET | /merchant/ops/notifications | apps/api/src/ops/merchant-ops.controller.ts | - | - |
| 121 | POST | /merchant/ops/notifications/:id/read | apps/api/src/ops/merchant-ops.controller.ts | - | - |
| 122 | GET | /merchant/ops/notifications/unread | apps/api/src/ops/merchant-ops.controller.ts | - | - |
| 123 | GET | /merchant/ops/tickets | apps/api/src/ops/merchant-ops.controller.ts | - | - |
| 124 | POST | /merchant/ops/tickets | apps/api/src/ops/merchant-ops.controller.ts | - | - |
| 125 | GET | /merchant/ops/tickets/:id | apps/api/src/ops/merchant-ops.controller.ts | - | - |
| 126 | POST | /merchant/ops/tickets/:id/reopen | apps/api/src/ops/merchant-ops.controller.ts | - | - |
| 127 | POST | /merchant/ops/tickets/:id/reply | apps/api/src/ops/merchant-ops.controller.ts | - | - |
| 128 | GET | /merchant/overview | apps/api/src/merchant/merchant.controller.ts | MerchantRoleGuard | MerchantPermission.READ |
| 129 | GET | /merchant/profile | apps/api/src/merchant/merchant.controller.ts | MerchantRoleGuard | MerchantPermission.READ |
| 130 | PATCH | /merchant/profile | apps/api/src/merchant/merchant.controller.ts | MerchantRoleGuard | MerchantPermission.SETTINGS_MANAGE |
| 131 | GET | /merchant/provider-account/ | apps/api/src/providers/merchant-provider-account.controller.ts | - | - |
| 132 | POST | /merchant/provider-account/ | apps/api/src/providers/merchant-provider-account.controller.ts | MerchantRoleGuard | - |
| 133 | GET | /merchant/provider-account/binding | apps/api/src/providers/merchant-provider-account.controller.ts | - | - |
| 134 | POST | /merchant/provider-account/binding/activate | apps/api/src/providers/merchant-provider-account.controller.ts | MerchantRoleGuard | - |
| 135 | GET | /merchant/provider-account/capabilities | apps/api/src/providers/merchant-provider-account.controller.ts | - | - |
| 136 | GET | /merchant/refunds | apps/api/src/merchant/merchant-operations.controller.ts | MerchantRoleGuard | MerchantPermission.READ |
| 137 | POST | /merchant/refunds | apps/api/src/merchant/merchant-operations.controller.ts | MerchantRoleGuard | MerchantPermission.REFUND |
| 138 | GET | /merchant/refunds/:refundId | apps/api/src/merchant/merchant-operations.controller.ts | MerchantRoleGuard | MerchantPermission.READ |
| 139 | GET | /merchant/reports/ops/governance | apps/api/src/reporting/reporting.controller.ts | - | - |
| 140 | GET | /merchant/reports/overview | apps/api/src/reporting/reporting.controller.ts | - | - |
| 141 | GET | /merchant/reports/reports/overview | apps/api/src/reporting/reporting.controller.ts | - | - |
| 142 | GET | /merchant/review-status | apps/api/src/merchant/merchant-operations.controller.ts | MerchantRoleGuard | MerchantPermission.READ |
| 143 | GET | /merchant/settlement/applications | apps/api/src/settlement/settlement-center.controller.ts | MerchantRoleGuard | MerchantPermission.SETTLEMENT_READ |
| 144 | POST | /merchant/settlement/applications | apps/api/src/settlement/settlement-center.controller.ts | CsrfGuard, MerchantRoleGuard | MerchantPermission.SETTLEMENT_REQUEST |
| 145 | GET | /merchant/settlement/center | apps/api/src/settlement/settlement-center.controller.ts | MerchantRoleGuard | MerchantPermission.SETTLEMENT_READ |
| 146 | GET | /merchant/team/invitations | apps/api/src/merchant/merchant-team.controller.ts | MerchantRoleGuard | MerchantPermission.READ |
| 147 | POST | /merchant/team/invitations | apps/api/src/merchant/merchant-team.controller.ts | MerchantRoleGuard | MerchantPermission.MEMBER_MANAGE |
| 148 | PATCH | /merchant/team/invitations/:invitationId/cancel | apps/api/src/merchant/merchant-team.controller.ts | MerchantRoleGuard | MerchantPermission.MEMBER_MANAGE |
| 149 | POST | /merchant/team/invitations/:invitationId/resend | apps/api/src/merchant/merchant-team.controller.ts | MerchantRoleGuard | MerchantPermission.MEMBER_MANAGE |
| 150 | POST | /merchant/team/invitations/accept | apps/api/src/merchant/merchant-team.controller.ts | MerchantRoleGuard | MerchantPermission.READ |
| 151 | GET | /merchant/team/members | apps/api/src/merchant/merchant-team.controller.ts | MerchantRoleGuard | MerchantPermission.READ |
| 152 | PATCH | /merchant/team/members/:userId/remove | apps/api/src/merchant/merchant-team.controller.ts | MerchantRoleGuard | MerchantPermission.MEMBER_MANAGE |
| 153 | PATCH | /merchant/team/members/:userId/role | apps/api/src/merchant/merchant-team.controller.ts | MerchantRoleGuard | MerchantPermission.MEMBER_MANAGE |
| 154 | GET | /merchant/team/permissions | apps/api/src/merchant/merchant-team.controller.ts | MerchantRoleGuard | MerchantPermission.READ |
| 155 | GET | /merchant/transactions | apps/api/src/merchant/merchant-operations.controller.ts | MerchantRoleGuard | MerchantPermission.READ |
| 156 | GET | /orders/ | apps/api/src/order/order.controller.ts | MerchantRoleGuard | MerchantPermission.READ |
| 157 | POST | /orders/:orderId/refund-requests | apps/api/src/refund/refund-buyer.controller.ts | BuyerSessionGuard, BuyerCsrfGuard, RateLimitGuard | - |
| 158 | GET | /orders/:orderNo | apps/api/src/order/order.controller.ts | MerchantRoleGuard | MerchantPermission.READ |
| 159 | GET | /orders/page | apps/api/src/order/order.controller.ts | MerchantRoleGuard | MerchantPermission.READ |
| 160 | GET | /platform/audit | apps/api/src/platform/platform.controller.ts | - | - |
| 161 | POST | /platform/auth/login | apps/api/src/platform/platform-auth.controller.ts | RateLimitGuard | - |
| 162 | POST | /platform/auth/logout | apps/api/src/platform/platform-auth.controller.ts | PlatformGuard | - |
| 163 | GET | /platform/auth/me | apps/api/src/platform/platform-auth.controller.ts | PlatformGuard | - |
| 164 | POST | /platform/auth/mfa/confirm | apps/api/src/platform/platform-auth.controller.ts | PlatformGuard | - |
| 165 | POST | /platform/auth/mfa/enroll | apps/api/src/platform/platform-auth.controller.ts | PlatformGuard | - |
| 166 | POST | /platform/auth/mfa/recovery/:requestId/review | apps/api/src/platform/platform-auth.controller.ts | PlatformGuard | - |
| 167 | POST | /platform/auth/mfa/step-up/challenge | apps/api/src/platform/platform-auth.controller.ts | PlatformGuard | - |
| 168 | GET | /platform/dashboard | apps/api/src/platform/platform.controller.ts | - | - |
| 169 | GET | /platform/finance/approvals/:applicationId | apps/api/src/financial-ledger/governance/finance-governance.controller.ts | CommercialPlatformGuard | - |
| 170 | POST | /platform/finance/approvals/:applicationId/decide | apps/api/src/financial-ledger/governance/finance-governance.controller.ts | CommercialPlatformGuard | - |
| 171 | GET | /platform/finance/periods/:period | apps/api/src/financial-ledger/governance/finance-governance.controller.ts | CommercialPlatformGuard | - |
| 172 | POST | /platform/finance/periods/:period/lock | apps/api/src/financial-ledger/governance/finance-governance.controller.ts | CommercialPlatformGuard | - |
| 173 | GET | /platform/financial-observation | apps/api/src/financial-ledger/observation/financial-observation.controller.ts | - | - |
| 174 | GET | /platform/identity/cases | apps/api/src/identity/platform-identity.controller.ts | - | - |
| 175 | POST | /platform/identity/cases/:caseId/decision | apps/api/src/identity/platform-identity.controller.ts | - | - |
| 176 | GET | /platform/identity/cases/:caseId/history | apps/api/src/identity/platform-identity.controller.ts | - | - |
| 177 | GET | /platform/ledger | apps/api/src/platform/platform-operations.controller.ts | - | - |
| 178 | GET | /platform/ledger/projection | apps/api/src/platform/platform-operations.controller.ts | - | - |
| 179 | GET | /platform/merchant-reviews | apps/api/src/platform/platform-operations.controller.ts | - | - |
| 180 | POST | /platform/merchant-reviews/:tenantId/decide | apps/api/src/platform/platform-operations.controller.ts | - | - |
| 181 | GET | /platform/merchants | apps/api/src/platform/platform.controller.ts | - | - |
| 182 | GET | /platform/merchants/:id | apps/api/src/platform/platform.controller.ts | - | - |
| 183 | POST | /platform/merchants/:id/status | apps/api/src/platform/platform.controller.ts | - | - |
| 184 | GET | /platform/ops/audit | apps/api/src/ops/platform-ops.controller.ts | - | - |
| 185 | GET | /platform/ops/disputes | apps/api/src/ops/platform-ops.controller.ts | - | - |
| 186 | GET | /platform/ops/disputes/:id | apps/api/src/ops/platform-ops.controller.ts | - | - |
| 187 | POST | /platform/ops/disputes/:id/close | apps/api/src/ops/platform-ops.controller.ts | - | - |
| 188 | POST | /platform/ops/disputes/:id/link-tenant | apps/api/src/ops/platform-ops.controller.ts | - | - |
| 189 | POST | /platform/ops/disputes/:id/request-evidence | apps/api/src/ops/platform-ops.controller.ts | - | - |
| 190 | POST | /platform/ops/disputes/:id/resolve | apps/api/src/ops/platform-ops.controller.ts | - | - |
| 191 | POST | /platform/ops/disputes/:id/under-review | apps/api/src/ops/platform-ops.controller.ts | - | - |
| 192 | GET | /platform/ops/notifications | apps/api/src/ops/platform-ops.controller.ts | - | - |
| 193 | POST | /platform/ops/notifications/:id/read | apps/api/src/ops/platform-ops.controller.ts | - | - |
| 194 | GET | /platform/ops/notifications/unread | apps/api/src/ops/platform-ops.controller.ts | - | - |
| 195 | GET | /platform/ops/outbox | apps/api/src/ops/platform-ops.controller.ts | - | - |
| 196 | POST | /platform/ops/outbox/:id/retry | apps/api/src/ops/platform-ops.controller.ts | - | - |
| 197 | POST | /platform/ops/outbox/relay | apps/api/src/ops/platform-ops.controller.ts | - | - |
| 198 | GET | /platform/ops/roles | apps/api/src/ops/platform-ops.controller.ts | - | - |
| 199 | GET | /platform/ops/settings | apps/api/src/ops/platform-ops.controller.ts | - | - |
| 200 | PUT | /platform/ops/settings/:key | apps/api/src/ops/platform-ops.controller.ts | - | - |
| 201 | GET | /platform/ops/tickets | apps/api/src/ops/platform-ops.controller.ts | - | - |
| 202 | GET | /platform/ops/tickets/:id | apps/api/src/ops/platform-ops.controller.ts | - | - |
| 203 | POST | /platform/ops/tickets/:id/assign | apps/api/src/ops/platform-ops.controller.ts | - | - |
| 204 | POST | /platform/ops/tickets/:id/close | apps/api/src/ops/platform-ops.controller.ts | - | - |
| 205 | POST | /platform/ops/tickets/:id/reopen | apps/api/src/ops/platform-ops.controller.ts | - | - |
| 206 | POST | /platform/ops/tickets/:id/reply | apps/api/src/ops/platform-ops.controller.ts | - | - |
| 207 | POST | /platform/ops/tickets/:id/resolve | apps/api/src/ops/platform-ops.controller.ts | - | - |
| 208 | POST | /platform/ops/tickets/:id/start | apps/api/src/ops/platform-ops.controller.ts | - | - |
| 209 | GET | /platform/ops/users | apps/api/src/ops/platform-ops.controller.ts | - | - |
| 210 | POST | /platform/ops/users/:id/role | apps/api/src/ops/platform-ops.controller.ts | - | - |
| 211 | POST | /platform/ops/users/:id/status | apps/api/src/ops/platform-ops.controller.ts | - | - |
| 212 | GET | /platform/orders | apps/api/src/platform/platform.controller.ts | - | - |
| 213 | GET | /platform/orders/:orderNo/detail | apps/api/src/platform/platform-operations.controller.ts | - | - |
| 214 | GET | /platform/products | apps/api/src/platform/platform.controller.ts | - | - |
| 215 | GET | /platform/reconciliation | apps/api/src/financial-ledger/observation/financial-observation.controller.ts | - | - |
| 216 | GET | /platform/refunds/ | apps/api/src/refund/platform-refund.controller.ts | - | - |
| 217 | POST | /platform/refunds/:refundId/decision | apps/api/src/refund/platform-refund.controller.ts | - | - |
| 218 | POST | /platform/refunds/:refundId/resolve-unknown | apps/api/src/refund/platform-refund.controller.ts | - | - |
| 219 | GET | /platform/refunds/:refundId/result | apps/api/src/refund/platform-refund.controller.ts | - | - |
| 220 | POST | /platform/refunds/:refundId/review | apps/api/src/refund/platform-refund.controller.ts | - | - |
| 221 | POST | /platform/refunds/:refundId/submit | apps/api/src/refund/platform-refund.controller.ts | - | - |
| 222 | GET | /platform/risk | apps/api/src/platform/platform-operations.controller.ts | - | - |
| 223 | GET | /platform/stores | apps/api/src/platform/platform.controller.ts | - | - |
| 224 | GET | /products/ | apps/api/src/product/product.controller.ts | MerchantRoleGuard | MerchantPermission.READ |
| 225 | POST | /products/ | apps/api/src/product/product.controller.ts | MerchantRoleGuard | MerchantPermission.CREATE |
| 226 | DELETE | /products/:id | apps/api/src/product/product.controller.ts | MerchantRoleGuard | MerchantPermission.DELETE |
| 227 | GET | /products/:id | apps/api/src/product/product.controller.ts | MerchantRoleGuard | MerchantPermission.READ |
| 228 | PATCH | /products/:id | apps/api/src/product/product.controller.ts | MerchantRoleGuard | MerchantPermission.UPDATE |
| 229 | PATCH | /products/:id/status | apps/api/src/product/product.controller.ts | MerchantRoleGuard | MerchantPermission.PUBLISH |
| 230 | POST | /provider-webhooks/:providerId | apps/api/src/providers/provider-webhook.controller.ts | - | - |
| 231 | POST | /public/orders | apps/api/src/order/public-order.controller.ts | RateLimitGuard | - |
| 232 | POST | /public/orders/:orderNo/cancel | apps/api/src/order/public-order.controller.ts | RateLimitGuard | - |
| 233 | POST | /public/orders/:orderNo/download-url | apps/api/src/order/public-order.controller.ts | RateLimitGuard | - |
| 234 | POST | /public/orders/:orderNo/pay | apps/api/src/order/public-order.controller.ts | RateLimitGuard | - |
| 235 | POST | /public/orders/:orderNo/query | apps/api/src/order/public-order.controller.ts | RateLimitGuard | - |
| 236 | GET | /public/stores/:slug | apps/api/src/order/public-order.controller.ts | - | - |
| 237 | GET | /public/stores/:slug/products | apps/api/src/order/public-order.controller.ts | - | - |
| 238 | GET | /public/stores/:slug/products/:id | apps/api/src/order/public-order.controller.ts | - | - |
| 239 | GET | /public/websites/:slug | apps/api/src/website/public-website.controller.ts | - | - |
| 240 | GET | /public/websites/:slug/images/:fileId | apps/api/src/website/public-website.controller.ts | - | - |
| 241 | POST | /quotes/ | apps/api/src/quote/quote.controller.ts | SessionGuard | - |
| 242 | POST | /quotes/:quoteId/access/revoke | apps/api/src/quote/quote.controller.ts | SessionGuard | - |
| 243 | POST | /quotes/:quoteId/consume | apps/api/src/quote/quote.controller.ts | SessionGuard | - |
| 244 | GET | /quotes/:quoteId/history | apps/api/src/quote/quote.controller.ts | - | - |
| 245 | GET | /store/ | apps/api/src/store/store.controller.ts | MerchantRoleGuard | MerchantPermission.READ |
| 246 | POST | /store/ | apps/api/src/store/store.controller.ts | MerchantRoleGuard | MerchantPermission.SETTINGS_MANAGE |
| 247 | PATCH | /store/:id | apps/api/src/store/store.controller.ts | MerchantRoleGuard | MerchantPermission.SETTINGS_MANAGE |
| 248 | POST | /store/:id/pause | apps/api/src/store/store.controller.ts | MerchantRoleGuard | MerchantPermission.SETTINGS_MANAGE |
| 249 | POST | /store/:id/publish | apps/api/src/store/store.controller.ts | MerchantRoleGuard | MerchantPermission.SETTINGS_MANAGE |
| 250 | POST | /store/:id/resume | apps/api/src/store/store.controller.ts | MerchantRoleGuard | MerchantPermission.SETTINGS_MANAGE |
| 251 | GET | /website/ | apps/api/src/website/website.controller.ts | - | - |
| 252 | POST | /website/ | apps/api/src/website/website.controller.ts | - | - |
| 253 | PATCH | /website/:websiteId | apps/api/src/website/website.controller.ts | - | - |
| 254 | GET | /website/:websiteId/pages | apps/api/src/website/website.controller.ts | - | - |
| 255 | POST | /website/:websiteId/pages | apps/api/src/website/website.controller.ts | - | - |
| 256 | POST | /website/:websiteId/pages/reorder | apps/api/src/website/website.controller.ts | - | - |
| 257 | GET | /website/:websiteId/publish | apps/api/src/website/website.controller.ts | - | - |
| 258 | POST | /website/:websiteId/publish | apps/api/src/website/website.controller.ts | - | - |
| 259 | GET | /website/:websiteId/releases | apps/api/src/website/website.controller.ts | - | - |
| 260 | POST | /website/:websiteId/rollback | apps/api/src/website/website.controller.ts | - | - |
| 261 | GET | /website/:websiteId/settings | apps/api/src/website/website.controller.ts | - | - |
| 262 | PATCH | /website/:websiteId/settings | apps/api/src/website/website.controller.ts | - | - |
| 263 | GET | /website/:websiteId/template/export | apps/api/src/website/website.controller.ts | - | - |
| 264 | POST | /website/:websiteId/template/import | apps/api/src/website/website.controller.ts | - | - |
| 265 | POST | /website/:websiteId/unpublish | apps/api/src/website/website.controller.ts | - | - |
| 266 | DELETE | /website/pages/:pageId | apps/api/src/website/website.controller.ts | - | - |
| 267 | GET | /website/pages/:pageId | apps/api/src/website/website.controller.ts | - | - |
| 268 | PATCH | /website/pages/:pageId | apps/api/src/website/website.controller.ts | - | - |
| 269 | PATCH | /website/pages/:pageId/draft | apps/api/src/website/website.controller.ts | - | - |
| 270 | POST | /website/pages/:pageId/home | apps/api/src/website/website.controller.ts | - | - |
| 271 | GET | /website/templates | apps/api/src/website/website.controller.ts | - | - |
| 272 | POST | /website/templates | apps/api/src/website/website.controller.ts | - | - |
| 273 | GET | /website/templates/:templateId | apps/api/src/website/website.controller.ts | - | - |
| 274 | POST | /website/templates/:templateId/import | apps/api/src/website/website.controller.ts | - | - |
| 275 | GET | /website/templates/gallery | apps/api/src/website/website.controller.ts | - | - |
| 276 | GET | /website/theme-presets | apps/api/src/website/website.controller.ts | - | - |

## 4. DTO、数据结构与状态机

- `evidence/dto_classes_raw.json`：132 个类级抽取记录，包含测试辅助 Fake 类；不得直接等同正式 DTO 数。
- `evidence/DTO_FIELD_DICTIONARY.csv`：1,911 行字段级字典，含类型、必填、可空、敏感标记、只读、数据库字段、API 字段、权威来源、证据等级。
- `generated-types/dto-types.ts`：85 个 TypeScript 接口，供前端参考；不替代后端运行时校验。
- `evidence/error_codes_raw.json`：shared 18 + API 81，去重 90 个错误码。
- 业务状态机完整表见 `BUSINESS_WORKFLOW_AND_STATE_MACHINE.md`；权威来源包括冻结 PAY-SM、`refund.state-machine.ts`、`fulfillment.state-machine.ts`、`account-lifecycle.ts`、`ops.constants.ts`、`approval-and-period-lock.ts`。

## 5. PostgreSQL 表、Migration 与 RLS

当前源码静态提取表数 126。审计基线 `docs/audit/full-platform-function-asset-audit/01_EXECUTIVE_SUMMARY.md` 曾记录 113 表 / 44 Up+44 Down Migration / 74 RLS Policy+FORCE RLS；差异来自不同提取口径与后续源码增量，本文件以当前 `sql_tables_raw.json` 为表清单，以审计文件为 RLS 静态证据来源，不把静态数量升级为运行态 PASS。

### 5.1 表清单（按 Migration 文件分组）

| Migration 文件 | 表数 | 表名（列数） |
| --- | ---: | --- |
| infrastructure/db/0001_auth_tenant.sql | 5 | app_session(7); app_user(5); membership(5); merchant_profile(5); tenant(6) |
| infrastructure/db/0002_store.sql | 1 | store(11) |
| infrastructure/db/0003_file_object.sql | 1 | file_object(14) |
| infrastructure/db/0004_product.sql | 1 | product(22) |
| infrastructure/db/0005_file_scan_security.sql | 1 | scan_result(14) |
| infrastructure/db/0006_orders_delivery.sql | 5 | customer_order(20); delivery_entitlement(15); order_access(5); order_item(17); public_store_index(5) |
| infrastructure/db/0007_platform_admin.sql | 3 | platform_audit_log(9); platform_role(6); platform_session(6) |
| infrastructure/db/0011_website_builder.sql | 7 | public_website_index(6); website(13); website_page(16); website_publish(11); website_release(15); website_theme(10); website_version(17) |
| infrastructure/db/0013_quote_fee.sql | 7 | approved_currency(4); fee_line(14); fee_policy_global(9); fee_policy_region(10); quote(42); quote_access(10); quote_order_binding(10) |
| infrastructure/db/0014_cart.sql | 2 | cart(15); cart_item(27) |
| infrastructure/db/0016_buyer_session.sql | 3 | buyer_audit_log(9); buyer_claim_rate(7); buyer_session(17) |
| infrastructure/db/0017_buyer_identity.sql | 2 | buyer_identity_link(8); claim_token(18) |
| infrastructure/db/0018_quote_line.sql | 1 | quote_line(28) |
| infrastructure/db/0019_checkout_attempt.sql | 1 | checkout_attempt(26) |
| infrastructure/db/0020_guest_order_trust_anchor.sql | 1 | guest_order_trust_anchor(35) |
| infrastructure/db/0021_order_fulfillment_bridge.sql | 1 | order_fulfillment_bridge(28) |
| infrastructure/db/0023_payment_event_intake.sql | 10 | alert_outbox(23); event_conflict_record(11); operation_attempt(14); operation_control(10); payment_operation(17); payment_state(9); payment_state_transition_audit(16); provider_event_inbox(14); recovery_audit(13); worker_task(19) |
| infrastructure/db/0024_financial_ledger.sql | 14 | account_mapping_policy(16); financial_account(16); financial_audit_log(14); financial_event(24); financial_event_state_transition(10); financial_idempotency(9); financial_observation(12); financial_operation(13); financial_reversal_state(16); journal(13); journal_line(15); ledger_recovery_task(13); reconciliation_case(16); settlement_report_batch(9) |
| infrastructure/db/0025_refund_lifecycle.sql | 6 | entitlement_revoke_task(17); refund_allowed_transition(4); refund_audit_log(15); refund_evidence_identity(8); refund_request(47); refund_status_transition(16) |
| infrastructure/db/0026_commercial_v1_operations.sql | 1 | merchant_review(8) |
| infrastructure/db/0027_mock_order_binding.sql | 1 | order_settlement_evidence_binding(51) |
| infrastructure/db/0028_identity_persistence.sql | 10 | identity_access_audit(13); identity_case(14); identity_decision(12); identity_encrypted_object(27); identity_entity(14); identity_evidence(17); identity_kyb_submission(17); identity_person(11); identity_person_relationship(19); identity_review_history(13) |
| infrastructure/db/0030_auth_onboarding_security.sql | 9 | auth_security_event(11); email_verification_token(7); merchant_onboarding(10); merchant_onboarding_event(9); mfa_enrollment(9); mfa_recovery_code(5); password_reset_token(6); product_category_policy(6); provider_onboarding_status(6) |
| infrastructure/db/0031_ops_outbox_persistence.sql | 1 | ops_outbox_entry(16) |
| infrastructure/db/0032_phase7_ops_lifecycle_persistence.sql | 8 | account_lifecycle(12); account_lifecycle_audit(10); ops_audit_entry(10); ops_dispute(12); ops_dispute_evidence(7); ops_notification(9); ops_ticket(10); ops_ticket_reply(6) |
| infrastructure/db/0034_phase9_mfa_recovery_request.sql | 1 | mfa_recovery_request(12) |
| infrastructure/db/0035_ops_idempotency.sql | 1 | ops_idempotency_request(11) |
| infrastructure/db/0036_phase11_provider_foundation.sql | 4 | merchant_provider_binding(16); provider_merchant_account(22); provider_transaction_binding(9); provider_webhook_event(14) |
| infrastructure/db/0037_phase13_merchant_rbac_settlement.sql | 2 | merchant_permission_audit(9); settlement_application(12) |
| infrastructure/db/0038_phase13_reporting_governance.sql | 1 | reporting_metric_snapshot(12) |
| infrastructure/db/0039_phase13_w3_template_registry.sql | 1 | website_template(15) |
| infrastructure/db/0042_phase17_buyer_cart_access.sql | 1 | buyer_cart_access(4) |
| infrastructure/db/0043_phase20_core_persistence_and_buyer_commerce.sql | 4 | merchant_entity_binding(11); service_order(12); service_order_event(12); service_profile(8) |
| infrastructure/db/postgres_migration_ledger_control.sql | 3 | gcos_migration_applied(8); gcos_migration_attempt(15); gcos_migration_sha_registry(7) |
| infrastructure/db/postgres_migration_ledger_control_v2.sql | 4 | gcos_migration_applied_v2(10); gcos_migration_attempt_v2(18); gcos_migration_current_v2(8); gcos_migration_registry_v2(7) |
| infrastructure/db/postgres_migration_ledger_control_v2_baseline_extension.sql | 2 | gcos_migration_baseline_restore_audit_v2(7); gcos_migration_baseline_v2(8) |

### 5.2 Migration 与 RLS 状态

- 0028/0042/0043 未执行、未登记；Phase24 `PHASE24_MIGRATION_DEPENDENCY_AUDIT.md` 为只读证据。
- 0043 文件 SHA-256：`fec919d2f43b8d409dcdd304412e72b2fa79d71cceb7f3ea8b6e024699f61fac`，未修改。
- 应用角色 `gcos_app`：无 superuser、无 bypass RLS；租户读取通过 `withTenant()` + `SET LOCAL app.tenant_id`。
- 受控 DEFINER 函数用于公开/受限读者，包括 `gcos_guest_order_trust_anchor_lookup`、`gcos_refund_list_by_tenant`、`gcos_platform_resolve_session` 等；公开投影不得暴露 draft/internal ID。
- 本任务未连接生产数据库、未执行 Migration、未验证 RLS 运行态。

## 6. Repository、Adapter 与实现模式差异

| 能力 | 源码/Adapter 状态 | 默认模式 | 隔离运行态证据 | 前端必须如何表述 |
| --- | --- | --- | --- | --- |
| Merchant/Store/Product/Order | PG Repository + RLS | postgres | Phase24 隔离 PG16 读写 | 可显示事实，仍不得称商业发布 |
| Payment Intake | Mock payment fact + Provider adapter 骨架 | mock（隔离开启） | Mock 支付 200/201 | 必须显示 MOCK_ONLY |
| Refund | 状态机 + DEFINER reader | postgres | 申请 422，读取可用 | 不得放宽权威证据链 |
| Delivery Entitlement | PG 实表 + 下载授权 | postgres | entitlement/download PASS | 凭据有时效 |
| Fulfillment（服务履约） | Repository/Adapter 源码存在 | memory | BLOCKED_MIGRATION_0043 | 空数组不等于完成 |
| MerchantEntityBinding | Repository/Adapter 源码存在 | memory | 未 cutover | 不得显示真实主体绑定 |
| Ops Ticket / Dispute | create/list + 部分 PG adapter | memory | 创建/列表/重启读取链路 200，完整状态机未验 | 不得显示完整闭环 |
| Outbox / Notification | Outbox + NOOP/模拟投递 | memory（隔离可 postgres） | 投递多为 NOOP | 不得显示真实送达 |
| AccountLifecycle | 状态机 + repository | memory | 未 cutover | 导出/关闭不是真实全量删除 |
| TeamInvitation | append-only events 到 ops_idempotency_request | 新增持久化路径 | Phase24 重启后 invitations/members PASS | 通知仍非真实邮件 |
| FinanceApproval / PeriodLock | append-only events + 领域状态机 | 新增持久化路径 | Phase24 重启后 approval/period_state PASS | 无 Ledger 写入、无资金移动 |
| ClamAV / File Scan | 扫描抽象/表结构存在 | 无真实扫描环境 | BLOCKED_EXTERNAL | 不得把 Mock 扫描显示为 clean |
| Risk / SLA | 领域函数与测试存在 | 无公开持久化 API | 未形成运行态闭环 | 只展示 API 返回事实 |

非法 persistence mode 一律 fail-closed；在线 cutover 需另行授权；禁止非原子双写冒充原子。

## 7. 冻结边界与校验值

```text
apps/api/src/auth/session.guard.ts        ae4ce7cd4bcafe66d7ce6d83c09a3f26cab921f66c2795a3f40a00bc7034d7de
apps/api/src/platform/platform.guard.ts   1f2cf6c27ef6fe056f58c3d90e1d2c96f6cdf727170be782e8d34a19bcaa2b81
packages/contracts/src/payment-state-machine.ts b2eb4b063146dd3f9996a42c51c0bed92aa5587ded42eb09417d71625b09b5d9
infrastructure/db/0043_phase20_core_persistence_and_buyer_commerce.sql fec919d2f43b8d409dcdd304412e72b2fa79d71cceb7f3ea8b6e024699f61fac
```

## 8. 结论

```text
BACKEND_SOURCE_INVENTORY: SOURCE_EXTRACTED_RUNTIME_UNVERIFIED
API_CONTRACT: 276_OPERATIONS_247_PATHS
DATABASE_TABLES: 126_SOURCE_EXTRACTED
RLS_EVIDENCE: STATIC_AUDIT_ONLY
MIGRATION_EXECUTION: NOT_AUTHORIZED
PRODUCTION_CONNECTION: NOT_PERFORMED
```
