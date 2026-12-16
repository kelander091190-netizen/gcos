import { HttpException } from '@nestjs/common';

/**
 * GCOS Media (native module) — domain error vocabulary + HTTP envelope helper.
 *
 * Envelope shape is byte-compatible with `apiError()` (common/api-error.ts):
 *   { error: { code, message, request_id, retryable, details? } }
 * The MEDIA_* codes are additive and API-local; the frozen @gcos/shared
 * ErrorCode vocabulary and common/api-error.ts are NOT modified. The global
 * AllExceptionsFilter parses HttpException messages that are JSON envelopes and
 * preserves `error.code` / `error.message`.
 */
export type MediaErrorCode =
  | 'MEDIA_INVALID_INPUT'
  | 'MEDIA_NOT_FOUND'
  | 'MEDIA_CONFLICT'
  | 'MEDIA_FORBIDDEN'
  | 'MEDIA_STATE_CONFLICT'
  | 'MEDIA_SCAN_NOT_CLEAN'
  | 'MEDIA_CHANNEL_UNAVAILABLE'
  | 'MEDIA_IDEMPOTENCY_CONFLICT'
  | 'MEDIA_MERCHANT_BINDING_REQUIRED'
  | 'MEDIA_FILE_NOT_READY'
  | 'MEDIA_ORDER_NOT_ATTRIBUTABLE'
  | 'MEDIA_RATE_LIMITED';

export class MediaDomainError extends Error {
  constructor(
    public readonly code: MediaErrorCode,
    message: string,
    public readonly status: number,
    public readonly retryable = false,
    public readonly details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = 'MediaDomainError';
  }
}

export interface MediaErrorEnvelope {
  error: {
    code: MediaErrorCode;
    message: string;
    request_id: string;
    retryable: boolean;
    details?: Record<string, unknown>;
  };
}

/** Build the JSON error body (same shape as apiError) for a Media error. */
export function mediaErrorBody(
  code: MediaErrorCode,
  message: string,
  requestId: string,
  retryable = false,
  details?: Record<string, unknown>,
): MediaErrorEnvelope {
  return {
    error: {
      code,
      message,
      request_id: requestId,
      retryable,
      ...(details ? { details } : {}),
    },
  };
}

/**
 * Convert any thrown value into a Nest HttpException carrying the JSON error
 * envelope. Unknown errors become an opaque 500 INTERNAL_ERROR so no DB text
 * or stack trace is leaked to the caller.
 */
export function mediaHttpException(error: unknown, requestId: string): HttpException {
  const rid = requestId || 'unknown';
  if (error instanceof MediaDomainError) {
    const body = JSON.stringify(
      mediaErrorBody(error.code, error.message, rid, error.retryable, error.details),
    );
    return new HttpException(body, error.status);
  }
  const body = JSON.stringify(
    mediaErrorBody('INTERNAL_ERROR' as unknown as MediaErrorCode, 'Internal server error', rid, true),
  );
  return new HttpException(body, 500);
}

/* -------------------------------------------------------------------------- */
/* Domain error factories (used by services / adapters / worker logic).        */
/* -------------------------------------------------------------------------- */

export const mediaError = {
  invalidInput(message: string, details?: Record<string, unknown>): MediaDomainError {
    return new MediaDomainError('MEDIA_INVALID_INPUT', message, 400, false, details);
  },
  notFound(entity: string): MediaDomainError {
    return new MediaDomainError('MEDIA_NOT_FOUND', `${entity} not found`, 404);
  },
  conflict(message: string): MediaDomainError {
    return new MediaDomainError('MEDIA_CONFLICT', message, 409);
  },
  forbidden(message = 'Media operation is not permitted'): MediaDomainError {
    return new MediaDomainError('MEDIA_FORBIDDEN', message, 403);
  },
  stateConflict(message: string): MediaDomainError {
    return new MediaDomainError('MEDIA_STATE_CONFLICT', message, 409);
  },
  scanNotClean(scanStatus: string): MediaDomainError {
    return new MediaDomainError(
      'MEDIA_SCAN_NOT_CLEAN',
      `Current asset version is not publishable (scan_status=${scanStatus})`,
      422,
      false,
      { scan_status: scanStatus },
    );
  },
  channelUnavailable(message: string, details?: Record<string, unknown>): MediaDomainError {
    return new MediaDomainError('MEDIA_CHANNEL_UNAVAILABLE', message, 422, false, details);
  },
  idempotencyConflict(): MediaDomainError {
    return new MediaDomainError(
      'MEDIA_IDEMPOTENCY_CONFLICT',
      'Idempotency key was already used for a different distribution request',
      409,
    );
  },
  merchantBindingRequired(): MediaDomainError {
    return new MediaDomainError(
      'MEDIA_MERCHANT_BINDING_REQUIRED',
      'No ACTIVE merchant entity binding exists for this tenant; complete merchant identity binding first',
      409,
    );
  },
  fileNotReady(message: string): MediaDomainError {
    return new MediaDomainError('MEDIA_FILE_NOT_READY', message, 422);
  },
  orderNotAttributable(message: string): MediaDomainError {
    return new MediaDomainError('MEDIA_ORDER_NOT_ATTRIBUTABLE', message, 422);
  },
};

/** True when a pg error is a unique-constraint violation (SQLSTATE 23505). */
export function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    (error as { code?: unknown }).code === '23505'
  );
}
