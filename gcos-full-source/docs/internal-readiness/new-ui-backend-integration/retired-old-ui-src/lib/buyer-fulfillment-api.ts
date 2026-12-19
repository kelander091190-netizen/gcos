/**
 * Phase 20 B-03: server-authoritative buyer fulfillment view.
 *
 * Transport only. The browser sends the display order number and the buyer
 * session cookie; it never receives, infers or renders an internal order id.
 * Order/payment/refund/service state comes exclusively from the 0043 DEFINER
 * reader via GET /buyer/orders/:orderNo/fulfillment.
 */
import { opsCall } from './ops-api';

export interface BuyerFulfillmentView {
  orderNo: string;
  orderStatus: string;
  paymentFactMode: 'MOCK_ONLY' | 'UNKNOWN';
  entitlements: ReadonlyArray<Record<string, unknown>>;
  serviceFulfillment: ReadonlyArray<Record<string, unknown>>;
  latestRefundStatus: string | null;
  unavailable?: boolean;
}

export function getBuyerFulfillment(orderNo: string): Promise<BuyerFulfillmentView> {
  return opsCall<BuyerFulfillmentView>(`/buyer/orders/${encodeURIComponent(orderNo)}/fulfillment`, {
    method: 'GET',
  });
}
