import { scrypt as scryptCallback, randomBytes, timingSafeEqual, createHash } from 'node:crypto';
import { promisify } from 'node:util';

const scrypt = promisify(scryptCallback) as (
  password: string,
  salt: Buffer,
  keylen: number,
) => Promise<Buffer>;

const KEY_LENGTH = 64;
const SALT_LENGTH = 16;

/**
 * Hash a password with scrypt (memory-hard, mature). Format: scrypt$<salt hex>$<hash hex>.
 * Plaintext never persisted or logged (PRD AUTH-001).
 */
export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(SALT_LENGTH);
  const derived = await scrypt(password, salt, KEY_LENGTH);
  return `scrypt$${salt.toString('hex')}$${derived.toString('hex')}`;
}

/** Constant-time password verification. Returns false for malformed hashes. */
export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const parts = stored.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  try {
    const salt = Buffer.from(parts[1], 'hex');
    const expected = Buffer.from(parts[2], 'hex');
    if (expected.length !== KEY_LENGTH) return false;
    const actual = await scrypt(password, salt, KEY_LENGTH);
    return timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

/** Generate a high-entropy opaque session token (returned to client once). */
export function generateSessionToken(): string {
  return randomBytes(32).toString('base64url');
}

/** Store only the SHA-256 digest of the token, never the raw token (PRD AUTH-002/003). */
export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

/** Canonicalize email: trim + lowercase (PRD AUTH-001 normalization rule). */
export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}
