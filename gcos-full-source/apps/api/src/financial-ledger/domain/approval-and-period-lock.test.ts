import { describe, it, expect } from 'vitest';
import {
  evaluateApproval,
  transitionPeriod,
  type ApprovalInput,
  type PeriodLockState,
} from './approval-and-period-lock';

const base: ApprovalInput = {
  applicationId: '01J00000000000000000000001',
  requestedBy: '01J00000000000000000000002',
  reviewerId: '01J00000000000000000000003',
  action: 'APPROVE',
  reason: 'Documents verified',
  period: '2026-12',
  periodState: 'OPEN',
};

describe('Financial approval separation of duties (pure domain)', () => {
  it('allows a distinct reviewer in an open period', () => {
    expect(evaluateApproval(base).allowed).toBe(true);
  });

  it('denies self-approval', () => {
    const v = evaluateApproval({ ...base, reviewerId: base.requestedBy });
    expect(v.allowed).toBe(false);
    expect(v.code).toBe('SELF_APPROVAL_FORBIDDEN');
  });

  it('denies decisions in a locked or closed period', () => {
    expect(evaluateApproval({ ...base, periodState: 'LOCKED' }).code).toBe('PERIOD_NOT_OPEN');
    expect(evaluateApproval({ ...base, periodState: 'CLOSED' }).code).toBe('PERIOD_NOT_OPEN');
  });

  it('denies reason shorter than 3 chars and invalid period', () => {
    expect(evaluateApproval({ ...base, reason: 'ok' }).code).toBe('REASON_REQUIRED');
    expect(evaluateApproval({ ...base, period: '2026-13' }).code).toBe('PERIOD_NOT_OPEN');
  });

  it('denies missing identities and invalid actions', () => {
    expect(evaluateApproval({ ...base, reviewerId: '' }).code).toBe('REVIEWER_INVALID');
    expect(evaluateApproval({ ...base, applicationId: '' }).code).toBe('APPLICATION_INVALID');
    expect(evaluateApproval({ ...base, action: 'PAY' as never }).code).toBe('APPLICATION_INVALID');
  });
});

describe('Accounting period lock (monotonic, pure domain)', () => {
  const open: PeriodLockState = {
    period: '2026-12',
    state: 'OPEN',
    lockedAt: null,
    lockedBy: null,
  };
  const actor = '01J00000000000000000000009';
  const now = '2026-12-31T16:00:00.000Z';

  it('locks an open period once', () => {
    const locked = transitionPeriod(open, 'LOCKED', actor, now);
    expect(locked?.state).toBe('LOCKED');
    expect(locked?.lockedBy).toBe(actor);
    expect(locked?.lockedAt).toBe(now);
  });

  it('closes a locked period but never reopens', () => {
    const locked = transitionPeriod(open, 'LOCKED', actor, now)!;
    expect(transitionPeriod(locked, 'CLOSED', actor, now)?.state).toBe('CLOSED');
    expect(transitionPeriod(locked, 'OPEN' as never, actor, now)).toBeNull(); // monotonic
  });

  it('rejects invalid period, actor, or timestamp', () => {
    expect(transitionPeriod({ ...open, period: 'bad' }, 'LOCKED', actor, now)).toBeNull();
    expect(transitionPeriod(open, 'LOCKED', '', now)).toBeNull();
    expect(transitionPeriod(open, 'LOCKED', actor, 'not-a-date')).toBeNull();
  });
});
