import { Request, Response, NextFunction } from 'express';

/**
 * Phase-1 SEC-003 baseline HTTP security headers. Deliberately conservative:
 * no full Content-Security-Policy is emitted by the API because the Next.js
 * frontend owns document headers; adding a strict CSP here could break the
 * same-origin shell. X-Frame-Options / nosniff / Referrer-Policy are safe on
 * every API response and are verified by security-headers.test.ts.
 */
export const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
  'X-Permitted-Cross-Domain-Policies': 'none',
} as const;

export function securityHeaders(_req: Request, res: Response, next: NextFunction): void {
  for (const [name, value] of Object.entries(SECURITY_HEADERS)) {
    res.setHeader(name, value);
  }
  next();
}
