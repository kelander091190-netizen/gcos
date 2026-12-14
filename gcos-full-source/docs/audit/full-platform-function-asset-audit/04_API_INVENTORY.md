# 04 API 资产清单

本节由源码装饰器静态解析生成，覆盖 `apps/api/src/**/*.controller.ts` 的全部 `@Get/@Post/@Put/@Patch/@Delete`。"前端接入"仅表示在 `apps/web/src/lib/**` 中发现同形路径字面量；未匹配不等于绝对不可达，管理/内部调用需结合页面与服务端调用复核。

## 1. 汇总

| 项目 | 数量 |
|---|---:|
| API 路由 | 256 |
| GET | 109 |
| POST | 131 |
| PATCH | 11 |
| DELETE | 4 |
| PUT | 1 |
| 有 Nest Guard | 244 |
| 无 Nest Guard | 12 |
| 前端 lib 字面量静态匹配 | 179 |

## 2. 无 Nest Guard 的 12 条路由

这些路由并非一律"无保护"：公开浏览、健康检查、buyer session、内部 payment event token、Provider webhook 契约均有各自的业务层校验路径；但必须单独复核其鉴权/验签真实性，尤其 Provider webhook 不能冒充真实验签。

| 方法 | 路径 | Controller | 备注 |
|---|---|---|---|
| POST | `/buyer/session` | BuyerController | — |
| GET | `/health/live` | HealthController | — |
| GET | `/health/ready` | HealthController | — |
| GET | `/public/stores/:slug` | PublicOrderController | — |
| POST | `/internal/payment-events/` | PaymentInternalController | — |
| POST | `/internal/payment-events/worker/tick` | PaymentInternalController | — |
| POST | `/internal/payment-events/worker/treap` | PaymentInternalController | — |
| POST | `/internal/payment-events/worker/run-once` | RecoveryRuntimeController | — |
| POST | `/provider-webhooks/:providerId` | ProviderWebhookController | — |
| GET | `/quotes/:quoteId/history` | QuoteController | — |
| GET | `/public/websites/:slug` | PublicWebsiteController | — |
| GET | `/public/websites/:slug/images/:fileId` | PublicWebsiteController | — |

## 3. 全部 API 路由

| # | 方法 | 路径 | Controller | Service | 认证 Guard | 权限/限流装饰器 | 前端接入 | 源码 |
|---:|---|---|---|---|---|---|---|---|
| 1 | POST | `/auth/email-verification/request` | AccountSecurityController | `—` | RateLimitGuard | RateLimit({
    name: 'auth-email-verify-request',
    limit: 5,
    windowMs: 15 * 60 * 1000,
    dimensions: ['ip', 'principal', 'endpoint'],
    failClosed: true,
  }), RateLimit | 未静态匹配 | `apps/api/src/auth/account-security.controller.ts:71` |
| 2 | POST | `/auth/email-verification/confirm` | AccountSecurityController | `—` | RateLimitGuard | RateLimit({
    name: 'auth-email-verify-confirm',
    limit: 10,
    windowMs: 15 * 60 * 1000,
    dimensions: ['ip', 'endpoint'],
    failClosed: true,
  }), RateLimit | 未静态匹配 | `apps/api/src/auth/account-security.controller.ts:89` |
| 3 | POST | `/auth/password-reset/request` | AccountSecurityController | `—` | RateLimitGuard | RateLimit({
    name: 'auth-password-reset-request',
    limit: 5,
    windowMs: 15 * 60 * 1000,
    dimensions: ['ip', 'principal', 'endpoint'],
    failClosed: true,
  }), RateLimit | 未静态匹配 | `apps/api/src/auth/account-security.controller.ts:107` |
| 4 | POST | `/auth/password-reset/confirm` | AccountSecurityController | `—` | RateLimitGuard, SessionGuard | RateLimit({
    name: 'auth-password-reset-confirm',
    limit: 10,
    windowMs: 15 * 60 * 1000,
    dimensions: ['ip', 'endpoint'],
    failClosed: true,
  }) | 未静态匹配 | `apps/api/src/auth/account-security.controller.ts:125` |
| 5 | POST | `/auth/mfa/enroll` | AccountSecurityController | `—` | SessionGuard, RateLimitGuard | RateLimit({
    name: 'auth-mfa-confirm',
    limit: 10,
    windowMs: 15 * 60 * 1000,
    dimensions: ['ip', 'endpoint'],
    failClosed: true,
  }) | 未静态匹配 | `apps/api/src/auth/account-security.controller.ts:143` |
| 6 | POST | `/auth/mfa/confirm` | AccountSecurityController | `—` | SessionGuard, RateLimitGuard | RateLimit({
    name: 'auth-mfa-confirm',
    limit: 10,
    windowMs: 15 * 60 * 1000,
    dimensions: ['ip', 'endpoint'],
    failClosed: true,
  }), RateLimit | 未静态匹配 | `apps/api/src/auth/account-security.controller.ts:151` |
| 7 | POST | `/auth/mfa/unbind` | AccountSecurityController | `—` | SessionGuard, RateLimitGuard | RateLimit({
    name: 'auth-mfa-unbind',
    limit: 5,
    windowMs: 15 * 60 * 1000,
    dimensions: ['ip', 'principal', 'endpoint'],
    failClosed: true,
  }), RateLimit | 未静态匹配 | `apps/api/src/auth/account-security.controller.ts:169` |
| 8 | POST | `/auth/mfa/step-up/challenge` | AccountSecurityController | `—` | SessionGuard, RateLimitGuard | RateLimit({
    name: 'auth-mfa-step-up-challenge',
    limit: 10,
    windowMs: 15 * 60 * 1000,
    dimensions: ['ip', 'principal', 'endpoint'],
    failClosed: true,
  }) | 未静态匹配 | `apps/api/src/auth/account-security.controller.ts:192` |
| 9 | POST | `/auth/mfa/recovery/request` | AccountSecurityController | `—` | RateLimitGuard | RateLimit({
    name: 'auth-mfa-recovery-request',
    limit: 3,
    windowMs: 60 * 60 * 1000,
    dimensions: ['ip', 'endpoint'],
    failClosed: true,
  }), RateLimit | 未静态匹配 | `apps/api/src/auth/account-security.controller.ts:227` |
| 10 | POST | `/auth/mfa/recovery/complete` | AccountSecurityController | `—` | SessionGuard, RateLimitGuard | RateLimit({
    name: 'auth-mfa-recovery-complete',
    limit: 5,
    windowMs: 15 * 60 * 1000,
    dimensions: ['ip', 'principal', 'endpoint'],
    failClosed: true,
  }) | 未静态匹配 | `apps/api/src/auth/account-security.controller.ts:249` |
| 11 | POST | `/auth/sessions/revoke-all` | AccountSecurityController | `—` | SessionGuard | — | 未静态匹配 | `apps/api/src/auth/account-security.controller.ts:274` |
| 12 | POST | `/auth/register` | AuthController | `—` | RateLimitGuard | RateLimit({
    name: 'auth-register',
    limit: 10,
    windowMs: 60 * 60 * 1000,
    dimensions: ['ip', 'principal', 'endpoint'],
    failClosed: true,
  }), RateLimit | 有 | `apps/api/src/auth/auth.controller.ts:27` |
| 13 | POST | `/auth/login` | AuthController | `—` | RateLimitGuard, SessionGuard | RateLimit({
    name: 'auth-login',
    limit: 5,
    windowMs: 15 * 60 * 1000,
    dimensions: ['ip', 'principal', 'endpoint'],
    failClosed: true,
  }) | 有 | `apps/api/src/auth/auth.controller.ts:47` |
