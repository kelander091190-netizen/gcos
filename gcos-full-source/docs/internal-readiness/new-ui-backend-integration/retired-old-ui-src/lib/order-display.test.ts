import { describe, expect, it } from 'vitest';
import {
  deriveDeliveryState,
  describeBuyerDelivery,
  describeMerchantDelivery,
  type DeliveryDisplayState,
} from './order-display';

const cases: Array<{
  status: string;
  entitlement: string | null;
  refund: string | null;
  expected: DeliveryDisplayState;
}> = [
  { status: 'paid', entitlement: 'active', refund: null, expected: 'ready' },
  { status: 'paid', entitlement: null, refund: null, expected: 'preparing' },
  { status: 'paid', entitlement: 'active', refund: 'SUCCEEDED', expected: 'refunded' },
  { status: 'paid', entitlement: 'active', refund: 'PENDING', expected: 'refund_pending' },
  { status: 'paid', entitlement: 'active', refund: 'REJECTED', expected: 'ready' },
  { status: 'pending_payment', entitlement: null, refund: null, expected: 'not_paid' },
  { status: 'cancelled', entitlement: null, refund: null, expected: 'closed' },
  { status: null as unknown as string, entitlement: null, refund: null, expected: 'unknown' },
];

describe('order fulfillment display derivation', () => {
  it.each(cases)('derives $expected', ({ status, entitlement, refund, expected }) => {
    expect(
      deriveDeliveryState({
        status,
        entitlementStatus: entitlement,
        refundState: refund,
      }),
    ).toBe(expected);
  });

  it('describes buyer orders without granting download access', () => {
    const view = describeBuyerDelivery({
      status: 'paid',
      entitlement_status: 'active',
      refund_state: null,
    });
    expect(view.state).toBe('ready');
    expect(view.label).toBe('可下载');
    // No can_download field is consulted or returned by the derivation.
    expect('canDownload' in view).toBe(false);
  });

  it('derives merchant display from entitlement presence', () => {
    expect(
      describeMerchantDelivery({
        status: 'paid',
        has_entitlement: true,
        entitlement_status: null,
      }).label,
    ).toBe('可下载');
    expect(
      describeMerchantDelivery({
        status: 'paid',
        has_entitlement: false,
        entitlement_status: null,
      }).label,
    ).toBe('待生成交付权益');
  });
});
