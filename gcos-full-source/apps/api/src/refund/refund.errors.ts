import { HttpException } from '@nestjs/common';
import { apiError, type ApiErrorCode } from '../common/api-error';

export type RefundErrorCode = Extract<
  ApiErrorCode,
  | 'REFUND_NOT_ALLOWED'
  | 'REFUND_AMOUNT_INVALID'
  | 'REFUND_DUPLICATE'
  | 'REFUND_STATE_CONFLICT'
  | 'REFUND_NOT_FOUND'
  | 'REFUND_EVIDENCE_INVALID'
  | 'REFUND_FORBIDDEN'
  | 'REFUND_AUTHORITATIVE_EVIDENCE_MISSING'
  | 'VALIDATION_ERROR'
  | 'NOT_SUPPORTED'
>;

export class RefundDomainError extends Error {
  constructor(
    readonly code: RefundErrorCode,
    message: string,
    readonly httpStatus: number = 422,
  ) {
    super(message);
    this.name = 'RefundDomainError';
  }
}

export function isRefundDomainError(error: unknown): error is RefundDomainError {
  return error instanceof RefundDomainError;
}

/**
 * Raw evidence failures that mean "this order has no authoritative quote /
 * settlement journal". These originate in 0025 (REFUND_ULID_INVALID,
 * REFUND_DB_ID_INVALID, REFUND_DB_ROW_INVALID:quote_snapshot_jsonb) and 0024
 * (FINANCIAL_REVERSAL_JOURNAL_MISSING), or in JSON hydration. They are never
 * user-facing: refundHttpException maps them to a stable 422.
 */
const AUTHORITATIVE_EVIDENCE_TOKENS: readonly string[] = [
  'REFUND_ULID_INVALID',
  'REFUND_DB_ID_INVALID:original_journal_id',
  'REFUND_DB_ROW_INVALID:quote_snapshot_jsonb',
  'FINANCIAL_REVERSAL_JOURNAL_MISSING',
  'AUTHORITATIVE_EVIDENCE_MISSING',
];

export function isAuthoritativeEvidenceFailure(message: string): boolean {
  return AUTHORITATIVE_EVIDENCE_TOKENS.some((token) => message.includes(token));
}

export function refundHttpException(error: unknown, requestId: string): HttpException {
  if (error instanceof RefundDomainError) {
    return new HttpException(
      JSON.stringify(apiError(error.code, error.message, requestId)),
      error.httpStatus,
    );
  }
  if (error instanceof Error && error.message === 'REFUND_EVIDENCE_INVALID') {
    return new HttpException(
      JSON.stringify(apiError('REFUND_EVIDENCE_INVALID', error.message, requestId)),
      422,
    );
  }
  // Policy B (Commercial V1 Phase 2): a Mock order without authoritative quote
  // or settlement journal must surface a STABLE, non-500 business error. Map the
  // raw PostgreSQL / hydration failures to one public code without leaking SQL.
  if (error instanceof Error && isAuthoritativeEvidenceFailure(error.message)) {
    return new HttpException(
      JSON.stringify(
        apiError(
          'REFUND_AUTHORITATIVE_EVIDENCE_MISSING',
          'Order is not refundable: missing authoritative payment evidence or settlement journal',
          requestId,
        ),
      ),
      422,
    );
  }
  return new HttpException(
    JSON.stringify(apiError('INTERNAL_ERROR', 'Internal refund error', requestId)),
    500,
  );
}