| 14 | POST | `/auth/logout` | AuthController | `—` | SessionGuard | — | 有 | `apps/api/src/auth/auth.controller.ts:67` |
| 15 | GET | `/auth/me` | AuthController | `—` | SessionGuard | — | 有 | `apps/api/src/auth/auth.controller.ts:76` |
| 16 | POST | `/buyer/carts/prepare` | BuyerCartController | `—` | BuyerSessionGuard, BuyerCsrfGuard, RateLimitGuard | RateLimit(BUYER_CART_PREPARE_RATE_LIMIT) | 有 | `apps/api/src/buyer/buyer-cart.controller.ts:29` |
| 17 | GET | `/buyer/orders` | BuyerOrderCenterController | `—` | BuyerSessionGuard | — | 有 | `apps/api/src/buyer/buyer-order-center.controller.ts:13` |
| 18 | GET | `/buyer/carts/:cartId` | BuyerScopedCartController | `—` | BuyerSessionGuard | — | 有 | `apps/api/src/buyer/buyer-scoped-cart.controller.ts:62` |
| 19 | POST | `/buyer/carts/:cartId/items` | BuyerScopedCartController | `—` | BuyerSessionGuard, BuyerCsrfGuard, RateLimitGuard | RateLimit(BUYER_SCOPED_CART_MUTATE_RATE_LIMIT) | 有 | `apps/api/src/buyer/buyer-scoped-cart.controller.ts:75` |
| 20 | PATCH | `/buyer/carts/:cartId/items/:productId` | BuyerScopedCartController | `—` | BuyerSessionGuard, BuyerCsrfGuard, RateLimitGuard | RateLimit(BUYER_SCOPED_CART_MUTATE_RATE_LIMIT) | 有 | `apps/api/src/buyer/buyer-scoped-cart.controller.ts:93` |
| 21 | DELETE | `/buyer/carts/:cartId/items/:productId` | BuyerScopedCartController | `—` | BuyerSessionGuard, BuyerCsrfGuard, RateLimitGuard | RateLimit(BUYER_SCOPED_CART_MUTATE_RATE_LIMIT) | 有 | `apps/api/src/buyer/buyer-scoped-cart.controller.ts:111` |
| 22 | POST | `/buyer/carts/:cartId/cancel` | BuyerScopedCartController | `—` | BuyerSessionGuard, BuyerCsrfGuard, RateLimitGuard | RateLimit(BUYER_SCOPED_CART_MUTATE_RATE_LIMIT) | 有 | `apps/api/src/buyer/buyer-scoped-cart.controller.ts:133` |
| 23 | POST | `/buyer/session` | BuyerController | `—` | 无 Nest Guard（公开/内部契约，需按机制复核） | — | 有 | `apps/api/src/buyer/buyer.controller.ts:52` |
| 24 | POST | `/buyer/orders` | BuyerController | `—` | BuyerSessionGuard, BuyerCsrfGuard, RateLimitGuard | RateLimit(BUYER_ORDER_CREATE_RATE_LIMIT) | 有 | `apps/api/src/buyer/buyer.controller.ts:74` |
| 25 | POST | `/buyer/checkout` | BuyerController | `—` | BuyerSessionGuard, BuyerCsrfGuard, RateLimitGuard | RateLimit(BUYER_CHECKOUT_RATE_LIMIT) | 有 | `apps/api/src/buyer/buyer.controller.ts:111` |
| 26 | GET | `/buyer/session` | BuyerController | `—` | BuyerSessionGuard, BuyerCsrfGuard | — | 有 | `apps/api/src/buyer/buyer.controller.ts:146` |
| 27 | POST | `/buyer/session/logout` | BuyerController | `—` | BuyerSessionGuard, BuyerCsrfGuard | — | 未静态匹配 | `apps/api/src/buyer/buyer.controller.ts:158` |
| 28 | POST | `/buyer/session/rotate` | BuyerController | `—` | BuyerSessionGuard, BuyerCsrfGuard | — | 未静态匹配 | `apps/api/src/buyer/buyer.controller.ts:174` |
| 29 | POST | `/buyer/claim/request` | BuyerController | `—` | BuyerSessionGuard, BuyerCsrfGuard, RateLimitGuard | RateLimit(BUYER_CLAIM_REQUEST_RATE_LIMIT) | 未静态匹配 | `apps/api/src/buyer/buyer.controller.ts:197` |
| 30 | POST | `/buyer/claim/:orderNo/confirm` | BuyerController | `—` | BuyerSessionGuard, SessionGuard, BuyerCsrfGuard, RateLimitGuard | RateLimit(BUYER_CLAIM_CONFIRM_RATE_LIMIT) | 未静态匹配 | `apps/api/src/buyer/buyer.controller.ts:218` |
| 31 | GET | `/buyer/identity-links` | BuyerController | `—` | BuyerSessionGuard, SessionGuard | — | 未静态匹配 | `apps/api/src/buyer/buyer.controller.ts:255` |
| 32 | POST | `/carts/` | CartController | `—` | SessionGuard | — | 未静态匹配 | `apps/api/src/cart/cart.controller.ts:47` |
| 33 | GET | `/carts/:cartId` | CartController | `—` | SessionGuard | — | 未静态匹配 | `apps/api/src/cart/cart.controller.ts:57` |
| 34 | POST | `/carts/:cartId/items` | CartController | `—` | SessionGuard | — | 未静态匹配 | `apps/api/src/cart/cart.controller.ts:63` |
| 35 | PATCH | `/carts/:cartId/items/:productId` | CartController | `—` | SessionGuard | — | 未静态匹配 | `apps/api/src/cart/cart.controller.ts:73` |
| 36 | DELETE | `/carts/:cartId/items/:productId` | CartController | `—` | SessionGuard | — | 未静态匹配 | `apps/api/src/cart/cart.controller.ts:90` |
| 37 | POST | `/carts/:cartId/cancel` | CartController | `—` | SessionGuard | — | 未静态匹配 | `apps/api/src/cart/cart.controller.ts:108` |
| 38 | GET | `/carts/:cartId/checkout-input` | CartController | `—` | SessionGuard | — | 未静态匹配 | `apps/api/src/cart/cart.controller.ts:118` |
| 39 | POST | `/files/upload-intent` | FileController | `—` | SessionGuard | — | 有 | `apps/api/src/files/file.controller.ts:16` |
| 40 | POST | `/files/:id/confirm` | FileController | `—` | SessionGuard | — | 有 | `apps/api/src/files/file.controller.ts:26` |
| 41 | GET | `/files/` | FileController | `—` | SessionGuard | RequireHighRiskStepUp('identity_document_access') | 有 | `apps/api/src/files/file.controller.ts:36` |
| 42 | GET | `/files/:id` | FileController | `—` | SessionGuard | RequireHighRiskStepUp('identity_document_access') | 有 | `apps/api/src/files/file.controller.ts:43` |
| 43 | GET | `/files/:id/download-url` | FileController | `—` | SessionGuard | RequireHighRiskStepUp('identity_document_access') | 有 | `apps/api/src/files/file.controller.ts:50` |
| 44 | POST | `/files/:id/rescan` | FileController | `—` | SessionGuard | — | 有 | `apps/api/src/files/file.controller.ts:61` |
| 45 | GET | `/platform/financial-observation` | FinancialObservationController | `—` | PlatformGuard | RequirePlatform('platform:ledger:read'), RequirePlatform('platform:ledger:read') | 有 | `apps/api/src/financial-ledger/observation/financial-observation.controller.ts:21` |
| 46 | GET | `/platform/reconciliation` | FinancialObservationController | `—` | PlatformGuard | RequirePlatform('platform:ledger:read') | 有 | `apps/api/src/financial-ledger/observation/financial-observation.controller.ts:42` |
| 47 | POST | `/merchant/fulfillment/service-profiles` | FulfillmentController | `—` | SessionGuard | — | 有 | `apps/api/src/fulfillment/fulfillment.controller.ts:24` |
| 48 | GET | `/merchant/fulfillment/service-profiles` | FulfillmentController | `—` | SessionGuard | — | 有 | `apps/api/src/fulfillment/fulfillment.controller.ts:45` |
| 49 | POST | `/merchant/fulfillment/orders` | FulfillmentController | `—` | SessionGuard | — | 有 | `apps/api/src/fulfillment/fulfillment.controller.ts:61` |
| 50 | GET | `/merchant/fulfillment/orders` | FulfillmentController | `—` | SessionGuard | — | 有 | `apps/api/src/fulfillment/fulfillment.controller.ts:82` |
| 51 | GET | `/merchant/fulfillment/orders/:orderNo` | FulfillmentController | `—` | SessionGuard | — | 有 | `apps/api/src/fulfillment/fulfillment.controller.ts:98` |
| 52 | GET | `/merchant/fulfillment/orders/:orderNo/events` | FulfillmentController | `—` | SessionGuard | — | 有 | `apps/api/src/fulfillment/fulfillment.controller.ts:111` |
| 53 | POST | `/merchant/fulfillment/orders/:orderNo/events` | FulfillmentController | `—` | SessionGuard | — | 有 | `apps/api/src/fulfillment/fulfillment.controller.ts:127` |
| 54 | GET | `/health/live` | HealthController | `—` | 无 Nest Guard（公开/内部契约，需按机制复核） | — | 有 | `apps/api/src/health/health.controller.ts:11` |
| 55 | GET | `/health/ready` | HealthController | `—` | 无 Nest Guard（公开/内部契约，需按机制复核） | — | 有 | `apps/api/src/health/health.controller.ts:17` |
| 56 | GET | `/merchant/account-lifecycle/current` | MerchantAccountLifecycleController | `—` | SessionGuard | RequireHighRiskStepUp('bulk_export') | 未静态匹配 | `apps/api/src/identity/account-lifecycle.controller.ts:33` |
| 57 | POST | `/merchant/account-lifecycle/export-request` | MerchantAccountLifecycleController | `—` | SessionGuard | RequireHighRiskStepUp('bulk_export'), RequireHighRiskStepUp('account_closure') | 未静态匹配 | `apps/api/src/identity/account-lifecycle.controller.ts:50` |
| 58 | POST | `/merchant/account-lifecycle/closure-request` | MerchantAccountLifecycleController | `—` | SessionGuard | RequireHighRiskStepUp('account_closure') | 未静态匹配 | `apps/api/src/identity/account-lifecycle.controller.ts:69` |
| 59 | POST | `/merchant/account-lifecycle/verify` | MerchantAccountLifecycleController | `—` | SessionGuard | — | 未静态匹配 | `apps/api/src/identity/account-lifecycle.controller.ts:89` |
| 60 | POST | `/merchant/account-lifecycle/grace` | MerchantAccountLifecycleController | `—` | SessionGuard | RequireHighRiskStepUp('account_closure') | 未静态匹配 | `apps/api/src/identity/account-lifecycle.controller.ts:106` |
| 61 | POST | `/merchant/account-lifecycle/close` | MerchantAccountLifecycleController | `—` | SessionGuard, PlatformGuard | RequireHighRiskStepUp('account_closure') | 未静态匹配 | `apps/api/src/identity/account-lifecycle.controller.ts:123` |
| 62 | POST | `/merchant/account-lifecycle/:tenantId/:userId/legal-hold` | MerchantAccountLifecycleController | `—` | SessionGuard | RequirePlatform('platform:account:legal-hold') | 未静态匹配 | `apps/api/src/identity/account-lifecycle.controller.ts:148` |
| 63 | POST | `/merchant/account-lifecycle/:tenantId/:userId/legal-hold/release` | MerchantAccountLifecycleController | `—` | SessionGuard | RequirePlatform('platform:account:legal-hold'), RequireMfaStepUp('legal_hold_release'), RequireHighRiskStepUp('legal_hold_release') | 未静态匹配 | `apps/api/src/identity/account-lifecycle.controller.ts:172` |
| 64 | POST | `/merchant/identity/lifecycle/subjects` | MerchantIdentityLifecycleController | `—` | SessionGuard | — | 未静态匹配 | `apps/api/src/identity/identity-lifecycle.controller.ts:32` |
| 65 | GET | `/merchant/identity/lifecycle/subjects` | MerchantIdentityLifecycleController | `—` | SessionGuard | — | 未静态匹配 | `apps/api/src/identity/identity-lifecycle.controller.ts:51` |
| 66 | POST | `/merchant/identity/lifecycle/objects` | MerchantIdentityLifecycleController | `—` | SessionGuard | — | 未静态匹配 | `apps/api/src/identity/identity-lifecycle.controller.ts:67` |
| 67 | POST | `/merchant/identity/lifecycle/objects/delete-request` | MerchantIdentityLifecycleController | `—` | SessionGuard | — | 未静态匹配 | `apps/api/src/identity/identity-lifecycle.controller.ts:86` |
| 68 | POST | `/merchant/identity/lifecycle/objects/download-request` | MerchantIdentityLifecycleController | `—` | SessionGuard | — | 未静态匹配 | `apps/api/src/identity/identity-lifecycle.controller.ts:107` |
| 69 | POST | `/merchant/identity/lifecycle/cases/:caseId/kyc-submission` | MerchantIdentityLifecycleController | `—` | SessionGuard | — | 未静态匹配 | `apps/api/src/identity/identity-lifecycle.controller.ts:128` |
| 70 | POST | `/merchant/identity/lifecycle/cases/:caseId/appeal` | MerchantIdentityLifecycleController | `—` | SessionGuard | — | 未静态匹配 | `apps/api/src/identity/identity-lifecycle.controller.ts:152` |
| 71 | GET | `/merchant/identity/lifecycle/payout-eligibility` | MerchantIdentityLifecycleController | `—` | SessionGuard | — | 未静态匹配 | `apps/api/src/identity/identity-lifecycle.controller.ts:176` |
| 72 | GET | `/merchant/identity/lifecycle/review-policy` | MerchantIdentityLifecycleController | `—` | SessionGuard | RequirePlatform('platform:merchant:read') | 未静态匹配 | `apps/api/src/identity/identity-lifecycle.controller.ts:197` |
| 73 | GET | `/merchant/identity/binding` | MerchantIdentityController | `—` | SessionGuard | — | 有 | `apps/api/src/identity/merchant-identity.controller.ts:20` |
| 74 | POST | `/merchant/identity/persons` | MerchantIdentityController | `—` | SessionGuard | — | 有 | `apps/api/src/identity/merchant-identity.controller.ts:37` |
| 75 | POST | `/merchant/identity/relationships` | MerchantIdentityController | `—` | SessionGuard | — | 有 | `apps/api/src/identity/merchant-identity.controller.ts:56` |
| 76 | GET | `/merchant/identity/relationships` | MerchantIdentityController | `—` | SessionGuard | — | 有 | `apps/api/src/identity/merchant-identity.controller.ts:75` |
| 77 | POST | `/merchant/identity/cases` | MerchantIdentityController | `—` | SessionGuard | — | 有 | `apps/api/src/identity/merchant-identity.controller.ts:89` |
| 78 | GET | `/merchant/identity/cases` | MerchantIdentityController | `—` | SessionGuard | — | 有 | `apps/api/src/identity/merchant-identity.controller.ts:109` |
| 79 | GET | `/merchant/identity/cases/:caseId/history` | MerchantIdentityController | `—` | SessionGuard | — | 有 | `apps/api/src/identity/merchant-identity.controller.ts:123` |
| 80 | GET | `/merchant/identity/access-audit` | MerchantIdentityController | `—` | SessionGuard | — | 有 | `apps/api/src/identity/merchant-identity.controller.ts:141` |
| 81 | GET | `/merchant/kyb/status` | MerchantKybController | `—` | SessionGuard | — | 有 | `apps/api/src/identity/merchant-kyb.controller.ts:20` |
| 82 | POST | `/merchant/kyb/submissions` | MerchantKybController | `—` | SessionGuard | — | 有 | `apps/api/src/identity/merchant-kyb.controller.ts:31` |
| 83 | POST | `/merchant/kyb/supplement` | MerchantKybController | `—` | SessionGuard | — | 有 | `apps/api/src/identity/merchant-kyb.controller.ts:50` |
| 84 | POST | `/merchant/kyb/resubmit` | MerchantKybController | `—` | SessionGuard | — | 有 | `apps/api/src/identity/merchant-kyb.controller.ts:69` |
| 85 | GET | `/merchant/kyb/history` | MerchantKybController | `—` | SessionGuard | — | 有 | `apps/api/src/identity/merchant-kyb.controller.ts:88` |
| 86 | GET | `/platform/identity/cases` | PlatformIdentityController | `—` | PlatformGuard | RequirePlatform('platform:merchant:read') | 未静态匹配 | `apps/api/src/identity/platform-identity.controller.ts:50` |
| 87 | GET | `/platform/identity/cases/:caseId/history` | PlatformIdentityController | `—` | PlatformGuard | RequirePlatform('platform:merchant:read') | 有 | `apps/api/src/identity/platform-identity.controller.ts:65` |
| 88 | POST | `/platform/identity/cases/:caseId/decision` | PlatformIdentityController | `—` | PlatformGuard | RequirePlatform('platform:merchant:suspend') | 有 | `apps/api/src/identity/platform-identity.controller.ts:83` |
| 89 | GET | `/merchant/refunds` | MerchantOperationsController | `—` | SessionGuard, MerchantRoleGuard | RequireMerchantPermission(MerchantPermission.READ), RequireMerchantPermission(MerchantPermission.REFUND) | 有 | `apps/api/src/merchant/merchant-operations.controller.ts:28` |
| 90 | POST | `/merchant/refunds` | MerchantOperationsController | `—` | SessionGuard, MerchantRoleGuard | RequireMerchantPermission(MerchantPermission.REFUND) | 有 | `apps/api/src/merchant/merchant-operations.controller.ts:39` |
| 91 | GET | `/merchant/refunds/:refundId` | MerchantOperationsController | `—` | SessionGuard, MerchantRoleGuard | RequireMerchantPermission(MerchantPermission.READ), RequireMerchantPermission(MerchantPermission.READ) | 有 | `apps/api/src/merchant/merchant-operations.controller.ts:56` |
| 92 | GET | `/merchant/transactions` | MerchantOperationsController | `—` | SessionGuard, MerchantRoleGuard | RequireMerchantPermission(MerchantPermission.READ), RequireMerchantPermission(MerchantPermission.READ) | 有 | `apps/api/src/merchant/merchant-operations.controller.ts:67` |
| 93 | GET | `/merchant/review-status` | MerchantOperationsController | `—` | SessionGuard, MerchantRoleGuard | RequireMerchantPermission(MerchantPermission.READ) | 有 | `apps/api/src/merchant/merchant-operations.controller.ts:81` |
| 94 | GET | `/merchant/overview` | MerchantController | `—` | SessionGuard, MerchantRoleGuard | RequireMerchantPermission(MerchantPermission.READ), RequireMerchantPermission(MerchantPermission.READ), RequireMerchantPermission(MerchantPermission.READ) | 有 | `apps/api/src/merchant/merchant.controller.ts:17` |
| 95 | GET | `/merchant/profile` | MerchantController | `—` | SessionGuard, MerchantRoleGuard | RequireMerchantPermission(MerchantPermission.READ), RequireMerchantPermission(MerchantPermission.READ) | 有 | `apps/api/src/merchant/merchant.controller.ts:27` |
| 96 | GET | `/merchant/customers` | MerchantController | `—` | SessionGuard, MerchantRoleGuard | RequireMerchantPermission(MerchantPermission.READ), RequireMerchantPermission(MerchantPermission.SETTINGS_MANAGE) | 有 | `apps/api/src/merchant/merchant.controller.ts:40` |
| 97 | PATCH | `/merchant/profile` | MerchantController | `—` | SessionGuard, MerchantRoleGuard | RequireMerchantPermission(MerchantPermission.SETTINGS_MANAGE) | 有 | `apps/api/src/merchant/merchant.controller.ts:53` |
| 98 | GET | `/merchant/onboarding/csrf-token` | OnboardingController | `—` | SessionGuard, CsrfGuard | — | 未静态匹配 | `apps/api/src/merchant/onboarding.controller.ts:48` |
| 99 | PATCH | `/merchant/onboarding/draft` | OnboardingController | `—` | SessionGuard, CsrfGuard | — | 未静态匹配 | `apps/api/src/merchant/onboarding.controller.ts:57` |
| 100 | POST | `/merchant/onboarding/submit` | OnboardingController | `—` | SessionGuard, CsrfGuard | — | 未静态匹配 | `apps/api/src/merchant/onboarding.controller.ts:71` |
| 101 | GET | `/merchant/onboarding/provider-status` | OnboardingController | `—` | SessionGuard | — | 有 | `apps/api/src/merchant/onboarding.controller.ts:85` |
| 102 | GET | `/merchant/onboarding/capability` | OnboardingController | `—` | SessionGuard, CsrfGuard | — | 未静态匹配 | `apps/api/src/merchant/onboarding.controller.ts:97` |
| 103 | POST | `/merchant/onboarding/appeal` | OnboardingController | `—` | SessionGuard, CsrfGuard | — | 未静态匹配 | `apps/api/src/merchant/onboarding.controller.ts:109` |
| 104 | POST | `/merchant/onboarding/review/:tenantId` | OnboardingController | `—` | SessionGuard, PlatformGuard, CsrfGuard | RequirePlatform('platform:merchant:suspend') | 未静态匹配 | `apps/api/src/merchant/onboarding.controller.ts:133` |
| 105 | POST | `/merchant/onboarding/provider-status/:tenantId` | OnboardingController | `—` | SessionGuard, PlatformGuard, CsrfGuard | RequirePlatform('platform:audit:read') | 未静态匹配 | `apps/api/src/merchant/onboarding.controller.ts:159` |
| 106 | POST | `/buyer/ops/disputes` | BuyerOpsController | `—` | BuyerSessionGuard, BuyerCsrfGuard | — | 有 | `apps/api/src/ops/buyer-ops.controller.ts:44` |
| 107 | GET | `/buyer/ops/disputes` | BuyerOpsController | `—` | BuyerSessionGuard | — | 有 | `apps/api/src/ops/buyer-ops.controller.ts:82` |
| 108 | GET | `/buyer/ops/disputes/:id` | BuyerOpsController | `—` | BuyerSessionGuard | — | 未静态匹配 | `apps/api/src/ops/buyer-ops.controller.ts:95` |
| 109 | POST | `/buyer/ops/disputes/:id/evidence` | BuyerOpsController | `—` | BuyerSessionGuard, BuyerCsrfGuard | — | 有 | `apps/api/src/ops/buyer-ops.controller.ts:108` |
| 110 | POST | `/buyer/ops/disputes/:id/cancel` | BuyerOpsController | `—` | BuyerSessionGuard, BuyerCsrfGuard | — | 有 | `apps/api/src/ops/buyer-ops.controller.ts:158` |
| 111 | POST | `/buyer/ops/tickets` | BuyerOpsController | `—` | BuyerSessionGuard, BuyerCsrfGuard | — | 有 | `apps/api/src/ops/buyer-ops.controller.ts:205` |
| 112 | GET | `/buyer/ops/tickets` | BuyerOpsController | `—` | BuyerSessionGuard | — | 有 | `apps/api/src/ops/buyer-ops.controller.ts:243` |
| 113 | GET | `/buyer/ops/tickets/:id` | BuyerOpsController | `—` | BuyerSessionGuard | — | 未静态匹配 | `apps/api/src/ops/buyer-ops.controller.ts:256` |
| 114 | POST | `/buyer/ops/tickets/:id/reply` | BuyerOpsController | `—` | BuyerSessionGuard, BuyerCsrfGuard | — | 有 | `apps/api/src/ops/buyer-ops.controller.ts:266` |
| 115 | POST | `/buyer/ops/tickets/:id/reopen` | BuyerOpsController | `—` | BuyerSessionGuard, BuyerCsrfGuard | — | 有 | `apps/api/src/ops/buyer-ops.controller.ts:312` |
| 116 | GET | `/buyer/ops/notifications` | BuyerOpsController | `—` | BuyerSessionGuard | — | 有 | `apps/api/src/ops/buyer-ops.controller.ts:358` |
| 117 | GET | `/buyer/ops/notifications/unread` | BuyerOpsController | `—` | BuyerSessionGuard | — | 有 | `apps/api/src/ops/buyer-ops.controller.ts:372` |
| 118 | POST | `/buyer/ops/notifications/:id/read` | BuyerOpsController | `—` | BuyerSessionGuard, BuyerCsrfGuard | — | 有 | `apps/api/src/ops/buyer-ops.controller.ts:386` |
| 119 | GET | `/merchant/ops/disputes` | MerchantOpsController | `—` | SessionGuard | — | 有 | `apps/api/src/ops/merchant-ops.controller.ts:39` |
| 120 | GET | `/merchant/ops/disputes/:id` | MerchantOpsController | `—` | SessionGuard | — | 未静态匹配 | `apps/api/src/ops/merchant-ops.controller.ts:52` |
| 121 | POST | `/merchant/ops/disputes/:id/respond` | MerchantOpsController | `—` | SessionGuard | — | 有 | `apps/api/src/ops/merchant-ops.controller.ts:65` |
| 122 | POST | `/merchant/ops/tickets` | MerchantOpsController | `—` | SessionGuard | — | 有 | `apps/api/src/ops/merchant-ops.controller.ts:112` |
| 123 | GET | `/merchant/ops/tickets` | MerchantOpsController | `—` | SessionGuard | — | 有 | `apps/api/src/ops/merchant-ops.controller.ts:151` |
| 124 | GET | `/merchant/ops/tickets/:id` | MerchantOpsController | `—` | SessionGuard | — | 未静态匹配 | `apps/api/src/ops/merchant-ops.controller.ts:164` |
| 125 | POST | `/merchant/ops/tickets/:id/reply` | MerchantOpsController | `—` | SessionGuard | — | 有 | `apps/api/src/ops/merchant-ops.controller.ts:177` |
| 126 | POST | `/merchant/ops/tickets/:id/reopen` | MerchantOpsController | `—` | SessionGuard | — | 有 | `apps/api/src/ops/merchant-ops.controller.ts:222` |
| 127 | GET | `/merchant/ops/notifications` | MerchantOpsController | `—` | SessionGuard | — | 有 | `apps/api/src/ops/merchant-ops.controller.ts:267` |
| 128 | GET | `/merchant/ops/notifications/unread` | MerchantOpsController | `—` | SessionGuard | — | 有 | `apps/api/src/ops/merchant-ops.controller.ts:281` |
| 129 | POST | `/merchant/ops/notifications/:id/read` | MerchantOpsController | `—` | SessionGuard | — | 有 | `apps/api/src/ops/merchant-ops.controller.ts:295` |
| 130 | GET | `/platform/ops/disputes` | PlatformOpsController | `—` | PlatformGuard | RequirePlatform(OPS_PERMISSIONS.DISPUTE_READ) | 有 | `apps/api/src/ops/platform-ops.controller.ts:67` |
| 131 | GET | `/platform/ops/disputes/:id` | PlatformOpsController | `—` | PlatformGuard | RequirePlatform(OPS_PERMISSIONS.DISPUTE_READ) | 有 | `apps/api/src/ops/platform-ops.controller.ts:81` |
| 132 | POST | `/platform/ops/disputes/:id/link-tenant` | PlatformOpsController | `—` | PlatformGuard | RequirePlatform(OPS_PERMISSIONS.PLATFORM_REVIEW) | 有 | `apps/api/src/ops/platform-ops.controller.ts:95` |
| 133 | POST | `/platform/ops/disputes/:id/request-evidence` | PlatformOpsController | `—` | PlatformGuard | RequirePlatform(OPS_PERMISSIONS.PLATFORM_REVIEW) | 有 | `apps/api/src/ops/platform-ops.controller.ts:118` |
| 134 | POST | `/platform/ops/disputes/:id/under-review` | PlatformOpsController | `—` | PlatformGuard | RequirePlatform(OPS_PERMISSIONS.PLATFORM_REVIEW) | 有 | `apps/api/src/ops/platform-ops.controller.ts:140` |
| 135 | POST | `/platform/ops/disputes/:id/resolve` | PlatformOpsController | `—` | PlatformGuard | RequirePlatform(OPS_PERMISSIONS.PLATFORM_DECIDE) | 有 | `apps/api/src/ops/platform-ops.controller.ts:162` |
| 136 | POST | `/platform/ops/disputes/:id/close` | PlatformOpsController | `—` | PlatformGuard | RequirePlatform(OPS_PERMISSIONS.PLATFORM_DECIDE) | 有 | `apps/api/src/ops/platform-ops.controller.ts:210` |
| 137 | GET | `/platform/ops/tickets` | PlatformOpsController | `—` | PlatformGuard | RequirePlatform(OPS_PERMISSIONS.TICKET_READ) | 有 | `apps/api/src/ops/platform-ops.controller.ts:259` |
| 138 | GET | `/platform/ops/tickets/:id` | PlatformOpsController | `—` | PlatformGuard | RequirePlatform(OPS_PERMISSIONS.TICKET_READ) | 有 | `apps/api/src/ops/platform-ops.controller.ts:273` |
| 139 | POST | `/platform/ops/tickets/:id/assign` | PlatformOpsController | `—` | PlatformGuard | RequirePlatform(OPS_PERMISSIONS.PLATFORM_REVIEW) | 有 | `apps/api/src/ops/platform-ops.controller.ts:287` |
| 140 | POST | `/platform/ops/tickets/:id/start` | PlatformOpsController | `—` | PlatformGuard | RequirePlatform(OPS_PERMISSIONS.PLATFORM_REVIEW) | 有 | `apps/api/src/ops/platform-ops.controller.ts:304` |
| 141 | POST | `/platform/ops/tickets/:id/reply` | PlatformOpsController | `—` | PlatformGuard | RequirePlatform(OPS_PERMISSIONS.PLATFORM_REVIEW) | 有 | `apps/api/src/ops/platform-ops.controller.ts:318` |
| 142 | POST | `/platform/ops/tickets/:id/resolve` | PlatformOpsController | `—` | PlatformGuard | RequirePlatform(OPS_PERMISSIONS.PLATFORM_REVIEW) | 有 | `apps/api/src/ops/platform-ops.controller.ts:364` |
| 143 | POST | `/platform/ops/tickets/:id/close` | PlatformOpsController | `—` | PlatformGuard | RequirePlatform(OPS_PERMISSIONS.PLATFORM_REVIEW) | 有 | `apps/api/src/ops/platform-ops.controller.ts:386` |
| 144 | POST | `/platform/ops/tickets/:id/reopen` | PlatformOpsController | `—` | PlatformGuard | RequirePlatform(OPS_PERMISSIONS.PLATFORM_REVIEW) | 有 | `apps/api/src/ops/platform-ops.controller.ts:408` |
| 145 | GET | `/platform/ops/notifications` | PlatformOpsController | `—` | PlatformGuard | RequirePlatform(OPS_PERMISSIONS.NOTIFICATION_READ) | 有 | `apps/api/src/ops/platform-ops.controller.ts:456` |
| 146 | GET | `/platform/ops/notifications/unread` | PlatformOpsController | `—` | PlatformGuard | RequirePlatform(OPS_PERMISSIONS.NOTIFICATION_READ) | 有 | `apps/api/src/ops/platform-ops.controller.ts:470` |
| 147 | POST | `/platform/ops/notifications/:id/read` | PlatformOpsController | `—` | PlatformGuard | RequirePlatform(OPS_PERMISSIONS.NOTIFICATION_READ) | 有 | `apps/api/src/ops/platform-ops.controller.ts:484` |
| 148 | GET | `/platform/ops/outbox` | PlatformOpsController | `—` | PlatformGuard | RequirePlatform(OPS_PERMISSIONS.OUTBOX_READ) | 未静态匹配 | `apps/api/src/ops/platform-ops.controller.ts:522` |
| 149 | POST | `/platform/ops/outbox/relay` | PlatformOpsController | `—` | PlatformGuard | RequirePlatform(OPS_PERMISSIONS.OUTBOX_MUTATE) | 有 | `apps/api/src/ops/platform-ops.controller.ts:536` |
| 150 | POST | `/platform/ops/outbox/:id/retry` | PlatformOpsController | `—` | PlatformGuard | RequirePlatform(OPS_PERMISSIONS.OUTBOX_MUTATE) | 有 | `apps/api/src/ops/platform-ops.controller.ts:558` |
| 151 | GET | `/platform/ops/users` | PlatformOpsController | `—` | PlatformGuard | RequirePlatform(OPS_PERMISSIONS.ADMIN_READ) | 有 | `apps/api/src/ops/platform-ops.controller.ts:577` |
| 152 | POST | `/platform/ops/users/:id/status` | PlatformOpsController | `—` | PlatformGuard | RequirePlatform(OPS_PERMISSIONS.ADMIN_MUTATE) | 有 | `apps/api/src/ops/platform-ops.controller.ts:591` |
| 153 | POST | `/platform/ops/users/:id/role` | PlatformOpsController | `—` | PlatformGuard | RequireHighRiskStepUp('privilege_elevation'), RequirePlatform(OPS_PERMISSIONS.ADMIN_MUTATE) | 有 | `apps/api/src/ops/platform-ops.controller.ts:615` |
| 154 | GET | `/platform/ops/roles` | PlatformOpsController | `—` | PlatformGuard | RequirePlatform(OPS_PERMISSIONS.ADMIN_READ) | 有 | `apps/api/src/ops/platform-ops.controller.ts:640` |
| 155 | GET | `/platform/ops/settings` | PlatformOpsController | `—` | PlatformGuard | RequirePlatform(OPS_PERMISSIONS.SETTINGS_READ) | 有 | `apps/api/src/ops/platform-ops.controller.ts:654` |
| 156 | PUT | `/platform/ops/settings/:key` | PlatformOpsController | `—` | PlatformGuard | RequirePlatform(OPS_PERMISSIONS.ADMIN_MUTATE) | 有 | `apps/api/src/ops/platform-ops.controller.ts:668` |
| 157 | GET | `/platform/ops/audit` | PlatformOpsController | `—` | PlatformGuard | RequirePlatform(OPS_PERMISSIONS.AUDIT_READ) | 有 | `apps/api/src/ops/platform-ops.controller.ts:692` |
| 158 | GET | `/orders/` | OrderController | `—` | SessionGuard, MerchantRoleGuard | RequireMerchantPermission(MerchantPermission.READ) | 未静态匹配 | `apps/api/src/order/order.controller.ts:21` |
| 159 | GET | `/orders/page` | OrderController | `—` | SessionGuard, MerchantRoleGuard | RequireMerchantPermission(MerchantPermission.READ) | 有 | `apps/api/src/order/order.controller.ts:45` |
| 160 | GET | `/orders/:orderNo` | OrderController | `—` | SessionGuard, MerchantRoleGuard | RequireMerchantPermission(MerchantPermission.READ) | 有 | `apps/api/src/order/order.controller.ts:74` |
| 161 | GET | `/public/stores/:slug` | PublicOrderController | `—` | 无 Nest Guard（公开/内部契约，需按机制复核） | — | 有 | `apps/api/src/order/public-order.controller.ts:21` |
| 162 | GET | `/public/stores/:slug/products` | PublicOrderController | `—` | RateLimitGuard | RateLimit | 未静态匹配 | `apps/api/src/order/public-order.controller.ts:27` |
| 163 | GET | `/public/stores/:slug/products/:id` | PublicOrderController | `—` | RateLimitGuard | RateLimit({
    name: 'public-order-create',
    limit: 20,
    windowMs: 5 * 60 * 1000,
    dimensions: ['ip', 'principal', 'business', 'endpoint'],
    failClosed: true,
  }), RateLimit | 有 | `apps/api/src/order/public-order.controller.ts:41` |
