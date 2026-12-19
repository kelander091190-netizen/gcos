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
  | 'PLATFORM_UNAUTHENTICATED'
  | 'PLATFORM_FORBIDDEN'
  | 'PLATFORM_INVALID_STATUS'
  | 'PLATFORM_REASON_REQUIRED'
  | 'PLATFORM_TENANT_NOT_FOUND'
  | 'MERCHANT_SUSPENDED'
  | 'WEBSITE_LIMIT_REACHED'
  | 'WEBSITE_NOT_FOUND'
  | 'WEBSITE_SLUG_CONFLICT'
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
  | 'CART_QUOTE_CONFLICT';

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
