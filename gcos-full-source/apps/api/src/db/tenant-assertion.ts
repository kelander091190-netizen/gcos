/**
 * R1.3.2 - server-signed tenant assertion issuer.
 *
 * The shared `gcos_app` login cannot prove which tenant a request belongs to:
 * `session_user` is always gcos_app and `app.tenant_id` is a USERSET GUC. The
 * trusted application tier (which resolves the principal from SessionGuard)
 * therefore issues a short-lived HMAC-SHA256 token binding tenant + user +
 * expiry + nonce. Migration 0075 stores the same 32-byte key in a table only a
 * NOLOGIN definer can read; its SECURITY DEFINER verifier recomputes the HMAC.
 *
 * The key lives only in server configuration (GCOS_TENANT_ASSERTION_SECRET,
 * hex) - never in a client request, never in a GUC the merchant can use to
 * derive it. `gcos_app` can rewrite the transport GUC but cannot forge a token.
 *
 * Fail closed: absent / malformed secret throws; no silent fallback to an
 * unsigned context.
 */

import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { isUlid } from '@gcos/shared';

export const TENANT_ASSERTION_SECRET_ENV = 'GCOS_TENANT_ASSERTION_SECRET';
export const TENANT_ASSERTION_GUC = 'app.tenant_assertion';
export const TENANT_ASSERTION_TTL_MS = 60_000;

export interface TenantAssertionPrincipal {
  readonly tenantId: string;
  readonly userId?: string;
}

/** Read and validate the 32-byte server secret. Throws if unavailable. */
export function tenantAssertionSecretFromEnv(
  env: NodeJS.ProcessEnv = process.env,
): Buffer {
  const raw = env[TENANT_ASSERTION_SECRET_ENV];
  if (typeof raw !== 'string' || raw.length !== 64 || !/^[0-9a-fA-F]{64}$/.test(raw)) {
    throw new Error('TENANT_ASSERTION_SECRET_INVALID');
  }
  const key = Buffer.from(raw, 'hex');
  if (key.length !== 32) throw new Error('TENANT_ASSERTION_SECRET_INVALID');
  return key;
}

/** Return the secret if configured and valid, otherwise null (no throw). */
export function tryTenantAssertionSecret(
  env: NodeJS.ProcessEnv = process.env,
): Buffer | null {
  try {
    return tenantAssertionSecretFromEnv(env);
  } catch {
    return null;
  }
}

/**
 * Issue a signed assertion for a server-resolved principal.
 *
 * Payload: v1|<tenant>|<user>|<expiry_ms>|<nonce>
 * Token:   <payload>.<hex_hmac_sha256(payload, key)>
 */
export function issueTenantAssertion(
  principal: TenantAssertionPrincipal,
  key: Buffer,
  now: Date = new Date(),
  ttlMs: number = TENANT_ASSERTION_TTL_MS,
  nonceHex: string = randomBytes(16).toString('hex'),
): string {
  if (!isUlid(principal.tenantId)) throw new Error('TENANT_ASSERTION_TENANT_INVALID');
  if (principal.userId !== undefined && !isUlid(principal.userId)) {
    throw new Error('TENANT_ASSERTION_USER_INVALID');
  }
  if (key.length !== 32) throw new Error('TENANT_ASSERTION_SECRET_INVALID');
  if (!/^[0-9a-fA-F]{16,}$/.test(nonceHex)) throw new Error('TENANT_ASSERTION_NONCE_INVALID');

  const user = principal.userId ?? '';
  const expiryMs = now.getTime() + ttlMs;
  const payload = `v1|${principal.tenantId}|${user}|${expiryMs}|${nonceHex}`;
  const sig = createHmac('sha256', key).update(payload, 'utf8').digest('hex');
  return `${payload}.${sig}`;
}

/** Local self-check used by tests to prove the token/verifier share one secret. */
export function verifyTenantAssertionLocal(token: string, key: Buffer): boolean {
  const dot = token.indexOf('.');
  if (dot < 10 || dot >= token.length - 1) return false;
  const payload = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  const expected = createHmac('sha256', key).update(payload, 'utf8').digest('hex');
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(sig, 'utf8');
  return a.length === b.length && timingSafeEqual(a, b);
}
