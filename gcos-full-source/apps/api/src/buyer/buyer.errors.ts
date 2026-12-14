import { HttpException, InternalServerErrorException } from '@nestjs/common';
import { ApiErrorCode, apiError } from '../common/api-error';

/** Domain error carrying an API-local, non-sensitive error code. */
export class BuyerDomainError extends Error {
  constructor(
    readonly code: ApiErrorCode,
    message: string,
    /** Optional explicit HTTP status for additive Phase 20 resolution errors. */
    readonly status?: number,
  ) {
    super(message);
    this.name = 'BuyerDomainError';
  }
}

const STATUS: Partial<Record<ApiErrorCode, number>> = {
  BUYER_SESSION_INVALID: 401,
  BUYER_SESSION_EXPIRED: 401,
  BUYER_SESSION_REVOKED: 401,
  BUYER_RISK_BLOCKED: 403,
  BUYER_CSRF_INVALID: 403,
  BUYER_CLAIM_INVALID: 400,
  BUYER_CLAIM_EXPIRED: 400,
  BUYER_CLAIM_CONFLICT: 409,
  BUYER_CLAIM_RATE_LIMITED: 429,
  BUYER_CLAIM_DELIVERY_UNAVAILABLE: 503,
  BUYER_ORDER_NOT_FOUND: 404,
  BUYER_CART_NOT_FOUND: 404,
  CHECKOUT_QUOTE_INVALID: 400,
  CHECKOUT_CART_INVALID: 400,
  CART_VERSION_CONFLICT: 409,
  CHECKOUT_IDEMPOTENCY_CONFLICT: 409,
  CHECKOUT_PENDING_RECOVERY_REQUIRED: 409,
  CHECKOUT_ATTEMPT_INVALID: 400,
};

export function buyerHttpException(error: unknown, requestId: string): HttpException {
  if (error instanceof HttpException) return error;
  if (error instanceof BuyerDomainError) {
    return new HttpException(
      JSON.stringify(apiError(error.code, error.message, requestId)),
      error.status ?? STATUS[error.code] ?? 400,
    );
  }
  // Never leak SQL, connection objects, tokens or stack traces.
  return new InternalServerErrorException(
    JSON.stringify(apiError('INTERNAL_ERROR', 'Buyer identity request failed', requestId)),
  );
}
