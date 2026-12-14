import { randomBytes, timingSafeEqual, createHash, createHmac } from 'node:crypto';

/**
 * Phase-1 AUTH crypto helpers (AUTH-002/004). Kept in a NEW file because the
 * original auth/crypto.ts is a frozen S1 baseline file whose SHA-256 is pinned
 * by buyer-migrations.static.test.ts and must stay byte-identical.
 *
 * Reuses the frozen hashToken semantics (SHA-256 digest) via a local equivalent
 * so callers can keep a single import site; no frozen source is modified.
 */

/** High-entropy URL-safe one-time token; only its digest is ever persisted. */
export function generateOneTimeToken(): string {
  return randomBytes(32).toString('base64url');
}

/** SHA-256 digest of a token (semantics identical to frozen auth/crypto.hashToken). */
export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

/** RFC 6238 TOTP: HMAC-SHA1, 6 digits, 30s step, ±1 step drift. */
const TOTP_STEP_SECONDS = 30;
const TOTP_DIGITS = 6;

function base32Decode(input: string): Buffer {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  const clean = input.toUpperCase().replace(/=+$/, '').replace(/\s+/g, '');
  let bits = '';
  for (const ch of clean) {
    const idx = alphabet.indexOf(ch);
    if (idx < 0) throw new Error('TOTP_SECRET_INVALID');
    bits += idx.toString(2).padStart(5, '0');
  }
  const bytes: number[] = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) {
    bytes.push(parseInt(bits.slice(i, i + 8), 2));
  }
  return Buffer.from(bytes);
}

/** Generate a random 160-bit TOTP secret encoded as base32. */
export function generateTotpSecret(): string {
  const bytes = randomBytes(20);
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = '';
  for (const b of bytes) bits += b.toString(2).padStart(8, '0');
  let out = '';
  for (let i = 0; i + 5 <= bits.length; i += 5) {
    out += alphabet[parseInt(bits.slice(i, i + 5), 2)];
  }
  return out;
}

/** Test/verification helper: current RFC 6238 code for a secret at a given time. */
export function currentTotp(secretBase32: string, nowMs = Date.now()): string {
  return totpAt(secretBase32, Math.floor(nowMs / 1000 / TOTP_STEP_SECONDS));
}

function totpAt(secretBase32: string, counter: number): string {
  const key = base32Decode(secretBase32);
  const buf = Buffer.alloc(8);
  buf.writeBigUInt64BE(BigInt(counter));
  const hmac = createHmac('sha1', key).update(buf).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const code =
    (((hmac[offset] & 0x7f) << 24) |
      ((hmac[offset + 1] & 0xff) << 16) |
      ((hmac[offset + 2] & 0xff) << 8) |
      (hmac[offset + 3] & 0xff)) >>>
    0;
  return String(code % 10 ** TOTP_DIGITS).padStart(TOTP_DIGITS, '0');
}

/** Verify a 6-digit TOTP with ±1 step drift; constant-time comparison. */
export function verifyTotp(secretBase32: string, token: string, nowMs = Date.now()): boolean {
  if (!/^\d{6}$/.test(token)) return false;
  const step = Math.floor(nowMs / 1000 / TOTP_STEP_SECONDS);
  for (const delta of [0, -1, 1]) {
    const expected = totpAt(secretBase32, step + delta);
    if (timingSafeEqual(Buffer.from(expected), Buffer.from(token))) return true;
  }
  return false;
}

/** Single-use recovery code; the raw value is shown once, digest persisted. */
export function generateRecoveryCode(): string {
  return randomBytes(9).toString('base64url').toUpperCase();
}

/** Constant-time string comparison for digests used in one-time flows. */
export function safeEqual(a: string, b: string): boolean {
  const ba = Buffer.from(a);
  const bb = Buffer.from(b);
  if (ba.length !== bb.length) return false;
  return timingSafeEqual(ba, bb);
}
