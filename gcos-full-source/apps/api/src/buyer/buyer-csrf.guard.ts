import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { Request, Response } from 'express';
import { hashToken } from '../auth/crypto';
import { BUYER_CSRF_COOKIE } from './buyer.constants';
import { BuyerCookieService } from './buyer-cookie.service';
import { BuyerDomainError, buyerHttpException } from './buyer.errors';

/** Double-submit CSRF guard with Origin/Referer verification. */
@Injectable()
export class BuyerCsrfGuard implements CanActivate {
  constructor(private readonly cookies: BuyerCookieService) {}

  private sameOrigin(req: Request): boolean {
    // Next.js same-origin rewrites forward the public Host in X-Forwarded-Host
    // while the upstream request Host becomes the API port. Only a directly
    // connected loopback proxy may supply that override; a remote client can
    // never influence this value through a browser header.
    const forwarded = req.headers['x-forwarded-host'];
    const remote = req.socket?.remoteAddress ?? '';
    const loopbackProxy = /^(::1|::ffff:127\.0\.0\.1|127\.0\.0\.1)$/.test(remote);
    const forwardedHost =
      loopbackProxy && typeof forwarded === 'string' && forwarded.length > 0
        ? forwarded.split(',')[0].trim()
        : undefined;
    const host = forwardedHost || req.headers.host;
    if (!host) return false;
    const candidates = [req.headers.origin, req.headers.referer].filter(
      (value): value is string => typeof value === 'string' && value.length > 0,
    );
    if (candidates.length === 0) return false;
    return candidates.every((candidate) => {
      try {
        return new URL(candidate).host === host;
      } catch {
        return false;
      }
    });
  }

  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest<Request>();
    const res = context.switchToHttp().getResponse<Response>();
    const header = req.headers['x-csrf-token'];
    const cookie = (req.cookies?.[BUYER_CSRF_COOKIE] ?? '') as string;
    const expected = req.buyer?.csrfHash;

    const valid =
      typeof header === 'string' &&
      /^[A-Za-z0-9_-]{43,128}$/.test(header) &&
      header === cookie &&
      typeof expected === 'string' &&
      hashToken(header) === expected &&
      this.sameOrigin(req);

    if (!valid) {
      this.cookies.clear(res);
      throw buyerHttpException(
        new BuyerDomainError('BUYER_CSRF_INVALID', 'Buyer CSRF check failed'),
        req.requestId ?? 'unknown',
      );
    }
    return true;
  }
}
