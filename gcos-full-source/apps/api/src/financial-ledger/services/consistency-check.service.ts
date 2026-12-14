import type { ConsistencyResult, ProviderFinancialFact } from '../ports/ledger-posting.port';
import { validateQuoteSnapshot } from '../domain/quote-snapshot';

export interface ConsistencyInput {
  readonly snapshot: Parameters<typeof validateQuoteSnapshot>[0];
  readonly providerFact: ProviderFinancialFact;
  readonly expectedAmountMinor: bigint;
  readonly expectedCurrency: string;
  readonly orderReference: string;
  readonly firstDigest?: string | null;
}

/** Quote snapshot is the only amount basis; provider facts are evidence only. */
export class ConsistencyCheckService {
  check(input: ConsistencyInput): ConsistencyResult {
    const snapshotCheck = validateQuoteSnapshot(input.snapshot);
    if (snapshotCheck.kind === 'NEEDS_REVIEW') {
      return { kind: 'NEEDS_REVIEW', reason: snapshotCheck.reason };
    }
    const snapshot = snapshotCheck.snapshot;

    if (input.firstDigest && input.firstDigest !== input.providerFact.eventDigest) {
      return { kind: 'EVENT_ID_CONFLICT', firstDigest: input.firstDigest };
    }
    if (input.expectedAmountMinor !== snapshot.buyerPayableTotalMinor) {
      return { kind: 'EVIDENCE_MISMATCH', reason: 'EXPECTED_AMOUNT_NOT_QUOTE_T0' };
    }
    if (input.providerFact.amountMinor !== input.expectedAmountMinor) {
      return { kind: 'EVIDENCE_MISMATCH', reason: 'PROVIDER_AMOUNT_MISMATCH' };
    }
    if (input.expectedCurrency !== snapshot.transactionCurrency) {
      return { kind: 'EVIDENCE_MISMATCH', reason: 'EXPECTED_CURRENCY_MISMATCH' };
    }
    if (input.providerFact.currency !== snapshot.transactionCurrency) {
      return { kind: 'EVIDENCE_MISMATCH', reason: 'PROVIDER_CURRENCY_MISMATCH' };
    }
    if (!input.orderReference) {
      return { kind: 'EVIDENCE_MISMATCH', reason: 'ORDER_REFERENCE_MISSING' };
    }
    if (!/^[a-f0-9]{64}$/.test(input.providerFact.rawEvidenceDigest)) {
      return { kind: 'NEEDS_REVIEW', reason: 'PROVIDER_RAW_EVIDENCE_DIGEST_INVALID' };
    }
    if (
      input.providerFact.settlementCurrency &&
      input.providerFact.settlementCurrency !== snapshot.transactionCurrency
    ) {
      return { kind: 'NEEDS_REVIEW', reason: 'SETTLEMENT_FX_NEEDS_FINANCE_POLICY' };
    }
    return { kind: 'CONSISTENT', snapshot };
  }
}
