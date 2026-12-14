import { describe, expect, it, vi } from 'vitest';
import { InMemoryLedgerStore } from '../adapters/in-memory-ledger.store';
import {
  LedgerRecoveryService,
  type SettlementEvidencePresence,
} from '../services/ledger-recovery.service';
import { LedgerRecoveryWorker } from '../workers/ledger-recovery.worker';
import { LedgerRecoveryRunner } from './ledger-recovery-runner';

const KEYS: Array<keyof SettlementEvidencePresence> = [
  'financialEvent',
  'orderPaid',
  'entitlement',
  'bridge',
  'journal',
  'journalLines',
  'stateTransition',
  'idempotency',
  'audit',
];

function presence(
  kinds: readonly (keyof SettlementEvidencePresence)[],
): SettlementEvidencePresence {
  const result = Object.fromEntries(KEYS.map((key) => [key, false])) as Record<
    keyof SettlementEvidencePresence,
    boolean
  >;
  for (const key of kinds) result[key] = true;
  return result;
}

describe('Ledger recovery classification (observation only)', () => {
  const service = new LedgerRecoveryService();

  it('confirms a fully committed settlement', () => {
    expect(service.classify(presence(KEYS))).toEqual({ kind: 'CONFIRMED_COMMITTED' });
  });

  it('allows a retry only when no evidence exists at all', () => {
    expect(service.classify(presence([]))).toEqual({ kind: 'RETRY_ALLOWED' });
  });

  it('fails closed on partial evidence and reports both sides', () => {
    const result = service.classify(presence(['financialEvent', 'orderPaid']));
    expect(result.kind).toBe('FAIL_CLOSED');
    if (result.kind === 'FAIL_CLOSED') {
      expect(result.partial).toEqual(['financialEvent', 'orderPaid']);
      expect(result.missing).toContain('journal');
      expect(result.missing).toContain('audit');
    }
  });
});

describe('LedgerRecoveryRunner does not write financial state', () => {
  it('only evaluates and returns an observation-only classification', async () => {
    const store = new InMemoryLedgerStore();
    const writes = [
      vi.spyOn(store, 'insertEvent'),
      vi.spyOn(store, 'insertJournal'),
      vi.spyOn(store, 'recordObservation'),
      vi.spyOn(store, 'writeAudit'),
      vi.spyOn(store, 'transitionEvent'),
      vi.spyOn(store, 'upsertReversalState'),
    ];
    const runner = new LedgerRecoveryRunner(new LedgerRecoveryWorker('observation-worker'));
    const result = await runner.evaluate(
      {
        operationId: 'op-1',
        tenantId: '01J0000000000000000000000A',
        generation: 1,
        leaseOwner: 'worker',
      },
      async () => presence(['financialEvent']),
    );
    expect(result).toEqual({
      operationId: 'op-1',
      classification: {
        kind: 'FAIL_CLOSED',
        missing: expect.arrayContaining(['journal']),
        partial: ['financialEvent'],
      },
      mode: 'OBSERVATION_ONLY',
      sideEffects: 'NONE',
    });
    expect(store.getJournals()).toHaveLength(0);
    expect(store.getObservations()).toHaveLength(0);
    expect(store.getAudits()).toHaveLength(0);
    for (const spy of writes) expect(spy).not.toHaveBeenCalled();
  });
});
