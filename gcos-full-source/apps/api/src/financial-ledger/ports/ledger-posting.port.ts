import type { QuoteFinancialSnapshot } from '../domain/quote-snapshot';
import type { ProviderFundSource } from '../domain/refund-policy';

export interface ProviderFinancialFact {
  readonly provider: string;
  readonly externalReference: string;
  readonly externalEventId: string;
  readonly amountMinor: bigint;
  readonly currency: string;
  readonly settlementCurrency: string | null;
  readonly eventDigest: string;
  readonly capturedAt: string;
  readonly rawEvidenceDigest: string;
}

export type ConsistencyResult =
  | { readonly kind: 'CONSISTENT'; readonly snapshot: QuoteFinancialSnapshot }
  | { readonly kind: 'EVIDENCE_MISMATCH'; readonly reason: string }
  | { readonly kind: 'EVENT_ID_CONFLICT'; readonly firstDigest: string }
  | { readonly kind: 'NEEDS_REVIEW'; readonly reason: string };

export type PostingResult =
  | { readonly kind: 'POSTED'; readonly journalId: string }
  /** Terminal v1 zero-fee / observation-only result; no journal line is created. */
  | { readonly kind: 'OBSERVED_ONLY'; readonly journalId: null }
  /** journalId is null only for v1 observation-only duplicate deliveries. */
  | { readonly kind: 'DUPLICATE_NOOP'; readonly journalId: string | null }
  | { readonly kind: 'FINANCIAL_IDEMPOTENCY_CONFLICT'; readonly journalId: null }
  | { readonly kind: 'REVERSAL_LIMIT_EXCEEDED'; readonly journalId: null }
  | { readonly kind: 'POSTING_REJECTED'; readonly reason: string; readonly journalId: null }
  | { readonly kind: 'UNKNOWN'; readonly operationId: string; readonly journalId: null };

export interface PostPaymentCapturedInput {
  readonly tenantId: string;
  readonly paymentIntentId: string;
  readonly externalEventId: string;
  readonly quoteSnapshot: QuoteFinancialSnapshot;
  readonly providerFact: ProviderFinancialFact;
  readonly providerEvidenceDigest: string;
  readonly expectedAmountMinor: bigint;
  readonly expectedCurrency: string;
  readonly orderReference: string;
}

export interface PostRefundSucceededInput {
  readonly tenantId: string;
  readonly refundId: string;
  readonly providerRefundReference: string;
  readonly originalJournalId: string;
  readonly quoteSnapshot: QuoteFinancialSnapshot;
  readonly cumulativeRefundMinor: bigint;
  readonly rBPrev: bigint;
  readonly rMPrev: bigint;
  readonly arOutstandingMinor: bigint;
  readonly providerRefundConfirmed: boolean;
  readonly providerFundSource: ProviderFundSource;
  readonly refundCurrency: string;
  readonly providerEvidenceDigest: string;
  readonly refundedAt: string;
}

export interface LedgerPostingPort {
  postPaymentCaptured(input: PostPaymentCapturedInput): Promise<PostingResult>;
  postRefundSucceeded(input: PostRefundSucceededInput): Promise<PostingResult>;
}
