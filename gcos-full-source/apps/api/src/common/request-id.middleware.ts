import { BadRequestException, Injectable, NestMiddleware } from '@nestjs/common';
import { Request, Response, NextFunction } from 'express';
import { randomUUID } from 'crypto';
import { apiError } from './api-error';

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      /** Trace/correlation id only. Never use as an idempotency key. */
      requestId: string;
      /** Server-validated business idempotency key for retry-safe mutations. */
      idempotencyKey: string;
    }
  }
}

const TRACE_ID_PATTERN = /^[A-Za-z0-9._:-]{1,128}$/;
const IDEMPOTENCY_KEY_PATTERN = /^[A-Za-z0-9._:-]{8,128}$/;

/**
 * Assign a correlation id and a separate idempotency key.
 *
 * Phase31 Fix #10: `x-request-id` remains a trace header and is deliberately
 * NOT reused for idempotency. Ops mutations must use `req.idempotencyKey`,
 * which is either absent (server-generated UUID) or a validated explicit
 * `Idempotency-Key` supplied by a retrying client.
 */
@Injectable()
export class RequestIdMiddleware implements NestMiddleware {
  use(req: Request, res: Response, next: NextFunction): void {
    const incomingTrace = req.header('x-request-id');
    const requestId =
      incomingTrace && TRACE_ID_PATTERN.test(incomingTrace) ? incomingTrace : randomUUID();
    req.requestId = requestId;
    res.setHeader('x-request-id', requestId);

    const incomingIdempotency = req.header('idempotency-key');
    let idempotencyKey: string;
    if (incomingIdempotency === undefined) {
      idempotencyKey = randomUUID();
    } else if (IDEMPOTENCY_KEY_PATTERN.test(incomingIdempotency)) {
      idempotencyKey = incomingIdempotency;
    } else {
      throw new BadRequestException(
        JSON.stringify(
          apiError(
            'IDEMPOTENCY_KEY_INVALID',
            'Idempotency-Key: expected 8-128 char [A-Za-z0-9._:-] value',
            requestId,
          ),
        ),
      );
    }
    req.idempotencyKey = idempotencyKey;
    res.setHeader('x-idempotency-key', idempotencyKey);
    next();
  }
}
