/**
 * Phase38 R1.3.3.2 - server-signed buyer assertion issuer.
 *
 * Buyer identity is a separate boundary from merchant tenant identity. The
 * shared `gcos_app` login cannot prove which buyer a request belongs to:
 * both `app.user_id` and `app.buyer_ref` are USERSET transport GUCs. The
 * trusted application tier therefore binds the server-resolved buyer ref to a
 * short-lived HMAC-SHA256 token. Migration 0077 stores the same 32-byte key in
 * a table only a NOLOGIN definer can read, and its SECURITY DEFINER verifier
 * recomputes the HMAC. The token is only a transport: gcos_app can rewrite the
 * GUC but cannot forge a signature whose key it cannot read.
 *
 * Payload: v1|<buyer_ref>|<purpose>|<expiry_ms>|<nonce>
 * Token:   <payload>.<hex_hmac_sha256(payload, key)>
 *
 * Fail closed: absent/malformed secret throws; no unsigned fallback.
 */

import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

export const BUYER_ASSERTION_SECRET_ENV = 'GCOS_BUYER_ASSERTION_SECRET';
export const BUYER_ASSERTION_GUC = 'app.buyer_assertion';
export const BUYER_REF_GUC = 'app.buyer_ref';
export const BUYER_ASSERTION_PURPOSE = 'ops';
export const BUYER_ASSERTION_TTL_MS = 60_000;

const BUYER_REF_RE = /^guest_[0-9A-HJKMNP-TV-Z]{26}$/;

/** Read and validate the 32-byte server secret. Throws if unavailable. */
export function buyerAssertionSecretFromEnv(
  env: NodeJS.ProcessEnv = process.env,
): Buffer {
  const raw = env[BUYER_ASSERTION_SECRET_ENV];
  if (typeof raw !== 'string' || raw.length !== 64 || !/^[0-9a-fA-F]{64}$/.test(raw)) {
    throw new Error('BUYER_ASSERTION_SECRET_INVALID');
  }
  const key = Buffer.from(raw, 'hex');
  if (key.length !== 32) throw new Error('BUYER_ASSERTION_SECRET_INVALID');
  return key;
}

/** Return the secret if configured and valid, otherwise null (no throw). */
export function tryBuyerAssertionSecret(
  env: NodeJS.ProcessEnv = process.env,
): Buffer | null {
  try {
    return buyerAssertionSecretFromEnv(env);
  } catch {
    return null;
  }
}

/** Issue a signed assertion for a server-resolved buyer principal. */
export function issueBuyerAssertion(
  buyerRef: string,
  key: Buffer,
  now: Date = new Date(),
  ttlMs: number = BUYER_ASSERTION_TTL_MS,
  nonceHex: string = randomBytes(16).toString('hex'),
  purpose: string = BUYER_ASSERTION_PURPOSE,
): string {
  if (!BUYER_REF_RE.test(buyerRef)) throw new Error('BUYER_ASSERTION_BUYER_INVALID');
  if (key.length !== 32) throw new Error('BUYER_ASSERTION_SECRET_INVALID');
  if (!/^[0-9a-fA-F]{16,}$/.test(nonceHex)) throw new Error('BUYER_ASSERTION_NONCE_INVALID');
  if (!/^[a-z]{1,32}$/.test(purpose)) throw new Error('BUYER_ASSERTION_PURPOSE_INVALID');
  const payload = `v1|${buyerRef}|${purpose}|${now.getTime() + ttlMs}|${nonceHex}`;
  const sig = createHmac('sha256', key).update(payload, 'utf8').digest('hex');
  return `${payload}.${sig}`;
}

/** Local self-check used by tests to prove token/verifier share one secret. */
export function verifyBuyerAssertionLocal(token: string, key: Buffer): boolean {
  const dot = token.indexOf('.');
  if (dot < 10 || dot >= token.length - 1) return false;
  const payload = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  const expected = createHmac('sha256', key).update(payload, 'utf8').digest('hex');
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(sig, 'utf8');
  return a.length === b.length && timingSafeEqual(a, b);
}
