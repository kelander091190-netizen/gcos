import 'reflect-metadata';
import { Test } from '@nestjs/testing';
import { describe, expect, it } from 'vitest';
import { InMemoryReconciliationReadAdapter } from './in-memory-reconciliation-read.adapter';
import { FINANCIAL_RECONCILIATION_READ_PORT } from './observation.tokens';
import { ReconciliationDifferenceService } from './reconciliation-difference.service';
import type { ReconciliationCaseView } from './financial-observation.types';

function row(overrides: Partial<ReconciliationCaseView> = {}): ReconciliationCaseView {
  return {
    caseId: 'CASE-1',
    tenantId: 'T-1',
    sourceEventId: 'EVT-1',
    expectedMinor: '1000',
    actualMinor: '900',
    currency: 'USD',
    reasonCode: 'AMOUNT_DIFFERENCE',
    factMode: 'OBSERVATION_ONLY',
    ...overrides,
  };
}

describe('Phase33 C three-way reconciliation differences (read only)', () => {
  it('lists only inconsistent cases within the server tenant scope', async () => {
    const service = new ReconciliationDifferenceService(
      new InMemoryReconciliationReadAdapter([
        row(),
        row({ caseId: 'CASE-2', expectedMinor: '1000', actualMinor: '1000' }),
        row({ caseId: 'CASE-3', tenantId: 'T-2' }),
      ]),
    );
    const response = await service.listDifferences({ tenantId: 'T-1', caseId: null, limit: 10 });
    expect(response.factMode).toBe('OBSERVATION_ONLY');
    expect(response.differences).toHaveLength(1);
    expect(response.differences[0]).toMatchObject({
      caseId: 'CASE-1',
      differenceMinor: '100',
      code: 'AMOUNT_MISMATCH',
      correctionApplied: false,
    });
  });

  it('detail is scoped by tenantId + caseId and never returns consistent cases', async () => {
    const service = new ReconciliationDifferenceService(
      new InMemoryReconciliationReadAdapter([row()]),
    );
    expect(await service.getDifference('CASE-1', 'T-1')).toMatchObject({ caseId: 'CASE-1' });
    expect(await service.getDifference('CASE-1', 'T-2')).toBeNull();
    expect(await service.getDifference('CASE-9', 'T-1')).toBeNull();
  });

  it('keeps huge NUMERIC minor gaps exact (no IEEE-754)', async () => {
    const service = new ReconciliationDifferenceService(
      new InMemoryReconciliationReadAdapter([
        row({
          expectedMinor: '10000000000000000000',
          actualMinor: '9999999999999999999',
        }),
      ]),
    );
    const detail = await service.getDifference('CASE-1', 'T-1');
    expect(detail?.differenceMinor).toBe('1');
  });

  it('reuses the existing reconcileThreeWay pure function for on-demand comparison', () => {
    const service = new ReconciliationDifferenceService(new InMemoryReconciliationReadAdapter());
    const order = { orderId: 'O-1', amountMinor: 1000, currency: 'USD', state: 'PAID' };
    const payments = [
      { paymentId: 'P-1', orderId: 'O-1', amountMinor: 1000, currency: 'USD', state: 'CAPTURED' },
    ];
    const ledger = [
      {
        ledgerId: 'L-1',
        orderId: 'O-1',
        amountMinor: 1000,
        currency: 'USD',
        direction: 'CREDIT' as const,
      },
    ];
    const consistent = service.reconcileThreeWayObservation({ order, payments, ledger });
    expect(consistent.result.consistent).toBe(true);
    expect(consistent.result.code).toBe('CONSISTENT');
    expect(consistent.result.correctionApplied).toBe(false);
    const mismatch = service.reconcileThreeWayObservation({
      order,
      payments: [{ ...payments[0], amountMinor: 900 }],
      ledger,
    });
    expect(mismatch.result.differences).toContain('AMOUNT_MISMATCH');
  });

  it('has no write/resolve method and resolves via the existing read port token', async () => {
    const adapter = new InMemoryReconciliationReadAdapter([row()]);
    const service = new ReconciliationDifferenceService(adapter);
    const methods = Object.getOwnPropertyNames(Object.getPrototypeOf(service)).filter(
      (name) => name !== 'constructor',
    );
    expect(methods).toEqual(['listDifferences', 'getDifference', 'reconcileThreeWayObservation']);
    expect(methods.some((name) => /open|resolve|update|delete|write/i.test(name))).toBe(false);

    const moduleRef = await Test.createTestingModule({
      providers: [
        ReconciliationDifferenceService,
        { provide: FINANCIAL_RECONCILIATION_READ_PORT, useValue: adapter },
      ],
    }).compile();
    const injected = moduleRef.get(ReconciliationDifferenceService);
    expect(
      (await injected.listDifferences({ tenantId: 'T-1', caseId: null, limit: 10 })).differences,
    ).toHaveLength(1);
    await moduleRef.close();
  });
});
