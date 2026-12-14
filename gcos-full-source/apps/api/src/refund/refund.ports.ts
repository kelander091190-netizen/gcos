import type { ProviderFundSource } from '../financial-ledger/domain/refund-policy';
import type { PostingResult } from '../financial-ledger/ports/ledger-posting.port';
import type {
  ProviderRefundStatus,
  RefundAuditEntry,
  RefundOrderContext,
  RefundRecord,
} from './refund.types';
import type {
  UnknownRecoveryBindingSnapshot,
  UnknownRecoveryEvidenceResult,
} from './refund-unknown-evidence';

export interface RefundRepositoryPort {
  seedOrderContext(context: RefundOrderContext): Promise<void>;
  getOrderContext(tenantId: string, orderId: string): Promise<RefundOrderContext | null>;
  findOrderContextByOrderId(orderId: string): Promise<RefundOrderContext | null>;
  /** Serialises all refund writes for one order item (source-level adapter). */
  withOrderItemLock<T>(tenantId: string, orderItemId: string, work: () => Promise<T>): Promise<T>;
  findByRequestIdempotency(key: string): Promise<RefundRecord | null>;
  findByEvidenceIdempotency(key: string): Promise<RefundRecord | null>;
  indexEvidenceIdempotency(key: string, refundId: string): Promise<void>;
  getFirstEvidence(refundId: string, providerRefundReference: string): Promise<string | null>;
  setFirstEvidence(
    refundId: string,
    providerRefundReference: string,
    digest: string,
  ): Promise<void>;
  get(refundId: string): Promise<RefundRecord | null>;
  insert(record: RefundRecord): Promise<void>;
  /** CAS by generation; never overwrites a stale record. Used only by state transitions. */
  update(record: RefundRecord): Promise<void>;
  /** CAS metadata-only write; keeps the business generation unchanged. */
  updateMetadata(record: RefundRecord): Promise<void>;
  listByTenant(tenantId: string): Promise<RefundRecord[]>;
  listByBuyer(buyerRef: string): Promise<RefundRecord[]>;
  appendAudit(entry: RefundAuditEntry): Promise<void>;
}

export interface MockRefundResult {
  readonly providerStatus: ProviderRefundStatus;
  readonly providerRefundReference: string;
  readonly evidenceDigest: string;
  readonly providerFundSource: ProviderFundSource;
  readonly providerRefundConfirmed: boolean;
  readonly reasonCode: string;
}

export interface MockRefundPort {
  execute(input: {
    readonly refundId: string;
    readonly tenantId: string;
    readonly amountMinor: bigint;
    readonly currency: string;
    readonly scenario: 'SUCCESS' | 'FAIL' | 'UNKNOWN' | 'DUPLICATE' | 'CONFLICT';
  }): Promise<MockRefundResult>;
}

/**
 * Ledger integration accepts only a refundId. All amounts, snapshots and
 * cumulative totals are derived server-side from the trusted refund store.
 */
export interface RefundLedgerPort {
  postRefundSucceeded(input: {
    readonly tenantId: string;
    readonly refundId: string;
  }): Promise<PostingResult>;
}

export interface EntitlementRevocationPort {
  revokeAllForFullRefund(input: {
    readonly tenantId: string;
    readonly orderId: string;
    readonly refundId: string;
    readonly evidenceDigest: string;
  }): Promise<{
    readonly revoked: boolean;
    readonly alreadyRevoked: boolean;
    readonly entitlementId: string | null;
  }>;
}

/**
 * P0-A read-only binding lookup. The production adapter delegates to the
 * E-stage authoritative Binding service. It never falls back to a journal.
 */
export interface UnknownRecoveryBindingPort {
  getAuthoritative(
    tenantId: string,
    orderId: string,
  ): Promise<UnknownRecoveryBindingSnapshot | null>;
}

/**
 * P0-A authoritative recovery evidence lookup. The production adapter is
 * fail-closed until a separately authorised Provider contract exists.
 */
export interface UnknownRecoveryEvidencePort {
  retrieve(input: {
    readonly tenantId: string;
    readonly orderId: string;
    readonly orderItemId: string;
    readonly refundId: string;
    readonly bindingId: string;
    readonly providerRefundReference: string | null;
    readonly evidenceSha256: string;
  }): Promise<UnknownRecoveryEvidenceResult>;
}
