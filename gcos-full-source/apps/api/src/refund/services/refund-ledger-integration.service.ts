import { isUlid } from '@gcos/shared';
import { resolveV1PostingPolicy } from '../../financial-ledger/domain/policy';
import type {
  LedgerPostingPort,
  PostingResult,
} from '../../financial-ledger/ports/ledger-posting.port';
import type { RefundLedgerPort, RefundRepositoryPort } from '../refund.ports';
import { OCCUPYING_REFUND_STATES } from '../refund.state-machine';
import type { LedgerRefundStatus, RefundOrderContext, RefundRecord } from '../refund.types';

function ledgerStatus(result: PostingResult): LedgerRefundStatus {
  switch (result.kind) {
    case 'POSTED':
      return 'POSTED';
    case 'OBSERVED_ONLY':
      return 'OBSERVED_ONLY';
    case 'DUPLICATE_NOOP':
      return 'DUPLICATE_NOOP';
    case 'FINANCIAL_IDEMPOTENCY_CONFLICT':
      return 'NEEDS_REVIEW';
    case 'REVERSAL_LIMIT_EXCEEDED':
      return 'REVERSAL_LIMIT_EXCEEDED';
    case 'POSTING_REJECTED':
      return 'POSTING_REJECTED';
    case 'UNKNOWN':
      return 'NEEDS_REVIEW';
    default:
      return 'POSTING_REJECTED';
  }
}

/**
 * Server-authoritative cumulative refund calculation. The API caller supplies
 * only refundId; every financial input is derived from persisted refund
 * records and the trusted order/quote snapshot (DR-REF-011).
 */
export class RefundLedgerIntegrationService implements RefundLedgerPort {
  constructor(
    private readonly repository: RefundRepositoryPort,
    private readonly posting: LedgerPostingPort,
  ) {}

  computeCumulativeRefundMinor(
    context: RefundOrderContext,
    records: readonly RefundRecord[],
  ): bigint {
    return records
      .filter(
        (record) =>
          record.orderItemId === context.orderItemId &&
          OCCUPYING_REFUND_STATES.includes(record.status),
      )
      .reduce((sum, record) => sum + record.amountMinor, 0n);
  }

  computeRefundableMinor(context: RefundOrderContext, records: readonly RefundRecord[]): bigint {
    const cumulative = this.computeCumulativeRefundMinor(context, records);
    const remaining = context.amountMinor - cumulative;
    return remaining > 0n ? remaining : 0n;
  }

  isFullRefund(
    context: RefundOrderContext,
    records: readonly RefundRecord[],
    current: RefundRecord,
  ): boolean {
    if (!context.quoteSnapshot) return false;
    const cumulative = this.computeCumulativeRefundMinor(context, records);
    return (
      current.amountMinor === context.amountMinor &&
      cumulative >= context.quoteSnapshot.productAmountMinor
    );
  }

  async postRefundSucceeded(input: {
    readonly tenantId: string;
    readonly refundId: string;
  }): Promise<PostingResult> {
    const record = await this.repository.get(input.refundId);
    if (!record || record.tenantId !== input.tenantId) {
      throw new Error('REFUND_NOT_FOUND');
    }
    const context = await this.repository.getOrderContext(input.tenantId, record.orderId);
    if (!context) throw new Error('REFUND_ORDER_CONTEXT_MISSING');
    if (!context.quoteSnapshot) {
      return {
        kind: 'POSTING_REJECTED',
        reason: 'REFUND_AUTHORITATIVE_EVIDENCE_MISSING',
        journalId: null,
      };
    }

    // The refund record must carry the same complete snapshot; a historical
    // partial snapshot is display-only and must never reach the posting store.
    if (!record.quoteSnapshot) {
      return {
        kind: 'POSTING_REJECTED',
        reason: 'REFUND_AUTHORITATIVE_EVIDENCE_MISSING',
        journalId: null,
      };
    }

    const policy = resolveV1PostingPolicy(context.quoteSnapshot);
    if (policy.kind === 'NEEDS_REVIEW') {
      return { kind: 'POSTING_REJECTED', reason: policy.reason, journalId: null };
    }
    if (!record.providerRefundReference || !record.evidenceDigest) {
      return { kind: 'POSTING_REJECTED', reason: 'REFUND_EVIDENCE_MISSING', journalId: null };
    }
    // E-stage MOCK_ONLY binding path: authoritative evidence is the order
    // binding, not a journal. Observation-only result, no reversal posting.
    if (context.evidenceMode === 'MOCK_ONLY_ORDER_BINDING') {
      const bindingId = context.bindingId;
      const bindingDigest = context.bindingEvidenceSha256;
      if (
        !isUlid(bindingId ?? '') ||
        !bindingDigest ||
        bindingDigest !== record.bindingEvidenceSha256 ||
        bindingId !== record.bindingId ||
        record.currency !== context.currency ||
        record.amountMinor > context.amountMinor
      ) {
        return {
          kind: 'POSTING_REJECTED',
          reason: 'REFUND_AUTHORITATIVE_EVIDENCE_MISSING',
          journalId: null,
        };
      }
      return { kind: 'OBSERVED_ONLY', journalId: null };
    }

    // Policy B defensive gate: never call the posting store with an invalid
    // original journal id — 0024 would raise FINANCIAL_REVERSAL_JOURNAL_MISSING
    // after earlier store calls had already written partial financial state.
    if (!isUlid(record.originalJournalId)) {
      return {
        kind: 'POSTING_REJECTED',
        reason: 'REFUND_AUTHORITATIVE_EVIDENCE_MISSING',
        journalId: null,
      };
    }

    const all = await this.repository.listByTenant(input.tenantId);
    const cumulative = this.computeCumulativeRefundMinor(context, all);

    return this.posting.postRefundSucceeded({
      tenantId: input.tenantId,
      refundId: record.refundId,
      providerRefundReference: record.providerRefundReference,
      originalJournalId: record.originalJournalId,
      quoteSnapshot: record.quoteSnapshot,
      cumulativeRefundMinor: cumulative,
      rBPrev: 0n,
      rMPrev: 0n,
      arOutstandingMinor: record.arOutstandingMinor,
      providerRefundConfirmed: record.providerStatus === 'SUCCEEDED',
      providerFundSource: record.providerFundSource ?? 'UNKNOWN',
      refundCurrency: record.currency,
      providerEvidenceDigest: record.evidenceDigest,
      refundedAt: new Date().toISOString(),
    });
  }

  mapLedgerStatus(result: PostingResult): LedgerRefundStatus {
    return ledgerStatus(result);
  }

  journalId(result: PostingResult): string | null {
    return 'journalId' in result ? result.journalId : null;
  }
}
