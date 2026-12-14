import { Injectable, Inject } from '@nestjs/common';
import { Pool } from 'pg';
import { newUlid } from '@gcos/shared';
import { DATABASE_POOL } from '../../db/database.module';
import type { ReconciliationCaseInput, ReconciliationPort } from '../ports/reconciliation.port';

/**
 * Phase-2 P1: PostgreSQL write adapter for reconciliation differences. It ONLY
 * opens an observation case via the existing 0024 SECURITY DEFINER function.
 * It never posts a journal, never edits a ledger row and never "fixes" a
 * difference by changing historical facts. Differences are recorded, not erased.
 */
@Injectable()
export class PostgresReconciliationWriteAdapter implements ReconciliationPort {
  constructor(@Inject(DATABASE_POOL) private readonly pool: Pool) {}

  async openCase(input: ReconciliationCaseInput): Promise<string> {
    const expected = BigInt(input.expectedMinor);
    const actual = BigInt(input.actualMinor);
    const difference = expected - actual;
    const caseId = newUlid();
    const payload = {
      caseId,
      ownerScope: input.tenantId ? 'TENANT' : 'PLATFORM',
      tenantId: input.tenantId ?? null,
      sourceEventId: input.sourceEventId ?? null,
      expectedMinor: expected.toString(),
      actualMinor: actual.toString(),
      differenceMinor: difference.toString(),
      currency: input.currency,
      reasonCode: input.reasonCode,
      evidenceRefs: input.evidenceRefs.slice(),
    };
    const r = await this.pool.query(
      `SELECT public.gcos_financial_open_reconciliation($1::jsonb) AS case_id`,
      [JSON.stringify(payload)],
    );
    if ((r.rowCount ?? 0) === 0 || !r.rows[0]?.case_id) {
      throw new Error('RECONCILIATION_OPEN_FAILED');
    }
    return String(r.rows[0].case_id);
  }
}
