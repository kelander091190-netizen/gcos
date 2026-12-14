/**
 * P0-A containment types for UNKNOWN recovery.
 *
 * These types deliberately do NOT describe a Provider API contract. No real
 * Provider field, endpoint, capability or fund movement is asserted here.
 * The production adapter is fail-closed; any authoritative result must be
 * supplied by a separately authorised future adapter.
 */

export type AuthoritativeRecoveryStatus = 'SUCCESS' | 'FAILED' | 'PENDING' | 'UNKNOWN' | 'CONFLICT';

export interface AuthoritativeUnknownRecoveryEvidence {
  /** Stable evidence digest, verified against the caller-supplied digest. */
  readonly evidenceSha256: string;
  /** Normalised authoritative recovery status; never a payment-state claim. */
  readonly status: AuthoritativeRecoveryStatus;
  readonly tenantId: string;
  readonly orderId: string;
  readonly orderItemId: string;
  readonly bindingId: string;
  readonly paymentEventRef: string;
  readonly refundReference: string;
  readonly amountMinor: bigint;
  readonly currency: string;
}

export type UnknownRecoveryEvidenceResult =
  | { readonly kind: 'AUTHORITATIVE'; readonly evidence: AuthoritativeUnknownRecoveryEvidence }
  | { readonly kind: 'UNAVAILABLE'; readonly reasonCode: string }
  | { readonly kind: 'CONFLICT'; readonly reasonCode: string };

export interface UnknownRecoveryBindingSnapshot {
  readonly bindingId: string;
  readonly tenantId: string;
  readonly orderId: string;
  readonly orderItemId: string;
  readonly orderNo: string;
  readonly quoteId: string;
  readonly quoteHash: string;
  readonly checkoutAttemptId: string;
  readonly paymentEventId: string;
  readonly paymentEventRef: string;
  readonly paymentEventDigest: string;
  readonly financialEventId: string;
  readonly financialEventDigest: string;
  readonly journalId: string | null;
  readonly factMode: 'MOCK_ONLY';
  readonly evidenceSha256: string;
  readonly policyVersion: number;
  readonly amountMinor: string;
  readonly currency: string;
  readonly status: 'ACTIVE';
}