| 164 | POST | `/public/orders` | PublicOrderController | `—` | RateLimitGuard | RateLimit({
    name: 'public-order-create',
    limit: 20,
    windowMs: 5 * 60 * 1000,
    dimensions: ['ip', 'principal', 'business', 'endpoint'],
    failClosed: true,
  }), RateLimit({
    name: 'public-order-pay',
    limit: 10,
    windowMs: 5 * 60 * 1000,
    dimensions: ['ip', 'business', 'endpoint'],
    failClosed: true,
  }) | 有 | `apps/api/src/order/public-order.controller.ts:47` |
| 165 | POST | `/public/orders/:orderNo/pay` | PublicOrderController | `—` | RateLimitGuard | RateLimit({
    name: 'public-order-pay',
    limit: 10,
    windowMs: 5 * 60 * 1000,
    dimensions: ['ip', 'business', 'endpoint'],
    failClosed: true,
  }), RateLimit({
    name: 'public-order-cancel',
    limit: 10,
    windowMs: 5 * 60 * 1000,
    dimensions: ['ip', 'business', 'endpoint'],
    failClosed: true,
  }) | 有 | `apps/api/src/order/public-order.controller.ts:61` |
| 166 | POST | `/public/orders/:orderNo/cancel` | PublicOrderController | `—` | RateLimitGuard | RateLimit({
    name: 'public-order-cancel',
    limit: 10,
    windowMs: 5 * 60 * 1000,
    dimensions: ['ip', 'business', 'endpoint'],
    failClosed: true,
  }), RateLimit | 有 | `apps/api/src/order/public-order.controller.ts:75` |
