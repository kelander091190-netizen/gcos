/**
 * Work package D — observation-only fact shapes.
 *
 * No spendable funds, stored value or transfer state is part of these shapes.
 * Every returned row carries an explicit fact-mode label so a caller can never
 * mistake a simulated record for a verified financial fact.
 */

export type FinancialFactMode = 'SIMULATED_MOCK_ONLY' | 'OBSERVATION_ONLY' | 'UNVERIFIED';

export type ObservationSourceKind = 'SIMULATED' | 'RECORDED' | 'UNKNOWN';

export interface ObservationSourceRow {
  readonly observationId: string;
  readonly ownerScope: 'TENANT' | 'PLATFORM';
  readonly tenantId: string | null;
  readonly accountCode: string;
  readonly sourceEventId: string;
  readonly amountMinor: string;
  readonly currency: string | null;
  readonly providerReference: string | null;
  readonly payloadSha256: string;
  readonly observedAt: string;
  readonly sourceKind: ObservationSourceKind;
}

export interface FinancialObservationRowView extends Omit<ObservationSourceRow, 'sourceKind'> {
  readonly factMode: FinancialFactMode;
}

export interface FinancialObservationQuery {
  readonly limit: number;
  readonly afterObservationId: string | null;
}

export interface FinancialObservationResponse {
  readonly factMode: FinancialFactMode;
  readonly rows: readonly FinancialObservationRowView[];
}

export interface FinancialObservationPort {
  list(query: FinancialObservationQuery): Promise<readonly ObservationSourceRow[]>;
}

export interface ReconciliationCaseView {
  readonly caseId: string;
  readonly tenantId: string | null;
  readonly sourceEventId: string | null;
  readonly expectedMinor: string;
  readonly actualMinor: string;
  readonly currency: string;
  readonly reasonCode: string;
  readonly factMode: FinancialFactMode;
}

export interface ReconciliationResponse {
  readonly factMode: FinancialFactMode;
  readonly cases: readonly ReconciliationCaseView[];
}

export interface ReconciliationReadPort {
  list(): Promise<readonly ReconciliationCaseView[]>;
}
