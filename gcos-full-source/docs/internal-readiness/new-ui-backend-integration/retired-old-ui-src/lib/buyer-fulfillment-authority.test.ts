import { describe, it, expect } from 'vitest';
import {
  reconcileFulfillmentAuthority,
  type AuthoritativeFulfillment,
} from './buyer-fulfillment-authority';

const authority: AuthoritativeFulfillment = {
  orderNo: 'GC-20261209-ABC12345',
  orderStatus: 'paid',
  paymentFactMode: 'MOCK_ONLY',
  entitlements: [{ entitlement_id: 'E1', status: 'active' }],
  serviceFulfillment: [],
  latestRefundStatus: null,
};

describe('Buyer fulfillment authority reconciliation (pure)', () => {
  it('allows a ready claim only when authority confirms an active entitlement', () => {
    const r = reconcileFulfillmentAuthority(authority, {
      status: 'paid',
      entitlementStatus: 'active',
      refundState: null,
    });
    expect(r.verdict).toBe('CONSISTENT');
    expect(r.allowReadyClaim).toBe(true);
  });

  it('fails closed when the authoritative view is unavailable', () => {
    expect(
      reconcileFulfillmentAuthority(null, {
        status: 'paid',
        entitlementStatus: 'active',
        refundState: null,
      }).allowReadyClaim,
    ).toBe(false);
    expect(
      reconcileFulfillmentAuthority({ ...authority, unavailable: true }, { status: 'paid' })
        .verdict,
    ).toBe('UNVERIFIABLE');
  });

  it('does not allow ready claim without an entitlement row', () => {
    const r = reconcileFulfillmentAuthority(
      { ...authority, entitlements: [] },
      { status: 'paid', entitlementStatus: 'active' },
    );
    expect(r.allowReadyClaim).toBe(false);
  });

  it('detects a refund conflict and an order-status conflict', () => {
    const refundConflict = reconcileFulfillmentAuthority(
      { ...authority, latestRefundStatus: 'PENDING' },
      { status: 'paid', refundState: null },
    );
    expect(refundConflict.verdict).toBe('CONFLICT');
    expect(refundConflict.allowReadyClaim).toBe(false);

    const statusConflict = reconcileFulfillmentAuthority(authority, {
      status: 'cancelled',
      entitlementStatus: 'active',
    });
    expect(statusConflict.verdict).toBe('CONFLICT');
    expect(statusConflict.allowReadyClaim).toBe(false);
  });

  it('never claims ready when authority shows a completed refund', () => {
    const r = reconcileFulfillmentAuthority(
      { ...authority, latestRefundStatus: 'SUCCEEDED' },
      { status: 'paid', entitlementStatus: 'active' },
    );
    expect(r.allowReadyClaim).toBe(false);
  });
});
