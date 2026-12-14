import type { EntitlementRevocationPort } from '../refund.ports';

/**
 * Source-level entitlement adapter. It enforces the exact revoke semantics but
 * stores state in memory; R2 supplies the PostgreSQL adapter. It does NOT claim
 * that local downloaded files or already issued presigned URLs can be recalled.
 */
export class InMemoryEntitlementRevocationAdapter implements EntitlementRevocationPort {
  private readonly statuses = new Map<string, 'active' | 'revoked'>();
  private readonly calls: Array<{
    tenantId: string;
    orderId: string;
    refundId: string;
    evidenceDigest: string;
  }> = [];

  seed(tenantId: string, orderId: string, status: 'active' | 'revoked' = 'active'): void {
    this.statuses.set(`${tenantId}:${orderId}`, status);
  }

  getStatus(tenantId: string, orderId: string): 'active' | 'revoked' | null {
    return this.statuses.get(`${tenantId}:${orderId}`) ?? null;
  }

  getCalls(): readonly {
    tenantId: string;
    orderId: string;
    refundId: string;
    evidenceDigest: string;
  }[] {
    return this.calls;
  }

  async revokeAllForFullRefund(input: {
    readonly tenantId: string;
    readonly orderId: string;
    readonly refundId: string;
    readonly evidenceDigest: string;
  }): Promise<{
    readonly revoked: boolean;
    readonly alreadyRevoked: boolean;
    readonly entitlementId: string | null;
  }> {
    const key = `${input.tenantId}:${input.orderId}`;
    const current = this.statuses.get(key);
    if (current === 'revoked') {
      return { revoked: false, alreadyRevoked: true, entitlementId: null };
    }
    if (current === undefined) {
      return { revoked: false, alreadyRevoked: false, entitlementId: null };
    }
    this.statuses.set(key, 'revoked');
    this.calls.push({
      tenantId: input.tenantId,
      orderId: input.orderId,
      refundId: input.refundId,
      evidenceDigest: input.evidenceDigest,
    });
    return { revoked: true, alreadyRevoked: false, entitlementId: `ENT-${key}` };
  }
}
