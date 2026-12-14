import type { QuoteFinancialSnapshot } from '../domain/quote-snapshot';

export interface QuoteEvidence {
  readonly snapshot: QuoteFinancialSnapshot;
  readonly expectedAmountMinor: bigint;
  readonly expectedCurrency: string;
  readonly orderReference: string;
  readonly checkoutAttemptId: string;
  readonly tenantId: string;
}

export interface QuoteEvidencePort {
  getTrustedEvidence(tenantId: string, paymentIntentId: string): Promise<QuoteEvidence | null>;
}
