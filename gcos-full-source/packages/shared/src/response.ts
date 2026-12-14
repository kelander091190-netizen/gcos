/**
 * GCOS unified API envelope — aligned with docs/07_OPENAPI_P0.yaml
 * components.schemas.Error and components.responses.Ok.
 * M1-A.1: types only; no business rules.
 */

export interface OkResponse<T = unknown> {
  ok: true;
  data?: T;
  request_id: string;
}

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
 * Frozen HTTP-status contract for the two OPEN-3 error codes (founder-approved
 * 2026-11-24). Deliberately PARTIAL: it records only the two codes whose status
 * is explicitly fixed by that decision. Other codes are intentionally absent —
 * their status is governed by the existing global exception filter and is NOT
 * inferred here.
 *   - NOT_FOUND -> 404 (uniform anti-enumeration response; no resource existence leak)
 *   - QUOTE_IDEMPOTENCY_CONFLICT -> 409 (same idempotency key, different request
 *     content; distinct from QUOTE_ALREADY_CONSUMED legal replay)
 *
 * This is contract metadata only — no runtime behaviour and no SQLSTATE mapping.
 * PostgreSQL P0002 / 22023 -> ErrorCode resolution stays in the future Quote
 * service layer based on concrete business context, never in a global handler.
 */
export const OPEN3_ERROR_HTTP_STATUS: Readonly<Partial<Record<ErrorCode, number>>> = Object.freeze({
  NOT_FOUND: 404,
  QUOTE_IDEMPOTENCY_CONFLICT: 409,
});

/**
 * Founder-approved 2026-11-25 (S1-B D3): QUOTE_AMOUNT_MISMATCH is bound to
 * HTTP 422 — the order principal does not match the Quote product principal.
 * It is a DISTINCT code from QUOTE_IDEMPOTENCY_CONFLICT (409) and MUST NOT be
 * produced by a broad SQLSTATE mapping. This is contract metadata only; the
 * precise detection lives in the Quote service layer's business context.
 */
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

export function ok<T>(data: T, requestId: string): OkResponse<T> {
  return { ok: true, data, request_id: requestId };
}

export function err(
  code: ErrorCode,
  message: string,
  requestId: string,
  retryable = false,
  details?: Array<Record<string, unknown>>,
): ErrorEnvelope {
  return {
    error: { code, message, request_id: requestId, retryable, ...(details ? { details } : {}) },
  };
}
