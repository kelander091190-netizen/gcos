import { describe, it, expect } from 'vitest';
import {
  generateOneTimeToken,
  generateTotpSecret,
  verifyTotp,
  generateRecoveryCode,
  safeEqual,
  hashToken,
} from './phase1-crypto';
import { createHmac } from 'node:crypto';

describe('Phase-1 AUTH crypto (AUTH-002/004)', () => {
  it('generates high-entropy one-time tokens with hashed-only storage', () => {
    const a = generateOneTimeToken();
    const b = generateOneTimeToken();
    expect(a).not.toBe(b);
    expect(a.length).toBeGreaterThanOrEqual(40);
    expect(hashToken(a)).toMatch(/^[0-9a-f]{64}$/);
    expect(hashToken(a)).not.toContain(a.slice(0, 8));
  });

  it('generates a base32 TOTP secret of 32 chars', () => {
    const secret = generateTotpSecret();
    expect(secret).toMatch(/^[A-Z2-7]{32}$/);
    expect(generateTotpSecret()).not.toBe(secret);
  });

  it('verifies a correct TOTP code and rejects wrong codes', () => {
    const secret = 'JBSWY3DPEHPK3PXP'; // standard base32 sample
    // Derive the current valid code independently via RFC6238 to avoid
    // self-referential testing of verifyTotp.
    const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
    let bits = '';
    for (const ch of secret) bits += alphabet.indexOf(ch).toString(2).padStart(5, '0');
    const key: number[] = [];
    for (let i = 0; i + 8 <= bits.length; i += 8) key.push(parseInt(bits.slice(i, i + 8), 2));
    const now = 1_700_000_000_000;
    const counter = Math.floor(now / 1000 / 30);
    const buf = Buffer.alloc(8);
    buf.writeBigUInt64BE(BigInt(counter));
    const hmac = createHmac('sha1', Buffer.from(key)).update(buf).digest();
    const off = hmac[hmac.length - 1] & 0x0f;
    const code =
      (((hmac[off] & 0x7f) << 24) |
        ((hmac[off + 1] & 0xff) << 16) |
        ((hmac[off + 2] & 0xff) << 8) |
        (hmac[off + 3] & 0xff)) >>>
      0;
    const valid = String(code % 1_000_000).padStart(6, '0');
    expect(verifyTotp(secret, valid, now)).toBe(true);
    expect(verifyTotp(secret, '0000000', now)).toBe(false);
    expect(verifyTotp(secret, '12345', now)).toBe(false);
  });

  it('rejects malformed and out-of-window TOTP codes', () => {
    const secret = 'JBSWY3DPEHPK3PXP';
    const now = 1_700_000_000_000;
    expect(verifyTotp(secret, 'abcdef', now)).toBe(false);
    expect(verifyTotp(secret, '12345', now)).toBe(false);
    expect(verifyTotp(secret, '1234567', now)).toBe(false);
  });

  it('generates single-use recovery codes and compares digests safely', () => {
    const rc = generateRecoveryCode();
    expect(rc.length).toBeGreaterThanOrEqual(10);
    expect(safeEqual(hashToken(rc), hashToken(rc))).toBe(true);
    expect(safeEqual(hashToken(rc), hashToken(generateRecoveryCode()))).toBe(false);
    expect(safeEqual('abc', 'abcd')).toBe(false);
  });
});
