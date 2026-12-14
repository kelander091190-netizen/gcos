/**
 * In-memory read-only reconciliation adapter. It exposes comparison records
 * only; it has no method that opens, resolves or writes a case. The values are
 * supplied by the caller and are never derived from an external system.
 */
import type { ReconciliationCaseView, ReconciliationReadPort } from './financial-observation.types';

export class InMemoryReconciliationReadAdapter implements ReconciliationReadPort {
  constructor(private readonly cases: readonly ReconciliationCaseView[] = []) {}

  async list(): Promise<readonly ReconciliationCaseView[]> {
    return this.cases.map((item) => ({ ...item }));
  }
}
