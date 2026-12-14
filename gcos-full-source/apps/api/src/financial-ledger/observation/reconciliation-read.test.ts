import { describe, expect, it } from 'vitest';
import { InMemoryReconciliationReadAdapter } from './in-memory-reconciliation-read.adapter';
import { FinancialObservationReadService } from './financial-observation-read.service';
import type { ReconciliationCaseView } from './financial-observation.types';

const source: ReconciliationCaseView = {
  caseId: 'case-1',
  tenantId: null,
  sourceEventId: 'evt-1',
  expectedMinor: '1000',
  actualMinor: '900',
  currency: 'USD',
  reasonCode: 'AMOUNT_DIFFERENCE',
  factMode: 'SIMULATED_MOCK_ONLY',
};

describe('Reconciliation read adapter', () => {
  it('has no case-opening or state-changing method', () => {
    const adapter = new InMemoryReconciliationReadAdapter([source]);
    const methods = Object.getOwnPropertyNames(Object.getPrototypeOf(adapter)).filter(
      (name) => name !== 'constructor',
    );
    expect(methods).toEqual(['list']);
  });

  it('returns isolated copies with the fact mode preserved', async () => {
    const adapter = new InMemoryReconciliationReadAdapter([source]);
    const first = await adapter.list();
    (first[0] as { reasonCode: string }).reasonCode = 'CHANGED';
    const second = await adapter.list();
    expect(second[0]?.reasonCode).toBe('AMOUNT_DIFFERENCE');
    expect(second[0]?.factMode).toBe('SIMULATED_MOCK_ONLY');
  });

  it('labels the whole reconciliation view unverified when modes are mixed', async () => {
    const service = new FinancialObservationReadService(
      {
        async list() {
          return [];
        },
      },
      new InMemoryReconciliationReadAdapter([
        source,
        { ...source, caseId: 'case-2', factMode: 'OBSERVATION_ONLY' },
      ]),
    );
    const result = await service.reconciliationView();
    expect(result.factMode).toBe('UNVERIFIED');
    expect(result.cases).toHaveLength(2);
  });
});
