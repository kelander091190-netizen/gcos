import { describe, expect, it } from 'vitest';
import { InMemoryLedgerStore } from '../adapters/in-memory-ledger.store';
import type { PostRefundSucceededInput, ProviderFinancialFact } from '../ports/ledger-posting.port';
import type { JournalDraft } from '../domain/journal';
import type { QuoteFinancialSnapshot } from '../domain/quote-snapshot';
import { FinancialLedgerPostingService } from '../services/financial-ledger-posting.service';
import { LedgerRecoveryService } from '../services/ledger-recovery.service';
import type { SettlementEvidencePresence } from '../services/ledger-recovery.service';

const TENANT = '01J0000000000000000000000A';
const JOURNAL_ID = '01J0000000000000000000000J';
const DIGEST_A = 'a'.repeat(64);
const DIGEST_B = 'b'.repeat(64);
const DIGEST_C = 'c'.repeat(64);

function zeroFeeQuote(): QuoteFinancialSnapshot {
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
  };
}

function feeQuote(): QuoteFinancialSnapshot {
  return {
    ...zeroFeeQuote(),
    productAmountMinor: 1000n,
    buyerPlatformFeeMinor: 100n,
    merchantCommissionMinor: 50n,
    buyerPayableTotalMinor: 1100n,
    merchantNetAmountMinor: 950n,
  };
}

function providerFact(digest: string, amountMinor: bigint): ProviderFinancialFact {
  return {
    provider: 'mock',
    externalReference: 'ch_001',
    externalEventId: 'evt_001',
    amountMinor,
    currency: 'USD',
    settlementCurrency: null,
    eventDigest: digest,
    capturedAt: '2026-12-02T10:00:00.000Z',
    rawEvidenceDigest: digest,
  };
}

function paymentInput(digest = DIGEST_A, amountMinor = 10000n) {
  return {
    tenantId: TENANT,
    paymentIntentId: '01J0000000000000000000000P',
    externalEventId: 'evt_001',
    quoteSnapshot: zeroFeeQuote(),
    providerFact: providerFact(digest, amountMinor),
    providerEvidenceDigest: digest,
    expectedAmountMinor: 10000n,
    expectedCurrency: 'USD',
    orderReference: 'GC-20261202-0001',
  };
}

function refundInput(overrides: Partial<PostRefundSucceededInput> = {}) {
  return {
    tenantId: TENANT,
    refundId: 're_001',
    providerRefundReference: 're_ref_001',
    originalJournalId: JOURNAL_ID,
    quoteSnapshot: zeroFeeQuote(),
    cumulativeRefundMinor: 500n,
    rBPrev: 0n,
    rMPrev: 0n,
    arOutstandingMinor: 0n,
    providerRefundConfirmed: true,
    providerFundSource: 'GCOS_SETTLEMENT_RECEIVABLE' as const,
    refundCurrency: 'USD',
    providerEvidenceDigest: DIGEST_C,
    refundedAt: '2026-12-02T11:00:00.000Z',
    ...overrides,
  };
}

describe('FinancialLedgerPostingService payment path', () => {
  it('records a v1 observation-only payment without a revenue journal', async () => {
    const store = new InMemoryLedgerStore();
    const service = new FinancialLedgerPostingService(store);

    const result = await service.postPaymentCaptured(paymentInput());

    expect(result).toMatchObject({ kind: 'OBSERVED_ONLY', journalId: null });
    expect(store.getJournals()).toHaveLength(0);
    expect(store.getObservations()).toHaveLength(2);
    expect(store.getObservations().every((row) => String(row.accountCode).startsWith('9'))).toBe(
      true,
    );
  });

  it('returns DUPLICATE_NOOP for the same key and first digest', async () => {
    const store = new InMemoryLedgerStore();
    const service = new FinancialLedgerPostingService(store);
    await service.postPaymentCaptured(paymentInput());
    const duplicate = await service.postPaymentCaptured(paymentInput());

    expect(duplicate).toMatchObject({ kind: 'DUPLICATE_NOOP', journalId: null });
    expect(store.getObservations()).toHaveLength(2);
  });

  it('preserves the first digest when content conflicts', async () => {
    const store = new InMemoryLedgerStore();
    const service = new FinancialLedgerPostingService(store);
    await service.postPaymentCaptured(paymentInput(DIGEST_A));
    const conflict = await service.postPaymentCaptured(paymentInput(DIGEST_B));

    expect(conflict.kind).toBe('FINANCIAL_IDEMPOTENCY_CONFLICT');
    const idempotency = await store.getIdempotency({
      scope: 'payment-captured',
      tenantId: TENANT,
      key: `payment:${TENANT}:01J0000000000000000000000P:evt_001`,
    });
    expect(idempotency?.requestHash).toBe(DIGEST_A);
    expect(store.getObservations()).toHaveLength(2);
  });

  it('rejects provider amount evidence that does not match frozen quote T0', async () => {
    const store = new InMemoryLedgerStore();
    const service = new FinancialLedgerPostingService(store);
    const result = await service.postPaymentCaptured(paymentInput(DIGEST_A, 9999n));

    expect(result).toMatchObject({
      kind: 'POSTING_REJECTED',
      reason: 'PROVIDER_AMOUNT_MISMATCH',
    });
    expect(store.getObservations()).toHaveLength(0);
  });
});

