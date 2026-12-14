/** Work package D — read-only projection of observation rows with fact labels. */
import { Inject, Injectable } from '@nestjs/common';
import {
  FINANCIAL_OBSERVATION_PORT,
  FINANCIAL_RECONCILIATION_READ_PORT,
} from './observation.tokens';
import type {
  FinancialFactMode,
  FinancialObservationPort,
  FinancialObservationQuery,
  FinancialObservationResponse,
  FinancialObservationRowView,
  ObservationSourceKind,
  ReconciliationReadPort,
  ReconciliationResponse,
} from './financial-observation.types';

function toFactMode(kind: ObservationSourceKind): FinancialFactMode {
  if (kind === 'SIMULATED') return 'SIMULATED_MOCK_ONLY';
  if (kind === 'RECORDED') return 'OBSERVATION_ONLY';
  return 'UNVERIFIED';
}

function aggregateFactMode(modes: readonly FinancialFactMode[]): FinancialFactMode {
  if (modes.length === 0) return 'UNVERIFIED';
  const distinct = [...new Set(modes)];
  if (distinct.length === 1) return distinct[0] as FinancialFactMode;
  return 'UNVERIFIED';
}

@Injectable()
export class FinancialObservationReadService {
  constructor(
    @Inject(FINANCIAL_OBSERVATION_PORT) private readonly observations: FinancialObservationPort,
    @Inject(FINANCIAL_RECONCILIATION_READ_PORT)
    private readonly reconciliation: ReconciliationReadPort,
  ) {}

  async read(query: FinancialObservationQuery): Promise<FinancialObservationResponse> {
    const rows: FinancialObservationRowView[] = (await this.observations.list(query)).map((row) => {
      const { sourceKind, ...view } = row;
      return { ...view, factMode: toFactMode(sourceKind) };
    });
    return { factMode: aggregateFactMode(rows.map((row) => row.factMode)), rows };
  }

  async reconciliationView(): Promise<ReconciliationResponse> {
    const cases = await this.reconciliation.list();
    return {
      factMode: aggregateFactMode(cases.map((item) => item.factMode)),
      cases: cases.map((item) => ({ ...item })),
    };
  }
}
