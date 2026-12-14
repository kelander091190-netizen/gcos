/**
 * Phase33 C — read-only service over the existing 0024 reconciliation read
 * adapter and the frozen `reconcileThreeWay` pure function from
 * `unified/reconciliation.ts`. It has NO write, resolve or ledger-mutating
 * method; differences stay visible until resolved by the existing case flow.
 */
import { Inject, Injectable } from '@nestjs/common';
import {
  classifyCaseDifference,
  reconcileThreeWay,
  type LedgerObservation,
  type OrderObservation,
  type PaymentObservation,
} from '../../unified/reconciliation';
import type { ReconciliationCaseView } from './financial-observation.types';
import { FINANCIAL_RECONCILIATION_READ_PORT } from './observation.tokens';
import type { ReconciliationReadPort } from './financial-observation.types';
import type {
  ReconciliationDifferenceListResponse,
  ReconciliationDifferenceQuery,
  ReconciliationDifferenceView,
  ReconciliationThreeWayResponse,
} from './reconciliation-difference.types';

const MAX_ROWS = 100;

function toDifferenceView(row: ReconciliationCaseView): ReconciliationDifferenceView {
  const classified = classifyCaseDifference({
    expectedMinor: row.expectedMinor,
    actualMinor: row.actualMinor,
    expectedCurrency: row.currency,
    actualCurrency: row.currency,
  });
  return {
    caseId: row.caseId,
    tenantId: row.tenantId,
    sourceEventId: row.sourceEventId,
    currency: row.currency,
    expectedMinor: row.expectedMinor,
    actualMinor: row.actualMinor,
    differenceMinor: classified.differenceMinor,
    code: classified.code,
    differences: classified.differences,
    reasonCode: row.reasonCode,
    factMode: 'OBSERVATION_ONLY',
    correctionApplied: false,
  };
}

@Injectable()
export class ReconciliationDifferenceService {
  constructor(
    @Inject(FINANCIAL_RECONCILIATION_READ_PORT) private readonly cases: ReconciliationReadPort,
  ) {}

  /** List only inconsistent cases for the server-supplied tenant scope. */
  async listDifferences(
    query: ReconciliationDifferenceQuery,
  ): Promise<ReconciliationDifferenceListResponse> {
    const limit = Number.isFinite(query.limit)
      ? Math.min(MAX_ROWS, Math.max(1, Math.trunc(query.limit)))
      : MAX_ROWS;
    const rows = await this.cases.list();
    const differences = rows
      .filter((row) => row.tenantId === query.tenantId)
      .filter((row) => query.caseId === null || row.caseId === query.caseId)
      .map(toDifferenceView)
      .filter((view) => view.differences.length > 0)
      .slice(0, limit);
    return { mode: 'RECONCILIATION_DIFFERENCES', factMode: 'OBSERVATION_ONLY', differences };
  }

  /** Detail lookup scoped by caseId + server tenant; null when not found. */
  async getDifference(
    caseId: string,
    tenantId: string | null,
  ): Promise<ReconciliationDifferenceView | null> {
    const rows = await this.cases.list();
    const found = rows.find((row) => row.caseId === caseId && row.tenantId === tenantId);
    if (!found) return null;
    const view = toDifferenceView(found);
    return view.differences.length > 0 ? view : null;
  }

  /** Directly reuse the three-way pure function for an on-demand comparison. */
  reconcileThreeWayObservation(input: {
    order: OrderObservation;
    payments: readonly PaymentObservation[];
    ledger: readonly LedgerObservation[];
  }): ReconciliationThreeWayResponse {
    return {
      mode: 'THREE_WAY_OBSERVATION',
      factMode: 'OBSERVATION_ONLY',
      result: reconcileThreeWay(input.order, input.payments, input.ledger),
    };
  }
}
