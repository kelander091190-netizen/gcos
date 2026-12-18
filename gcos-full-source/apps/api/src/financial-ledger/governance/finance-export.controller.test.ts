import { describe, expect, it } from 'vitest';
import { BadRequestException } from '@nestjs/common';
import { FinanceGovernanceController } from './finance-governance.controller';
import type { FinanceExportVerdict } from './finance-export';

/**
 * FIN-005 HTTP-surface behaviour. The controller is a thin adapter: it maps a
 * FinanceExportService verdict to either a structured CSV payload or a 400 with
 * the verdict code. We exercise that mapping with a stubbed exporter so the
 * endpoint contract is independently verifiable without platform-token fixtures.
 */
function makeController(verdict: FinanceExportVerdict): FinanceGovernanceController {
  const governance = {} as never;
  const exporter = { exportPeriod: async () => verdict } as never;
  return new FinanceGovernanceController(governance, exporter);
}

const req = { requestId: 'req-fin-005' } as never;

describe('FIN-005 export endpoint mapping', () => {
  it('returns a structured CSV payload when the export is allowed', async () => {
    const ctrl = makeController({
      allowed: true,
      csv: 'period,fact_mode\r\n2026-12,SIMULATED_MOCK_ONLY\r\n',
      rowCount: 1,
      factMode: 'SIMULATED_MOCK_ONLY',
    });
    const res = await ctrl.exportPeriod(req, '2026-12');
    expect(res).toMatchObject({
      period: '2026-12',
      format: 'csv',
      row_count: 1,
      fact_mode: 'SIMULATED_MOCK_ONLY',
      request_id: 'req-fin-005',
    });
    expect(res.content).toContain('SIMULATED_MOCK_ONLY');
  });

  it('throws 400 with the reject code when the period is open', async () => {
    const ctrl = makeController({
      allowed: false,
      code: 'FINANCE_EXPORT_PERIOD_OPEN',
      message: 'Accounting period must be LOCKED or CLOSED before export',
    });
    await expect(ctrl.exportPeriod(req, '2026-12')).rejects.toBeInstanceOf(BadRequestException);
  });
});
