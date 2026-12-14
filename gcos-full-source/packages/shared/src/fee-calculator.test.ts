import { describe, it, expect } from 'vitest';
import {
  MAX_AMOUNT_MINOR,
  computeFeeAmountMinor,
  computeQuoteAmounts,
  selectFeePolicy,
  calculateFee,
  assertBps,
  assertAmountCeiling,
  assertCurrencyApproved,
  toBigIntAmount,
  amountToString,
  type FeePolicySnapshot,
} from './fee-calculator';

const APPROVED = ['USD', 'EUR'];

function policy(over: Partial<FeePolicySnapshot> = {}): FeePolicySnapshot {
  return {
    scope: 'GLOBAL',
    feeType: 'buyer_platform_fee',
    rateBps: 100,
    status: 'enabled',
    effectiveAt: '2026-01-01T00:00:00Z',
    regionCode: undefined,
    policyId: '01POLICY000000000000000000X',
    version: 1,
    ...over,
  };
}

describe('FeeCalculator — amount primitives & precision', () => {
  it('toBigIntAmount accepts bigint, safe number, digit string', () => {
    expect(toBigIntAmount(123n)).toBe(123n);
    expect(toBigIntAmount(123)).toBe(123n);
    expect(toBigIntAmount('123')).toBe(123n);
  });

  it('rejects unsafe/fractional Number and non-digit string', () => {
    expect(() => toBigIntAmount(Number.MAX_SAFE_INTEGER + 1)).toThrow();
    expect(() => toBigIntAmount(1.5)).toThrow();
    expect(() => toBigIntAmount('-1')).toThrow();
    expect(() => toBigIntAmount('12a')).toThrow();
  });

  it('accepts amount above MAX_SAFE_INTEGER via bigint/string (no precision loss)', () => {
    const big = 9007199254740990n; // <= 2^53-1
    expect(toBigIntAmount(big)).toBe(big);
    expect(toBigIntAmount(big.toString())).toBe(big);
    expect(amountToString(big)).toBe('9007199254740990');
  });

  it('assertAmountCeiling enforces [0, 2^53-1]', () => {
    expect(() => assertAmountCeiling(0n)).not.toThrow();
    expect(() => assertAmountCeiling(MAX_AMOUNT_MINOR)).not.toThrow();
    expect(() => assertAmountCeiling(-1n)).toThrow();
    expect(() => assertAmountCeiling(MAX_AMOUNT_MINOR + 1n)).toThrow();
  });
});

describe('FeeCalculator — bps validation', () => {
  it('accepts bps = 0 and bps = 10000', () => {
    expect(() => assertBps(0)).not.toThrow();
    expect(() => assertBps(10000)).not.toThrow();
  });

  it('rejects bps < 0, > 10000, and non-integer', () => {
    expect(() => assertBps(-1)).toThrow();
    expect(() => assertBps(10001)).toThrow();
    expect(() => assertBps(1.5)).toThrow();
  });
});

describe('FeeCalculator — floor calculation (NUMERIC/BigInt semantics)', () => {
  it('computes floor(product * bps / 10000) with integer division', () => {
    // 100 * 250 / 10000 = 2.5 -> floor 2
    expect(computeFeeAmountMinor(100n, 250)).toBe(2n);
    // 10000 * 250 / 10000 = 250 exact
    expect(computeFeeAmountMinor(10000n, 250)).toBe(250n);
  });

  it('bps = 0 yields zero fee; bps = 10000 yields full amount', () => {
    expect(computeFeeAmountMinor(12345n, 0)).toBe(0n);
    expect(computeFeeAmountMinor(12345n, 10000)).toBe(12345n);
  });

  it('handles MAX_SAFE_INTEGER boundary product', () => {
    expect(computeFeeAmountMinor(BigInt(Number.MAX_SAFE_INTEGER), 0)).toBe(0n);
    expect(computeFeeAmountMinor(BigInt(Number.MAX_SAFE_INTEGER), 10000)).toBe(
      BigInt(Number.MAX_SAFE_INTEGER),
    );
  });

  it('handles amount above MAX_SAFE_INTEGER with exact bigint math', () => {
    // 9007199254740990 * 5000 / 10000 = 4503599627370495 (exact, >2^52)
    const big = 9007199254740990n;
    expect(computeFeeAmountMinor(big, 5000)).toBe(4503599627370495n);
  });

  it('never produces a negative fee', () => {
    const fee = computeFeeAmountMinor(1n, 1);
    expect(fee >= 0n).toBe(true);
  });
});

