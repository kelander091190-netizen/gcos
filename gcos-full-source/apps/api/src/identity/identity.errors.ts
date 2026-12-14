import { HttpException } from '@nestjs/common';
import { apiError, type ApiErrorCode } from '../common/api-error';

export type IdentityErrorCode = Extract<
  ApiErrorCode,
  | 'IDENTITY_FORBIDDEN'
  | 'IDENTITY_NOT_FOUND'
  | 'IDENTITY_STATE_CONFLICT'
  | 'IDENTITY_EVIDENCE_INVALID'
  | 'IDENTITY_ACCESS_DENIED'
  | 'IDENTITY_STORAGE_UNAVAILABLE'
>;

export class IdentityDomainError extends Error {
  constructor(
    readonly code: IdentityErrorCode,
    message: string,
    readonly httpStatus: number = 422,
  ) {
    super(message);
    this.name = 'IdentityDomainError';
  }
}

export function isIdentityDomainError(error: unknown): error is IdentityDomainError {
  return error instanceof IdentityDomainError;
}

export function identityHttpException(error: unknown, requestId: string): HttpException {
  if (error instanceof IdentityDomainError) {
    return new HttpException(
      JSON.stringify(apiError(error.code, error.message, requestId)),
      error.httpStatus,
    );
  }
  return new HttpException(
    JSON.stringify(apiError('INTERNAL_ERROR', 'Internal identity error', requestId)),
    500,
  );
}
