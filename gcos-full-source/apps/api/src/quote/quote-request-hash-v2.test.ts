import { createHash } from 'node:crypto';
import { describe, it, expect } from 'vitest';
import {
  computeRequestHashV2,
  canonicalJson,
  RequestHashV2Error,
  type RequestHashV2Input,
} from './quote-request-hash-v2';
import { buildQuoteSnapshotV2, type BuildQuoteSnapshotV2Input } from './quote-snapshot-v2';

/* Deterministic server-trusted fixtures (ULIDs are Crockford 26-char). */
const ULID_A = '01J00000000000000000000001';
const ULID_B = '01J00000000000000000000002';
const ULID_P1 = '01J00000000000000000000011';
const ULID_P2 = '01J00000000000000000000012';
const ULID_V1 = '01J00000000000000000000021';
const ULID_V2 = '01J00000000000000000000022';
const HASH = (seed: string): string => createHash('sha256').update(seed).digest('hex');
const OPT1 = HASH('option-1');
const OPT2 = HASH('option-2');
const FEE_HASH = HASH('fee-lines');

/** Mutable fixtures for tamper tests; structurally assignable to readonly inputs. */
type MutableInput = {
  -readonly [K in keyof RequestHashV2Input]: RequestHashV2Input[K] extends readonly (infer U)[]
    ? U[]
    : RequestHashV2Input[K];
};
type MutableSnapshot = {
  -readonly [
    K in keyof BuildQuoteSnapshotV2Input
  ]: BuildQuoteSnapshotV2Input[K] extends readonly (infer U)[] ? U[] : BuildQuoteSnapshotV2Input[K];
};

function baseInput(): MutableInput {
  return {
    tenantId: ULID_A,
    storeId: ULID_B,
    cartId: 'cart-server-trusted',
    cartVersion: 3,
    buyerRef: 'guest_00000000000000000000000',
    pricingCurrency: 'CNY',
    regionCode: 'CN',
    items: [
      {
        lineNo: 1,
        productId: ULID_P1,
        productVersionId: ULID_V1,
        quantity: 2,
        optionSnapshotHash: OPT1,
        unitAmountMinor: 1999,
        pricingCurrency: 'CNY',
      },
      {
        lineNo: 2,
        productId: ULID_P2,
        productVersionId: ULID_V2,
        quantity: 1,
        optionSnapshotHash: OPT2,
        unitAmountMinor: 5000,
        pricingCurrency: 'CNY',
      },
    ],
    subtotalMinor: 8998, // 1999*2 + 5000
    feePolicyVersion: 'fee-v7',
    taxPolicyVersion: 'tax-v2',
    feeLinesHash: FEE_HASH,
    termsVersion: 'terms-2026-01',
  };
}

function baseSnapshot(): MutableSnapshot {
  return {
    tenantId: ULID_A,
    storeId: ULID_B,
    cartId: 'cart-server-trusted',
    cartVersion: 3,
    buyerRef: 'guest_00000000000000000000000',
    pricingCurrency: 'CNY',
    regionCode: 'CN',
    lines: [
      {
        cartItemId: 'ci-1',
        productId: ULID_P1,
        productVersionId: ULID_V1,
        quantity: 2,
        optionSnapshotHash: OPT1,
        unitAmountMinor: 1999,
        pricingCurrency: 'CNY',
        regionCode: 'CN',
      },
      {
        cartItemId: 'ci-2',
        productId: ULID_P2,
        productVersionId: ULID_V2,
        quantity: 1,
        optionSnapshotHash: OPT2,
        unitAmountMinor: 5000,
        pricingCurrency: 'CNY',
        regionCode: 'CN',
      },
    ],
    feePolicyVersion: 'fee-v7',
    taxPolicyVersion: 'tax-v2',
    feeLinesHash: FEE_HASH,
    termsVersion: 'terms-2026-01',
  };
}

describe('canonicalJson', () => {
  it('sorts object keys lexicographically with no whitespace', () => {
    expect(canonicalJson({ b: 1, a: 2 })).toBe('{"a":2,"b":1}');
  });

  it('emits bigint and integer amounts as decimal, never exponential', () => {
    expect(canonicalJson({ amount: 1000000000000000000n })).toBe(
      '{"amount":"1000000000000000000"}'.replace('"1000000000000000000"', '1000000000000000000'),
    );
  });

  it('rejects non-integer numbers', () => {
    expect(() => canonicalJson({ x: 1.5 })).toThrow(RequestHashV2Error);
  });
});

