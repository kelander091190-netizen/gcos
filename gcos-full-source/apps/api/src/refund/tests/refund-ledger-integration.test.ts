import { describe, expect, it } from 'vitest';
import type {
  LedgerPostingPort,
  PostingResult,
  PostPaymentCapturedInput,
  PostRefundSucceededInput,
} from '../../financial-ledger/ports/ledger-posting.port';
import { InMemoryRefundRepository } from '../adapters/in-memory-refund.repository';
import { RefundLedgerIntegrationService } from '../services/refund-ledger-integration.service';
import {
  DIGEST_A,
  feeQuote,
  refundOrderContext,
  refundRecord,
  TENANT,
  zeroFeeQuote,
} from './refund-test-helpers';

class RecordingPosting implements LedgerPostingPort {
  lastRefundInput: PostRefundSucceededInput | null = null;
  result: PostingResult = { kind: 'OBSERVED_ONLY', journalId: null };

  async postPaymentCaptured(_input: PostPaymentCapturedInput): Promise<PostingResult> {
    throw new Error('not used by refund integration');
  }

  async postRefundSucceeded(input: PostRefundSucceededInput): Promise<PostingResult> {
    this.lastRefundInput = input;
    return this.result;
  }
}

async function seededHarness(
  options: {
    readonly quote?: ReturnType<typeof feeQuote>;
    readonly evidenceDigest?: string | null;
    readonly providerRefundReference?: string | null;
  } = {},
) {
  const quote = options.quote ?? refundOrderContext().quoteSnapshot ?? zeroFeeQuote();
  const repository = new InMemoryRefundRepository();
  await repository.seedOrderContext(refundOrderContext({ quoteSnapshot: quote }));
  await repository.insert(
    refundRecord({
      quoteSnapshot: quote,
      evidenceDigest: options.evidenceDigest === undefined ? DIGEST_A : options.evidenceDigest,
      providerRefundReference:
        options.providerRefundReference === undefined
          ? 'MOCK-RF-INTEGRATION'
          : options.providerRefundReference,
    }),
  );
  const posting = new RecordingPosting();
  return { repository, posting, service: new RefundLedgerIntegrationService(repository, posting) };
}

describe('refund ledger integration service', () => {
  it('computes cumulative refund server-side from occupying business states only', async () => {
    const repository = new InMemoryRefundRepository();
    const context = refundOrderContext();
    await repository.seedOrderContext(context);
    const amounts: Array<
      [string, bigint, 'PROCESSING' | 'UNKNOWN' | 'SUCCEEDED' | 'FAILED' | 'CANCELLED' | 'REJECTED']
    > = [
      ['rf-1', 4000n, 'PROCESSING'],
      ['rf-2', 2000n, 'UNKNOWN'],
      ['rf-3', 1000n, 'SUCCEEDED'],
      ['rf-4', 9999n, 'FAILED'],
      ['rf-5', 9999n, 'CANCELLED'],
      ['rf-6', 9999n, 'REJECTED'],
    ];
    for (const [refundId, amountMinor, status] of amounts) {
      await repository.insert(refundRecord({ refundId, amountMinor, status }));
    }
    const service = new RefundLedgerIntegrationService(repository, new RecordingPosting());

    const records = await repository.listByTenant(TENANT);
    expect(service.computeCumulativeRefundMinor(context, records)).toBe(7000n);
    expect(service.computeRefundableMinor(context, records)).toBe(3000n);
  });

  it('ignores caller-supplied amounts and derives the posting cumulative from stored records', async () => {
    const { service, posting } = await seededHarness();

    const result = await service.postRefundSucceeded({
      tenantId: TENANT,
      refundId: '01J0000000000000000000000R',
    });

    expect(result).toMatchObject({ kind: 'OBSERVED_ONLY', journalId: null });
    expect(posting.lastRefundInput).toMatchObject({
      tenantId: TENANT,
      cumulativeRefundMinor: 10000n,
      providerRefundReference: 'MOCK-RF-INTEGRATION',
      providerFundSource: 'GCOS_CASH_CLEARING',
      providerEvidenceDigest: DIGEST_A,
      providerRefundConfirmed: true,
    });
  });

  it('rejects a fee-bearing quote before reaching the posting port', async () => {
    const { service, posting } = await seededHarness({ quote: feeQuote() });

    const result = await service.postRefundSucceeded({
      tenantId: TENANT,
      refundId: '01J0000000000000000000000R',
    });

    expect(result).toMatchObject({
      kind: 'POSTING_REJECTED',
      reason: 'V1_REAL_REVENUE_POLICY_MISSING',
    });
    expect(posting.lastRefundInput).toBeNull();
  });

  it('rejects missing provider evidence before reaching the posting port', async () => {
    const missingDigest = await seededHarness({ evidenceDigest: null });
    const resultA = await missingDigest.service.postRefundSucceeded({
      tenantId: TENANT,
      refundId: '01J0000000000000000000000R',
    });
    expect(resultA).toMatchObject({
      kind: 'POSTING_REJECTED',
      reason: 'REFUND_EVIDENCE_MISSING',
    });
    expect(missingDigest.posting.lastRefundInput).toBeNull();

    const missingReference = await seededHarness({ providerRefundReference: null });
    const resultB = await missingReference.service.postRefundSucceeded({
      tenantId: TENANT,
      refundId: '01J0000000000000000000000R',
    });
    expect(resultB).toMatchObject({
      kind: 'POSTING_REJECTED',
      reason: 'REFUND_EVIDENCE_MISSING',
    });
    expect(missingReference.posting.lastRefundInput).toBeNull();
  });

  it('identifies a full refund from the trusted snapshot and stored cumulative total', async () => {
    const { repository, service } = await seededHarness();
    const context = refundOrderContext();
    const records = await repository.listByTenant(TENANT);
    const current = records[0];

    expect(service.isFullRefund(context, records, current)).toBe(true);
    expect(
      service.isFullRefund(
        context,
        records.map((record) => ({ ...record, amountMinor: 9999n })),
        { ...current, amountMinor: 9999n },
      ),
    ).toBe(false);
  });

  it('maps all posting results to the three-state refund view', () => {
    const service = new RefundLedgerIntegrationService(
      new InMemoryRefundRepository(),
      new RecordingPosting(),
    );
    expect(service.mapLedgerStatus({ kind: 'POSTED', journalId: 'j1' })).toBe('POSTED');
    expect(service.mapLedgerStatus({ kind: 'OBSERVED_ONLY', journalId: null })).toBe(
      'OBSERVED_ONLY',
    );
    expect(service.mapLedgerStatus({ kind: 'DUPLICATE_NOOP', journalId: null })).toBe(
      'DUPLICATE_NOOP',
    );
    expect(
      service.mapLedgerStatus({ kind: 'FINANCIAL_IDEMPOTENCY_CONFLICT', journalId: null }),
    ).toBe('NEEDS_REVIEW');
    expect(
      service.mapLedgerStatus({ kind: 'POSTING_REJECTED', reason: 'X', journalId: null }),
    ).toBe('POSTING_REJECTED');
    expect(service.journalId({ kind: 'POSTED', journalId: 'j2' })).toBe('j2');
  });
});
