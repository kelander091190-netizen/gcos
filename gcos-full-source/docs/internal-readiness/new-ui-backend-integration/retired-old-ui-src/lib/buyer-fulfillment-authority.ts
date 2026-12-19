/**
 * Phase 21B+22 Workstream A — buyer fulfillment authority reconciliation.
 *
 * B-03 introduced a server-authoritative fulfillment view
 * (`GET /buyer/orders/:orderNo/fulfillment`, backed by
 * `gcos_buyer_fulfillment_view`). The order list still derives a DISPLAY state
 * from fields it already has. This module reconciles the two: when the
 * authoritative view says a delivery is not actually ready, the display must
 * NOT claim "可下载". It is presentation safety only — it never grants access
 * and never replaces the server-side `can_download` gate.
 *
 * Pure function, no I/O, fail-closed on conflict/unknown.
 */

export interface AuthoritativeFulfillment {
  readonly orderNo: string;
  readonly orderStatus: string;
  readonly paymentFactMode: 'MOCK_ONLY' | 'UNKNOWN';
  readonly entitlements: ReadonlyArray<Record<string, unknown>>;
  readonly serviceFulfillment: ReadonlyArray<Record<string, unknown>>;
  readonly latestRefundStatus: string | null;
  readonly unavailable?: boolean;
}

export interface DisplaySignals {
  readonly status?: string | null;
  readonly entitlementStatus?: string | null;
  readonly refundState?: string | null;
}

export type AuthorityReconciliation = 'CONSISTENT' | 'CONFLICT' | 'UNVERIFIABLE';

export interface ReconciliationResult {
  readonly verdict: AuthorityReconciliation;
  readonly allowReadyClaim: boolean;
  readonly reason: string;
}

const REFUND_TERMINAL = new Set(['SUCCEEDED', 'REFUNDED', 'REJECTED', 'CANCELLED']);

/**
 * Compare an authoritative fulfillment view against the display signals.
 *
 * `allowReadyClaim` is true only when the authoritative view explicitly shows
 * an active entitlement/service fulfillment AND no conflicting refund state AND
 * the display is not claiming a different non-ready state. Any missing or
 * ambiguous authoritative fact yields UNVERIFIABLE with allowReadyClaim=false.
 */
export function reconcileFulfillmentAuthority(
  authoritative: AuthoritativeFulfillment | null | undefined,
  display: DisplaySignals,
): ReconciliationResult {
  if (!authoritative || authoritative.unavailable === true) {
    return {
      verdict: 'UNVERIFIABLE',
      allowReadyClaim: false,
      reason: 'No authoritative fulfillment view is available',
    };
  }

  const refund = authoritative.latestRefundStatus;
  const refundTerminalBad = refund === 'SUCCEEDED' || refund === 'REFUNDED';
  const refundPending = refund !== null && !REFUND_TERMINAL.has(refund);

  // Authoritative "ready" requires at least one entitlement row. Service-only
  // fulfillment does not itself authorize a download claim.
  const hasEntitlement =
    Array.isArray(authoritative.entitlements) && authoritative.entitlements.length > 0;
  const authoritativeReady =
    authoritative.orderStatus === 'paid' && hasEntitlement && !refundTerminalBad && !refundPending;

  const displayRefund = display.refundState ?? null;
  const displayRefundConflict =
    displayRefund !== null &&
    displayRefund !== 'REJECTED' &&
    displayRefund !== 'CANCELLED' &&
    (refundTerminalBad || refundPending || displayRefund !== refund);

  if (displayRefundConflict) {
    return {
      verdict: 'CONFLICT',
      allowReadyClaim: false,
      reason: 'Display refund state conflicts with the authoritative fulfillment view',
    };
  }

  if (!authoritativeReady) {
    // A pending/completed refund in the authoritative view actively contradicts
    // any "ready to download" claim; surface it as a conflict so the UI cannot
    // silently treat an in-flight refund as a normal delivery.
    const conflict = refundTerminalBad || refundPending;
    return {
      verdict: conflict ? 'CONFLICT' : 'CONSISTENT',
      allowReadyClaim: false,
      reason: conflict
        ? 'Authoritative view shows a refund in progress or completed'
        : 'Authoritative view does not establish an active delivery entitlement',
    };
  }

  // Paid + entitlement present + no refund conflict: a ready claim is safe, but
  // only if the order status is not being displayed as cancelled/closed.
  if (display.status === 'cancelled') {
    return {
      verdict: 'CONFLICT',
      allowReadyClaim: false,
      reason: 'Display shows cancelled while authoritative view shows an active entitlement',
    };
  }

  return {
    verdict: 'CONSISTENT',
    allowReadyClaim: true,
    reason: 'Authoritative fulfillment confirms an active entitlement',
  };
}
