import { HttpException } from '@nestjs/common';
import { apiError, type ApiErrorCode } from '../common/api-error';

export type UnifiedErrorCode = Extract<
  ApiErrorCode,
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
  | 'VALIDATION_ERROR'
  | 'TENANT_ACCESS_DENIED'
>;

export class UnifiedDomainError extends Error {
  constructor(
    readonly code: UnifiedErrorCode,
    message: string,
    readonly httpStatus: number = 422,
  ) {
    super(message);
    this.name = 'UnifiedDomainError';
  }
}

export function unifiedHttpException(error: unknown, requestId: string): HttpException {
  if (error instanceof UnifiedDomainError) {
    return new HttpException(
      JSON.stringify(apiError(error.code, error.message, requestId)),
      error.httpStatus,
    );
  }
  const message = error instanceof Error ? error.message : 'Unknown error';
  if (message === 'DB_TENANT_CONTEXT_INVALID' || message === 'AUTH_TENANT_CONTEXT_REQUIRED') {
    return new HttpException(
      JSON.stringify(apiError('TENANT_ACCESS_DENIED', 'Tenant context rejected', requestId)),
      403,
    );
  }
  return new HttpException(
    JSON.stringify(apiError('INTERNAL_ERROR', 'Internal unified service error', requestId)),
    500,
  );
}
