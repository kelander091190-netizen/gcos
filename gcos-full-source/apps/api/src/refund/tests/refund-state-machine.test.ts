import { describe, expect, it } from 'vitest';
import { RefundDomainError } from '../refund.errors';
import {
  assertRefundTransition,
  canTransitionRefund,
  MANUAL_ONLY_TRANSITIONS,
  OCCUPYING_REFUND_STATES,
  REFUND_TRANSITIONS,
} from '../refund.state-machine';
import { REFUND_STATES } from '../refund.types';

describe('independent refund business state machine', () => {
  it('keeps the nine approved states and an immutable transition table', () => {
    expect([...REFUND_STATES]).toEqual([
      'REQUESTED',
      'UNDER_REVIEW',
      'APPROVED',
      'REJECTED',
      'PROCESSING',
      'SUCCEEDED',
      'FAILED',
      'UNKNOWN',
      'CANCELLED',
    ]);
    expect(Object.isFrozen(REFUND_TRANSITIONS)).toBe(true);
    expect(REFUND_TRANSITIONS.REQUESTED).toEqual(['UNDER_REVIEW', 'REJECTED', 'CANCELLED']);
    expect(REFUND_TRANSITIONS.UNDER_REVIEW).toEqual(['APPROVED', 'REJECTED']);
    expect(REFUND_TRANSITIONS.APPROVED).toEqual(['PROCESSING', 'CANCELLED']);
    expect(REFUND_TRANSITIONS.PROCESSING).toEqual(['SUCCEEDED', 'FAILED', 'UNKNOWN']);
    expect(REFUND_TRANSITIONS.UNKNOWN).toEqual(['PROCESSING', 'SUCCEEDED', 'FAILED']);
    expect(REFUND_TRANSITIONS.SUCCEEDED).toEqual([]);
    expect(REFUND_TRANSITIONS.FAILED).toEqual([]);
    expect(REFUND_TRANSITIONS.CANCELLED).toEqual([]);
    expect(REFUND_TRANSITIONS.REJECTED).toEqual([]);
  });

  it('does not allow REQUESTED to jump directly to APPROVED', () => {
    expect(canTransitionRefund('REQUESTED', 'APPROVED')).toBe(false);
    expect(() => assertRefundTransition('REQUESTED', 'APPROVED', 'PLATFORM')).toThrow(
      RefundDomainError,
    );
  });

  it('restricts UNKNOWN recovery transitions to platform actors', () => {
    for (const to of ['PROCESSING', 'SUCCEEDED', 'FAILED'] as const) {
      expect(MANUAL_ONLY_TRANSITIONS.has(`UNKNOWN->${to}`)).toBe(true);
      expect(() => assertRefundTransition('UNKNOWN', to, 'BUYER')).toThrowError(
        expect.objectContaining({ code: 'REFUND_FORBIDDEN' }),
      );
      expect(() => assertRefundTransition('UNKNOWN', to, 'PLATFORM')).not.toThrow();
    }
  });

  it('counts APPROVED, PROCESSING, UNKNOWN and SUCCEEDED against refundable amount', () => {
    expect([...OCCUPYING_REFUND_STATES]).toEqual([
      'APPROVED',
      'PROCESSING',
      'UNKNOWN',
      'SUCCEEDED',
    ]);
    expect(OCCUPYING_REFUND_STATES).not.toContain('FAILED');
    expect(OCCUPYING_REFUND_STATES).not.toContain('REQUESTED');
    expect(OCCUPYING_REFUND_STATES).not.toContain('CANCELLED');
  });
});
