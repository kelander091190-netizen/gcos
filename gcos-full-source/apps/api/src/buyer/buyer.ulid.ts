import { randomBytes } from 'node:crypto';

/** Crockford base32 alphabet, identical to the project ULID validation rule. */
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const MAX_TIME = 281474976710655n; // 48-bit timestamp

/**
 * Generate a 26-character Crockford ULID without adding a new runtime dependency.
 * The value is a resource identifier, never a credential.
 */
export function generateBuyerUlid(now: number = Date.now()): string {
  const safeTime = BigInt(Math.max(0, Math.trunc(now)));
  let time = safeTime > MAX_TIME ? MAX_TIME : safeTime;
  let prefix = '';
  for (let i = 0; i < 10; i += 1) {
    prefix = ALPHABET[Number(time & 31n)] + prefix;
    time >>= 5n;
  }

  let randomness = 0n;
  for (const byte of randomBytes(10)) {
    randomness = (randomness << 8n) | BigInt(byte);
  }
  let suffix = '';
  for (let i = 0; i < 16; i += 1) {
    suffix = ALPHABET[Number(randomness & 31n)] + suffix;
    randomness >>= 5n;
  }
  return prefix + suffix;
}

/** Server-derived anonymous buyer_ref. Clients may never supply a trusted value. */
export function generateBuyerRef(now: number = Date.now()): string {
  return `guest_${generateBuyerUlid(now)}`;
}
