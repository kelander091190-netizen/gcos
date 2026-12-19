import { describe, expect, it } from 'vitest';
import type { OrderObservation, PaymentObservation, LedgerObservation } from '../../unified/reconciliation';
import { ReconciliationService } from '../services/reconciliation.service';
import type { ReconciliationCaseInput, ReconciliationPort } from '../ports/reconciliation.port';
import {
  InMemoryEscalationStore,
  ReconciliationCaseCommandService,
} from './reconciliation-case-commands';
import { evaluateCaseEscalation } from './reconciliation-escalation';

const ORDER: OrderObservation = { orderId: 'order-1', amountMinor: 1000, currency: 'USD', state: 'PAID' };
const PAYMENT: PaymentObservation = {
  paymentId: 'pay-1', orderId: 'order-1', amountMinor: 1000, currency: 'USD', state: 'CAPTURED',
};
const LEDGER: LedgerObservation = {
  ledgerId: 'led-1', orderId: 'order-1', amountMinor: 1000, currency: 'USD', direction: 'CREDIT',
};
const OPENER = '01J00000000000000000000001';
const REVIEWER = '01J00000000000000000000002';
const NOW = '2026-12-19T00:00:00.000Z';

function fakePort(): ReconciliationPort & { inputs: ReconciliationCaseInput[] } {
  const inputs: ReconciliationCaseInput[] = [];
  return {
    inputs,
    async openCase(input) {
      inputs.push(input);
      return '01JCASE00000000000000000001';
    },
  };
}

function service() {
  const port = fakePort();
  const commands = new ReconciliationCaseCommandService(
    new ReconciliationService(port),
    new InMemoryEscalationStore(),
  );
  return { commands, port };
}

describe('FIN-003 persistent case creation from three-way diff', () => {
  it('does not open a case when the three-way observation is consistent', async () => {
    const { commands, port } = service();
    const result = await commands.openFromDiff({
      tenantId: null,
      sourceEventId: null,
      actorId: OPENER,
      order: ORDER,
      payments: [PAYMENT],
      ledger: [LEDGER],
      evidenceRefs: ['evidence-1'],
    });
    expect(result).toMatchObject({ opened: false, code: 'CONSISTENT' });
    expect(port.inputs).toHaveLength(0);
  });

  it('opens a persisted case when a real difference exists', async () => {
    const { commands, port } = service();
    const result = await commands.openFromDiff({
      tenantId: null,
      sourceEventId: null,
      actorId: OPENER,
      order: ORDER,
      payments: [{ ...PAYMENT, amountMinor: 900 }],
      ledger: [LEDGER],
      evidenceRefs: ['evidence-1'],
    });
    expect(result.opened).toBe(true);
    expect(result.code).toBe('AMOUNT_MISMATCH');
    expect(port.inputs).toHaveLength(1);
    expect(port.inputs[0]).toMatchObject({
      expectedMinor: 1000n,
      actualMinor: 900n,
      reasonCode: 'AMOUNT_MISMATCH',
      evidenceRefs: ['evidence-1'],
    });
  });

  it('refuses to open a case without evidence', async () => {
    const { commands, port } = service();
    const result = await commands.openFromDiff({
      tenantId: null,
      sourceEventId: null,
      actorId: OPENER,
      order: ORDER,
      payments: [],
      ledger: [LEDGER],
      evidenceRefs: [],
    });
    expect(result).toMatchObject({ opened: false, code: 'NO_EVIDENCE' });
    expect(port.inputs).toHaveLength(0);
  });
});

describe('FIN-006 escalation with separation of duties', () => {
  it('enforces opener != reviewer and a monotonic state path', async () => {
    const { commands } = service();
    const opened = await commands.openFromDiff({
      tenantId: null,
      sourceEventId: null,
      actorId: OPENER,
      order: ORDER,
      payments: [{ ...PAYMENT, amountMinor: 900 }],
      ledger: [LEDGER],
      evidenceRefs: ['evidence-1'],
    });
    const caseId = opened.opened ? opened.caseId : '';

    expect((await commands.escalate({ caseId, actorId: OPENER, action: 'CLAIM', reason: 'mine', nowIso: NOW })).code).toBe(
      'SELF_ESCALATION_FORBIDDEN',
    );
    expect((await commands.escalate({ caseId, actorId: REVIEWER, action: 'CLAIM', reason: 'reviewing case', nowIso: NOW })).code).toBe(
      'ESCALATION_APPLIED',
    );
    expect((await commands.escalate({ caseId, actorId: REVIEWER, action: 'ESCALATE', reason: 'needs finance lead', nowIso: NOW })).code).toBe(
      'ESCALATION_APPLIED',
    );
    const view = await commands.escalationView(caseId);
    expect(view).toMatchObject({ state: 'ESCALATED' });
    expect((view.events as unknown[]).length).toBe(2);

    expect((await commands.escalate({ caseId, actorId: REVIEWER, action: 'RESOLVE', reason: 'verified evidence', nowIso: NOW })).code).toBe(
      'ESCALATION_APPLIED',
    );
    expect((await commands.escalate({ caseId, actorId: REVIEWER, action: 'RESOLVE', reason: 'again', nowIso: NOW })).code).toBe(
      'TERMINAL_STATE',
    );
  });

  it('rejects a reason shorter than 3 characters', () => {
    const verdict = evaluateCaseEscalation({
      caseId: 'case-1',
      currentState: 'OPEN',
      openedBy: OPENER,
      actorId: REVIEWER,
      action: 'CLAIM',
      reason: 'x',
      nowIso: NOW,
    });
    expect(verdict.code).toBe('REASON_REQUIRED');
  });
});
