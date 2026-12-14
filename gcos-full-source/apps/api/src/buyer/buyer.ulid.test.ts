import { describe, expect, it } from 'vitest';
import { BUYER_REF_PATTERN } from './buyer.constants';
import { generateBuyerRef, generateBuyerUlid } from './buyer.ulid';

const ULID_RE = /^[0-9A-HJKMNP-TV-Z]{26}$/;

describe('Buyer ULID and server-derived buyer_ref', () => {
  it('generates 26-char Crockford ULIDs', () => {
    for (let i = 0; i < 100; i += 1) {
      expect(generateBuyerUlid()).toMatch(ULID_RE);
    }
  });

  it('generates unique identifiers even with the same timestamp', () => {
    const ids = new Set(Array.from({ length: 200 }, () => generateBuyerUlid(1_700_000_000_000)));
    expect(ids.size).toBe(200);
  });

  it('derives a guest buyer_ref that clients cannot supply as a trusted claim', () => {
    const ref = generateBuyerRef();
    expect(ref).toMatch(BUYER_REF_PATTERN);
    expect(ref.startsWith('guest_')).toBe(true);
  });
});
