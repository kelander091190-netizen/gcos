import type { QuoteFinancialSnapshot } from './quote-snapshot';

export const V1_POLICY_VERSION = 1;

export type V1PostingDecision =
  | { readonly kind: 'ZERO_FEE_OBSERVATION_ONLY' }
  | { readonly kind: 'NEEDS_REVIEW'; readonly reason: string };

/**
 * v1 intentionally authorizes zero fees and observation-only facts only.
 * Revenue, tax, provider fee expense and real platform commissions require a
 * separately approved Finance policy and are never inferred from order paid.
 */
export function resolveV1PostingPolicy(snapshot: QuoteFinancialSnapshot): V1PostingDecision {
  if (snapshot.feePolicyVersion !== V1_POLICY_VERSION) {
    return { kind: 'NEEDS_REVIEW', reason: 'FEE_POLICY_VERSION_MISMATCH' };
  }
  if (snapshot.buyerPlatformFeeMinor > 0n || snapshot.merchantCommissionMinor > 0n) {
    return { kind: 'NEEDS_REVIEW', reason: 'V1_REAL_REVENUE_POLICY_MISSING' };
  }
  return { kind: 'ZERO_FEE_OBSERVATION_ONLY' };
}
