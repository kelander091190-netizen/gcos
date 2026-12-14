/**
 * Phase 21B+22 Workstream D — financial approval separation of duties and
 * accounting-period lock (pure domain, no I/O, no money movement).
 *
 * The GCOS program does NOT execute payouts, hold merchant funds or perform
 * secondary settlement. This module only governs the AUTHORIZATION and
 * RECORDING discipline around settlement review requests:
 *   1. Separation of duties: the requester can never be the approver.
 *   2. Period lock: a review decision may not be recorded for a closed/locked
 *      accounting period.
 *
 * Every rule fails closed. Nothing here mutates a ledger, contacts a Provider
 * or represents a GCOS-owned balance.
 */

export type ApprovalAction = 'APPROVE' | 'REJECT';
export type PeriodState = 'OPEN' | 'LOCKED' | 'CLOSED';

export interface ApprovalInput {
  readonly applicationId: string;
  readonly requestedBy: string;
  readonly reviewerId: string;
  readonly action: ApprovalAction;
  readonly reason: string;
  readonly period: string; // YYYY-MM
  readonly periodState: PeriodState;
}

export type ApprovalRejectCode =
  | 'SELF_APPROVAL_FORBIDDEN'
  | 'PERIOD_NOT_OPEN'
  | 'REASON_REQUIRED'
  | 'APPLICATION_INVALID'
  | 'REVIEWER_INVALID';

export interface ApprovalVerdict {
  readonly allowed: boolean;
  readonly code: ApprovalRejectCode | null;
  readonly message: string;
}

const PERIOD_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
const MIN_REASON_LENGTH = 3;

function verdict(
  allowed: boolean,
  code: ApprovalRejectCode | null,
  message: string,
): ApprovalVerdict {
  return { allowed, code, message };
}

/**
 * Evaluate an approval decision. The caller must persist the decision through
 * the existing permission-gated command; this function only decides whether
 * the decision is admissible. Self-approval and non-open periods are denied.
 */
export function evaluateApproval(input: ApprovalInput): ApprovalVerdict {
  if (!input || typeof input.applicationId !== 'string' || input.applicationId.length === 0) {
    return verdict(false, 'APPLICATION_INVALID', 'A valid application id is required');
  }
  if (
    typeof input.requestedBy !== 'string' ||
    typeof input.reviewerId !== 'string' ||
    input.requestedBy.length === 0 ||
    input.reviewerId.length === 0
  ) {
    return verdict(false, 'REVIEWER_INVALID', 'Requester and reviewer identity are required');
  }
  if (input.requestedBy === input.reviewerId) {
    return verdict(false, 'SELF_APPROVAL_FORBIDDEN', 'Requester may not approve their own request');
  }
  if (input.action !== 'APPROVE' && input.action !== 'REJECT') {
    return verdict(false, 'APPLICATION_INVALID', 'Invalid approval action');
  }
  if (typeof input.reason !== 'string' || input.reason.trim().length < MIN_REASON_LENGTH) {
    return verdict(
      false,
      'REASON_REQUIRED',
      'A review reason of at least 3 characters is required',
    );
  }
  if (!PERIOD_RE.test(input.period)) {
    return verdict(false, 'PERIOD_NOT_OPEN', 'Invalid accounting period');
  }
  if (input.periodState !== 'OPEN') {
    return verdict(
      false,
      'PERIOD_NOT_OPEN',
      `Accounting period ${input.period} is ${input.periodState}; review is locked`,
    );
  }
  return verdict(true, null, 'Approval admissible');
}

export interface PeriodLockState {
  readonly period: string;
  readonly state: PeriodState;
  readonly lockedAt: string | null;
  readonly lockedBy: string | null;
}

/** A period transition is monotonic: OPEN -> LOCKED -> CLOSED, never reversed. */
export function transitionPeriod(
  current: PeriodLockState,
  target: Exclude<PeriodState, 'OPEN'>,
  actorId: string,
  nowIso: string,
): PeriodLockState | null {
  if (!PERIOD_RE.test(current.period)) return null;
  if (typeof actorId !== 'string' || actorId.length === 0) return null;
  if (Number.isNaN(Date.parse(nowIso))) return null;
  const rank: Record<PeriodState, number> = { OPEN: 0, LOCKED: 1, CLOSED: 2 };
  if (rank[target] <= rank[current.state]) return null; // monotonic, no reopen
  return {
    period: current.period,
    state: target,
    lockedAt: nowIso,
    lockedBy: actorId,
  };
}