describe('FinancialLedgerPostingService refund path', () => {
  it('records a v1 zero-fee refund as observation-only without a reversal journal', async () => {
    const store = new InMemoryLedgerStore();
    const service = new FinancialLedgerPostingService(store);

    const result = await service.postRefundSucceeded(refundInput());

    expect(result).toMatchObject({ kind: 'OBSERVED_ONLY', journalId: null });
    expect(store.getJournals()).toHaveLength(0);
    expect(store.getObservations()).toHaveLength(1);
    expect(store.getObservations()[0].amountMinor).toBe(500n);
    expect(store.getReversalStates()).toHaveLength(1);
    expect(store.getReversalStates()[0]).toMatchObject({ Rcum: 500n });
  });

  it('posts the same refund only once on repeated delivery', async () => {
    const store = new InMemoryLedgerStore();
    const service = new FinancialLedgerPostingService(store);
    const first = await service.postRefundSucceeded(refundInput());
    const second = await service.postRefundSucceeded(refundInput());

    expect(first).toMatchObject({ kind: 'OBSERVED_ONLY' });
    expect(second).toMatchObject({ kind: 'DUPLICATE_NOOP', journalId: null });
    expect(store.getJournals()).toHaveLength(0);
    expect(store.getObservations()).toHaveLength(1);
  });

  it('does not post a journal before provider refund confirmation', async () => {
    const store = new InMemoryLedgerStore();
    const service = new FinancialLedgerPostingService(store);
    const result = await service.postRefundSucceeded(
      refundInput({ providerRefundConfirmed: false }),
    );

    expect(result).toMatchObject({ kind: 'OBSERVED_ONLY', journalId: null });
    expect(store.getJournals()).toHaveLength(0);
  });

  it('fails closed when cumulative refund exceeds product amount', async () => {
    const store = new InMemoryLedgerStore();
    const service = new FinancialLedgerPostingService(store);
    const result = await service.postRefundSucceeded(
      refundInput({ cumulativeRefundMinor: 10001n }),
    );

    expect(result.kind).toBe('REVERSAL_LIMIT_EXCEEDED');
    expect(store.getJournals()).toHaveLength(0);
  });

  it('rejects a fee-bearing quote through the v1 posting policy gate', async () => {
    const store = new InMemoryLedgerStore();
    const service = new FinancialLedgerPostingService(store);
    const result = await service.postRefundSucceeded(refundInput({ quoteSnapshot: feeQuote() }));

    expect(result).toMatchObject({
      kind: 'POSTING_REJECTED',
      reason: 'V1_REAL_REVENUE_POLICY_MISSING',
    });
    expect(store.getJournals()).toHaveLength(0);
    expect(store.getObservations()).toHaveLength(0);
  });

  it('records only the refund increment when cumulative refund grows', async () => {
    const store = new InMemoryLedgerStore();
    const service = new FinancialLedgerPostingService(store);
    await service.postRefundSucceeded(
      refundInput({
        refundId: 're_partial_1',
        providerRefundReference: 'ref_partial_1',
        cumulativeRefundMinor: 300n,
        providerEvidenceDigest: DIGEST_A,
      }),
    );
    await service.postRefundSucceeded(
      refundInput({
        refundId: 're_partial_2',
        providerRefundReference: 'ref_partial_2',
        cumulativeRefundMinor: 800n,
        providerEvidenceDigest: DIGEST_B,
      }),
    );

    const observations = store.getObservations();
    expect(observations.map((row) => BigInt(String(row.amountMinor)))).toEqual([300n, 500n]);
  });

  it('fails closed when cumulative refund regresses below locked Rcum', async () => {
    const store = new InMemoryLedgerStore();
    const service = new FinancialLedgerPostingService(store);
    await store.upsertReversalState(
      TENANT,
      {
        originalJournalId: JOURNAL_ID,
        currency: 'USD',
        Rcum: 900n,
        rBPrev: 0n,
        rMPrev: 0n,
        providerEvidenceDigest: DIGEST_A,
        generation: 1,
        roundingDeltaScaledB: 0n,
        roundingDeltaScaledM: 0n,
      },
      'BUYER_FEE',
    );
    const result = await service.postRefundSucceeded(refundInput({ cumulativeRefundMinor: 500n }));

    expect(result).toMatchObject({
      kind: 'POSTING_REJECTED',
      reason: 'REFUND_CUMULATIVE_REGRESSION',
    });
    expect(store.getObservations()).toHaveLength(0);
  });

  it('adds reversal evidence to journal line memo without changing the journal digest', async () => {
    const store = new InMemoryLedgerStore();
    const service = new FinancialLedgerPostingService(store);
    const draft: JournalDraft = {
      journalType: 'REFUND_REVERSAL',
      ownerScope: 'TENANT' as const,
      tenantId: TENANT,
      currency: 'USD',
      businessDate: '2026-12-02',
      sourceEventId: 'ev_001',
      reversalOfJournalId: JOURNAL_ID,
      idempotencyScope: 'refund-reversal',
      idempotencyKey: 'refund-reversal-key',
      lines: [
        {
          lineNo: 1,
          accountCode: '4100-BUYER-FEE-CONTRA',
          direction: 'DEBIT' as const,
          amountMinor: 50n,
          currency: 'USD',
          feeType: 'REVERSAL',
        },
        {
          lineNo: 2,
          accountCode: '1300-GCOS-CASH-CLEARING',
          direction: 'CREDIT' as const,
          amountMinor: 50n,
          currency: 'USD',
          feeType: 'REVERSAL',
        },
      ],
    };
    const withEvidence = (
      service as unknown as {
        withReversalEvidence: (
          input: typeof draft,
          source: 'GCOS_CASH_CLEARING',
          digest: string,
        ) => typeof draft;
      }
    ).withReversalEvidence(draft, 'GCOS_CASH_CLEARING', DIGEST_C);

    expect(
      withEvidence.lines.every(
        (line) => line.memo === `REVERSAL_EVIDENCE:GCOS_CASH_CLEARING:${DIGEST_C}`,
      ),
    ).toBe(true);
    expect(withEvidence.lines[0].amountMinor).toBe(50n);
  });
});

describe('LedgerRecoveryService UNKNOWN classification', () => {
  const allPresent: SettlementEvidencePresence = {
    financialEvent: true,
    orderPaid: true,
    entitlement: true,
    bridge: true,
    journal: true,
    journalLines: true,
    stateTransition: true,
    idempotency: true,
    audit: true,
  };
  const allMissing = Object.fromEntries(
    Object.keys(allPresent).map((key) => [key, false]),
  ) as unknown as SettlementEvidencePresence;

  it('confirms only when every object exists', () => {
    expect(new LedgerRecoveryService().classify(allPresent).kind).toBe('CONFIRMED_COMMITTED');
  });

  it('permits same-key retry only when every object is missing', () => {
    expect(new LedgerRecoveryService().classify(allMissing).kind).toBe('RETRY_ALLOWED');
  });

  it('fails closed on partial presence', () => {
    const partial = new LedgerRecoveryService().classify({
      ...allPresent,
      journal: false,
      journalLines: false,
    });
    expect(partial.kind).toBe('FAIL_CLOSED');
    if (partial.kind === 'FAIL_CLOSED') {
      expect(partial.missing).toContain('journal');
      expect(partial.partial).toContain('financialEvent');
    }
  });
});
