/**
 * ORD-007 auto-acceptance decision adapter.
 *
 * Reuses the frozen pure decision function in unified/order-acceptance.ts
 * (imported, never modified) and maps the authoritative INTERNAL_ONLY service
 * fulfilment state to its input. The service-order state DELIVERED is the
 * authoritative "fulfilled, awaiting acceptance" state; COMPLETED is terminal.
 * A missing dispute/refund authority is treated as PROTECTED (fail closed).
 */
import {
  evaluateAutoAcceptance,
  type AcceptanceDecision,
  type AcceptanceInput,
} from '../unified/order-acceptance';
import type { ServiceOrderState } from './fulfillment.types';

/** Server-owned policy constant. No client supplies this value. */
export const AUTO_ACCEPT_DAYS = 7;

export interface AcceptanceFacts {
  readonly orderNo: string;
  readonly tenantId: string;
  readonly state: ServiceOrderState;
  readonly deliveryConfirmedAt: string | null;
  readonly lastFulfilledAt: string | null;
  /** null = no authority wired => fail closed as protected. */
  readonly hasOpenDispute: boolean | null;
  readonly hasPendingRefund: boolean | null;
  readonly now: string;
}

export interface AcceptanceEvaluation {
  readonly orderNo: string;
  readonly tenantId: string;
  readonly decision: AcceptanceDecision;
  readonly eligibleToComplete: boolean;
  readonly factMode: 'INTERNAL_SIMULATION';
}

/** Map the authoritative fulfilment state to the pure evaluator's state word. */
export function mapFulfillmentState(state: ServiceOrderState): string {
  if (state === 'DELIVERED') return 'FULFILLED';
  if (state === 'COMPLETED') return 'COMPLETED';
  return state;
}

export function evaluateOrderAcceptance(facts: AcceptanceFacts): AcceptanceEvaluation {
  const input: AcceptanceInput = {
    orderState: mapFulfillmentState(facts.state),
    // Unknown authority => protected. This is the fail-closed default.
    hasOpenDispute: facts.hasOpenDispute !== false,
    hasPendingRefund: facts.hasPendingRefund !== false,
    deliveryConfirmedAt: facts.deliveryConfirmedAt,
    lastFulfilledAt: facts.lastFulfilledAt,
    autoAcceptDays: AUTO_ACCEPT_DAYS,
    now: facts.now,
  };
  const decision = evaluateAutoAcceptance(input);
  return {
    orderNo: facts.orderNo,
    tenantId: facts.tenantId,
    decision,
    eligibleToComplete: decision.accepted && facts.state === 'DELIVERED',
    factMode: 'INTERNAL_SIMULATION',
  };
}
