import { describe, expect, it } from 'vitest';
import {
  assertEvidenceDigest,
  createRefundAudit,
  refundEvidenceIdempotencyKey,
  refundRequestIdempotencyKey,
  sha256Hex,
} from '../refund.evidence';

describe('refund evidence and idempotency', () => {
  it('keeps provider evidence digest out of the business idempotency key', () => {
    const first = refundEvidenceIdempotencyKey({
      tenantId: 'tenant-a',
      refundId: 'refund-a',
      providerRefundReference: 'provider-refund-a',
    });
    const second = refundEvidenceIdempotencyKey({
      tenantId: 'tenant-a',
      refundId: 'refund-a',
      providerRefundReference: 'provider-refund-a',
    });
    expect(first).toBe(second);
    expect(first).not.toContain('a'.repeat(64));
    expect(first).not.toContain('b'.repeat(64));
    expect(first).toBe('refund-evidence:tenant-a:refund-a:provider-refund-a');
  });

  it('separates request idempotency by tenant, order item and caller key', () => {
    const key = refundRequestIdempotencyKey({
      tenantId: 'tenant-a',
      orderItemId: 'item-a',
      idempotencyKey: 'idem-a',
    });
    expect(key).toBe('refund-request:tenant-a:item-a:idem-a');
    expect(
      refundRequestIdempotencyKey({
        tenantId: 'tenant-b',
        orderItemId: 'item-a',
        idempotencyKey: 'idem-a',
      }),
    ).not.toBe(key);
  });

  it('validates lowercase SHA-256 evidence digests', () => {
    expect(assertEvidenceDigest('a'.repeat(64))).toBe('a'.repeat(64));
    expect(() => assertEvidenceDigest('A'.repeat(64))).toThrow('evidenceSha256_INVALID');
    expect(() => assertEvidenceDigest('abc')).toThrow('evidenceSha256_INVALID');
    expect(sha256Hex({ amountMinor: '100', currency: 'USD' })).toMatch(/^[a-f0-9]{64}$/);
  });

  it('writes audit evidence separately from the idempotency key', () => {
    const key = refundEvidenceIdempotencyKey({
      tenantId: 'tenant-a',
      refundId: 'refund-a',
      providerRefundReference: 'provider-refund-a',
    });
    const audit = createRefundAudit({
      refundId: 'refund-a',
      tenantId: 'tenant-a',
      fromStatus: 'PROCESSING',
      toStatus: 'UNKNOWN',
      actorType: 'PLATFORM',
      actorId: 'operator-a',
      reasonCode: 'EVENT_ID_CONFLICT',
      evidenceSha256: 'b'.repeat(64),
      idempotencyKey: key,
      createdAt: '2026-12-03T00:00:00.000Z',
    });
    expect(audit).toMatchObject({
      fromStatus: 'PROCESSING',
      toStatus: 'UNKNOWN',
      reasonCode: 'EVENT_ID_CONFLICT',
      evidenceSha256: 'b'.repeat(64),
      idempotencyKey: key,
    });
    expect(audit.idempotencyKey).not.toContain('b'.repeat(64));
  });
});
