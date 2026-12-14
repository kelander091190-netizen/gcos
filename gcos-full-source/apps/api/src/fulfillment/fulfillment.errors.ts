import { HttpException } from '@nestjs/common';
import { apiError, type ApiErrorCode } from '../common/api-error';

export type FulfillmentErrorCode = Extract<
  ApiErrorCode,
  | 'ORDER_ENTITLEMENT_MISSING'
  | 'ORDER_STATE_CONFLICT'
  | 'ORDER_NOT_FOUND'
  | 'VALIDATION_ERROR'
  | 'TENANT_ACCESS_DENIED'
>;

export class FulfillmentDomainError extends Error {
  constructor(
    readonly code: FulfillmentErrorCode,
    message: string,
    readonly httpStatus: number = 422,
  ) {
    super(message);
    this.name = 'FulfillmentDomainError';
  }
}

export function fulfillmentHttpException(error: unknown, requestId: string): HttpException {
  if (error instanceof FulfillmentDomainError) {
    return new HttpException(
      JSON.stringify(apiError(error.code, error.message, requestId)),
      error.httpStatus,
    );
  }
  return new HttpException(
    JSON.stringify(apiError('INTERNAL_ERROR', 'Internal fulfillment error', requestId)),
    500,
  );
}
