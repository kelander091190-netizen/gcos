import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from '@nestjs/common';
import type { Response } from 'express';
import type { Observable } from 'rxjs';

/**
 * Every Media response (reads and writes) is Cache-Control: no-store: merchant
 * media data is private, tenant-scoped and must never be cached by browsers or
 * intermediary proxies.
 */
@Injectable()
export class MediaNoStoreInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const res = context.switchToHttp().getResponse<Response>();
    res.setHeader('Cache-Control', 'no-store');
    return next.handle();
  }
}
