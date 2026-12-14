import {
  paymentEventIdempotencyKey,
  refundEventIdempotencyKey,
  type FinancialEventInput,
} from '../domain/financial-event';
import { resolveV1PostingPolicy } from '../domain/policy';
import {
  buildReversalJournalDraft,
  computeRefundTargets,
  decideReversalAccount,
  type ProviderFundSource,
  type ReversalAccountDecision,
} from '../domain/refund-policy';
import type { JournalDraft } from '../domain/journal';
import type {
  LedgerPostingPort,
  PostingResult,
  PostPaymentCapturedInput,
  PostRefundSucceededInput,
} from '../ports/ledger-posting.port';
import type { LedgerStore } from '../ports/ledger-store.port';
import { ConsistencyCheckService } from './consistency-check.service';
import { FinancialEventService } from './financial-event.service';
import { JournalPostingService } from './journal-posting.service';

const POLICY_VERSION = 1;
const OBSERVATION_MERCHANT = '9000-MERCHANT-PROCEEDS-OBS';
const OBSERVATION_SETTLEMENT = '9010-PROVIDER-SETTLEMENT-OBS';

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function reversalCodes(feeType: 'BUYER_FEE' | 'MERCHANT_COMMISSION'): {
  ar: string;
  contra: string;
} {
  return feeType === 'BUYER_FEE'
    ? { ar: '1200-BUYER-FEE-AR', contra: '4100-BUYER-FEE-CONTRA' }
    : { ar: '1210-MERCH-COMM-AR', contra: '4110-MERCH-COMM-CONTRA' };
}

/**
 * Production posting orchestration. It never reads client amounts, never calls
 * a Provider, and never confirms revenue from order paid status alone.
 */
export class FinancialLedgerPostingService implements LedgerPostingPort {
  private readonly consistency = new ConsistencyCheckService();
  private readonly events: FinancialEventService;
  private readonly journals: JournalPostingService;

  constructor(private readonly store: LedgerStore) {
    this.events = new FinancialEventService(store);
    this.journals = new JournalPostingService(store);
  }

  async postPaymentCaptured(input: PostPaymentCapturedInput): Promise<PostingResult> {
    const consistency = this.consistency.check({
      snapshot: input.quoteSnapshot,
      providerFact: input.providerFact,
      expectedAmountMinor: input.expectedAmountMinor,
      expectedCurrency: input.expectedCurrency,
      orderReference: input.orderReference,
    });
    if (consistency.kind === 'EVENT_ID_CONFLICT') {
      return { kind: 'FINANCIAL_IDEMPOTENCY_CONFLICT', journalId: null };
    }
    if (consistency.kind !== 'CONSISTENT') {
      return this.reject(consistency.reason, 'NEEDS_REVIEW');
    }
    const snapshot = consistency.snapshot;
    const policy = resolveV1PostingPolicy(snapshot);
    if (policy.kind === 'NEEDS_REVIEW') return this.reject(policy.reason, 'NEEDS_REVIEW');

    const digest = input.providerFact.rawEvidenceDigest;
    const key = {
      scope: 'payment-captured',
      tenantId: input.tenantId,
      key: paymentEventIdempotencyKey({
        tenantId: input.tenantId,
        paymentIntentId: input.paymentIntentId,
        externalEventId: input.externalEventId,
      }),
    };
    const eventInput: FinancialEventInput = {
      tenantId: input.tenantId,
      ownerScope: 'TENANT',
      eventType: 'PAYMENT_CAPTURED',
      sourceDomain: 'PAYMENT',
      externalReference: input.externalEventId,
      idempotencyScope: key.scope,
      idempotencyKey: key.key,
      digest,
      amountMinor: snapshot.buyerPayableTotalMinor,
      currency: snapshot.transactionCurrency,
      effectiveAt: input.providerFact.capturedAt,
      policyVersion: POLICY_VERSION,
      payloadSha256: input.providerEvidenceDigest,
    };
    const recorded = await this.events.record(eventInput, key);
    if (recorded.kind === 'FINANCIAL_IDEMPOTENCY_CONFLICT') {
      return { kind: 'FINANCIAL_IDEMPOTENCY_CONFLICT', journalId: null };
    }
    if (recorded.kind === 'NEEDS_REVIEW') return this.reject(recorded.reason, 'NEEDS_REVIEW');

    const existingIdempotency = await this.store.getIdempotency(key);
    if (recorded.kind === 'DUPLICATE_NOOP') {
      return {
        kind: 'DUPLICATE_NOOP',
        journalId: existingIdempotency?.firstJournalId ?? null,
      };
    }

    await this.store.recordObservation({
      tenantId: input.tenantId,
      accountCode: OBSERVATION_MERCHANT,
      sourceEventId: recorded.event.eventId,
      amountMinor: snapshot.productAmountMinor,
      currency: snapshot.transactionCurrency,
      providerReference: input.providerFact.externalReference,
      payloadSha256: input.providerEvidenceDigest,
    });
    await this.store.recordObservation({
      tenantId: input.tenantId,
      accountCode: OBSERVATION_SETTLEMENT,
      sourceEventId: recorded.event.eventId,
      amountMinor: snapshot.buyerPayableTotalMinor,
      currency: snapshot.transactionCurrency,
      providerReference: input.providerFact.externalReference,
      payloadSha256: input.providerEvidenceDigest,
    });

    // v1 zero-fee policy: payment fact is recorded, but no revenue journal.
    return { kind: 'OBSERVED_ONLY', journalId: null };
  }

