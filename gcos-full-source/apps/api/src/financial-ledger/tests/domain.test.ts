import { describe, expect, it } from 'vitest';
import { evaluateEventDigest } from '../domain/financial-event';
import {
  evaluateIdempotency,
  idempotencyIndexIdentity,
  type IdempotencyRecord,
} from '../domain/idempotency';
import { assertJournalBalanced, computeJournalDigest, type JournalDraft } from '../domain/journal';
import { roundHalfUp, stableStringify } from '../domain/money';
import { resolveV1PostingPolicy } from '../domain/policy';
import { validateQuoteSnapshot, type QuoteFinancialSnapshot } from '../domain/quote-snapshot';
import { computeRefundTargets, decideReversalAccount } from '../domain/refund-policy';

const TENANT = '01J0000000000000000000000A';
const DIGEST_A = 'a'.repeat(64);
const DIGEST_B = 'b'.repeat(64);

function quote(overrides: Partial<QuoteFinancialSnapshot> = {}): QuoteFinancialSnapshot {
  return {
    quoteId: '01J0000000000000000000000Q',
    quoteHash: DIGEST_A,
    productAmountMinor: 10000n,
    buyerPlatformFeeMinor: 0n,
    merchantCommissionMinor: 0n,
    buyerPayableTotalMinor: 10000n,
    merchantNetAmountMinor: 10000n,
    pricingCurrency: 'USD',
    transactionCurrency: 'USD',
    feePolicyVersion: 1,
    ...overrides,
  };
}

function balancedDraft(): JournalDraft {
  return {
    journalType: 'REFUND_REVERSAL',
    ownerScope: 'TENANT',
    tenantId: TENANT,
    currency: 'USD',
    businessDate: '2026-12-02',
    sourceEventId: '01J0000000000000000000000E',
    reversalOfJournalId: '01J0000000000000000000000J',
    idempotencyScope: 'refund-reversal',
    idempotencyKey: 'refund:test',
    lines: [
      {
        lineNo: 1,
        accountCode: '4100-BUYER-FEE-CONTRA',
        direction: 'DEBIT',
        amountMinor: 50n,
        currency: 'USD',
        feeType: 'REVERSAL',
      },
      {
        lineNo: 2,
        accountCode: '1300-GCOS-CASH-CLEARING',
        direction: 'CREDIT',
        amountMinor: 50n,
        currency: 'USD',
        feeType: 'REVERSAL',
      },
    ],
  };
}

describe('FL2-S-001 / S-017 quote and v1 policy gate', () => {
  it('accepts frozen quote relationships only', () => {
    expect(validateQuoteSnapshot(quote()).kind).toBe('VALID');
    expect(validateQuoteSnapshot(quote({ buyerPayableTotalMinor: 9999n })).kind).toBe(
      'NEEDS_REVIEW',
    );
  });

  it('rejects invalid refund basis and non-v1 fee policy', () => {
    expect(resolveV1PostingPolicy(quote()).kind).toBe('ZERO_FEE_OBSERVATION_ONLY');
    expect(resolveV1PostingPolicy(quote({ buyerPlatformFeeMinor: 1n })).kind).toBe('NEEDS_REVIEW');
    expect(resolveV1PostingPolicy(quote({ feePolicyVersion: 2 })).kind).toBe('NEEDS_REVIEW');
  });
});

describe('FL2-S-003 / S-004 / S-005 idempotency identity and first digest', () => {
  it('collapses NULL tenant to the platform empty-string identity', () => {
    expect(idempotencyIndexIdentity({ scope: 's', tenantId: null, key: 'k' })).toBe(
      idempotencyIndexIdentity({ scope: 's', tenantId: '', key: 'k' }),
    );
  });

  it('keeps the first digest immutable on conflict', () => {
    const existing: IdempotencyRecord = {
      idempotencyKey: { scope: 's', tenantId: TENANT, key: 'k' },
      requestHash: DIGEST_A,
      firstEventId: '01J0000000000000000000000E',
      firstJournalId: null,
      outcome: 'INSERTED',
    };
    expect(evaluateIdempotency(existing, DIGEST_A)).toMatchObject({ kind: 'DUPLICATE_NOOP' });
    expect(evaluateIdempotency(existing, DIGEST_B)).toMatchObject({
      kind: 'FINANCIAL_IDEMPOTENCY_CONFLICT',
      firstDigest: DIGEST_A,
    });
    expect(evaluateEventDigest(DIGEST_A, DIGEST_B)).toBe('FINANCIAL_IDEMPOTENCY_CONFLICT');
  });
});

