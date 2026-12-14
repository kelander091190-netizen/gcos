# 完整后端 API、DTO 与模块清单

## 当前源码核验说明

本文件基于 2026-12-09 当前工作区重新读取源码、PRD v2.2、Phase24 最终报告与 `contracts/` 机器证据生成；只做静态联合盘点，不新增运行态 PASS。

```text
CONTROLLER_FILES: 43
API_OPERATIONS: 276
OPENAPI_PATHS: 247
OPENAPI_SCHEMAS: 87
DTO_CLASSES_RAW: 132
DTO_FIELD_ROWS: 1911
TS_INTERFACES: 85
```

后端一级模块：`auth`、`buyer`、`cart`、`common`、`db`、`files`、`financial-ledger`、`fulfillment`、`health`、`identity`、`merchant`、`ops`、`order`、`order-binding`、`payment-intake`、`platform`、`product`、`providers`、`quote`、`refund`、`reporting`、`settlement`、`store`、`website`。

机器证据：`contracts/api_endpoints.json`（当前源码重新提取）、`contracts/openapi.json`、`contracts/openapi.yaml`、`contracts/dto-types.ts`、`contracts/dto-field-dictionary.csv`。

| # | Method | Path | Controller | Guards | Source |
| ---: | --- | --- | --- | --- | --- |
| 1 | POST | /auth/email-verification/confirm | AccountSecurityController | SessionGuard | apps/api/src/auth/account-security.controller.ts |
| 2 | POST | /auth/email-verification/request | AccountSecurityController | SessionGuard | apps/api/src/auth/account-security.controller.ts |
| 3 | POST | /auth/login | AuthController | SessionGuard | apps/api/src/auth/auth.controller.ts |
| 4 | POST | /auth/logout | AuthController | SessionGuard | apps/api/src/auth/auth.controller.ts |
| 5 | GET | /auth/me | AuthController | SessionGuard | apps/api/src/auth/auth.controller.ts |
| 6 | POST | /auth/mfa/confirm | AccountSecurityController | SessionGuard | apps/api/src/auth/account-security.controller.ts |
| 7 | POST | /auth/mfa/enroll | AccountSecurityController | SessionGuard | apps/api/src/auth/account-security.controller.ts |
| 8 | POST | /auth/mfa/recovery/complete | AccountSecurityController | SessionGuard | apps/api/src/auth/account-security.controller.ts |
| 9 | POST | /auth/mfa/recovery/request | AccountSecurityController | SessionGuard | apps/api/src/auth/account-security.controller.ts |
| 10 | POST | /auth/mfa/step-up/challenge | AccountSecurityController | SessionGuard | apps/api/src/auth/account-security.controller.ts |
| 11 | POST | /auth/mfa/unbind | AccountSecurityController | SessionGuard; RateLimitGuard | apps/api/src/auth/account-security.controller.ts |
| 12 | POST | /auth/password-reset/confirm | AccountSecurityController | SessionGuard | apps/api/src/auth/account-security.controller.ts |
| 13 | POST | /auth/password-reset/request | AccountSecurityController | SessionGuard | apps/api/src/auth/account-security.controller.ts |
| 14 | POST | /auth/register | AuthController | SessionGuard | apps/api/src/auth/auth.controller.ts |
| 15 | POST | /auth/sessions/revoke-all | AccountSecurityController | SessionGuard | apps/api/src/auth/account-security.controller.ts |
| 16 | POST | /buyer/carts/prepare | BuyerCartController | BuyerSessionGuard; BuyerCsrfGuard; RateLimitGuard | apps/api/src/buyer/buyer-cart.controller.ts |
| 17 | GET | /buyer/carts/recover | BuyerScopedCartController | BuyerSessionGuard; BuyerCsrfGuard; RateLimitGuard | apps/api/src/buyer/buyer-scoped-cart.controller.ts |
| 18 | POST | /buyer/carts/recover/{cartId}/claim | BuyerScopedCartController | BuyerSessionGuard; BuyerCsrfGuard; RateLimitGuard | apps/api/src/buyer/buyer-scoped-cart.controller.ts |
| 19 | GET | /buyer/carts/{cartId} | BuyerScopedCartController | BuyerSessionGuard; BuyerCsrfGuard; RateLimitGuard | apps/api/src/buyer/buyer-scoped-cart.controller.ts |
| 20 | POST | /buyer/carts/{cartId}/cancel | BuyerScopedCartController | BuyerSessionGuard; BuyerCsrfGuard; RateLimitGuard | apps/api/src/buyer/buyer-scoped-cart.controller.ts |
| 21 | POST | /buyer/carts/{cartId}/items | BuyerScopedCartController | BuyerSessionGuard; BuyerCsrfGuard; RateLimitGuard | apps/api/src/buyer/buyer-scoped-cart.controller.ts |
| 22 | DELETE | /buyer/carts/{cartId}/items/{productId} | BuyerScopedCartController | BuyerSessionGuard; BuyerCsrfGuard; RateLimitGuard | apps/api/src/buyer/buyer-scoped-cart.controller.ts |
| 23 | PATCH | /buyer/carts/{cartId}/items/{productId} | BuyerScopedCartController | BuyerSessionGuard; BuyerCsrfGuard; RateLimitGuard | apps/api/src/buyer/buyer-scoped-cart.controller.ts |
| 24 | POST | /buyer/checkout | BuyerController | BuyerSessionGuard; SessionGuard | apps/api/src/buyer/buyer.controller.ts |
| 25 | POST | /buyer/claim/request | BuyerController | BuyerSessionGuard; SessionGuard | apps/api/src/buyer/buyer.controller.ts |
| 26 | POST | /buyer/claim/{orderNo}/confirm | BuyerController | BuyerSessionGuard; SessionGuard | apps/api/src/buyer/buyer.controller.ts |
| 27 | GET | /buyer/identity-links | BuyerController | BuyerSessionGuard; SessionGuard | apps/api/src/buyer/buyer.controller.ts |
| 28 | GET | /buyer/ops/disputes | BuyerOpsController | BuyerCsrfGuard | apps/api/src/ops/buyer-ops.controller.ts |
| 29 | POST | /buyer/ops/disputes | BuyerOpsController | BuyerCsrfGuard | apps/api/src/ops/buyer-ops.controller.ts |
| 30 | GET | /buyer/ops/disputes/{id} | BuyerOpsController | BuyerCsrfGuard | apps/api/src/ops/buyer-ops.controller.ts |
| 31 | POST | /buyer/ops/disputes/{id}/cancel | BuyerOpsController | BuyerCsrfGuard | apps/api/src/ops/buyer-ops.controller.ts |
| 32 | POST | /buyer/ops/disputes/{id}/evidence | BuyerOpsController | BuyerCsrfGuard | apps/api/src/ops/buyer-ops.controller.ts |
| 33 | GET | /buyer/ops/notifications | BuyerOpsController | BuyerCsrfGuard | apps/api/src/ops/buyer-ops.controller.ts |
| 34 | GET | /buyer/ops/notifications/unread | BuyerOpsController | BuyerCsrfGuard | apps/api/src/ops/buyer-ops.controller.ts |
| 35 | POST | /buyer/ops/notifications/{id}/read | BuyerOpsController | BuyerCsrfGuard | apps/api/src/ops/buyer-ops.controller.ts |
| 36 | GET | /buyer/ops/tickets | BuyerOpsController | BuyerCsrfGuard | apps/api/src/ops/buyer-ops.controller.ts |
| 37 | POST | /buyer/ops/tickets | BuyerOpsController | BuyerCsrfGuard | apps/api/src/ops/buyer-ops.controller.ts |
| 38 | GET | /buyer/ops/tickets/{id} | BuyerOpsController | BuyerCsrfGuard | apps/api/src/ops/buyer-ops.controller.ts |
| 39 | POST | /buyer/ops/tickets/{id}/reopen | BuyerOpsController | BuyerCsrfGuard | apps/api/src/ops/buyer-ops.controller.ts |
| 40 | POST | /buyer/ops/tickets/{id}/reply | BuyerOpsController | BuyerCsrfGuard | apps/api/src/ops/buyer-ops.controller.ts |
| 41 | GET | /buyer/orders | BuyerOrderCenterController | BuyerSessionGuard | apps/api/src/buyer/buyer-order-center.controller.ts |
| 42 | POST | /buyer/orders | BuyerController | BuyerSessionGuard; SessionGuard | apps/api/src/buyer/buyer.controller.ts |
| 43 | GET | /buyer/orders/{orderNo}/fulfillment | BuyerFulfillmentController | BuyerSessionGuard | apps/api/src/buyer/buyer-fulfillment.controller.ts |
| 44 | POST | /buyer/orders/{orderNo}/refund-requests | RefundBuyerController | BuyerSessionGuard; BuyerCsrfGuard | apps/api/src/refund/refund-buyer.controller.ts |
| 45 | GET | /buyer/refunds/{refundId} | RefundBuyerController | BuyerSessionGuard; BuyerCsrfGuard | apps/api/src/refund/refund-buyer.controller.ts |
| 46 | POST | /buyer/refunds/{refundId}/cancel | RefundBuyerController | BuyerSessionGuard; BuyerCsrfGuard | apps/api/src/refund/refund-buyer.controller.ts |
| 47 | GET | /buyer/session | BuyerController | BuyerSessionGuard; SessionGuard | apps/api/src/buyer/buyer.controller.ts |
| 48 | POST | /buyer/session | BuyerController | BuyerSessionGuard; SessionGuard | apps/api/src/buyer/buyer.controller.ts |
| 49 | POST | /buyer/session/logout | BuyerController | BuyerSessionGuard; SessionGuard | apps/api/src/buyer/buyer.controller.ts |
| 50 | POST | /buyer/session/rotate | BuyerController | BuyerSessionGuard; SessionGuard | apps/api/src/buyer/buyer.controller.ts |
| 51 | POST | /carts | CartController | SessionGuard | apps/api/src/cart/cart.controller.ts |
| 52 | GET | /carts/{cartId} | CartController | SessionGuard | apps/api/src/cart/cart.controller.ts |
| 53 | POST | /carts/{cartId}/cancel | CartController | SessionGuard | apps/api/src/cart/cart.controller.ts |
| 54 | GET | /carts/{cartId}/checkout-input | CartController | SessionGuard | apps/api/src/cart/cart.controller.ts |
| 55 | POST | /carts/{cartId}/items | CartController | SessionGuard | apps/api/src/cart/cart.controller.ts |
| 56 | DELETE | /carts/{cartId}/items/{productId} | CartController | SessionGuard | apps/api/src/cart/cart.controller.ts |
| 57 | PATCH | /carts/{cartId}/items/{productId} | CartController | SessionGuard | apps/api/src/cart/cart.controller.ts |
| 58 | GET | /files | FileController | SessionGuard | apps/api/src/files/file.controller.ts |
| 59 | POST | /files/upload-intent | FileController | SessionGuard | apps/api/src/files/file.controller.ts |
| 60 | GET | /files/{id} | FileController | SessionGuard | apps/api/src/files/file.controller.ts |
| 61 | POST | /files/{id}/confirm | FileController | SessionGuard | apps/api/src/files/file.controller.ts |
| 62 | GET | /files/{id}/download-url | FileController | SessionGuard | apps/api/src/files/file.controller.ts |
| 63 | POST | /files/{id}/rescan | FileController | SessionGuard | apps/api/src/files/file.controller.ts |
| 64 | GET | /health/live | HealthController | - | apps/api/src/health/health.controller.ts |
| 65 | GET | /health/ready | HealthController | - | apps/api/src/health/health.controller.ts |
| 66 | POST | /internal/payment-events | PaymentInternalController | - | apps/api/src/payment-intake/payment-internal.controller.ts |
| 67 | POST | /internal/payment-events/worker/run-once | RecoveryRuntimeController | - | apps/api/src/payment-intake/runtime/recovery-runtime.controller.ts |
| 68 | POST | /internal/payment-events/worker/tick | PaymentInternalController | - | apps/api/src/payment-intake/payment-internal.controller.ts |
| 69 | POST | /internal/payment-events/worker/treap | PaymentInternalController | - | apps/api/src/payment-intake/payment-internal.controller.ts |
| 70 | GET | /merchant/customers | MerchantController | MerchantRoleGuard | apps/api/src/merchant/merchant.controller.ts |
| 71 | POST | /merchant/finance/approval-requests | FinanceGovernanceController | CommercialPlatformGuard | apps/api/src/financial-ledger/governance/finance-governance.controller.ts |
| 72 | GET | /merchant/fulfillment/orders | FulfillmentController | SessionGuard | apps/api/src/fulfillment/fulfillment.controller.ts |
| 73 | POST | /merchant/fulfillment/orders | FulfillmentController | SessionGuard | apps/api/src/fulfillment/fulfillment.controller.ts |
| 74 | GET | /merchant/fulfillment/orders/{orderNo} | FulfillmentController | SessionGuard | apps/api/src/fulfillment/fulfillment.controller.ts |
| 75 | GET | /merchant/fulfillment/orders/{orderNo}/events | FulfillmentController | SessionGuard | apps/api/src/fulfillment/fulfillment.controller.ts |
| 76 | POST | /merchant/fulfillment/orders/{orderNo}/events | FulfillmentController | SessionGuard | apps/api/src/fulfillment/fulfillment.controller.ts |
| 77 | GET | /merchant/fulfillment/service-profiles | FulfillmentController | SessionGuard | apps/api/src/fulfillment/fulfillment.controller.ts |
| 78 | POST | /merchant/fulfillment/service-profiles | FulfillmentController | SessionGuard | apps/api/src/fulfillment/fulfillment.controller.ts |
| 79 | GET | /merchant/identity/access-audit | MerchantIdentityController | SessionGuard | apps/api/src/identity/merchant-identity.controller.ts |
| 80 | GET | /merchant/identity/binding | MerchantIdentityController | SessionGuard | apps/api/src/identity/merchant-identity.controller.ts |
| 81 | GET | /merchant/identity/cases | MerchantIdentityController | SessionGuard | apps/api/src/identity/merchant-identity.controller.ts |
| 82 | POST | /merchant/identity/cases | MerchantIdentityController | SessionGuard | apps/api/src/identity/merchant-identity.controller.ts |
| 83 | GET | /merchant/identity/cases/{caseId}/history | MerchantIdentityController | SessionGuard | apps/api/src/identity/merchant-identity.controller.ts |
| 84 | POST | /merchant/identity/persons | MerchantIdentityController | SessionGuard | apps/api/src/identity/merchant-identity.controller.ts |
| 85 | GET | /merchant/identity/relationships | MerchantIdentityController | SessionGuard | apps/api/src/identity/merchant-identity.controller.ts |
| 86 | POST | /merchant/identity/relationships | MerchantIdentityController | SessionGuard | apps/api/src/identity/merchant-identity.controller.ts |
| 87 | GET | /merchant/kyb/history | MerchantKybController | SessionGuard | apps/api/src/identity/merchant-kyb.controller.ts |
| 88 | POST | /merchant/kyb/resubmit | MerchantKybController | SessionGuard | apps/api/src/identity/merchant-kyb.controller.ts |
| 89 | GET | /merchant/kyb/status | MerchantKybController | SessionGuard | apps/api/src/identity/merchant-kyb.controller.ts |
| 90 | POST | /merchant/kyb/submissions | MerchantKybController | SessionGuard | apps/api/src/identity/merchant-kyb.controller.ts |
| 91 | POST | /merchant/kyb/supplement | MerchantKybController | SessionGuard | apps/api/src/identity/merchant-kyb.controller.ts |
| 92 | GET | /merchant/ops/disputes | MerchantOpsController | SessionGuard | apps/api/src/ops/merchant-ops.controller.ts |
| 93 | GET | /merchant/ops/disputes/{id} | MerchantOpsController | SessionGuard | apps/api/src/ops/merchant-ops.controller.ts |
| 94 | POST | /merchant/ops/disputes/{id}/respond | MerchantOpsController | SessionGuard | apps/api/src/ops/merchant-ops.controller.ts |
| 95 | GET | /merchant/ops/notifications | MerchantOpsController | SessionGuard | apps/api/src/ops/merchant-ops.controller.ts |
| 96 | GET | /merchant/ops/notifications/unread | MerchantOpsController | SessionGuard | apps/api/src/ops/merchant-ops.controller.ts |
| 97 | POST | /merchant/ops/notifications/{id}/read | MerchantOpsController | SessionGuard | apps/api/src/ops/merchant-ops.controller.ts |
| 98 | GET | /merchant/ops/tickets | MerchantOpsController | SessionGuard | apps/api/src/ops/merchant-ops.controller.ts |
| 99 | POST | /merchant/ops/tickets | MerchantOpsController | SessionGuard | apps/api/src/ops/merchant-ops.controller.ts |
| 100 | GET | /merchant/ops/tickets/{id} | MerchantOpsController | SessionGuard | apps/api/src/ops/merchant-ops.controller.ts |
| 101 | POST | /merchant/ops/tickets/{id}/reopen | MerchantOpsController | SessionGuard | apps/api/src/ops/merchant-ops.controller.ts |
| 102 | POST | /merchant/ops/tickets/{id}/reply | MerchantOpsController | SessionGuard | apps/api/src/ops/merchant-ops.controller.ts |
| 103 | GET | /merchant/overview | MerchantController | MerchantRoleGuard; SessionGuard | apps/api/src/merchant/merchant.controller.ts |
| 104 | GET | /merchant/profile | MerchantController | MerchantRoleGuard | apps/api/src/merchant/merchant.controller.ts |
| 105 | PATCH | /merchant/profile | MerchantController | MerchantRoleGuard | apps/api/src/merchant/merchant.controller.ts |
| 106 | GET | /merchant/provider-account | MerchantProviderAccountController | MerchantRoleGuard | apps/api/src/providers/merchant-provider-account.controller.ts |
| 107 | POST | /merchant/provider-account | MerchantProviderAccountController | MerchantRoleGuard; SessionGuard | apps/api/src/providers/merchant-provider-account.controller.ts |
| 108 | GET | /merchant/provider-account/binding | MerchantProviderAccountController | MerchantRoleGuard | apps/api/src/providers/merchant-provider-account.controller.ts |
| 109 | POST | /merchant/provider-account/binding/activate | MerchantProviderAccountController | MerchantRoleGuard | apps/api/src/providers/merchant-provider-account.controller.ts |
| 110 | GET | /merchant/provider-account/capabilities | MerchantProviderAccountController | MerchantRoleGuard | apps/api/src/providers/merchant-provider-account.controller.ts |
| 111 | GET | /merchant/refunds | MerchantOperationsController | MerchantRoleGuard; SessionGuard | apps/api/src/merchant/merchant-operations.controller.ts |
| 112 | POST | /merchant/refunds | MerchantOperationsController | MerchantRoleGuard | apps/api/src/merchant/merchant-operations.controller.ts |
| 113 | GET | /merchant/refunds/{refundId} | MerchantOperationsController | MerchantRoleGuard | apps/api/src/merchant/merchant-operations.controller.ts |
| 114 | GET | /merchant/review-status | MerchantOperationsController | MerchantRoleGuard | apps/api/src/merchant/merchant-operations.controller.ts |
| 115 | GET | /merchant/settlement/applications | SettlementCenterController | CsrfGuard; MerchantRoleGuard | apps/api/src/settlement/settlement-center.controller.ts |
| 116 | POST | /merchant/settlement/applications | SettlementCenterController | CsrfGuard; MerchantRoleGuard | apps/api/src/settlement/settlement-center.controller.ts |
| 117 | GET | /merchant/settlement/center | SettlementCenterController | CsrfGuard; MerchantRoleGuard; SessionGuard | apps/api/src/settlement/settlement-center.controller.ts |
| 118 | GET | /merchant/team/invitations | MerchantTeamController | MerchantRoleGuard | apps/api/src/merchant/merchant-team.controller.ts |
| 119 | POST | /merchant/team/invitations | MerchantTeamController | MerchantRoleGuard | apps/api/src/merchant/merchant-team.controller.ts |
| 120 | POST | /merchant/team/invitations/accept | MerchantTeamController | MerchantRoleGuard | apps/api/src/merchant/merchant-team.controller.ts |
| 121 | PATCH | /merchant/team/invitations/{invitationId}/cancel | MerchantTeamController | MerchantRoleGuard | apps/api/src/merchant/merchant-team.controller.ts |
| 122 | POST | /merchant/team/invitations/{invitationId}/resend | MerchantTeamController | MerchantRoleGuard | apps/api/src/merchant/merchant-team.controller.ts |
| 123 | GET | /merchant/team/members | MerchantTeamController | MerchantRoleGuard; SessionGuard | apps/api/src/merchant/merchant-team.controller.ts |
| 124 | PATCH | /merchant/team/members/{userId}/remove | MerchantTeamController | MerchantRoleGuard | apps/api/src/merchant/merchant-team.controller.ts |
| 125 | PATCH | /merchant/team/members/{userId}/role | MerchantTeamController | MerchantRoleGuard | apps/api/src/merchant/merchant-team.controller.ts |
| 126 | GET | /merchant/team/permissions | MerchantTeamController | MerchantRoleGuard | apps/api/src/merchant/merchant-team.controller.ts |
| 127 | GET | /merchant/transactions | MerchantOperationsController | MerchantRoleGuard | apps/api/src/merchant/merchant-operations.controller.ts |
| 128 | GET | /orders | OrderController | MerchantRoleGuard; SessionGuard | apps/api/src/order/order.controller.ts |
| 129 | GET | /orders/page | OrderController | MerchantRoleGuard | apps/api/src/order/order.controller.ts |
| 130 | POST | /orders/{orderId}/refund-requests | RefundBuyerController | BuyerSessionGuard; BuyerCsrfGuard | apps/api/src/refund/refund-buyer.controller.ts |
| 131 | GET | /orders/{orderNo} | OrderController | MerchantRoleGuard | apps/api/src/order/order.controller.ts |
| 132 | POST | /platform/account-lifecycle/close | PlatformAccountLifecycleController | PlatformGuard | apps/api/src/identity/account-lifecycle.controller.ts |
| 133 | POST | /platform/account-lifecycle/closure-request | PlatformAccountLifecycleController | PlatformGuard | apps/api/src/identity/account-lifecycle.controller.ts |
| 134 | GET | /platform/account-lifecycle/current | PlatformAccountLifecycleController | PlatformGuard; SessionGuard | apps/api/src/identity/account-lifecycle.controller.ts |
| 135 | POST | /platform/account-lifecycle/export-request | PlatformAccountLifecycleController | PlatformGuard | apps/api/src/identity/account-lifecycle.controller.ts |
| 136 | POST | /platform/account-lifecycle/grace | PlatformAccountLifecycleController | PlatformGuard | apps/api/src/identity/account-lifecycle.controller.ts |
| 137 | POST | /platform/account-lifecycle/verify | PlatformAccountLifecycleController | PlatformGuard | apps/api/src/identity/account-lifecycle.controller.ts |
| 138 | POST | /platform/account-lifecycle/{tenantId}/{userId}/legal-hold | PlatformAccountLifecycleController | PlatformGuard | apps/api/src/identity/account-lifecycle.controller.ts |
| 139 | POST | /platform/account-lifecycle/{tenantId}/{userId}/legal-hold/release | PlatformAccountLifecycleController | PlatformGuard | apps/api/src/identity/account-lifecycle.controller.ts |
| 140 | GET | /platform/audit | PlatformController | PlatformGuard | apps/api/src/platform/platform.controller.ts |
| 141 | POST | /platform/auth/login | PlatformAuthController | PlatformGuard | apps/api/src/platform/platform-auth.controller.ts |
| 142 | POST | /platform/auth/logout | PlatformAuthController | PlatformGuard | apps/api/src/platform/platform-auth.controller.ts |
| 143 | GET | /platform/auth/me | PlatformAuthController | PlatformGuard | apps/api/src/platform/platform-auth.controller.ts |
| 144 | POST | /platform/auth/mfa/confirm | PlatformAuthController | PlatformGuard | apps/api/src/platform/platform-auth.controller.ts |
| 145 | POST | /platform/auth/mfa/enroll | PlatformAuthController | PlatformGuard | apps/api/src/platform/platform-auth.controller.ts |
| 146 | POST | /platform/auth/mfa/recovery/{requestId}/review | PlatformAuthController | PlatformGuard | apps/api/src/platform/platform-auth.controller.ts |
| 147 | POST | /platform/auth/mfa/step-up/challenge | PlatformAuthController | PlatformGuard | apps/api/src/platform/platform-auth.controller.ts |
| 148 | GET | /platform/dashboard | PlatformController | PlatformGuard | apps/api/src/platform/platform.controller.ts |
| 149 | GET | /platform/finance/approvals/{applicationId} | FinanceGovernanceController | CommercialPlatformGuard | apps/api/src/financial-ledger/governance/finance-governance.controller.ts |
| 150 | POST | /platform/finance/approvals/{applicationId}/decide | FinanceGovernanceController | CommercialPlatformGuard | apps/api/src/financial-ledger/governance/finance-governance.controller.ts |
| 151 | GET | /platform/finance/periods/{period} | FinanceGovernanceController | CommercialPlatformGuard | apps/api/src/financial-ledger/governance/finance-governance.controller.ts |
| 152 | POST | /platform/finance/periods/{period}/lock | FinanceGovernanceController | CommercialPlatformGuard | apps/api/src/financial-ledger/governance/finance-governance.controller.ts |
| 153 | GET | /platform/financial-observation | FinancialObservationController | PlatformGuard | apps/api/src/financial-ledger/observation/financial-observation.controller.ts |
| 154 | GET | /platform/identity/cases | PlatformIdentityController | PlatformGuard | apps/api/src/identity/platform-identity.controller.ts |
| 155 | POST | /platform/identity/cases/{caseId}/decision | PlatformIdentityController | PlatformGuard | apps/api/src/identity/platform-identity.controller.ts |
| 156 | GET | /platform/identity/cases/{caseId}/history | PlatformIdentityController | PlatformGuard | apps/api/src/identity/platform-identity.controller.ts |
| 157 | POST | /platform/identity/lifecycle/cases/{caseId}/appeal | PlatformIdentityLifecycleController | PlatformGuard | apps/api/src/identity/identity-lifecycle.controller.ts |
| 158 | POST | /platform/identity/lifecycle/cases/{caseId}/kyc-submission | PlatformIdentityLifecycleController | PlatformGuard | apps/api/src/identity/identity-lifecycle.controller.ts |
| 159 | POST | /platform/identity/lifecycle/objects | PlatformIdentityLifecycleController | PlatformGuard | apps/api/src/identity/identity-lifecycle.controller.ts |
| 160 | POST | /platform/identity/lifecycle/objects/delete-request | PlatformIdentityLifecycleController | PlatformGuard | apps/api/src/identity/identity-lifecycle.controller.ts |
| 161 | POST | /platform/identity/lifecycle/objects/download-request | PlatformIdentityLifecycleController | PlatformGuard | apps/api/src/identity/identity-lifecycle.controller.ts |
| 162 | GET | /platform/identity/lifecycle/payout-eligibility | PlatformIdentityLifecycleController | PlatformGuard | apps/api/src/identity/identity-lifecycle.controller.ts |
| 163 | GET | /platform/identity/lifecycle/review-policy | PlatformIdentityLifecycleController | PlatformGuard | apps/api/src/identity/identity-lifecycle.controller.ts |
| 164 | GET | /platform/identity/lifecycle/subjects | PlatformIdentityLifecycleController | PlatformGuard | apps/api/src/identity/identity-lifecycle.controller.ts |
| 165 | POST | /platform/identity/lifecycle/subjects | PlatformIdentityLifecycleController | PlatformGuard; SessionGuard | apps/api/src/identity/identity-lifecycle.controller.ts |
| 166 | GET | /platform/ledger | PlatformOperationsController | CommercialPlatformGuard | apps/api/src/platform/platform-operations.controller.ts |
| 167 | GET | /platform/ledger/projection | PlatformOperationsController | CommercialPlatformGuard | apps/api/src/platform/platform-operations.controller.ts |
| 168 | GET | /platform/merchant-reviews | PlatformOperationsController | CommercialPlatformGuard | apps/api/src/platform/platform-operations.controller.ts |
| 169 | POST | /platform/merchant-reviews/{tenantId}/decide | PlatformOperationsController | CommercialPlatformGuard | apps/api/src/platform/platform-operations.controller.ts |
| 170 | GET | /platform/merchants | PlatformController | PlatformGuard | apps/api/src/platform/platform.controller.ts |
| 171 | GET | /platform/merchants/{id} | PlatformController | PlatformGuard | apps/api/src/platform/platform.controller.ts |
| 172 | POST | /platform/merchants/{id}/status | PlatformController | PlatformGuard | apps/api/src/platform/platform.controller.ts |
| 173 | POST | /platform/onboarding/appeal | PlatformOnboardingController | PlatformGuard; CsrfGuard | apps/api/src/merchant/onboarding.controller.ts |
| 174 | GET | /platform/onboarding/capability | PlatformOnboardingController | PlatformGuard; CsrfGuard | apps/api/src/merchant/onboarding.controller.ts |
| 175 | GET | /platform/onboarding/csrf-token | PlatformOnboardingController | PlatformGuard; CsrfGuard; SessionGuard | apps/api/src/merchant/onboarding.controller.ts |
| 176 | PATCH | /platform/onboarding/draft | PlatformOnboardingController | PlatformGuard; CsrfGuard | apps/api/src/merchant/onboarding.controller.ts |
| 177 | GET | /platform/onboarding/provider-status | PlatformOnboardingController | PlatformGuard; CsrfGuard | apps/api/src/merchant/onboarding.controller.ts |
| 178 | POST | /platform/onboarding/provider-status/{tenantId} | PlatformOnboardingController | PlatformGuard; CsrfGuard | apps/api/src/merchant/onboarding.controller.ts |
| 179 | POST | /platform/onboarding/review/{tenantId} | PlatformOnboardingController | PlatformGuard; CsrfGuard | apps/api/src/merchant/onboarding.controller.ts |
| 180 | POST | /platform/onboarding/submit | PlatformOnboardingController | PlatformGuard; CsrfGuard | apps/api/src/merchant/onboarding.controller.ts |
| 181 | GET | /platform/ops/audit | PlatformOpsController | PlatformGuard | apps/api/src/ops/platform-ops.controller.ts |
| 182 | GET | /platform/ops/disputes | PlatformOpsController | PlatformGuard | apps/api/src/ops/platform-ops.controller.ts |
| 183 | GET | /platform/ops/disputes/{id} | PlatformOpsController | PlatformGuard | apps/api/src/ops/platform-ops.controller.ts |
| 184 | POST | /platform/ops/disputes/{id}/close | PlatformOpsController | PlatformGuard | apps/api/src/ops/platform-ops.controller.ts |
| 185 | POST | /platform/ops/disputes/{id}/link-tenant | PlatformOpsController | PlatformGuard | apps/api/src/ops/platform-ops.controller.ts |
| 186 | POST | /platform/ops/disputes/{id}/request-evidence | PlatformOpsController | PlatformGuard | apps/api/src/ops/platform-ops.controller.ts |
| 187 | POST | /platform/ops/disputes/{id}/resolve | PlatformOpsController | PlatformGuard | apps/api/src/ops/platform-ops.controller.ts |
| 188 | POST | /platform/ops/disputes/{id}/under-review | PlatformOpsController | PlatformGuard | apps/api/src/ops/platform-ops.controller.ts |
| 189 | GET | /platform/ops/governance | PlatformReportingController | CommercialPlatformGuard | apps/api/src/reporting/reporting.controller.ts |
| 190 | GET | /platform/ops/notifications | PlatformOpsController | PlatformGuard | apps/api/src/ops/platform-ops.controller.ts |
| 191 | GET | /platform/ops/notifications/unread | PlatformOpsController | PlatformGuard | apps/api/src/ops/platform-ops.controller.ts |
| 192 | POST | /platform/ops/notifications/{id}/read | PlatformOpsController | PlatformGuard | apps/api/src/ops/platform-ops.controller.ts |
| 193 | GET | /platform/ops/outbox | PlatformOpsController | PlatformGuard | apps/api/src/ops/platform-ops.controller.ts |
| 194 | POST | /platform/ops/outbox/relay | PlatformOpsController | PlatformGuard | apps/api/src/ops/platform-ops.controller.ts |
| 195 | POST | /platform/ops/outbox/{id}/retry | PlatformOpsController | PlatformGuard | apps/api/src/ops/platform-ops.controller.ts |
| 196 | GET | /platform/ops/roles | PlatformOpsController | PlatformGuard | apps/api/src/ops/platform-ops.controller.ts |
| 197 | GET | /platform/ops/settings | PlatformOpsController | PlatformGuard | apps/api/src/ops/platform-ops.controller.ts |
| 198 | PUT | /platform/ops/settings/{key} | PlatformOpsController | PlatformGuard | apps/api/src/ops/platform-ops.controller.ts |
| 199 | GET | /platform/ops/tickets | PlatformOpsController | PlatformGuard | apps/api/src/ops/platform-ops.controller.ts |
| 200 | GET | /platform/ops/tickets/{id} | PlatformOpsController | PlatformGuard | apps/api/src/ops/platform-ops.controller.ts |
| 201 | POST | /platform/ops/tickets/{id}/assign | PlatformOpsController | PlatformGuard | apps/api/src/ops/platform-ops.controller.ts |
| 202 | POST | /platform/ops/tickets/{id}/close | PlatformOpsController | PlatformGuard | apps/api/src/ops/platform-ops.controller.ts |
| 203 | POST | /platform/ops/tickets/{id}/reopen | PlatformOpsController | PlatformGuard | apps/api/src/ops/platform-ops.controller.ts |
| 204 | POST | /platform/ops/tickets/{id}/reply | PlatformOpsController | PlatformGuard | apps/api/src/ops/platform-ops.controller.ts |
| 205 | POST | /platform/ops/tickets/{id}/resolve | PlatformOpsController | PlatformGuard | apps/api/src/ops/platform-ops.controller.ts |
| 206 | POST | /platform/ops/tickets/{id}/start | PlatformOpsController | PlatformGuard | apps/api/src/ops/platform-ops.controller.ts |
| 207 | GET | /platform/ops/users | PlatformOpsController | PlatformGuard | apps/api/src/ops/platform-ops.controller.ts |
| 208 | POST | /platform/ops/users/{id}/role | PlatformOpsController | PlatformGuard | apps/api/src/ops/platform-ops.controller.ts |
| 209 | POST | /platform/ops/users/{id}/status | PlatformOpsController | PlatformGuard | apps/api/src/ops/platform-ops.controller.ts |
| 210 | GET | /platform/orders | PlatformController | PlatformGuard | apps/api/src/platform/platform.controller.ts |
| 211 | GET | /platform/orders/{orderNo}/detail | PlatformOperationsController | CommercialPlatformGuard | apps/api/src/platform/platform-operations.controller.ts |
| 212 | GET | /platform/overview | PlatformReportingController | CommercialPlatformGuard; SessionGuard | apps/api/src/reporting/reporting.controller.ts |
| 213 | GET | /platform/products | PlatformController | PlatformGuard | apps/api/src/platform/platform.controller.ts |
| 214 | GET | /platform/reconciliation | FinancialObservationController | PlatformGuard | apps/api/src/financial-ledger/observation/financial-observation.controller.ts |
| 215 | GET | /platform/refunds | PlatformRefundController | PlatformGuard; CommercialPlatformGuard | apps/api/src/refund/platform-refund.controller.ts |
| 216 | POST | /platform/refunds/{refundId}/decision | PlatformRefundController | PlatformGuard; CommercialPlatformGuard | apps/api/src/refund/platform-refund.controller.ts |
| 217 | POST | /platform/refunds/{refundId}/resolve-unknown | PlatformRefundController | PlatformGuard; CommercialPlatformGuard | apps/api/src/refund/platform-refund.controller.ts |
| 218 | GET | /platform/refunds/{refundId}/result | PlatformRefundController | PlatformGuard; CommercialPlatformGuard | apps/api/src/refund/platform-refund.controller.ts |
| 219 | POST | /platform/refunds/{refundId}/review | PlatformRefundController | PlatformGuard; CommercialPlatformGuard | apps/api/src/refund/platform-refund.controller.ts |
| 220 | POST | /platform/refunds/{refundId}/submit | PlatformRefundController | PlatformGuard; CommercialPlatformGuard | apps/api/src/refund/platform-refund.controller.ts |
| 221 | GET | /platform/reports/overview | PlatformReportingController | CommercialPlatformGuard | apps/api/src/reporting/reporting.controller.ts |
| 222 | GET | /platform/risk | PlatformOperationsController | CommercialPlatformGuard | apps/api/src/platform/platform-operations.controller.ts |
| 223 | GET | /platform/stores | PlatformController | PlatformGuard | apps/api/src/platform/platform.controller.ts |
| 224 | GET | /products | ProductController | MerchantRoleGuard; SessionGuard | apps/api/src/product/product.controller.ts |
| 225 | POST | /products | ProductController | MerchantRoleGuard | apps/api/src/product/product.controller.ts |
| 226 | DELETE | /products/{id} | ProductController | MerchantRoleGuard | apps/api/src/product/product.controller.ts |
| 227 | GET | /products/{id} | ProductController | MerchantRoleGuard | apps/api/src/product/product.controller.ts |
| 228 | PATCH | /products/{id} | ProductController | MerchantRoleGuard | apps/api/src/product/product.controller.ts |
| 229 | PATCH | /products/{id}/status | ProductController | MerchantRoleGuard | apps/api/src/product/product.controller.ts |
| 230 | POST | /provider-webhooks/{providerId} | ProviderWebhookController | - | apps/api/src/providers/provider-webhook.controller.ts |
| 231 | POST | /public/orders | PublicOrderController | RateLimitGuard | apps/api/src/order/public-order.controller.ts |
| 232 | POST | /public/orders/{orderNo}/cancel | PublicOrderController | RateLimitGuard | apps/api/src/order/public-order.controller.ts |
| 233 | POST | /public/orders/{orderNo}/download-url | PublicOrderController | RateLimitGuard | apps/api/src/order/public-order.controller.ts |
| 234 | POST | /public/orders/{orderNo}/pay | PublicOrderController | RateLimitGuard | apps/api/src/order/public-order.controller.ts |
| 235 | POST | /public/orders/{orderNo}/query | PublicOrderController | RateLimitGuard | apps/api/src/order/public-order.controller.ts |
| 236 | GET | /public/stores/{slug} | PublicOrderController | RateLimitGuard | apps/api/src/order/public-order.controller.ts |
| 237 | GET | /public/stores/{slug}/products | PublicOrderController | RateLimitGuard | apps/api/src/order/public-order.controller.ts |
| 238 | GET | /public/stores/{slug}/products/{id} | PublicOrderController | RateLimitGuard | apps/api/src/order/public-order.controller.ts |
| 239 | GET | /public/websites/{slug} | PublicWebsiteController | - | apps/api/src/website/public-website.controller.ts |
| 240 | GET | /public/websites/{slug}/images/{fileId} | PublicWebsiteController | - | apps/api/src/website/public-website.controller.ts |
| 241 | POST | /quotes | QuoteController | SessionGuard | apps/api/src/quote/quote.controller.ts |
| 242 | POST | /quotes/{quoteId}/access/revoke | QuoteController | SessionGuard | apps/api/src/quote/quote.controller.ts |
| 243 | POST | /quotes/{quoteId}/consume | QuoteController | SessionGuard | apps/api/src/quote/quote.controller.ts |
| 244 | GET | /quotes/{quoteId}/history | QuoteController | SessionGuard | apps/api/src/quote/quote.controller.ts |
| 245 | GET | /store | StoreController | MerchantRoleGuard; SessionGuard | apps/api/src/store/store.controller.ts |
| 246 | POST | /store | StoreController | MerchantRoleGuard | apps/api/src/store/store.controller.ts |
| 247 | PATCH | /store/{id} | StoreController | MerchantRoleGuard | apps/api/src/store/store.controller.ts |
| 248 | POST | /store/{id}/pause | StoreController | MerchantRoleGuard | apps/api/src/store/store.controller.ts |
| 249 | POST | /store/{id}/publish | StoreController | MerchantRoleGuard | apps/api/src/store/store.controller.ts |
| 250 | POST | /store/{id}/resume | StoreController | MerchantRoleGuard | apps/api/src/store/store.controller.ts |
| 251 | GET | /website | WebsiteController | SessionGuard | apps/api/src/website/website.controller.ts |
| 252 | POST | /website | WebsiteController | SessionGuard | apps/api/src/website/website.controller.ts |
| 253 | DELETE | /website/pages/{pageId} | WebsiteController | SessionGuard | apps/api/src/website/website.controller.ts |
| 254 | GET | /website/pages/{pageId} | WebsiteController | SessionGuard | apps/api/src/website/website.controller.ts |
| 255 | PATCH | /website/pages/{pageId} | WebsiteController | SessionGuard | apps/api/src/website/website.controller.ts |
| 256 | PATCH | /website/pages/{pageId}/draft | WebsiteController | SessionGuard | apps/api/src/website/website.controller.ts |
| 257 | POST | /website/pages/{pageId}/home | WebsiteController | SessionGuard | apps/api/src/website/website.controller.ts |
| 258 | GET | /website/templates | WebsiteController | SessionGuard | apps/api/src/website/website.controller.ts |
| 259 | POST | /website/templates | WebsiteController | SessionGuard | apps/api/src/website/website.controller.ts |
| 260 | GET | /website/templates/gallery | WebsiteController | SessionGuard | apps/api/src/website/website.controller.ts |
| 261 | GET | /website/templates/{templateId} | WebsiteController | SessionGuard | apps/api/src/website/website.controller.ts |
| 262 | POST | /website/templates/{templateId}/import | WebsiteController | SessionGuard | apps/api/src/website/website.controller.ts |
| 263 | GET | /website/theme-presets | WebsiteController | SessionGuard | apps/api/src/website/website.controller.ts |
| 264 | PATCH | /website/{websiteId} | WebsiteController | SessionGuard | apps/api/src/website/website.controller.ts |
| 265 | GET | /website/{websiteId}/pages | WebsiteController | SessionGuard | apps/api/src/website/website.controller.ts |
| 266 | POST | /website/{websiteId}/pages | WebsiteController | SessionGuard | apps/api/src/website/website.controller.ts |
| 267 | POST | /website/{websiteId}/pages/reorder | WebsiteController | SessionGuard | apps/api/src/website/website.controller.ts |
| 268 | GET | /website/{websiteId}/publish | WebsiteController | SessionGuard | apps/api/src/website/website.controller.ts |
| 269 | POST | /website/{websiteId}/publish | WebsiteController | SessionGuard | apps/api/src/website/website.controller.ts |
| 270 | GET | /website/{websiteId}/releases | WebsiteController | SessionGuard | apps/api/src/website/website.controller.ts |
| 271 | POST | /website/{websiteId}/rollback | WebsiteController | SessionGuard | apps/api/src/website/website.controller.ts |
| 272 | GET | /website/{websiteId}/settings | WebsiteController | SessionGuard | apps/api/src/website/website.controller.ts |
| 273 | PATCH | /website/{websiteId}/settings | WebsiteController | SessionGuard | apps/api/src/website/website.controller.ts |
| 274 | GET | /website/{websiteId}/template/export | WebsiteController | SessionGuard | apps/api/src/website/website.controller.ts |
| 275 | POST | /website/{websiteId}/template/import | WebsiteController | SessionGuard | apps/api/src/website/website.controller.ts |
| 276 | POST | /website/{websiteId}/unpublish | WebsiteController | SessionGuard | apps/api/src/website/website.controller.ts |

## 判定

```text
BACKEND_INVENTORY: SOURCE_EXTRACTED_RUNTIME_UNVERIFIED
API_INVENTORY_COMPLETE: YES
RUNTIME_PASS_NOT_CLAIMED: YES
```
