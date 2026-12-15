import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { Request, Response } from 'express';
import { err, ErrorCode } from '@gcos/shared';

/** Unified error envelope aligned with docs/07 Error schema. */

// Field-level validation detail extraction. Stage E / task #72 (E4).
// Only structural class-validator messages are admitted: "<field> <predicate>...".
// The predicate whitelist excludes user-supplied values, DB text, stack traces
// and headers. Each accepted message yields { field, message }; never the raw value.
// Full-match grammar: "<field> <structural predicate>[ <lowercase constraint>]".
// Requiring the trailing constraint to be lowercase alphanumeric words means a
// user-supplied value (mixed-case secret), SQL text, stack fragment or header
// token can never be admitted — it simply fails the match and is dropped.
const VALIDATION_DETAIL_RE =
  /^([A-Za-z][A-Za-z0-9_]*) ((?:must be|should be|is required|must not|is not|should not)(?: [a-z][a-z0-9 ,.'-]{0,100})?)$/;
const MAX_VALIDATION_DETAILS = 20;

type ValidationDetail = { field: string; message: string };

function extractValidationDetails(response: unknown): ValidationDetail[] | undefined {
  if (!response || typeof response !== 'object') return undefined;
  const messages = (response as { message?: unknown }).message;
  if (!Array.isArray(messages)) return undefined;
  const details: ValidationDetail[] = [];
  for (const raw of messages) {
    if (typeof raw !== 'string') continue;
    const match = VALIDATION_DETAIL_RE.exec(raw);
    if (!match) continue;
    details.push({ field: match[1], message: raw });
    if (details.length >= MAX_VALIDATION_DETAILS) break;
  }
  return details.length ? details : undefined;
}

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger('AllExceptionsFilter');

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const req = ctx.getRequest<Request>();
    const res = ctx.getResponse<Response>();
    const requestId = req.requestId ?? 'unknown';

    let status = HttpStatus.INTERNAL_SERVER_ERROR;
    let code: ErrorCode = 'INTERNAL_ERROR';
    let message = 'Internal server error';
    let retryable = false;
    let details: ValidationDetail[] | undefined;

    if (exception instanceof HttpException) {
      status = exception.getStatus();
      message = exception.message;
      code = status === HttpStatus.BAD_REQUEST ? 'VALIDATION_ERROR' : 'NOT_SUPPORTED';
      retryable = status >= 500;

      // Structured exceptions raised by guards/services carry a JSON envelope
      // string; preserve their semantic error code (auth/tenant, not NOT_SUPPORTED).
      try {
        const parsed = JSON.parse(message) as {
          error?: { code?: ErrorCode; message?: string };
        };
        if (parsed.error?.code && parsed.error.message) {
          code = parsed.error.code;
          message = parsed.error.message;
        }
      } catch {
        // not a JSON message -> keep default mapping
      }

      // 400 + class-validator message array -> whitelisted field-level details.
      // Only applied to VALIDATION_ERROR so semantic codes (auth/tenant) and all
      // non-400 behaviour remain byte-compatible with the existing contract.
      if (code === 'VALIDATION_ERROR' && status === HttpStatus.BAD_REQUEST) {
        details = extractValidationDetails(exception.getResponse());
      }
    } else {
      this.logger.error(`Unhandled error [${requestId}]: ${String(exception)}`);
    }

    res.status(status).json(err(code, message, requestId, retryable, details));
  }
}