describe('FeeCalculator — F-03 REGION/GLOBAL fallback & no stacking', () => {
  const at = '2026-06-01T00:00:00Z';

  it('REGION exact match wins over GLOBAL (no stacking)', () => {
    const policies = [
      policy({ scope: 'GLOBAL', feeType: 'buyer_platform_fee', rateBps: 100, policyId: 'G' }),
      policy({
        scope: 'REGION',
        regionCode: 'US',
        feeType: 'buyer_platform_fee',
        rateBps: 300,
        policyId: 'R',
      }),
    ];
    const chosen = selectFeePolicy('buyer_platform_fee', 'US', at, policies);
    expect(chosen?.policyId).toBe('R');
    expect(chosen?.rateBps).toBe(300); // only REGION, not 100+300
  });

  it('falls back to GLOBAL when no REGION match', () => {
    const policies = [
      policy({ scope: 'GLOBAL', feeType: 'buyer_platform_fee', rateBps: 100, policyId: 'G' }),
      policy({
        scope: 'REGION',
        regionCode: 'EU',
        feeType: 'buyer_platform_fee',
        rateBps: 300,
        policyId: 'R',
      }),
    ];
    expect(selectFeePolicy('buyer_platform_fee', 'US', at, policies)?.policyId).toBe('G');
  });

  it('returns null when neither scope has an eligible policy', () => {
    expect(selectFeePolicy('merchant_commission', 'US', at, [])).toBeNull();
    const notEffective = [
      policy({
        scope: 'GLOBAL',
        feeType: 'merchant_commission',
        effectiveAt: '2027-01-01T00:00:00Z',
      }),
    ];
    expect(selectFeePolicy('merchant_commission', 'US', at, notEffective)).toBeNull();
  });

  it('excludes draft/disabled/history policies', () => {
    for (const status of ['draft', 'disabled', 'history'] as const) {
      const p = [policy({ scope: 'GLOBAL', status })];
      expect(selectFeePolicy('buyer_platform_fee', 'US', at, p)).toBeNull();
    }
  });

  it('fail-closed when candidate uniqueness is violated in a scope', () => {
    const dup = [
      policy({ scope: 'GLOBAL', policyId: 'A' }),
      policy({ scope: 'GLOBAL', policyId: 'B' }),
    ];
    expect(() => selectFeePolicy('buyer_platform_fee', 'US', at, dup)).toThrow();
  });
});

describe('FeeCalculator — currency fail-closed & zero-fee no line', () => {
  const at = '2026-06-01T00:00:00Z';

  it('unapproved currency fails closed', () => {
    expect(() => assertCurrencyApproved('JPY', APPROVED)).toThrow();
    expect(() => assertCurrencyApproved('usd', APPROVED)).toThrow();
    expect(() => assertCurrencyApproved('US', APPROVED)).toThrow();
  });

  it('approved currency passes', () => {
    expect(() => assertCurrencyApproved('USD', APPROVED)).not.toThrow();
  });

  it('returns null (no FeeLine) when no policy / zero bps / floor zero', () => {
    const base = {
      productAmountMinor: 100n,
      feeType: 'buyer_platform_fee' as const,
      regionCode: 'US',
      pricingAt: at,
      approvedCurrencies: APPROVED,
      pricingCurrency: 'USD',
    };
    // no policy
    expect(calculateFee({ ...base, policies: [] })).toBeNull();
    // zero bps
    expect(calculateFee({ ...base, policies: [policy({ rateBps: 0 })] })).toBeNull();
    // floor(product*bps/10000) == 0  -> product=1, bps=1 => 0
    expect(
      calculateFee({ ...base, productAmountMinor: 1n, policies: [policy({ rateBps: 1 })] }),
    ).toBeNull();
  });

  it('produces a FeeLine snapshot for a valid enabled policy', () => {
    const fee = calculateFee({
      productAmountMinor: 10000n,
      feeType: 'buyer_platform_fee',
      regionCode: 'US',
      pricingAt: at,
      approvedCurrencies: APPROVED,
      pricingCurrency: 'USD',
      policies: [policy({ rateBps: 250, policyId: 'P1', version: 3 })],
    });
    expect(fee).toEqual({
      feeType: 'buyer_platform_fee',
      amountMinor: 250n,
      rateBps: 250,
      policyId: 'P1',
      version: 3,
    });
  });

  it('fails closed on unapproved currency before any calculation', () => {
    expect(() =>
      calculateFee({
        productAmountMinor: 100n,
        feeType: 'buyer_platform_fee',
        regionCode: 'US',
        pricingAt: at,
        approvedCurrencies: APPROVED,
        pricingCurrency: 'JPY',
        policies: [],
      }),
    ).toThrow();
  });
});

describe('FeeCalculator — D1-02 five-amount relations & net non-negative', () => {
  it('buyer payable = product + buyer fee (commission excluded); net = product - commission', () => {
    const a = computeQuoteAmounts({
      productAmountMinor: 1000n,
      buyerPlatformFeeMinor: 100n,
      merchantCommissionMinor: 200n,
    });
    expect(a.buyerPayableTotalMinor).toBe(1100n); // 1000 + 100, NOT + 200
    expect(a.merchantNetAmountMinor).toBe(800n); // 1000 - 200
  });

  it('rejects negative net (commission > product) fail-closed', () => {
    expect(() =>
      computeQuoteAmounts({
        productAmountMinor: 100n,
        buyerPlatformFeeMinor: 0n,
        merchantCommissionMinor: 101n,
      }),
    ).toThrow();
  });

  it('accepts amounts above MAX_SAFE_INTEGER up to 2^53-1', () => {
    const a = computeQuoteAmounts({
      productAmountMinor: '9007199254740990',
      buyerPlatformFeeMinor: 0n,
      merchantCommissionMinor: 0n,
    });
    expect(a.buyerPayableTotalMinor).toBe(9007199254740990n);
    expect(amountToString(a.merchantNetAmountMinor)).toBe('9007199254740990');
  });

  it('fails closed when a computed total exceeds 2^53-1', () => {
    expect(() =>
      computeQuoteAmounts({
        productAmountMinor: MAX_AMOUNT_MINOR,
        buyerPlatformFeeMinor: 1n,
        merchantCommissionMinor: 0n,
      }),
    ).toThrow();
  });
});
