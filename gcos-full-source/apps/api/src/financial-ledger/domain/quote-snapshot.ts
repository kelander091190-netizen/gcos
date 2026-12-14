import { assertCurrency, assertMinorAmount } from './money';

/**
 * Quote frozen financial snapshot. This is the ONLY authoritative amount basis
 * for financial posting; provider or order display amounts are evidence only.
 */
export interface QuoteFinancialSnapshot {
  readonly quoteId: string;
  readonly quoteHash: string;
  readonly productAmountMinor: bigint; // P0
  readonly buyerPlatformFeeMinor: bigint; // B0
  readonly merchantCommissionMinor: bigint; // M0
  readonly buyerPayableTotalMinor: bigint; // T0
  readonly merchantNetAmountMinor: bigint; // N0
  readonly pricingCurrency: string;
  readonly transactionCurrency: string;
  readonly feePolicyVersion: number;
}

export type SnapshotValidation =
  | { readonly kind: 'VALID'; readonly snapshot: QuoteFinancialSnapshot }
  | { readonly kind: 'NEEDS_REVIEW'; readonly reason: string };

export function validateQuoteSnapshot(snapshot: QuoteFinancialSnapshot): SnapshotValidation {
  try {
    assertMinorAmount(snapshot.productAmountMinor, 'P0');
    assertMinorAmount(snapshot.buyerPlatformFeeMinor, 'B0');
    assertMinorAmount(snapshot.merchantCommissionMinor, 'M0');
    assertMinorAmount(snapshot.buyerPayableTotalMinor, 'T0');
    assertMinorAmount(snapshot.merchantNetAmountMinor, 'N0');
    assertCurrency(snapshot.pricingCurrency);
    assertCurrency(snapshot.transactionCurrency);
  } catch (error) {
    return { kind: 'NEEDS_REVIEW', reason: (error as Error).message };
  }

  if (snapshot.pricingCurrency !== snapshot.transactionCurrency) {
    return { kind: 'NEEDS_REVIEW', reason: 'CURRENCY_MISMATCH' };
  }
  if (!Number.isInteger(snapshot.feePolicyVersion) || snapshot.feePolicyVersion < 1) {
    return { kind: 'NEEDS_REVIEW', reason: 'FEE_POLICY_VERSION_INVALID' };
  }
  if (
    snapshot.productAmountMinor + snapshot.buyerPlatformFeeMinor !==
    snapshot.buyerPayableTotalMinor
  ) {
    return { kind: 'NEEDS_REVIEW', reason: 'QUOTE_T0_RELATION_INVALID' };
  }
  if (
    snapshot.productAmountMinor - snapshot.merchantCommissionMinor !==
    snapshot.merchantNetAmountMinor
  ) {
    return { kind: 'NEEDS_REVIEW', reason: 'QUOTE_N0_RELATION_INVALID' };
  }
  return { kind: 'VALID', snapshot };
}
