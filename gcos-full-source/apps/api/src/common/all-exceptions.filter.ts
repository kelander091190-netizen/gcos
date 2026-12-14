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
    } else {
      this.logger.error(`Unhandled error [${requestId}]: ${String(exception)}`);
    }

    res.status(status).json(err(code, message, requestId, retryable));
  }
}
