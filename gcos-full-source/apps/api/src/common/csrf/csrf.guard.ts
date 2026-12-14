import { CanActivate, ExecutionContext, Injectable, ForbiddenException } from '@nestjs/common';
import { Request, Response } from 'express';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { sessionCookieSecurity } from '../deployment-environment';
import { apiError } from '../api-error';

/**
 * Phase-1 SEC-002: double-submit CSRF guard for session-authenticated write
 * paths (merchant/platform + new sensitive endpoints).
 *
 * Design:
 *  - A random 32-byte token is issued as a non-HttpOnly cookie (readable by the
 *    same-origin frontend) AND mirrored as an HttpOnly cookie containing its
 *    SHA-256 digest. The guard requires header == readable cookie and
 *    hash(header) == digest cookie — an attacker cannot read either cookie
 *    cross-origin, so both halves cannot be forged.
 *  - Origin/Referer must match Host when present (defense in depth).
 *  - Fail closed: missing/invalid token or origin => 403, no state change.
 *
 * This guard is applied explicitly to new sensitive write endpoints. Existing
 * frozen write paths are NOT auto-wrapped (would break their clients); enabling
 * them is a separate frontend-wiring task and is tracked as a residual risk.
 */
export const CSRF_COOKIE = 'gcos_csrf';
export const CSRF_HASH_COOKIE = 'gcos_csrf_h';
export const CSRF_HEADER = 'x-csrf-token';

function digest(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

@Injectable()
export class CsrfGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest<Request>();
    const res = context.switchToHttp().getResponse<Response>();
    if (this.isSafeMethod(req.method)) return true;

    const header = req.headers[CSRF_HEADER];
    const readable = req.cookies?.[CSRF_COOKIE] as string | undefined;
    const hashCookie = req.cookies?.[CSRF_HASH_COOKIE] as string | undefined;
    const valid =
      typeof header === 'string' &&
      /^[A-Za-z0-9_-]{43,128}$/.test(header) &&
      header === readable &&
      typeof hashCookie === 'string' &&
      timingSafeEqual(Buffer.from(digest(header)), Buffer.from(hashCookie)) &&
      this.sameOrigin(req);

    if (!valid) {
      // Clear session cookies so a poisoned session cannot be reused.
      res.clearCookie(CSRF_COOKIE, { path: '/' });
      res.clearCookie(CSRF_HASH_COOKIE, { path: '/' });
      const e = apiError('CSRF_INVALID', 'CSRF verification failed', req.requestId ?? 'unknown');
      throw new ForbiddenException(e);
    }
    return true;
  }

  private isSafeMethod(method: string): boolean {
    return method === 'GET' || method === 'HEAD' || method === 'OPTIONS';
  }

  private sameOrigin(req: Request): boolean {
    const host = req.headers.host;
    if (!host) return false;
    const candidates = [req.headers.origin, req.headers.referer].filter(
      (v): v is string => typeof v === 'string' && v.length > 0,
    );
    // If the client sends neither header we cannot verify origin: fail closed.
    if (candidates.length === 0) return false;
    return candidates.every((c) => {
      try {
        return new URL(c).host === host;
      } catch {
        return false;
      }
    });
  }
}

/** Issue a CSRF token pair; called by an authenticated GET endpoint. */
export function issueCsrfCookies(res: Response): { token: string } {
  const token = randomBytes(32).toString('base64url');
  const base = sessionCookieSecurity();
  res.cookie(CSRF_COOKIE, token, {
    httpOnly: false, // readable by same-origin JS (double-submit half)
    secure: base.secure,
    sameSite: base.sameSite,
    path: '/',
    maxAge: 12 * 60 * 60 * 1000,
  });
  res.cookie(CSRF_HASH_COOKIE, digest(token), {
    httpOnly: true,
    secure: base.secure,
    sameSite: base.sameSite,
    path: '/',
    maxAge: 12 * 60 * 60 * 1000,
  });
  return { token };
}
