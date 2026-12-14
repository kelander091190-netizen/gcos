import { UnauthorizedException } from '@nestjs/common';
import { apiError, ApiErrorCode } from '../common/api-error';

/**
 * A3 credential transport (S1-B security remediation, 2026-11-25).
 *
 * The history credential is carried ONLY in `Authorization: Bearer <token>`.
 * URL query credentials are deliberately NOT accepted (no compatibility path).
 * This module is a PURE parser: it never logs, echoes or persists the raw token,
 * and every failure raises a fixed, token-free message (fail-closed).
 */

/** Opaque token produced by `randomBytes(32).toString('base64url')` (43 chars).
 *  Accept 20..512 URL-safe chars so future credential formats remain usable
 *  without ever allowing whitespace, control chars or query-style transport. */
const BEARER_RE = /^Bearer ([A-Za-z0-9_-]{20,512})$/;

/** Build a token-free 401 envelope understood by AllExceptionsFilter. */
function unauthorized(requestId: string): UnauthorizedException {
  const code: ApiErrorCode = 'AUTH_INVALID_CREDENTIALS';
  return new UnauthorizedException(
    JSON.stringify(apiError(code, '访问凭证缺失或格式无效', requestId)),
  );
}

/**
 * Parse and strictly validate an Authorization header.
 * - missing / non-Bearer / malformed / empty token -> fail-closed 401
 * - the returned token is the raw plaintext, held in memory only; the caller
 *   MUST hash it (hashToken) before any database call and MUST NOT log it.
 */
export function parseBearerToken(
  authorization: string | string[] | undefined,
  requestId: string,
): string {
  if (typeof authorization !== 'string') throw unauthorized(requestId);
  const match = BEARER_RE.exec(authorization);
  if (!match) throw unauthorized(requestId);
  return match[1]!;
}

/** True when the header is a well-formed Bearer credential (no throw). */
export function isBearerHeader(
  authorization: string | string[] | undefined,
): authorization is string {
  return typeof authorization === 'string' && BEARER_RE.test(authorization);
}