describe('FL2-S-008 / S-009 / S-010 / S-011 / S-012 refund math and direction', () => {
  it('uses half-up rounding and exact BigInt arithmetic', () => {
    expect(roundHalfUp(1n, 2n)).toBe(1n);
    expect(roundHalfUp(1n, 3n)).toBe(0n);
    expect(roundHalfUp(2n, 3n)).toBe(1n);
    expect(() => roundHalfUp(-1n, 2n)).toThrow('ROUND_NUMERATOR_NEGATIVE');
  });

  it('has no cumulative rounding drift', () => {
    const basis = { P0: 1000n, B0: 100n, M0: 50n };
    const first = computeRefundTargets({ ...basis, Rcum: 333n, rBPrev: 0n, rMPrev: 0n });
    const second = computeRefundTargets({
      ...basis,
      Rcum: 666n,
      rBPrev: first.rBTarget,
      rMPrev: first.rMTarget,
    });
    expect(second.rBTarget).toBe(67n);
    expect(second.rMTarget).toBe(33n);
    expect(first.deltaB + second.deltaB).toBe(67n);
    expect(first.deltaM + second.deltaM).toBe(33n);
  });

  it('fails closed on limits and invalid zero denominator', () => {
    expect(() =>
      computeRefundTargets({
        P0: 1000n,
        B0: 100n,
        M0: 50n,
        Rcum: 1001n,
        rBPrev: 0n,
        rMPrev: 0n,
      }),
    ).toThrow('REVERSAL_LIMIT_EXCEEDED');
    expect(() =>
      computeRefundTargets({
        P0: 0n,
        B0: 1n,
        M0: 0n,
        Rcum: 0n,
        rBPrev: 0n,
        rMPrev: 0n,
      }),
    ).toThrow('NEEDS_REVIEW_INVALID_REFUND_BASIS');
  });

  it('does not credit original AR after settlement', () => {
    const base = {
      originalJournalId: '01J0000000000000000000000J',
      providerRefundConfirmed: true,
      providerFundSource: 'GCOS_SETTLEMENT_RECEIVABLE' as const,
      gcosFeePortionMinor: 50n,
      delta: 50n,
      originalArCode: '1200-BUYER-FEE-AR',
      contraRevenueCode: '4100-BUYER-FEE-CONTRA',
    };
    expect(decideReversalAccount({ ...base, arOutstandingMinor: 100n })).toMatchObject({
      kind: 'REVERSAL',
      creditAccountCode: '1200-BUYER-FEE-AR',
    });
    expect(decideReversalAccount({ ...base, arOutstandingMinor: 0n })).toMatchObject({
      kind: 'REVERSAL',
      creditAccountCode: '1300-GCOS-CASH-CLEARING',
    });
    expect(
      decideReversalAccount({ ...base, arOutstandingMinor: 100n, providerRefundConfirmed: false })
        .kind,
    ).toBe('NO_JOURNAL');
    expect(
      decideReversalAccount({ ...base, arOutstandingMinor: 100n, providerFundSource: 'UNKNOWN' }),
    ).toMatchObject({
      kind: 'NEEDS_REVIEW',
      reason: 'PROVIDER_FUND_SOURCE_UNKNOWN',
    });
  });
});

describe('FL2-S-018 / S-019 journal integrity', () => {
  it('rejects unbalanced, cross-currency and MEMO journal lines', () => {
    expect(() => assertJournalBalanced(balancedDraft())).not.toThrow();
    expect(computeJournalDigest(balancedDraft())).toMatch(/^[a-f0-9]{64}$/);

    const unbalanced = balancedDraft();
    expect(() =>
      assertJournalBalanced({
        ...unbalanced,
        lines: [{ ...unbalanced.lines[0], amountMinor: 51n }, unbalanced.lines[1]],
      }),
    ).toThrow('JOURNAL_NOT_BALANCED');

    expect(() =>
      assertJournalBalanced({
        ...balancedDraft(),
        lines: [balancedDraft().lines[0], { ...balancedDraft().lines[1], currency: 'EUR' }],
      }),
    ).toThrow('JOURNAL_CURRENCY_MISMATCH');

    expect(() =>
      assertJournalBalanced({
        ...balancedDraft(),
        lines: [
          balancedDraft().lines[0],
          { ...balancedDraft().lines[1], accountCode: '9000-MERCHANT-PROCEEDS-OBS' },
        ],
      }),
    ).toThrow('ACCOUNT_NOT_POSTABLE');
  });

  it('serializes BigInt as decimal for the Postgres adapter', () => {
    expect(stableStringify({ amount: 123n })).toBe('{"amount":"123"}');
  });
});
