import { HttpException, HttpStatus } from '@nestjs/common';
import { apiError } from '../common/api-error';
import { OpsDomainError, type OpsErrorCode } from './ops.errors';

const STATUS: Readonly<Record<OpsErrorCode, number>> = Object.freeze({
  OPS_NOT_FOUND: HttpStatus.NOT_FOUND,
  OPS_FORBIDDEN: HttpStatus.FORBIDDEN,
  OPS_STATE_CONFLICT: HttpStatus.CONFLICT,
  OPS_TERMINAL_STATE: HttpStatus.CONFLICT,
  OPS_DUPLICATE: HttpStatus.CONFLICT,
  OPS_MUTATIONS_DISABLED: HttpStatus.FORBIDDEN,
  OPS_OWNER_REQUIRED: HttpStatus.FORBIDDEN,
  OPS_SETTING_KEY_FORBIDDEN: HttpStatus.BAD_REQUEST,
  OPS_INVALID_INPUT: HttpStatus.BAD_REQUEST,
  OPS_IDEMPOTENCY_CONFLICT: HttpStatus.CONFLICT,
  OPS_DISPUTE_NOT_FOUND: HttpStatus.NOT_FOUND,
  OPS_DISPUTE_STATE_CONFLICT: HttpStatus.CONFLICT,
  OPS_TICKET_NOT_FOUND: HttpStatus.NOT_FOUND,
  OPS_TICKET_STATE_CONFLICT: HttpStatus.CONFLICT,
  OPS_TICKET_FORBIDDEN: HttpStatus.FORBIDDEN,
  OPS_NOTIFICATION_NOT_FOUND: HttpStatus.NOT_FOUND,
  OPS_NOTIFICATION_FORBIDDEN: HttpStatus.FORBIDDEN,
  OPS_STATUS_REQUIRED: HttpStatus.BAD_REQUEST,
  OPS_DEPENDENCY_UNAVAILABLE: HttpStatus.SERVICE_UNAVAILABLE,
  FLAG_PERSISTENCE_UNAVAILABLE: HttpStatus.SERVICE_UNAVAILABLE,
  FLAG_NOT_FOUND: HttpStatus.NOT_FOUND,
  FLAG_DUPLICATE: HttpStatus.CONFLICT,
  FLAG_INVALID_INPUT: HttpStatus.BAD_REQUEST,
  FLAG_STATE_CONFLICT: HttpStatus.CONFLICT,
  FLAG_VERSION_CONFLICT: HttpStatus.CONFLICT,
  FLAG_APPROVAL_REQUIRED: HttpStatus.CONFLICT,
  FLAG_SELF_APPROVAL_FORBIDDEN: HttpStatus.FORBIDDEN,
  FLAG_ROLE_FORBIDDEN: HttpStatus.FORBIDDEN,
  FLAG_CAPABILITY_DISABLED: HttpStatus.FORBIDDEN,
});

/** Map domain failures to the shared JSON error envelope consumed by the filter. */
export function opsHttpException(error: unknown, requestId: string): HttpException {
  if (error instanceof OpsDomainError) {
    return new HttpException(
      JSON.stringify(apiError(error.code, error.message, requestId)),
      STATUS[error.code],
    );
  }
  return new HttpException(
    JSON.stringify(apiError('INTERNAL_ERROR', 'Internal server error', requestId)),
    HttpStatus.INTERNAL_SERVER_ERROR,
  );
}

export function opsRequestId(req: { requestId?: string }): string {
  return req.requestId ?? 'unknown';
}
