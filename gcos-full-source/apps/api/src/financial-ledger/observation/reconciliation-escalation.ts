/**
 * FIN-006 difference-case escalation state machine (observation only).
 *
 * A reconciliation case is never auto-resolved and never posts a journal. This
 * pure state machine governs the HUMAN escalation path: OPEN -> IN_REVIEW ->
 * ESCALATED -> RESOLVED/REJECTED. Every rule fails closed: self-escalation is
 * forbidden, a terminal case is immutable, and a reason is mandatory.
 */

export type CaseEscalationState = 'OPEN' | 'IN_REVIEW' | 'ESCALATED' | 'RESOLVED' | 'REJECTED';
export type CaseEscalationAction = 'CLAIM' | 'ESCALATE' | 'RESOLVE' | 'REJECT';

export interface CaseEscalationInput {
  readonly caseId: string;
  readonly currentState: CaseEscalationState;
  readonly openedBy: string;
  readonly actorId: string;
  readonly action: CaseEscalationAction;
  readonly reason: string;
  readonly nowIso: string;
}

export type CaseEscalationCode =
  | 'ESCALATION_APPLIED'
  | 'SELF_ESCALATION_FORBIDDEN'
  | 'TERMINAL_STATE'
  | 'INVALID_TRANSITION'
  | 'REASON_REQUIRED'
  | 'CASE_INVALID';

export interface CaseEscalationVerdict {
  readonly allowed: boolean;
  readonly code: CaseEscalationCode;
  readonly nextState: CaseEscalationState | null;
  readonly message: string;
}

const TRANSITIONS: Readonly<Record<CaseEscalationAction, readonly CaseEscalationState[]>> = {
  CLAIM: ['OPEN'],
  ESCALATE: ['OPEN', 'IN_REVIEW'],
  RESOLVE: ['IN_REVIEW', 'ESCALATED'],
  REJECT: ['IN_REVIEW', 'ESCALATED'],
};

const TARGET: Readonly<Record<CaseEscalationAction, CaseEscalationState>> = {
  CLAIM: 'IN_REVIEW',
  ESCALATE: 'ESCALATED',
  RESOLVE: 'RESOLVED',
  REJECT: 'REJECTED',
};

function verdict(
  allowed: boolean,
  code: CaseEscalationCode,
  nextState: CaseEscalationState | null,
  message: string,
): CaseEscalationVerdict {
  return { allowed, code, nextState, message };
}

export function evaluateCaseEscalation(input: CaseEscalationInput): CaseEscalationVerdict {
  if (
    typeof input.caseId !== 'string' ||
    input.caseId.length === 0 ||
    typeof input.actorId !== 'string' ||
    input.actorId.length === 0
  ) {
    return verdict(false, 'CASE_INVALID', null, 'A valid case id and actor are required');
  }
  if (input.actorId === input.openedBy) {
    return verdict(
      false,
      'SELF_ESCALATION_FORBIDDEN',
      null,
      'The case opener may not escalate or resolve their own case',
    );
  }
  if (input.currentState === 'RESOLVED' || input.currentState === 'REJECTED') {
    return verdict(false, 'TERMINAL_STATE', null, 'Terminal cases are immutable');
  }
  const permitted = TRANSITIONS[input.action];
  if (!permitted || !permitted.includes(input.currentState)) {
    return verdict(false, 'INVALID_TRANSITION', null, `Action ${input.action} is not admissible`);
  }
  if (typeof input.reason !== 'string' || input.reason.trim().length < 3) {
    return verdict(false, 'REASON_REQUIRED', null, 'A reason of at least 3 characters is required');
  }
  if (Number.isNaN(Date.parse(input.nowIso))) {
    return verdict(false, 'CASE_INVALID', null, 'A valid timestamp is required');
  }
  return verdict(true, 'ESCALATION_APPLIED', TARGET[input.action], 'Escalation admissible');
}
