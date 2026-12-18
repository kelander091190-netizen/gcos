/**
 * FIN-005 application service: produce an observation-only CSV export for a
 * period that has been LOCKED or CLOSED. Reuses FinanceGovernanceService for
 * the authoritative period state and FinancialObservationReadService for the
 * read-only fact-labelled rows. No ledger write, no money movement, no new DB
 * objects.
 */
import { Injectable } from '@nestjs/common';
import { FinancialObservationReadService } from '../observation/financial-observation-read.service';
import { FinanceGovernanceService } from './finance-governance.service';
import { evaluateFinanceExport, type FinanceExportVerdict } from './finance-export';

@Injectable()
export class FinanceExportService {
  constructor(
    private readonly governance: FinanceGovernanceService,
    private readonly observations: FinancialObservationReadService,
  ) {}

  async exportPeriod(period: string): Promise<FinanceExportVerdict> {
    const periodState = (await this.governance.periodState(period)).state;
    // Observations carry observedAt (ISO). Scope them to the requested YYYY-MM period.
    const observed = await this.observations.read({ limit: 1000, afterObservationId: null });
    const rows = observed.rows.filter((r) => r.observedAt.startsWith(period));
    return evaluateFinanceExport({ period, periodState, rows, generatedAt: new Date().toISOString() });
  }
}
