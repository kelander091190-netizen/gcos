import { isUlid } from '@gcos/shared';
import type { QuoteFinancialSnapshot } from '../financial-ledger/domain/quote-snapshot';
import type { ProviderFundSource } from '../financial-ledger/domain/refund-policy';

export const REFUND_STATES = [
  'REQUESTED',
  'UNDER_REVIEW',
  'APPROVED',
  'REJECTED',
  'PROCESSING',
  'SUCCEEDED',
  'FAILED',
  'UNKNOWN',
  'CANCELLED',
] as const;

export type RefundStatus = (typeof REFUND_STATES)[number];

export const TERMINAL_REFUND_STATES: readonly RefundStatus[] = [
  'SUCCEEDED',
  'REJECTED',
  'FAILED',
  'CANCELLED',
];

/** Provider/Mock fact layer. Never a substitute for business status. */
export type ProviderRefundStatus =
  'NONE' | 'PENDING' | 'SUCCEEDED' | 'FAILED' | 'UNKNOWN' | 'DUPLICATE' | 'CONFLICT';

/** Financial Ledger posting fact layer. Never a substitute for business status. */
export type LedgerRefundStatus =
  | 'NOT_ATTEMPTED'
  | 'OBSERVED_ONLY'
  | 'POSTED'
  | 'DUPLICATE_NOOP'
  | 'NEEDS_REVIEW'
  | 'REVERSAL_LIMIT_EXCEEDED'
  | 'POSTING_REJECTED';

export type RefundActorType = 'BUYER' | 'PLATFORM';

export interface RefundMoney {
  readonly amountMinor: bigint;
  readonly currency: string;
}

export interface RefundOrderContext {
  readonly tenantId: string;
  readonly buyerRef: string;
  readonly orderId: string;
  readonly orderItemId: string;
  readonly orderNo: string;
  readonly productId: string;
  readonly orderStatus: string;
  readonly amountMinor: bigint;
  readonly currency: string;
  readonly quoteSnapshot: QuoteFinancialSnapshot | null;
  readonly originalJournalId: string;
  readonly arOutstandingMinor: bigint;
  readonly entitlementId: string | null;
  readonly entitlementStatus: 'active' | 'revoked' | null;
  /** D-7 CANDIDATE fulfillment signal is not refundable in v1. */
  readonly fulfillmentSignal: 'NONE' | 'CANDIDATE';
  /** E-stage evidence mode. Absent means legacy journal-era context. */
  readonly evidenceMode?: 'MOCK_ONLY_ORDER_BINDING' | 'NO_AUTHORITATIVE_BINDING';
  readonly bindingId?: string | null;
  readonly bindingEvidenceSha256?: string | null;
  readonly paymentEventRef?: string | null;
  readonly financialEventId?: string | null;
}

export interface RefundAuditEntry {
  readonly auditId: string;
  readonly refundId: string;
  readonly tenantId: string;
  readonly fromStatus: RefundStatus | null;
  readonly toStatus: RefundStatus;
  readonly actorType: RefundActorType;
  readonly actorId: string;
  readonly reasonCode: string;
  readonly evidenceSha256: string | null;
  readonly idempotencyKey: string;
  readonly createdAt: string;
}

export interface RefundRecord {
  readonly refundId: string;
  readonly tenantId: string;
  readonly buyerRef: string;
  readonly orderId: string;
  readonly orderItemId: string;
  readonly orderNo: string;
  readonly productId: string;
  readonly amountMinor: bigint;
  readonly currency: string;
  readonly reason: string;
  readonly status: RefundStatus;
  readonly generation: number;
  readonly providerStatus: ProviderRefundStatus;
  readonly providerRefundReference: string | null;
  readonly providerFundSource: ProviderFundSource;
  readonly ledgerStatus: LedgerRefundStatus;
  readonly ledgerJournalId: string | null;
  readonly evidenceDigest: string | null;
  readonly idempotencyKey: string;
  readonly isMockRefund: true;
  readonly isFullRefund: boolean;
  readonly cumulativeRefundMinor: bigint;
  readonly refundIncrementMinor: bigint;
  readonly entitlementRevoked: boolean;
  /** Null for historical partial snapshots: display-only, never authorizable. */
  readonly quoteSnapshot: QuoteFinancialSnapshot | null;
  readonly originalJournalId: string;
  readonly arOutstandingMinor: bigint;
  readonly entitlementId: string | null;
  readonly evidenceMode?: 'MOCK_ONLY_ORDER_BINDING' | 'NO_AUTHORITATIVE_BINDING';
  readonly bindingId?: string | null;
  readonly bindingEvidenceSha256?: string | null;
  readonly paymentEventRef?: string | null;
  readonly financialEventId?: string | null;
  readonly authoritativeBindingId?: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly audits: readonly RefundAuditEntry[];
}

export interface RefundView {
  readonly refundId: string;
  readonly status: RefundStatus;
  readonly providerStatus: ProviderRefundStatus;
  readonly ledgerStatus: LedgerRefundStatus;
  readonly amountMinor: string;
  readonly refundIncrementMinor: string;
  readonly cumulativeRefundMinor: string;
  readonly currency: string;
  readonly isFullRefund: boolean;
  readonly isMockRefund: true;
  readonly entitlementRevoked: boolean;
  /**
   * D-3 / Policy B: true only when this refund still carries a syntactically
   * authoritative quote id and original settlement journal id. The platform UI
   * uses this flag to disable executable refund actions before the server is
   * called; it is never a fulfillment or posting authorization by itself.
   */
  readonly authoritativeEvidenceAvailable: boolean;
  readonly evidenceMode?: 'MOCK_ONLY_ORDER_BINDING' | 'NO_AUTHORITATIVE_BINDING';
  readonly evidenceDigest: string | null;
  readonly providerRefundReference: string | null;
  readonly generation: number;
  readonly statusHistory: readonly RefundAuditEntry[];
  readonly createdAt: string;
  readonly updatedAt: string;
}

export function toRefundView(record: RefundRecord): RefundView {
  return {
    refundId: record.refundId,
    status: record.status,
    providerStatus: record.providerStatus,
    ledgerStatus: record.ledgerStatus,
    amountMinor: record.amountMinor.toString(),
    refundIncrementMinor: record.refundIncrementMinor.toString(),
    cumulativeRefundMinor: record.cumulativeRefundMinor.toString(),
    currency: record.currency,
    isFullRefund: record.isFullRefund,
    isMockRefund: true,
    entitlementRevoked: record.entitlementRevoked,
    authoritativeEvidenceAvailable:
      record.evidenceMode === 'MOCK_ONLY_ORDER_BINDING'
        ? !!record.quoteSnapshot &&
          isUlid(record.quoteSnapshot.quoteId) &&
          isUlid(record.bindingId ?? '') &&
          /^[0-9a-f]{64}$/.test(record.bindingEvidenceSha256 ?? '')
        : !!record.quoteSnapshot &&
          isUlid(record.quoteSnapshot.quoteId) &&
          isUlid(record.originalJournalId),
    evidenceMode: record.evidenceMode,
    evidenceDigest: record.evidenceDigest,
    providerRefundReference: record.providerRefundReference,
    generation: record.generation,
    statusHistory: record.audits,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  };
}
