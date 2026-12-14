/**
 * Deterministic in-memory observation source. NOT durable storage and NOT an
 * authoritative financial system: every row must declare its own source kind,
 * which the read service converts into an explicit fact-mode label.
 */
import type {
  FinancialObservationPort,
  FinancialObservationQuery,
  ObservationSourceRow,
} from './financial-observation.types';

export class InMemoryFinancialObservationAdapter implements FinancialObservationPort {
  constructor(private readonly rows: readonly ObservationSourceRow[] = []) {}

  async list(query: FinancialObservationQuery): Promise<readonly ObservationSourceRow[]> {
    const sorted = [...this.rows].sort((a, b) => a.observationId.localeCompare(b.observationId));
    const after = query.afterObservationId;
    return sorted
      .filter((row) => (after === null ? true : row.observationId > after))
      .slice(0, Math.max(0, query.limit))
      .map((row) => ({ ...row }));
  }
}