  async postRefundSucceeded(input: PostRefundSucceededInput): Promise<PostingResult> {
    const digest = input.providerEvidenceDigest;
    if (!/^[a-f0-9]{64}$/.test(digest))
      return this.reject('REFUND_DIGEST_INVALID', 'POSTING_REJECTED');

    // DR-REF-012: refund posting is subject to the SAME v1 zero-fee policy as
    // payment posting. A fee-bearing quote cannot bypass observation-only by
    // entering through the refund path (DR-M1A2-002 remains OPEN).
    const policy = resolveV1PostingPolicy(input.quoteSnapshot);
    if (policy.kind === 'NEEDS_REVIEW') return this.reject(policy.reason, 'POSTING_REJECTED');

    // R1 refund guard: a trusted cumulative refund can never exceed the frozen
    // product principal, even in the zero-fee observation-only path.
    if (
      input.cumulativeRefundMinor < 0n ||
      input.cumulativeRefundMinor > input.quoteSnapshot.productAmountMinor
    ) {
      return { kind: 'REVERSAL_LIMIT_EXCEEDED', journalId: null };
    }

    // Lock the authoritative cumulative state before computing targets. Caller
    // supplied previous values are never trusted for fencing.
    const previous = await this.store.lockReversalState(
      input.tenantId,
      input.originalJournalId,
      input.refundCurrency,
      'BUYER_FEE',
    );
    const nextGeneration = (previous?.generation ?? 1) + 1;
    const lockedCumulative = previous?.Rcum ?? 0n;
    if (input.cumulativeRefundMinor < lockedCumulative) {
      return this.reject('REFUND_CUMULATIVE_REGRESSION', 'POSTING_REJECTED');
    }
    const incrementMinor = input.cumulativeRefundMinor - lockedCumulative;

    let targets: ReturnType<typeof computeRefundTargets>;
    try {
      targets = computeRefundTargets({
        P0: input.quoteSnapshot.productAmountMinor,
        B0: input.quoteSnapshot.buyerPlatformFeeMinor,
        M0: input.quoteSnapshot.merchantCommissionMinor,
        Rcum: input.cumulativeRefundMinor,
        rBPrev: previous?.rBPrev ?? input.rBPrev,
        rMPrev: previous?.rMPrev ?? input.rMPrev,
      });
    } catch (error) {
      const reason = errorMessage(error);
      if (reason === 'REVERSAL_LIMIT_EXCEEDED') {
        return { kind: 'REVERSAL_LIMIT_EXCEEDED', journalId: null };
      }
      return this.reject(reason, 'NEEDS_REVIEW');
    }

    const eventInput: FinancialEventInput = {
      tenantId: input.tenantId,
      ownerScope: 'TENANT',
      eventType: 'REFUND_SUCCEEDED',
      sourceDomain: 'REFUND',
      externalReference: input.providerRefundReference,
      idempotencyScope: 'refund-succeeded',
      idempotencyKey: refundEventIdempotencyKey({
        tenantId: input.tenantId,
        refundId: input.refundId,
        providerRefundReference: input.providerRefundReference,
        status: 'succeeded',
      }),
      digest,
      amountMinor: input.cumulativeRefundMinor,
      currency: input.refundCurrency,
      effectiveAt: input.refundedAt,
      policyVersion: POLICY_VERSION,
      payloadSha256: digest,
    };
    const key = {
      scope: eventInput.idempotencyScope,
      tenantId: input.tenantId,
      key: eventInput.idempotencyKey,
    };
    const recorded = await this.events.record(eventInput, key);
    if (recorded.kind === 'FINANCIAL_IDEMPOTENCY_CONFLICT') {
      return { kind: 'FINANCIAL_IDEMPOTENCY_CONFLICT', journalId: null };
    }
    if (recorded.kind === 'NEEDS_REVIEW') return this.reject(recorded.reason, 'NEEDS_REVIEW');

    const existingIdempotency = await this.store.getIdempotency(key);
    if (recorded.kind === 'DUPLICATE_NOOP') {
      return {
        kind: 'DUPLICATE_NOOP',
        journalId: existingIdempotency?.firstJournalId ?? null,
      };
    }

    if (!input.providerRefundConfirmed || (targets.deltaB === 0n && targets.deltaM === 0n)) {
      await this.recordObservationAndAdvance(
        input,
        recorded.event.eventId,
        incrementMinor,
        targets,
        nextGeneration,
        digest,
      );
      return { kind: 'OBSERVED_ONLY', journalId: null };
    }

    const decisions: ReversalAccountDecision[] = [];
    for (const fee of [
      {
        type: 'BUYER_FEE' as const,
        delta: targets.deltaB,
        arOutstanding: input.arOutstandingMinor,
      },
      {
        type: 'MERCHANT_COMMISSION' as const,
        delta: targets.deltaM,
        arOutstanding: input.arOutstandingMinor,
      },
    ]) {
      const codes = reversalCodes(fee.type);
      decisions.push(
        decideReversalAccount({
          originalJournalId: input.originalJournalId,
          arOutstandingMinor: fee.arOutstanding,
          providerRefundConfirmed: input.providerRefundConfirmed,
          providerFundSource: input.providerFundSource,
          gcosFeePortionMinor: fee.delta,
          delta: fee.delta,
          originalArCode: codes.ar,
          contraRevenueCode: codes.contra,
        }),
      );
    }
    if (decisions.some((decision) => decision.kind === 'NEEDS_REVIEW')) {
      await this.events.markNeedsReview(
        recorded.event.eventId,
        input.tenantId,
        'REFUND_ACCOUNT_DIRECTION_UNRESOLVED',
      );
      return this.reject('REFUND_ACCOUNT_DIRECTION_UNRESOLVED', 'NEEDS_REVIEW');
    }

    const draft = buildReversalJournalDraft({
      tenantId: input.tenantId,
      sourceEventId: recorded.event.eventId,
      originalJournalId: input.originalJournalId,
      currency: input.refundCurrency,
      businessDate: input.refundedAt.slice(0, 10),
      idempotencyKey: eventInput.idempotencyKey,
      decisions,
    });
    if (!draft) {
      await this.recordObservationAndAdvance(
        input,
        recorded.event.eventId,
        incrementMinor,
        targets,
        nextGeneration,
        digest,
      );
      return { kind: 'OBSERVED_ONLY', journalId: null };
    }

    const posted = await this.journals.post({
      draft: this.withReversalEvidence(draft, input.providerFundSource, digest),
      key,
      eventId: recorded.event.eventId,
      policyVersion: POLICY_VERSION,
      reasonCode: 'REFUND_SUCCEEDED',
    });
    if (posted.kind !== 'POSTED' && posted.kind !== 'DUPLICATE_NOOP') return posted;

    await this.store.upsertReversalState(
      input.tenantId,
      {
        originalJournalId: input.originalJournalId,
        currency: input.refundCurrency,
        Rcum: input.cumulativeRefundMinor,
        rBPrev: targets.rBTarget,
        rMPrev: targets.rMTarget,
        providerEvidenceDigest: digest,
        generation: nextGeneration,
        roundingDeltaScaledB: targets.roundingDeltaScaledB,
        roundingDeltaScaledM: targets.roundingDeltaScaledM,
      },
      'BUYER_FEE',
    );
    return posted;
  }

