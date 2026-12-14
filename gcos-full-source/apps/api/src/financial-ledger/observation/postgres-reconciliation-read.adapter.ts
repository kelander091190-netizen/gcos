import { Injectable, Inject } from '@nestjs/common';
import { Pool } from 'pg';
import { DATABASE_POOL } from '../../db/database.module';
import type { ReconciliationCaseView, ReconciliationReadPort } from './financial-observation.types';

/**
 * Phase-2 P1: PostgreSQL read adapter for the reconciliation difference
 * workbench. Read-only over the existing 0024 `reconciliation_case` table;
 * NEVER opens/resolves cases and NEVER modifies a journal line or ledger fact
 * to make a difference disappear (differences stay visible until explicitly
 * resolved through the existing gcos_financial_open_reconciliation flow).
 *
 * Fail-closed: if 0024 is not applied or the table is unreadable, the adapter
 * throws — an error is NOT silently reported as "no differences".
 */
@Injectable()
export class PostgresReconciliationReadAdapter implements ReconciliationReadPort {
  constructor(@Inject(DATABASE_POOL) private readonly pool: Pool) {}

  async list(): Promise<readonly ReconciliationCaseView[]> {
    // SELECT only: no UPDATE/DELETE, no ledger mutation. Columns are mapped
    // from the frozen 0024 schema (BIGINT minor amounts read as strings via
    // pg's bigint parser to avoid JS Number precision loss).
    // P17-C: read through the platform-scoped DEFINER helper. gcos_app has no
    // base-table privilege on reconciliation_case; widening grants would break
    // the 0024 least-privilege boundary. Still SELECT-only and fail-closed.
    const r = await this.pool.query(
      `SELECT c.case_id, c.tenant_id, c.source_event_id, c.expected_minor, c.actual_minor,
              c.currency, c.reason_code, c.status, c.created_at
         FROM jsonb_to_recordset(public.gcos_reconciliation_case_list_v2()) AS c(
                case_id text, tenant_id text, source_event_id text,
                expected_minor numeric, actual_minor numeric, currency text,
                reason_code text, status text, created_at timestamptz)
        ORDER BY c.created_at DESC, c.case_id ASC`,
    );
    return (r.rows ?? []).map((row) => ({
      caseId: String(row.case_id),
      tenantId: row.tenant_id ? String(row.tenant_id) : null,
      sourceEventId: row.source_event_id ? String(row.source_event_id) : null,
      expectedMinor: String(row.expected_minor),
      actualMinor: String(row.actual_minor),
      currency: String(row.currency),
      reasonCode: String(row.reason_code ?? ''),
      // 0024 is the only source of fact mode; display layer maps status.
      factMode: 'OBSERVATION_ONLY' as ReconciliationCaseView['factMode'],
    }));
  }
}
