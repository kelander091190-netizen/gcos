import { TERMINAL_REFUND_STATES, type RefundStatus } from './refund.types';
import { RefundDomainError } from './refund.errors';

/**
 * Independent refund business state machine. It deliberately has no import
 * from @gcos/contracts payment-state-machine: PAY-SM remains frozen and no
 * refund PaymentState transition is added.
 */
export const REFUND_TRANSITIONS: Readonly<Record<RefundStatus, readonly RefundStatus[]>> =
  Object.freeze({
    REQUESTED: ['UNDER_REVIEW', 'REJECTED', 'CANCELLED'],
    UNDER_REVIEW: ['APPROVED', 'REJECTED'],
    APPROVED: ['PROCESSING', 'CANCELLED'],
    REJECTED: [],
    PROCESSING: ['SUCCEEDED', 'FAILED', 'UNKNOWN'],
    SUCCEEDED: [],
    FAILED: [],
    UNKNOWN: ['PROCESSING', 'SUCCEEDED', 'FAILED'],
    CANCELLED: [],
  });

export const MANUAL_ONLY_TRANSITIONS: ReadonlySet<string> = new Set([
  'UNKNOWN->PROCESSING',
  'UNKNOWN->SUCCEEDED',
  'UNKNOWN->FAILED',
]);

export const OCCUPYING_REFUND_STATES: readonly RefundStatus[] = [
  'APPROVED',
  'PROCESSING',
  'UNKNOWN',
  'SUCCEEDED',
];

export function isTerminalRefundStatus(status: RefundStatus): boolean {
  return TERMINAL_REFUND_STATES.includes(status);
}

export function canTransitionRefund(from: RefundStatus, to: RefundStatus): boolean {
  return REFUND_TRANSITIONS[from].includes(to);
}

export function assertRefundTransition(
  from: RefundStatus,
  to: RefundStatus,
  actor: 'BUYER' | 'PLATFORM' = 'PLATFORM',
): void {
  if (!canTransitionRefund(from, to)) {
    throw new RefundDomainError(
      'REFUND_STATE_CONFLICT',
      `Illegal refund transition ${from}->${to}`,
    );
  }
  if (MANUAL_ONLY_TRANSITIONS.has(`${from}->${to}`) && actor !== 'PLATFORM') {
    throw new RefundDomainError('REFUND_FORBIDDEN', 'UNKNOWN recovery is platform-only');
  }
}
