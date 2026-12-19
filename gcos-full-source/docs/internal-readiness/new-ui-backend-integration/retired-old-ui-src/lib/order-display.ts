/**
 * Presentation-only fulfillment/ delivery state derived from fields the API
 * already returns: status, entitlement_status, refund_state.
 *
 * B-03 (Phase 20) added a server-authoritative fulfillment view. These helpers
 * remain a DISPLAY derivation only and never grant access or replace the
 * server-side `can_download` gate. When the authoritative view is available,
 * reconcile it with `reconcileFulfillmentAuthority()` before claiming "可下载";
 * on any conflict or unverifiable state that helper fails closed.
 */
import type { BuyerOrderView, MerchantOrderView } from './order-api';

export type DeliveryDisplayState =
  'refunded' | 'refund_pending' | 'ready' | 'preparing' | 'not_paid' | 'closed' | 'unknown';

export interface DeliverySignals {
  status: string | null | undefined;
  entitlementStatus: string | null | undefined;
  refundState: string | null | undefined;
}

const LABELS: Record<DeliveryDisplayState, string> = {
  refunded: '已退款',
  refund_pending: '退款处理中',
  ready: '可下载',
  preparing: '待生成交付权益',
  not_paid: '待支付',
  closed: '已关闭',
  unknown: '状态未知',
};

const DESCRIPTIONS: Record<DeliveryDisplayState, string> = {
  refunded: '订单已退款，交付权益已撤销。',
  refund_pending: '退款正在处理中，交付暂不可用；完成后将按结果更新。',
  ready: '支付已完成，交付权益有效。',
  preparing: '支付已完成，但交付权益尚未生成或已被撤销。',
  not_paid: '订单尚未完成支付，无法下载。',
  closed: '订单已关闭，无法下载。',
  unknown: '订单状态暂不可用。',
};

/** Derive a display state. `can_download` is intentionally not an input. */
export function deriveDeliveryState(signals: DeliverySignals): DeliveryDisplayState {
  const refund = signals.refundState ?? null;
  if (refund === 'SUCCEEDED' || refund === 'REFUNDED') return 'refunded';
  if (refund && refund !== 'REJECTED' && refund !== 'CANCELLED') return 'refund_pending';

  if (signals.status === 'cancelled') return 'closed';
  if (signals.status === 'paid') {
    return signals.entitlementStatus === 'active' ? 'ready' : 'preparing';
  }
  if (signals.status === 'pending_payment' || signals.status === 'payment_failed') {
    return 'not_paid';
  }
  return 'unknown';
}

export function deliveryStateLabel(state: DeliveryDisplayState): string {
  return LABELS[state];
}

export function deliveryStateDescription(state: DeliveryDisplayState): string {
  return DESCRIPTIONS[state];
}

/** Buyer order view: display text only; the caller still gates on can_download. */
export function describeBuyerDelivery(
  order: Pick<BuyerOrderView, 'status' | 'entitlement_status' | 'refund_state'>,
): { state: DeliveryDisplayState; label: string; description: string } {
  const state = deriveDeliveryState({
    status: order.status,
    entitlementStatus: order.entitlement_status,
    refundState: order.refund_state,
  });
  return { state, label: deliveryStateLabel(state), description: deliveryStateDescription(state) };
}

/** Merchant order view: no refund information is exposed to merchants. */
export function describeMerchantDelivery(
  order: Pick<MerchantOrderView, 'status' | 'entitlement_status' | 'has_entitlement'>,
): { state: DeliveryDisplayState; label: string } {
  const state = deriveDeliveryState({
    status: order.status,
    entitlementStatus: order.has_entitlement
      ? (order.entitlement_status ?? 'active')
      : (order.entitlement_status ?? null),
    refundState: null,
  });
  return { state, label: deliveryStateLabel(state) };
}
