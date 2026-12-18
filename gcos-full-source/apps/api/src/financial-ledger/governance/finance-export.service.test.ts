import { describe, expect, it } from 'vitest';
import { FinanceExportService } from './finance-export.service';
import type { FinancialObservationReadService } from '../observation/financial-observation-read.service';
import type { FinanceGovernanceService } from './finance-governance.service';
import type { FinancialObservationRowView } from '../observation/financial-observation.types';

function makeService(state: string, rows: FinancialObservationRowView[]): FinanceExportService {
  const governance = {
    periodState: async () => ({ period: '2026-12', state, lockedAt: null, lockedBy: null }),
  } as unknown as FinanceGovernanceService;
  const observations = {
    read: async () => ({ factMode: 'SIMULATED_MOCK_ONLY' as const, rows }),
  } as unknown as FinancialObservationReadService;
  return new FinanceExportService(governance, observations);
}

const row: FinancialObservationRowView = {
  observationId: '01JTESTOBSERVATION00000000001',
  ownerScope: 'PLATFORM',
  tenantId: null,
  accountCode: 'REVENUE',
  sourceEventId: '01JTESTEVENT00000000000001',
  amountMinor: '12345',
  currency: 'USD',
  providerReference: null,
  payloadSha256: 'a'.repeat(64),
  observedAt: '2026-12-15T10:00:00.000Z',
  factMode: 'SIMULATED_MOCK_ONLY',
};

describe('FIN-005 FinanceExportService', () => {
  it('exports a locked period scoped by observedAt', async () => {
    const svc = makeService('LOCKED', [row, { ...row, observationId: 'b'.repeat(26), observedAt: '2026-11-01T00:00:00.000Z' }]);
    const v = await svc.exportPeriod('2026-12');
    expect(v.allowed).toBe(true);
    if (!v.allowed) return;
    expect(v.rowCount).toBe(1); // Nov row excluded
    expect(v.csv).toContain('2026-12-15T10:00:00.000Z');
    expect(v.csv).not.toContain('2026-11-01T00:00:00.000Z');
  });

  it('rejects an open period', async () => {
    const svc = makeService('OPEN', [row]);
    const v = await svc.exportPeriod('2026-12');
    expect(v).toMatchObject({ allowed: false, code: 'FINANCE_EXPORT_PERIOD_OPEN' });
  });

  it('rejects when no rows fall in the period', async () => {
    const svc = makeService('LOCKED', [{ ...row, observedAt: '2026-10-01T00:00:00.000Z' }]);
    const v = await svc.exportPeriod('2026-12');
    expect(v).toMatchObject({ allowed: false, code: 'FINANCE_EXPORT_EMPTY' });
  });
});
