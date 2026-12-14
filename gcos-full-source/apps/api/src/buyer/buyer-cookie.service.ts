import { Injectable } from '@nestjs/common';
import type { Response } from 'express';
import { sessionCookieSecurity } from '../common/deployment-environment';
import { BUYER_CSRF_COOKIE, BUYER_SESSION_COOKIE, BUYER_SESSION_TTL_MS } from './buyer.constants';

/**
 * Centralised cookie handling. The session cookie is HttpOnly; the CSRF cookie is
 * readable by same-origin JavaScript for the double-submit check. Both inherit
 * Secure/SameSite from the fail-closed deployment policy.
 */
@Injectable()
export class BuyerCookieService {
  setSession(res: Response, token: string): void {
    res.cookie(BUYER_SESSION_COOKIE, token, {
      ...sessionCookieSecurity(),
      path: '/',
      maxAge: BUYER_SESSION_TTL_MS,
    });
  }

  setCsrf(res: Response, token: string): void {
    res.cookie(BUYER_CSRF_COOKIE, token, {
      ...sessionCookieSecurity(),
      httpOnly: false,
      path: '/',
      maxAge: BUYER_SESSION_TTL_MS,
    });
  }

  clear(res: Response): void {
    const security = sessionCookieSecurity();
    res.clearCookie(BUYER_SESSION_COOKIE, { ...security, path: '/' });
    res.clearCookie(BUYER_CSRF_COOKIE, { ...security, httpOnly: false, path: '/' });
  }
}
