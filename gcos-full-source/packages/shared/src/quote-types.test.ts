import { describe, it, expect } from 'vitest';
import {
  QUOTE_ACCESS_INTENTS,
  isQuoteAccessIntent,
  parseQuoteAccessIntent,
  isQuoteUlid,
  isHash64,
  isCurrency3,
  validateFeeLineIds,
  validateFinalizeParams,
  validateAccessLookupParams,
  type QuoteFinalizeParams,
  type QuoteAccessLookupParams,
} from './quote-types';

const ULID_A = '01J00000000000000000000000';
const ULID_B = '01J00000000000000000000001';
const HASH = 'a'.repeat(64);

describe('quote-types — primitive validators', () => {
  it('isQuoteUlid enforces 26-char Crockford base32', () => {
    expect(isQuoteUlid(ULID_A)).toBe(true);
    expect(isQuoteUlid('01J0000000000000000000000I')).toBe(false); // I not in alphabet
    expect(isQuoteUlid('short')).toBe(false);
  });

  it('isHash64 enforces 64 lowercase hex', () => {
    expect(isHash64(HASH)).toBe(true);
    expect(isHash64('A'.repeat(64))).toBe(false);
    expect(isHash64('abc')).toBe(false);
  });

  it('isCurrency3 enforces 3 uppercase letters', () => {
    expect(isCurrency3('USD')).toBe(true);
    expect(isCurrency3('usd')).toBe(false);
    expect(isCurrency3('US')).toBe(false);
  });
});

describe('quote-types — intent whitelist (fail-closed)', () => {
  it('only CONSUME / HISTORY_READ allowed', () => {
    expect(QUOTE_ACCESS_INTENTS).toEqual(['CONSUME', 'HISTORY_READ']);
    expect(isQuoteAccessIntent('CONSUME')).toBe(true);
    expect(isQuoteAccessIntent('HISTORY_READ')).toBe(true);
  });

  it('unknown intent rejected by is/parse', () => {
    expect(isQuoteAccessIntent('REFUND')).toBe(false);
    expect(isQuoteAccessIntent('consume')).toBe(false);
    expect(parseQuoteAccessIntent('CONSUME')).toBe('CONSUME');
    expect(parseQuoteAccessIntent('DELETE')).toBeNull();
  });
});

describe('quote-types — fee_line_ids contract (BLK-N1/N2)', () => {
  it('accepts two distinct ULIDs', () => {
    expect(() => validateFeeLineIds([ULID_A, ULID_B])).not.toThrow();
  });

  it('rejects duplicate IDs (explicit, not via 23505)', () => {
    expect(() => validateFeeLineIds([ULID_A, ULID_A])).toThrow();
  });

  it('rejects malformed ULID and wrong length', () => {
    expect(() => validateFeeLineIds([ULID_A, 'bad'])).toThrow();
    expect(() => validateFeeLineIds([ULID_A])).toThrow();
  });
});

describe('quote-types — DB function parameter wrappers (types only)', () => {
  const validFinalize: QuoteFinalizeParams = {
    p_quote_id: ULID_A,
    p_tenant_id: ULID_B,
    p_order_id: '01J00000000000000000000002',
    p_order_no: 'GC-20260101-ABC12345',
    p_buyer_email: 'buyer@example.com',
    p_amount_minor: 1000n,
    p_product_name_snapshot: 'Product',
    p_product_desc_snapshot: null,
    p_token_hash: HASH,
    p_request_hash: 'b'.repeat(64),
  };

  it('accepts valid finalize params (10 args shape)', () => {
    expect(() => validateFinalizeParams(validFinalize)).not.toThrow();
  });

  it('rejects invalid ids/hashes in finalize params', () => {
    expect(() => validateFinalizeParams({ ...validFinalize, p_quote_id: 'bad' })).toThrow();
    expect(() => validateFinalizeParams({ ...validFinalize, p_token_hash: 'xyz' })).toThrow();
  });

  const validLookup: QuoteAccessLookupParams = {
    p_token_hash: HASH,
    p_quote_id: ULID_A,
    p_intent: 'CONSUME',
  };

  it('accepts valid access_lookup params', () => {
    expect(() => validateAccessLookupParams(validLookup)).not.toThrow();
  });

  it('rejects disallowed intent / bad hash / bad id in access_lookup', () => {
    expect(() =>
      validateAccessLookupParams({ ...validLookup, p_intent: 'REFUND' as never }),
    ).toThrow();
    expect(() => validateAccessLookupParams({ ...validLookup, p_token_hash: 'x' })).toThrow();
    expect(() => validateAccessLookupParams({ ...validLookup, p_quote_id: 'bad' })).toThrow();
  });
});
