export interface AcceptanceInput {
  readonly orderState: string;
  readonly hasOpenDispute: boolean;
  readonly hasPendingRefund: boolean;
  readonly deliveryConfirmedAt: string | null;
  readonly lastFulfilledAt: string | null;
  readonly autoAcceptDays: number;
  readonly now: string;
}

export type AcceptanceCode =
  | 'ACCEPT'
  | 'WAIT_FOR_DELIVERY'
  | 'WAIT_FOR_AUTO_ACCEPT_WINDOW'
  | 'PROTECTED_BY_DISPUTE'
  | 'PROTECTED_BY_REFUND'
  | 'INVALID_STATE_TRANSITION';

export interface AcceptanceDecision {
  readonly code: AcceptanceCode;
  readonly accepted: boolean;
}

export function evaluateAutoAcceptance(input: AcceptanceInput): AcceptanceDecision {
  if (input.orderState !== 'FULFILLED') {
    return { code: 'INVALID_STATE_TRANSITION', accepted: false };
  }

  if (input.hasOpenDispute) {
    return { code: 'PROTECTED_BY_DISPUTE', accepted: false };
  }

  if (input.hasPendingRefund) {
    return { code: 'PROTECTED_BY_REFUND', accepted: false };
  }

  if (!input.deliveryConfirmedAt || !input.lastFulfilledAt) {
    return { code: 'WAIT_FOR_DELIVERY', accepted: false };
  }

  if (
    !Number.isFinite(input.autoAcceptDays) ||
    input.autoAcceptDays < 0 ||
    !Number.isFinite(Date.parse(input.lastFulfilledAt)) ||
    !Number.isFinite(Date.parse(input.now))
  ) {
    return { code: 'INVALID_STATE_TRANSITION', accepted: false };
  }

  const due = Date.parse(input.lastFulfilledAt) + input.autoAcceptDays * 86_400_000;
  if (Date.parse(input.now) < due) {
    return { code: 'WAIT_FOR_AUTO_ACCEPT_WINDOW', accepted: false };
  }

  return { code: 'ACCEPT', accepted: true };
}