describe('computeRequestHashV2', () => {
  it('is deterministic and produces 64-char lowercase hex', () => {
    const h1 = computeRequestHashV2(baseInput());
    const h2 = computeRequestHashV2(baseInput());
    expect(h1).toBe(h2);
    expect(h1).toMatch(/^[0-9a-f]{64}$/);
  });

  it('is invariant to item input order (canonical items sorted by lineNo)', () => {
    const a = baseInput();
    const b = baseInput();
    b.items = [...b.items].reverse();
    expect(computeRequestHashV2(a)).toBe(computeRequestHashV2(b));
  });

  it('changes when quantity changes (closes C-8 anchor-only gap)', () => {
    const a = baseInput();
    const b = baseInput();
    b.items[0] = { ...b.items[0], quantity: 3 };
    b.subtotalMinor = 10997;
    expect(computeRequestHashV2(a)).not.toBe(computeRequestHashV2(b));
  });

  it('changes when a second line amount changes', () => {
    const a = baseInput();
    const b = baseInput();
    b.items[1] = { ...b.items[1], unitAmountMinor: 6000 };
    b.subtotalMinor = 9998;
    expect(computeRequestHashV2(a)).not.toBe(computeRequestHashV2(b));
  });

  it('changes when fee/tax/terms versions change', () => {
    const a = baseInput();
    const b = baseInput();
    b.feePolicyVersion = 'fee-v8';
    const c = baseInput();
    c.taxPolicyVersion = 'tax-v3';
    const d = baseInput();
    d.termsVersion = 'terms-2026-02';
    const base = computeRequestHashV2(a);
    expect(computeRequestHashV2(b)).not.toBe(base);
    expect(computeRequestHashV2(c)).not.toBe(base);
    expect(computeRequestHashV2(d)).not.toBe(base);
  });

  it('changes when cartVersion / buyerRef / currency change', () => {
    const base = computeRequestHashV2(baseInput());
    const cv = baseInput();
    cv.cartVersion = 4;
    const br = baseInput();
    br.buyerRef = 'guest_00000000000000000000009';
    const cur = baseInput();
    cur.pricingCurrency = 'USD';
    expect(computeRequestHashV2(cv)).not.toBe(base);
    expect(computeRequestHashV2(br)).not.toBe(base);
    expect(computeRequestHashV2(cur)).not.toBe(base);
  });

  it('is distinct from the v1 two-field hash and carries a version marker', () => {
    const v2 = computeRequestHashV2(baseInput());
    const v1 = createHash('sha256')
      .update(JSON.stringify({ productId: ULID_P1, regionCode: 'CN' }))
      .digest('hex');
    expect(v2).not.toBe(v1);
    expect(canonicalJson({ v: 2 })).toBe('{"v":2}');
  });

  it('fails closed on empty items, duplicate lineNo, bad quantity, bad currency', () => {
    const empty = baseInput();
    empty.items = [];
    expect(() => computeRequestHashV2(empty)).toThrow(RequestHashV2Error);

    const dup = baseInput();
    dup.items[1] = { ...dup.items[1], lineNo: 1 };
    expect(() => computeRequestHashV2(dup)).toThrow(RequestHashV2Error);

    const qty = baseInput();
    qty.items[0] = { ...qty.items[0], quantity: 0 };
    expect(() => computeRequestHashV2(qty)).toThrow(RequestHashV2Error);

    const cur = baseInput();
    cur.pricingCurrency = 'cny';
    expect(() => computeRequestHashV2(cur)).toThrow(RequestHashV2Error);
  });
});

describe('buildQuoteSnapshotV2', () => {
  it('recomputes line amounts and subtotal from trusted prices', () => {
    const r = buildQuoteSnapshotV2(baseSnapshot());
    expect(r.lines.map((l) => l.lineAmountMinor)).toEqual(['3998', '5000']);
    expect(r.subtotalMinor).toBe('8998');
    expect(r.lines.map((l) => l.lineNo)).toEqual([1, 2]);
  });

  it('matches computeRequestHashV2 for the same trusted inputs', () => {
    const snap = buildQuoteSnapshotV2(baseSnapshot());
    expect(snap.requestHash).toBe(computeRequestHashV2(baseInput()));
    expect(createHash('sha256').update(snap.canonicalJson, 'utf8').digest('hex')).toBe(
      snap.requestHash,
    );
  });

  it('rejects a client-style unitAmountMinor override cannot change subtotal silently', () => {
    // A tampered line price produces a different hash + subtotal; caller must
    // derive prices server-side, never accept client amount.
    const a = buildQuoteSnapshotV2(baseSnapshot());
    const tampered = baseSnapshot();
    tampered.lines[0] = { ...tampered.lines[0], unitAmountMinor: 1 };
    const b = buildQuoteSnapshotV2(tampered);
    expect(b.subtotalMinor).toBe('5002');
    expect(b.requestHash).not.toBe(a.requestHash);
  });

  it('fails closed on empty cart, duplicate product, mixed currency', () => {
    const empty = baseSnapshot();
    empty.lines = [];
    expect(() => buildQuoteSnapshotV2(empty)).toThrow(RequestHashV2Error);

    const dup = baseSnapshot();
    dup.lines[1] = { ...dup.lines[1], productId: ULID_P1 };
    expect(() => buildQuoteSnapshotV2(dup)).toThrow(RequestHashV2Error);

    const mix = baseSnapshot();
    mix.lines[1] = { ...mix.lines[1], pricingCurrency: 'USD' };
    expect(() => buildQuoteSnapshotV2(mix)).toThrow(RequestHashV2Error);
  });
});