| 167 | POST | `/public/orders/:orderNo/query` | PublicOrderController | `—` | RateLimitGuard | RateLimit({
    name: 'public-order-query',
    limit: 10,
    windowMs: 5 * 60 * 1000,
    dimensions: ['ip', 'business', 'endpoint'],
    failClosed: true,
  }), RateLimit | 有 | `apps/api/src/order/public-order.controller.ts:96` |
| 168 | POST | `/public/orders/:orderNo/download-url` | PublicOrderController | `—` | RateLimitGuard | RateLimit({
    name: 'public-order-download-url',
    limit: 10,
    windowMs: 5 * 60 * 1000,
    dimensions: ['ip', 'business', 'endpoint'],
    failClosed: true,
  }) | 有 | `apps/api/src/order/public-order.controller.ts:117` |
| 169 | POST | `/internal/payment-events/` | PaymentInternalController | `—` | 无 Nest Guard（公开/内部契约，需按机制复核） | — | 未静态匹配 | `apps/api/src/payment-intake/payment-internal.controller.ts:22` |
| 170 | POST | `/internal/payment-events/worker/tick` | PaymentInternalController | `—` | 无 Nest Guard（公开/内部契约，需按机制复核） | — | 未静态匹配 | `apps/api/src/payment-intake/payment-internal.controller.ts:35` |
| 171 | POST | `/internal/payment-events/worker/treap` | PaymentInternalController | `—` | 无 Nest Guard（公开/内部契约，需按机制复核） | — | 未静态匹配 | `apps/api/src/payment-intake/payment-internal.controller.ts:43` |
| 172 | POST | `/internal/payment-events/worker/run-once` | RecoveryRuntimeController | `—` | 无 Nest Guard（公开/内部契约，需按机制复核） | — | 未静态匹配 | `apps/api/src/payment-intake/runtime/recovery-runtime.controller.ts:21` |
| 173 | POST | `/platform/auth/login` | PlatformAuthController | `—` | RateLimitGuard, PlatformGuard | RateLimit({
    name: 'platform-login',
    limit: 5,
    windowMs: 15 * 60 * 1000,
    dimensions: ['ip', 'principal', 'endpoint'],
    failClosed: true,
  }) | 有 | `apps/api/src/platform/platform-auth.controller.ts:51` |