  /**
   * Observation-only is terminal for v1, but it must still advance Rcum.
   * Otherwise a later partial refund would be recorded against Rcum=0 and
   * duplicate the already observed principal.
   */
  private async recordObservationAndAdvance(
    input: PostRefundSucceededInput,
    sourceEventId: string,
    incrementMinor: bigint,
    targets: ReturnType<typeof computeRefundTargets>,
    nextGeneration: number,
    digest: string,
  ): Promise<void> {
    await this.store.recordObservation({
      tenantId: input.tenantId,
      accountCode: OBSERVATION_MERCHANT,
      sourceEventId,
      amountMinor: incrementMinor,
      currency: input.refundCurrency,
      providerReference: input.providerRefundReference,
      payloadSha256: digest,
    });
    await this.store.upsertReversalState(
      input.tenantId,
      {
        originalJournalId: input.originalJournalId,
        currency: input.refundCurrency,
        Rcum: input.cumulativeRefundMinor,
        rBPrev: targets.rBTarget,
        rMPrev: targets.rMTarget,
        providerEvidenceDigest: digest,
        generation: nextGeneration,
        roundingDeltaScaledB: targets.roundingDeltaScaledB,
        roundingDeltaScaledM: targets.roundingDeltaScaledM,
      },
      'BUYER_FEE',
    );
  }

  private withReversalEvidence(
    draft: JournalDraft,
    source: ProviderFundSource,
    evidenceDigest: string,
  ): JournalDraft {
    // DR-REF-013: put authoritative Provider fund source + evidence digest into
    // the journal draft payload. The canonical journal digest deliberately
    // remains unchanged, so this additive memo never rewrites frozen amounts.
    const memo = `REVERSAL_EVIDENCE:${source}:${evidenceDigest}`;
    return {
      ...draft,
      lines: draft.lines.map((line) => ({
        ...line,
        memo: line.memo ? `${line.memo};${memo}` : memo,
      })),
    };
  }

  private reject(reason: string, kind: 'NEEDS_REVIEW' | 'POSTING_REJECTED'): PostingResult {
    return kind === 'NEEDS_REVIEW'
      ? { kind: 'POSTING_REJECTED', reason, journalId: null }
      : { kind: 'POSTING_REJECTED', reason, journalId: null };
  }
}
