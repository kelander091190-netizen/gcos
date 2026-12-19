import { ErrorCode, ErrorEnvelope } from '@gcos/shared';

/**
 * API-local error codes. Extends the frozen shared ErrorCode vocabulary WITHOUT
 * modifying the M1-A.1 approved @gcos/shared contract (additive, API-side only).
 * The three AUTH_* additions are cast to the shared ErrorCode type only at the
 * envelope boundary; the frozen contract source files are untouched.
 */
export type ApiErrorCode =
  | 'AUTH_INVALID_CREDENTIALS'
  | 'AUTH_UNAUTHENTICATED'
  | 'AUTH_SESSION_EXPIRED'
  | 'AUTH_EMAIL_CONFLICT'
  | 'AUTH_ACCOUNT_LOCKED'
  | 'AUTH_TOKEN_INVALID'
  | 'AUTH_TOKEN_EXPIRED'
  | 'AUTH_TOKEN_EMAIL_MISMATCH'
  | 'MFA_CODE_INVALID'
  | 'MFA_ENROLLMENT_REQUIRED'
  | 'MFA_STEP_UP_REQUIRED'
  | 'MFA_STEP_UP_FAILED'
  | 'MFA_STEP_UP_UNAUTHENTICATED'
  | 'MFA_STEP_UP_UNAVAILABLE'
  | 'MFA_STEP_UP_INVALID'
  | 'MFA_STEP_UP_EXPIRED'
  | 'MFA_STEP_UP_REPLAY'
  | 'MFA_STEP_UP_CONTEXT_MISMATCH'
  // STEP_UP_003: mandatory body binding + failed SUCCESS-audit denial.
  | 'MFA_STEP_UP_BINDING_REQUIRED'
  | 'MFA_STEP_UP_AUDIT_FAILED'
  // AUDIT-5.1: full operation-target binding (method/route/handler/path/query/resource).
  | 'MFA_STEP_UP_TARGET_REQUIRED'
  | 'MFA_STEP_UP_TARGET_MISMATCH'
  | 'MFA_NOT_ENABLED'
  | 'MFA_RECOVERY_DECISION_INVALID'
  | 'MFA_RECOVERY_REASON_REQUIRED'
  | 'MFA_RECOVERY_REQUEST_NOT_REVIEWABLE'
  | 'MFA_RECOVERY_REQUEST_INVALID'
  | 'MFA_RECOVERY_NOT_APPROVED'
  | 'MFA_RECOVERY_EMAIL_TOKEN_MISMATCH'
  | 'MFA_RECOVERY_SELF_APPROVAL'
  | 'MFA_RECOVERY_REQUEST_EXPIRED'
  | 'LIFECYCLE_FORBIDDEN'
  | 'LIFECYCLE_STATE_CONFLICT'
  | 'LIFECYCLE_LEGAL_HOLD'
  | 'LIFECYCLE_RETENTION_BASIS_REQUIRED'
  | 'CSRF_INVALID'
  | 'AUTH_RATE_LIMITED'
  | 'TENANT_ACCESS_DENIED'
  | 'STORE_SLUG_CONFLICT'
  | 'STORE_LIMIT_REACHED'
  | 'PRODUCT_NOT_FOUND'
  | 'PRODUCT_INVALID_MONEY'
  | 'PRODUCT_INVALID_STATE'
  | 'FILE_NOT_FOUND'
  | 'FILE_INVALID_TYPE'
  | 'FILE_TOO_LARGE'
  | 'FILE_NOT_READY'
  | 'FILE_NO_VERSION'
  | 'FILE_NOT_DOWNLOADABLE'
  | 'FILE_ACCESS_DENIED'
  | 'ORDER_STORE_NOT_FOUND'
  | 'ORDER_STORE_NOT_PUBLIC'
  | 'ORDER_PRODUCT_NOT_FOUND'
  | 'ORDER_PRODUCT_NOT_PUBLISHED'
  | 'ORDER_PRODUCT_MISMATCH'
  | 'ORDER_NO_DELIVERABLE_FILE'
  | 'ORDER_FILE_UNSAFE'
  | 'ORDER_NOT_FOUND'
  | 'ORDER_INVALID_ACCESS'
  | 'ORDER_NOT_PAID'
  | 'ORDER_ENTITLEMENT_MISSING'
  | 'ORDER_STATE_CONFLICT'
  | 'ORDER_PAYMENT_DISABLED'
  | 'ORDER_PAYMENT_PATH_CONFLICT'
  | 'PLATFORM_UNAUTHENTICATED'
  | 'PLATFORM_FORBIDDEN'
  | 'PLATFORM_INVALID_STATUS'
  | 'PLATFORM_REASON_REQUIRED'
  | 'PLATFORM_TENANT_NOT_FOUND'
  | 'MERCHANT_SUSPENDED'
  | 'WEBSITE_LIMIT_REACHED'
  | 'WEBSITE_NOT_FOUND'
  | 'WEBSITE_SLUG_CONFLICT'
  | 'DRAFT_VERSION_CONFLICT'
  | 'DRAFT_VERSION_REQUIRED'
  | 'WEBSITE_PAGE_NOT_FOUND'
  | 'WEBSITE_BLOCK_INVALID'
  | 'WEBSITE_THEME_INVALID'
  | 'WEBSITE_PRODUCT_INVALID'
  | 'WEBSITE_PUBLISH_FAILED'
  | 'WEBSITE_RELEASE_NOT_FOUND'
  | 'WEBSITE_NO_PUBLISH'
  | 'VALIDATION_ERROR'
  | 'NOT_SUPPORTED'
  | 'INTERNAL_ERROR'
  // Task #72 (core commerce): frozen @gcos/shared ERROR_CODES member reused as-is.
  // Emitted when the Quote path fails the approved_currency fail-closed gate, so
  // the client receives an explicit business refusal instead of an opaque 500.
  | 'POLICY_NOT_ALLOWED'
  // OPEN-3 (2026-11-24): uniform anti-enumeration + same-key/different-content.
  | 'NOT_FOUND'
  | 'QUOTE_IDEMPOTENCY_CONFLICT'
  // S1-B D3 (2026-11-25): order principal != Quote product principal (HTTP 422),
  // deliberately distinct from QUOTE_IDEMPOTENCY_CONFLICT (409).
  | 'QUOTE_AMOUNT_MISMATCH'
  // Restored 2026-11-28 (GCOS-MVP05-S2-CODE-QUALITY-AND-TEST-REPAIR-001):
  // these five codes already exist in the frozen @gcos/shared ERROR_CODES
  // vocabulary and keep their original semantics. They were omitted when
  // CartService switched from ErrorCode to ApiErrorCode; adding them restores
  // type correctness without any new code, cast or semantic change.
  | 'CART_MERCHANT_MISMATCH'
  | 'CART_VERSION_CONFLICT'
  | 'PRICE_CHANGED'
  | 'QUOTE_EXPIRED'
  | 'QUOTE_ALREADY_CONSUMED'
  // S2 idempotency correction (founder-approved 2026-11-28,
  // GCOS-MVP05-S2-CART-IDEMPOTENCY-AND-QUOTE-BOUNDARY-CORRECTION-001):
  // an active cart anchored to a different Quote must fail with HTTP 409.
  // API-local additive extension; @gcos/shared and @gcos/contracts stay frozen.
  | 'CART_QUOTE_CONFLICT'
  // S1 Buyer / Guest identity (API-local additive extension).
  | 'BUYER_SESSION_INVALID'
  | 'BUYER_SESSION_EXPIRED'
  | 'BUYER_SESSION_REVOKED'
  | 'BUYER_RISK_BLOCKED'
  | 'BUYER_CSRF_INVALID'
  | 'BUYER_CLAIM_INVALID'
  | 'BUYER_CLAIM_EXPIRED'
  | 'BUYER_CLAIM_CONFLICT'
  | 'BUYER_CLAIM_RATE_LIMITED'
  | 'BUYER_CLAIM_DELIVERY_UNAVAILABLE'
  // Phase 20 buyer commerce closure (API-local additive extensions). The
  // internal order id is never returned to the browser; these codes only
  // describe server-side resolution failures for display order numbers.
  | 'BUYER_ORDER_NOT_FOUND'
  | 'BUYER_CART_NOT_FOUND'
  // D-7 buyer checkout (API-local additive extension).
  | 'CHECKOUT_QUOTE_INVALID'
  | 'CHECKOUT_CART_INVALID'
  | 'CHECKOUT_IDEMPOTENCY_CONFLICT'
  | 'CHECKOUT_PENDING_RECOVERY_REQUIRED'
  | 'CHECKOUT_ATTEMPT_INVALID'
  // R1 refund business channel (API-local additive extension). REFUND_NOT_ALLOWED
  // is an existing frozen shared/contracts member, reused here without changing
  // its semantics. The other codes are additive API-side extensions only.
  | 'REFUND_NOT_ALLOWED'
  | 'REFUND_AMOUNT_INVALID'
  | 'REFUND_DUPLICATE'
  | 'REFUND_STATE_CONFLICT'
  | 'REFUND_LEDGER_STATE_MISMATCH'
  | 'REFUND_FORBIDDEN'
  | 'REFUND_NOT_FOUND'
  | 'REFUND_EVIDENCE_INVALID'
  | 'REFUND_PROVIDER_UNAVAILABLE'
  // Commercial V1 Phase 2 / policy B: no authoritative quote/journal evidence.
  | 'REFUND_AUTHORITATIVE_EVIDENCE_MISSING'
  // Commercial V1 operations (API-local additive extensions).
  | 'PLATFORM_STEP_UP_FAILED'
  | 'PRODUCT_NOT_PUBLISHABLE'
  | 'MERCHANT_PROFILE_INCOMPLETE'
  | 'STORE_NO_PUBLISHABLE_PRODUCT'
  // Phase 3.1 A-D source implementation (API-local additive extensions).
  // No @gcos/shared / @gcos/contracts vocabulary is changed.
  | 'IDENTITY_FORBIDDEN'
  | 'IDENTITY_NOT_FOUND'
  | 'IDENTITY_STATE_CONFLICT'
  | 'IDENTITY_EVIDENCE_INVALID'
  | 'IDENTITY_ACCESS_DENIED'
  | 'IDENTITY_STORAGE_UNAVAILABLE'
  // Internal-ops bounded context (INTERNAL_SIMULATION / LOCAL_ONLY), additive only.
  | 'OPS_NOT_FOUND'
  | 'OPS_FORBIDDEN'
  | 'OPS_STATE_CONFLICT'
  | 'OPS_TERMINAL_STATE'
  | 'OPS_DUPLICATE'
  | 'OPS_MUTATIONS_DISABLED'
  | 'OPS_OWNER_REQUIRED'
  | 'OPS_SETTING_KEY_FORBIDDEN'
  | 'OPS_INVALID_INPUT'
  | 'OPS_IDEMPOTENCY_CONFLICT'
  // Phase 14 atomic Ops mutations (API-local additive extensions). No shared
  // ErrorCode vocabulary or frozen contract is modified.
  | 'OPS_DISPUTE_NOT_FOUND'
  | 'OPS_DISPUTE_STATE_CONFLICT'
  | 'OPS_TICKET_NOT_FOUND'
  | 'OPS_TICKET_STATE_CONFLICT'
  | 'OPS_TICKET_FORBIDDEN'
  | 'OPS_NOTIFICATION_NOT_FOUND'
  | 'OPS_NOTIFICATION_FORBIDDEN'
  | 'OPS_STATUS_REQUIRED'
  // OPS-001: real dependency probe failure (HTTP 503); additive API-local code.
  | 'OPS_DEPENDENCY_UNAVAILABLE'
  // Phase31 WS-B: server-validated idempotency and ADM-006 feature flags.
  | 'IDEMPOTENCY_KEY_INVALID'
  | 'FLAG_PERSISTENCE_UNAVAILABLE'
  | 'FLAG_NOT_FOUND'
  | 'FLAG_DUPLICATE'
  | 'FLAG_INVALID_INPUT'
  | 'FLAG_STATE_CONFLICT'
  | 'FLAG_VERSION_CONFLICT'
  | 'FLAG_APPROVAL_REQUIRED'
  | 'FLAG_SELF_APPROVAL_FORBIDDEN'
  | 'FLAG_ROLE_FORBIDDEN'
  | 'FLAG_CAPABILITY_DISABLED'
  // Phase 11 provider foundation (API-local additive extensions). No shared
  // ErrorCode vocabulary or frozen payment/refund contract is modified.
  | 'PROVIDER_NOT_CONFIGURED'
  | 'PROVIDER_CAPABILITY_PENDING'
  | 'PROVIDER_WEBHOOK_INVALID'
  | 'PROVIDER_EVENT_DUPLICATE'
  | 'PROVIDER_BINDING_REQUIRED'
  | 'PROVIDER_TENANT_UNRESOLVED'
  // Phase 21B+22 Workstream B merchant team management (API-local additive).
  | 'TEAM_MEMBER_NOT_FOUND'
  | 'TEAM_INVITATION_NOT_FOUND'
  | 'TEAM_INVITATION_INVALID'
  | 'TEAM_INVITATION_EXPIRED'
  | 'TEAM_INVITATION_CONFLICT'
  | 'TEAM_OWNER_PROTECTED'
  | 'TEAM_EMAIL_MISMATCH'
  | 'TEAM_MEMBER_EXISTS'
  | 'TEAM_ROLE_INVALID'
  // Second unified remaining implementation (API-local additive extensions).
  // Subscription / usage / incident public HTTP contracts only; no frozen
  // @gcos/shared ErrorCode vocabulary or @gcos/contracts source is modified.
  | 'SUBSCRIPTION_NOT_FOUND'
  | 'SUBSCRIPTION_STATE_CONFLICT'
  | 'SUBSCRIPTION_INVALID'
  | 'SUBSCRIPTION_FORBIDDEN'
  | 'USAGE_INVALID'
  | 'USAGE_FORBIDDEN'
  | 'INCIDENT_NOT_FOUND'
  | 'INCIDENT_STATE_CONFLICT'
  | 'INCIDENT_FORBIDDEN'
  | 'INCIDENT_INVALID'
  // P0-03 finance governance concurrency (API-local additive; frozen shared
  // ErrorCode vocabulary and @gcos/contracts are untouched). Returned when a
  // concurrent reviewer/period transition loses the 0071 DB-level guard claim.
  | 'FINANCE_APPROVAL_DECIDED'
  | 'FINANCE_PERIOD_TRANSITION_INVALID';

/** Construct a shared-compatible error envelope (same shape as `err()`). */
export function apiError(code: ApiErrorCode, message: string, requestId: string): ErrorEnvelope {
  return {
    error: {
      code: code as ErrorCode,
      message,
      request_id: requestId,
      retryable: false,
    },
  };
}