| 174 | POST | `/platform/auth/logout` | PlatformAuthController | `—` | PlatformGuard | — | 有 | `apps/api/src/platform/platform-auth.controller.ts:74` |
| 175 | GET | `/platform/auth/me` | PlatformAuthController | `—` | PlatformGuard | — | 有 | `apps/api/src/platform/platform-auth.controller.ts:84` |
| 176 | POST | `/platform/auth/mfa/step-up/challenge` | PlatformAuthController | `—` | PlatformGuard | — | 未静态匹配 | `apps/api/src/platform/platform-auth.controller.ts:101` |
| 177 | POST | `/platform/auth/mfa/enroll` | PlatformAuthController | `—` | PlatformGuard | — | 未静态匹配 | `apps/api/src/platform/platform-auth.controller.ts:123` |
| 178 | POST | `/platform/auth/mfa/confirm` | PlatformAuthController | `—` | PlatformGuard | RequirePlatform('platform:account:recovery-approve') | 未静态匹配 | `apps/api/src/platform/platform-auth.controller.ts:131` |
| 179 | POST | `/platform/auth/mfa/recovery/:requestId/review` | PlatformAuthController | `—` | PlatformGuard | RequirePlatform('platform:account:recovery-approve') | 未静态匹配 | `apps/api/src/platform/platform-auth.controller.ts:146` |
| 180 | GET | `/platform/orders/:orderNo/detail` | PlatformOperationsController | `—` | CommercialPlatformGuard | RequirePlatform('platform:order:read'), RequirePlatform('platform:ledger:read'), RequirePlatform('platform:risk:read') | 有 | `apps/api/src/platform/platform-operations.controller.ts:36` |
| 181 | GET | `/platform/ledger` | PlatformOperationsController | `—` | CommercialPlatformGuard | RequirePlatform('platform:ledger:read'), RequirePlatform('platform:risk:read'), RequirePlatform('platform:ledger:read') | 有 | `apps/api/src/platform/platform-operations.controller.ts:46` |
| 182 | GET | `/platform/risk` | PlatformOperationsController | `—` | CommercialPlatformGuard | RequirePlatform('platform:risk:read'), RequirePlatform('platform:ledger:read') | 有 | `apps/api/src/platform/platform-operations.controller.ts:56` |
| 183 | GET | `/platform/ledger/projection` | PlatformOperationsController | `—` | CommercialPlatformGuard | RequirePlatform('platform:ledger:read'), RequirePlatform('platform:merchant:read') | 未静态匹配 | `apps/api/src/platform/platform-operations.controller.ts:64` |
| 184 | GET | `/platform/merchant-reviews` | PlatformOperationsController | `—` | CommercialPlatformGuard | RequirePlatform('platform:merchant:read'), RequirePlatform('platform:merchant:suspend') | 有 | `apps/api/src/platform/platform-operations.controller.ts:87` |
| 185 | POST | `/platform/merchant-reviews/:tenantId/decide` | PlatformOperationsController | `—` | CommercialPlatformGuard | RequirePlatform('platform:merchant:suspend') | 有 | `apps/api/src/platform/platform-operations.controller.ts:103` |
| 186 | GET | `/platform/dashboard` | PlatformController | `—` | PlatformGuard | RequirePlatform('platform:dashboard:read'), RequirePlatform('platform:merchant:read'), RequirePlatform('platform:merchant:read') | 有 | `apps/api/src/platform/platform.controller.ts:26` |
| 187 | GET | `/platform/merchants` | PlatformController | `—` | PlatformGuard | RequirePlatform('platform:merchant:read'), RequirePlatform('platform:merchant:read'), RequirePlatform('platform:merchant:suspend') | 有 | `apps/api/src/platform/platform.controller.ts:36` |
| 188 | GET | `/platform/merchants/:id` | PlatformController | `—` | PlatformGuard | RequirePlatform('platform:merchant:read'), RequirePlatform('platform:merchant:suspend') | 有 | `apps/api/src/platform/platform.controller.ts:43` |
| 189 | POST | `/platform/merchants/:id/status` | PlatformController | `—` | PlatformGuard | RequirePlatform('platform:merchant:suspend'), RequirePlatform('platform:store:read'), RequirePlatform('platform:product:read') | 有 | `apps/api/src/platform/platform.controller.ts:53` |
| 190 | GET | `/platform/stores` | PlatformController | `—` | PlatformGuard | RequirePlatform('platform:store:read'), RequirePlatform('platform:product:read'), RequirePlatform('platform:order:read') | 有 | `apps/api/src/platform/platform.controller.ts:67` |
| 191 | GET | `/platform/products` | PlatformController | `—` | PlatformGuard | RequirePlatform('platform:product:read'), RequirePlatform('platform:order:read'), RequirePlatform('platform:audit:read') | 有 | `apps/api/src/platform/platform.controller.ts:74` |
| 192 | GET | `/platform/orders` | PlatformController | `—` | PlatformGuard | RequirePlatform('platform:order:read'), RequirePlatform('platform:audit:read') | 有 | `apps/api/src/platform/platform.controller.ts:81` |
| 193 | GET | `/platform/audit` | PlatformController | `—` | PlatformGuard | RequirePlatform('platform:audit:read') | 有 | `apps/api/src/platform/platform.controller.ts:91` |
| 194 | GET | `/products/` | ProductController | `—` | SessionGuard, MerchantRoleGuard | RequireMerchantPermission(MerchantPermission.READ), RequireMerchantPermission(MerchantPermission.READ) | 有 | `apps/api/src/product/product.controller.ts:32` |
| 195 | GET | `/products/:id` | ProductController | `—` | SessionGuard, MerchantRoleGuard | RequireMerchantPermission(MerchantPermission.READ), RequireMerchantPermission(MerchantPermission.CREATE), RequireMerchantPermission(MerchantPermission.UPDATE) | 有 | `apps/api/src/product/product.controller.ts:48` |
| 196 | POST | `/products/` | ProductController | `—` | SessionGuard, MerchantRoleGuard | RequireMerchantPermission(MerchantPermission.CREATE), RequireMerchantPermission(MerchantPermission.UPDATE), RequireMerchantPermission(MerchantPermission.PUBLISH) | 有 | `apps/api/src/product/product.controller.ts:57` |
| 197 | PATCH | `/products/:id` | ProductController | `—` | SessionGuard, MerchantRoleGuard | RequireMerchantPermission(MerchantPermission.UPDATE), RequireMerchantPermission(MerchantPermission.PUBLISH), RequireMerchantPermission(MerchantPermission.DELETE) | 有 | `apps/api/src/product/product.controller.ts:66` |
| 198 | PATCH | `/products/:id/status` | ProductController | `—` | SessionGuard, MerchantRoleGuard | RequireMerchantPermission(MerchantPermission.PUBLISH), RequireMerchantPermission(MerchantPermission.DELETE) | 有 | `apps/api/src/product/product.controller.ts:75` |
| 199 | DELETE | `/products/:id` | ProductController | `—` | SessionGuard, MerchantRoleGuard | RequireMerchantPermission(MerchantPermission.DELETE) | 有 | `apps/api/src/product/product.controller.ts:88` |
| 200 | POST | `/merchant/provider-account/` | MerchantProviderAccountController | `—` | SessionGuard, MerchantRoleGuard | — | 有 | `apps/api/src/providers/merchant-provider-account.controller.ts:17` |
| 201 | GET | `/merchant/provider-account/` | MerchantProviderAccountController | `—` | SessionGuard, MerchantRoleGuard | RequireHighRiskStepUp('provider_live_switch') | 有 | `apps/api/src/providers/merchant-provider-account.controller.ts:35` |
| 202 | GET | `/merchant/provider-account/binding` | MerchantProviderAccountController | `—` | SessionGuard, MerchantRoleGuard | RequireHighRiskStepUp('provider_live_switch') | 有 | `apps/api/src/providers/merchant-provider-account.controller.ts:44` |
| 203 | POST | `/merchant/provider-account/binding/activate` | MerchantProviderAccountController | `—` | SessionGuard, MerchantRoleGuard | RequireHighRiskStepUp('provider_live_switch') | 未静态匹配 | `apps/api/src/providers/merchant-provider-account.controller.ts:53` |
| 204 | GET | `/merchant/provider-account/capabilities` | MerchantProviderAccountController | `—` | SessionGuard | — | 有 | `apps/api/src/providers/merchant-provider-account.controller.ts:70` |
| 205 | POST | `/provider-webhooks/:providerId` | ProviderWebhookController | `—` | 无 Nest Guard（公开/内部契约，需按机制复核） | — | 未静态匹配 | `apps/api/src/providers/provider-webhook.controller.ts:12` |
| 206 | POST | `/quotes/` | QuoteController | `—` | SessionGuard | — | 未静态匹配 | `apps/api/src/quote/quote.controller.ts:40` |
| 207 | POST | `/quotes/:quoteId/consume` | QuoteController | `—` | SessionGuard | — | 未静态匹配 | `apps/api/src/quote/quote.controller.ts:55` |
| 208 | GET | `/quotes/:quoteId/history` | QuoteController | `—` | 无 Nest Guard（公开/内部契约，需按机制复核） | — | 未静态匹配 | `apps/api/src/quote/quote.controller.ts:73` |
| 209 | POST | `/quotes/:quoteId/access/revoke` | QuoteController | `—` | SessionGuard | — | 未静态匹配 | `apps/api/src/quote/quote.controller.ts:97` |
| 210 | GET | `/platform/refunds/` | PlatformRefundController | `—` | PlatformGuard, CommercialPlatformGuard | RequirePlatform('platform:refund:read') | 未静态匹配 | `apps/api/src/refund/platform-refund.controller.ts:40` |
| 211 | GET | `/platform/refunds/:refundId/result` | PlatformRefundController | `—` | PlatformGuard, CommercialPlatformGuard | RequirePlatform('platform:refund:read') | 未静态匹配 | `apps/api/src/refund/platform-refund.controller.ts:76` |
| 212 | POST | `/platform/refunds/:refundId/review` | PlatformRefundController | `—` | PlatformGuard, CommercialPlatformGuard | RequirePlatform('platform:refund:decide') | 有 | `apps/api/src/refund/platform-refund.controller.ts:90` |
| 213 | POST | `/platform/refunds/:refundId/decision` | PlatformRefundController | `—` | PlatformGuard, CommercialPlatformGuard | RequireHighRiskStepUp('large_refund'), RequirePlatform('platform:refund:decide') | 有 | `apps/api/src/refund/platform-refund.controller.ts:112` |
| 214 | POST | `/platform/refunds/:refundId/submit` | PlatformRefundController | `—` | PlatformGuard, CommercialPlatformGuard | RequireHighRiskStepUp('large_refund'), RequirePlatform('platform:refund:submit') | 有 | `apps/api/src/refund/platform-refund.controller.ts:140` |
| 215 | POST | `/platform/refunds/:refundId/resolve-unknown` | PlatformRefundController | `—` | PlatformGuard, CommercialPlatformGuard | RequirePlatform('platform:refund:resolve') | 有 | `apps/api/src/refund/platform-refund.controller.ts:175` |
| 216 | POST | `/orders/:orderId/refund-requests` | RefundBuyerController | `—` | BuyerSessionGuard, BuyerCsrfGuard, RateLimitGuard | RateLimit(BUYER_REFUND_REQUEST_RATE_LIMIT) | 有 | `apps/api/src/refund/refund-buyer.controller.ts:36` |
| 217 | GET | `/buyer/refunds/:refundId` | RefundBuyerController | `—` | BuyerSessionGuard | — | 有 | `apps/api/src/refund/refund-buyer.controller.ts:72` |
| 218 | POST | `/buyer/refunds/:refundId/cancel` | RefundBuyerController | `—` | BuyerSessionGuard, BuyerCsrfGuard | — | 有 | `apps/api/src/refund/refund-buyer.controller.ts:88` |
| 219 | GET | `/merchant/reports/overview` | MerchantReportingController | `—` | SessionGuard, CommercialPlatformGuard | — | 未静态匹配 | `apps/api/src/reporting/reporting.controller.ts:18` |
| 220 | GET | `/merchant/reports/reports/overview` | MerchantReportingController | `—` | SessionGuard | RequirePlatform('platform:dashboard:read'), RequirePlatform('platform:dashboard:read') | 未静态匹配 | `apps/api/src/reporting/reporting.controller.ts:40` |
| 221 | GET | `/merchant/reports/ops/governance` | MerchantReportingController | `—` | SessionGuard | RequirePlatform('platform:dashboard:read') | 未静态匹配 | `apps/api/src/reporting/reporting.controller.ts:51` |
| 222 | GET | `/merchant/settlement/center` | SettlementCenterController | `—` | SessionGuard, MerchantRoleGuard | RequireMerchantPermission(MerchantPermission.SETTLEMENT_READ), RequireMerchantPermission(MerchantPermission.SETTLEMENT_READ) | 有 | `apps/api/src/settlement/settlement-center.controller.ts:27` |
| 223 | GET | `/merchant/settlement/applications` | SettlementCenterController | `—` | SessionGuard, MerchantRoleGuard, CsrfGuard | RequireMerchantPermission(MerchantPermission.SETTLEMENT_READ), RequireMerchantPermission(MerchantPermission.SETTLEMENT_REQUEST) | 有 | `apps/api/src/settlement/settlement-center.controller.ts:44` |
| 224 | POST | `/merchant/settlement/applications` | SettlementCenterController | `—` | SessionGuard, CsrfGuard, MerchantRoleGuard | RequireMerchantPermission(MerchantPermission.SETTLEMENT_REQUEST) | 有 | `apps/api/src/settlement/settlement-center.controller.ts:59` |
| 225 | GET | `/store/` | StoreController | `—` | SessionGuard, MerchantRoleGuard | RequireMerchantPermission(MerchantPermission.READ), RequireMerchantPermission(MerchantPermission.SETTINGS_MANAGE), RequireMerchantPermission(MerchantPermission.SETTINGS_MANAGE) | 有 | `apps/api/src/store/store.controller.ts:18` |
| 226 | POST | `/store/` | StoreController | `—` | SessionGuard, MerchantRoleGuard | RequireMerchantPermission(MerchantPermission.SETTINGS_MANAGE), RequireMerchantPermission(MerchantPermission.SETTINGS_MANAGE), RequireMerchantPermission(MerchantPermission.SETTINGS_MANAGE) | 有 | `apps/api/src/store/store.controller.ts:27` |
| 227 | PATCH | `/store/:id` | StoreController | `—` | SessionGuard, MerchantRoleGuard | RequireMerchantPermission(MerchantPermission.SETTINGS_MANAGE), RequireMerchantPermission(MerchantPermission.SETTINGS_MANAGE), RequireMerchantPermission(MerchantPermission.SETTINGS_MANAGE) | 有 | `apps/api/src/store/store.controller.ts:36` |
| 228 | POST | `/store/:id/publish` | StoreController | `—` | SessionGuard, MerchantRoleGuard | RequireMerchantPermission(MerchantPermission.SETTINGS_MANAGE), RequireMerchantPermission(MerchantPermission.SETTINGS_MANAGE), RequireMerchantPermission(MerchantPermission.SETTINGS_MANAGE) | 有 | `apps/api/src/store/store.controller.ts:46` |
| 229 | POST | `/store/:id/pause` | StoreController | `—` | SessionGuard, MerchantRoleGuard | RequireMerchantPermission(MerchantPermission.SETTINGS_MANAGE), RequireMerchantPermission(MerchantPermission.SETTINGS_MANAGE) | 有 | `apps/api/src/store/store.controller.ts:55` |
| 230 | POST | `/store/:id/resume` | StoreController | `—` | SessionGuard, MerchantRoleGuard | RequireMerchantPermission(MerchantPermission.SETTINGS_MANAGE) | 有 | `apps/api/src/store/store.controller.ts:64` |
| 231 | GET | `/public/websites/:slug` | PublicWebsiteController | `—` | 无 Nest Guard（公开/内部契约，需按机制复核） | — | 未静态匹配 | `apps/api/src/website/public-website.controller.ts:21` |
| 232 | GET | `/public/websites/:slug/images/:fileId` | PublicWebsiteController | `—` | 无 Nest Guard（公开/内部契约，需按机制复核） | — | 未静态匹配 | `apps/api/src/website/public-website.controller.ts:45` |
| 233 | GET | `/website/` | WebsiteController | `—` | SessionGuard | — | 有 | `apps/api/src/website/website.controller.ts:57` |
| 234 | POST | `/website/` | WebsiteController | `—` | SessionGuard | — | 有 | `apps/api/src/website/website.controller.ts:64` |
| 235 | PATCH | `/website/:websiteId` | WebsiteController | `—` | SessionGuard | — | 有 | `apps/api/src/website/website.controller.ts:71` |
| 236 | GET | `/website/:websiteId/pages` | WebsiteController | `—` | SessionGuard | — | 有 | `apps/api/src/website/website.controller.ts:87` |
| 237 | POST | `/website/:websiteId/pages` | WebsiteController | `—` | SessionGuard | — | 有 | `apps/api/src/website/website.controller.ts:94` |
| 238 | GET | `/website/pages/:pageId` | WebsiteController | `—` | SessionGuard | — | 有 | `apps/api/src/website/website.controller.ts:110` |
| 239 | PATCH | `/website/pages/:pageId/draft` | WebsiteController | `—` | SessionGuard | — | 有 | `apps/api/src/website/website.controller.ts:117` |
| 240 | GET | `/website/:websiteId/publish` | WebsiteController | `—` | SessionGuard | — | 有 | `apps/api/src/website/website.controller.ts:128` |
| 241 | POST | `/website/:websiteId/publish` | WebsiteController | `—` | SessionGuard | — | 有 | `apps/api/src/website/website.controller.ts:135` |
| 242 | POST | `/website/:websiteId/unpublish` | WebsiteController | `—` | SessionGuard | — | 有 | `apps/api/src/website/website.controller.ts:151` |
| 243 | POST | `/website/:websiteId/rollback` | WebsiteController | `—` | SessionGuard | — | 有 | `apps/api/src/website/website.controller.ts:158` |
| 244 | GET | `/website/:websiteId/releases` | WebsiteController | `—` | SessionGuard | — | 有 | `apps/api/src/website/website.controller.ts:165` |
| 245 | PATCH | `/website/pages/:pageId` | WebsiteController | `—` | SessionGuard | — | 有 | `apps/api/src/website/website.controller.ts:174` |
| 246 | DELETE | `/website/pages/:pageId` | WebsiteController | `—` | SessionGuard | — | 有 | `apps/api/src/website/website.controller.ts:185` |
| 247 | POST | `/website/:websiteId/pages/reorder` | WebsiteController | `—` | SessionGuard | — | 有 | `apps/api/src/website/website.controller.ts:195` |
| 248 | POST | `/website/pages/:pageId/home` | WebsiteController | `—` | SessionGuard | — | 有 | `apps/api/src/website/website.controller.ts:214` |
| 249 | GET | `/website/theme-presets` | WebsiteController | `—` | SessionGuard | — | 有 | `apps/api/src/website/website.controller.ts:221` |
| 250 | GET | `/website/:websiteId/settings` | WebsiteController | `—` | SessionGuard | — | 有 | `apps/api/src/website/website.controller.ts:227` |
| 251 | PATCH | `/website/:websiteId/settings` | WebsiteController | `—` | SessionGuard | — | 有 | `apps/api/src/website/website.controller.ts:237` |
| 252 | GET | `/website/:websiteId/template/export` | WebsiteController | `—` | SessionGuard | — | 有 | `apps/api/src/website/website.controller.ts:253` |
| 253 | POST | `/website/:websiteId/template/import` | WebsiteController | `—` | SessionGuard | — | 有 | `apps/api/src/website/website.controller.ts:267` |
| 254 | POST | `/website/templates` | WebsiteController | `—` | SessionGuard | — | 有 | `apps/api/src/website/website.controller.ts:285` |
| 255 | GET | `/website/templates` | WebsiteController | `—` | SessionGuard | — | 有 | `apps/api/src/website/website.controller.ts:299` |
| 256 | POST | `/website/templates/:templateId/import` | WebsiteController | `—` | SessionGuard | — | 有 | `apps/api/src/website/website.controller.ts:306` |