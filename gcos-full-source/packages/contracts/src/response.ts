/**
 * GCOS M1-A.2 shared response / error contract.
 *
 * Traceability (see docs/M1A2_TA101_DTO_TRACEABILITY.md):
 *  - docs/07_OPENAPI_P0.yaml components.schemas.Error / responses.Ok
 *  - packages/shared/src/response.ts (M1-A.1 canonical envelope)
 *
 * M1-A.2 scope: contract types only. No business rules, no refund-specific
 * additions. Field names mirror the frozen envelope byte-for-byte so that the
 * M1-A.2 OpenAPI subset stays compatible with the M1-A.1 runtime filter.
 */

export interface OkEnvelope<T = unknown> {
  ok: true;
  data?: T;
  request_id: string;
}

/**
 * Error codes inherited verbatim from docs/07_OPENAPI_P0.yaml (13 values) plus
 * VALIDATION_ERROR / INTERNAL_ERROR already present in @gcos/shared (M1-A.1).
 * M1-A.2 introduced no new codes. The final two codes (NOT_FOUND /
 * QUOTE_IDEMPOTENCY_CONFLICT) were added later by the founder-approved OPEN-3
 * contract sync (2026-11-24) and are mirrored from @gcos/shared.
 */
export const ERROR_CODES = [
  'AUTH_INVALID_CREDENTIALS',
  'AUTH_RATE_LIMITED',
  'TENANT_ACCESS_DENIED',
  'CART_MERCHANT_MISMATCH',
  'CART_VERSION_CONFLICT',
  'QUOTE_EXPIRED',
  'QUOTE_ALREADY_CONSUMED',
  'PRICE_CHANGED',
  'PAYMENT_STATE_CONFLICT',
  'REFUND_NOT_ALLOWED',
  'FILE_QUARANTINED',
  'POLICY_NOT_ALLOWED',
  'NOT_SUPPORTED',
  'VALIDATION_ERROR',
  'INTERNAL_ERROR',
  'NOT_FOUND',
  'QUOTE_IDEMPOTENCY_CONFLICT',
  'QUOTE_AMOUNT_MISMATCH',
] as const;

export type ErrorCode = (typeof ERROR_CODES)[number];

/**
 * Mirror of @gcos/shared OPEN3_ERROR_HTTP_STATUS. Only the two founder-frozen
 * OPEN-3 codes are recorded; other codes keep their status in the global filter.
 * Contract metadata only — no runtime behaviour, no SQLSTATE mapping.
 */
export const OPEN3_ERROR_HTTP_STATUS: Readonly<Partial<Record<ErrorCode, number>>> = Object.freeze({
  NOT_FOUND: 404,
  QUOTE_IDEMPOTENCY_CONFLICT: 409,
});

/** Mirror of @gcos/shared D3_AMOUNT_MISMATCH_HTTP_STATUS (founder 2026-11-25).
 *  Contract metadata only: QUOTE_AMOUNT_MISMATCH -> 422, distinct from 409. */
export const D3_AMOUNT_MISMATCH_HTTP_STATUS: Readonly<Partial<Record<ErrorCode, number>>> =
  Object.freeze({
    QUOTE_AMOUNT_MISMATCH: 422,
  });

export interface ErrorEnvelope {
  error: {
    code: ErrorCode;
    message: string;
    request_id: string;
    retryable: boolean;
    details?: Array<Record<string, unknown>>;
  };
}
