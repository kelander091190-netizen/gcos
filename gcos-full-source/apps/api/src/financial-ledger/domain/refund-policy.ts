import { bigintMin, roundHalfUp } from './money';
import type { JournalDraft } from './journal';

export interface RefundTargets {
  readonly rBTarget: bigint;
  readonly rMTarget: bigint;
  readonly deltaB: bigint;
  readonly deltaM: bigint;
  readonly roundingDeltaScaledB: bigint;
  readonly roundingDeltaScaledM: bigint;
}

export function computeRefundTargets(args: {
  readonly P0: bigint;
  readonly B0: bigint;
  readonly M0: bigint;
  readonly Rcum: bigint;
  readonly rBPrev: bigint;
  readonly rMPrev: bigint;
}): RefundTargets {
  if (args.Rcum < 0n || args.B0 < 0n || args.M0 < 0n || args.rBPrev < 0n || args.rMPrev < 0n) {
    throw new Error('NEGATIVE_REFUND_BASIS');
  }
  if (args.Rcum > args.P0 || args.rBPrev > args.B0 || args.rMPrev > args.M0) {
    throw new Error('REVERSAL_LIMIT_EXCEEDED');
  }
  if (args.P0 <= 0n && (args.B0 > 0n || args.M0 > 0n)) {
    throw new Error('NEEDS_REVIEW_INVALID_REFUND_BASIS');
  }
  if (args.P0 === 0n) {
    if (args.Rcum !== 0n) throw new Error('REVERSAL_LIMIT_EXCEEDED');
    return {
      rBTarget: 0n,
      rMTarget: 0n,
      deltaB: 0n,
      deltaM: 0n,
      roundingDeltaScaledB: 0n,
      roundingDeltaScaledM: 0n,
    };
  }

  const rBTarget =
    args.B0 === 0n ? 0n : bigintMin(args.B0, roundHalfUp(args.B0 * args.Rcum, args.P0));
  const rMTarget =
    args.M0 === 0n ? 0n : bigintMin(args.M0, roundHalfUp(args.M0 * args.Rcum, args.P0));
  const deltaB = rBTarget - args.rBPrev;
  const deltaM = rMTarget - args.rMPrev;

  if (deltaB < 0n || deltaM < 0n) {
    throw new Error('REFUND_CUMULATIVE_STATE_REGRESSION');
  }
  if (rBTarget > args.B0 || rMTarget > args.M0) {
    throw new Error('REVERSAL_LIMIT_EXCEEDED');
  }

  return {
    rBTarget,
    rMTarget,
    deltaB,
    deltaM,
    roundingDeltaScaledB: rBTarget * args.P0 - args.B0 * args.Rcum,
    roundingDeltaScaledM: rMTarget * args.P0 - args.M0 * args.Rcum,
  };
}

export type ProviderFundSource =
  'MERCHANT_PROCEEDS' | 'GCOS_CASH_CLEARING' | 'GCOS_SETTLEMENT_RECEIVABLE' | 'UNKNOWN';

export interface ReversalAccountDecisionInput {
  readonly originalJournalId: string;
  readonly arOutstandingMinor: bigint;
  readonly providerRefundConfirmed: boolean;
  readonly providerFundSource: ProviderFundSource;
  readonly gcosFeePortionMinor: bigint;
  readonly delta: bigint;
  readonly originalArCode: string;
  readonly contraRevenueCode: string;
  readonly settlementReceivableCode?: string;
}

export type ReversalAccountDecision =
  | { readonly kind: 'NO_JOURNAL' }
  | { readonly kind: 'NEEDS_REVIEW'; readonly reason: string }
  | {
      readonly kind: 'REVERSAL';
      readonly debitAccountCode: string;
      readonly creditAccountCode: string;
      readonly amountMinor: bigint;
    };

/**
 * Refund direction depends on original journal + AR settlement state +
 * actual Provider fund source. Original AR is credited ONLY when it is still
 * outstanding; it is never credited unconditionally after settlement.
 */
export function decideReversalAccount(
  input: ReversalAccountDecisionInput,
): ReversalAccountDecision {
  if (!input.providerRefundConfirmed) return { kind: 'NO_JOURNAL' };
  if (input.delta <= 0n || input.gcosFeePortionMinor <= 0n) return { kind: 'NO_JOURNAL' };
  if (input.providerFundSource === 'UNKNOWN') {
    return { kind: 'NEEDS_REVIEW', reason: 'PROVIDER_FUND_SOURCE_UNKNOWN' };
  }
  if (input.arOutstandingMinor < 0n) {
    return { kind: 'NEEDS_REVIEW', reason: 'AR_OUTSTANDING_UNKNOWN' };
  }
  if (input.providerFundSource === 'MERCHANT_PROCEEDS') {
    return { kind: 'NEEDS_REVIEW', reason: 'GCOS_FEE_FROM_MERCHANT_PROCEEDS_NEEDS_POLICY' };
  }
  const arStillOutstanding = input.arOutstandingMinor >= input.delta;
  const creditAccountCode = arStillOutstanding
    ? input.originalArCode
    : input.providerFundSource === 'GCOS_SETTLEMENT_RECEIVABLE'
      ? (input.settlementReceivableCode ?? '1300-GCOS-CASH-CLEARING')
      : '1300-GCOS-CASH-CLEARING';
  return {
    kind: 'REVERSAL',
    debitAccountCode: input.contraRevenueCode,
    creditAccountCode,
    amountMinor: input.delta,
  };
}

export function buildReversalJournalDraft(args: {
  readonly tenantId: string;
  readonly sourceEventId: string;
  readonly originalJournalId: string;
  readonly currency: string;
  readonly businessDate: string;
  readonly idempotencyKey: string;
  readonly decisions: readonly ReversalAccountDecision[];
}): JournalDraft | null {
  const postings = args.decisions.filter(
    (decision): decision is Extract<ReversalAccountDecision, { kind: 'REVERSAL' }> =>
      decision.kind === 'REVERSAL',
  );
  if (postings.length === 0) return null;
  const lines = postings.flatMap((posting, index) => [
    {
      lineNo: index * 2 + 1,
      accountCode: posting.debitAccountCode,
      direction: 'DEBIT' as const,
      amountMinor: posting.amountMinor,
      currency: args.currency,
      feeType: 'REVERSAL',
    },
    {
      lineNo: index * 2 + 2,
      accountCode: posting.creditAccountCode,
      direction: 'CREDIT' as const,
      amountMinor: posting.amountMinor,
      currency: args.currency,
      feeType: 'REVERSAL',
    },
  ]);
  return {
    journalType: 'REFUND_REVERSAL',
    ownerScope: 'TENANT',
    tenantId: args.tenantId,
    currency: args.currency,
    businessDate: args.businessDate,
    sourceEventId: args.sourceEventId,
    reversalOfJournalId: args.originalJournalId,
    idempotencyScope: 'refund-reversal',
    idempotencyKey: args.idempotencyKey,
    lines,
  };
}
