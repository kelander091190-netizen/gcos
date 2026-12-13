/**
 * Phase33 C — read-only three-way reconciliation difference contract.
 * OBSERVATION_ONLY: rows are observed discrepancies, never corrections and
 * never evidence that funds moved.
 */
import type { ReconciliationCode, ReconciliationResult } from '../../unified/reconciliation';

export interface ReconciliationDifferenceView {
  readonly caseId: string;
  readonly tenantId: string | null;
  readonly sourceEventId: string | null;
  readonly currency: string;
  readonly expectedMinor: string;
  readonly actualMinor: string;
  readonly differenceMinor: string;
  readonly code: ReconciliationCode;
  readonly differences: readonly string[];
  readonly reasonCode: string;
  readonly factMode: 'OBSERVATION_ONLY';
  readonly correctionApplied: false;
}

/** tenantId is always server-derived; a client never supplies it. */
export interface ReconciliationDifferenceQuery {
  readonly tenantId: string | null;
  readonly caseId: string | null;
  readonly limit: number;
}

export interface ReconciliationDifferenceListResponse {
  readonly mode: 'RECONCILIATION_DIFFERENCES';
  readonly factMode: 'OBSERVATION_ONLY';
  readonly differences: readonly ReconciliationDifferenceView[];
}

export interface ReconciliationThreeWayResponse {
  readonly mode: 'THREE_WAY_OBSERVATION';
  readonly factMode: 'OBSERVATION_ONLY';
  readonly result: ReconciliationResult;
}
