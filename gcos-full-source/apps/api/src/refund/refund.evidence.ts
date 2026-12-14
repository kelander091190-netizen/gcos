import { createHash } from 'node:crypto';
import { newUlid } from '@gcos/shared';
import { stableStringify } from '../financial-ledger/domain/money';
import type { RefundAuditEntry, RefundStatus } from './refund.types';

export function sha256Hex(input: unknown): string {
  const material = typeof input === 'string' ? input : stableStringify(input);
  return createHash('sha256').update(material).digest('hex');
}

export const EVIDENCE_SHA256_RE = /^[a-f0-9]{64}$/;

export function assertEvidenceDigest(digest: unknown, label = 'evidenceSha256'): string {
  if (typeof digest !== 'string' || !EVIDENCE_SHA256_RE.test(digest)) {
    throw new Error(`${label}_INVALID`);
  }
  return digest;
}

/**
 * Business-layer confirmation idempotency identity. The digest is deliberately
 * NOT concatenated into the key: doing so would let a different digest create
 * a new key and bypass conflict detection. Evidence is carried by the
 * first-digest map / requestHash, so same-key/different-digest is isolated as
 * EVENT_ID_CONFLICT / needs_review and never double-posts.
 */
export function refundEvidenceIdempotencyKey(input: {
  readonly tenantId: string;
  readonly refundId: string;
  readonly providerRefundReference: string;
}): string {
  return `refund-evidence:${input.tenantId}:${input.refundId}:${input.providerRefundReference}`;
}

export function refundRequestIdempotencyKey(input: {
  readonly tenantId: string;
  readonly orderItemId: string;
  readonly idempotencyKey: string;
}): string {
  return `refund-request:${input.tenantId}:${input.orderItemId}:${input.idempotencyKey}`;
}

export function createRefundAudit(input: {
  readonly refundId: string;
  readonly tenantId: string;
  readonly fromStatus: RefundStatus | null;
  readonly toStatus: RefundStatus;
  readonly actorType: 'BUYER' | 'PLATFORM';
  readonly actorId: string;
  readonly reasonCode: string;
  readonly evidenceSha256?: string | null;
  readonly idempotencyKey: string;
  readonly createdAt?: string;
}): RefundAuditEntry {
  return {
    auditId: newUlid(),
    refundId: input.refundId,
    tenantId: input.tenantId,
    fromStatus: input.fromStatus,
    toStatus: input.toStatus,
    actorType: input.actorType,
    actorId: input.actorId,
    reasonCode: input.reasonCode,
    evidenceSha256: input.evidenceSha256 ?? null,
    idempotencyKey: input.idempotencyKey,
    createdAt: input.createdAt ?? new Date().toISOString(),
  };
}
