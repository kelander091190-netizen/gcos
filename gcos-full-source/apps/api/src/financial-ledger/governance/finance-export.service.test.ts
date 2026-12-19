import { describe, expect, it } from 'vitest';
import { FinanceExportService } from './finance-export.service';
import { FINANCE_EXPORT_PAGE_SIZE } from './finance-export';
import type { FinancialObservationReadService } from '../observation/financial-observation-read.service';
import type { FinanceGovernanceService } from './finance-governance.service';
import type {
  FinancialObservationRowView,
  FinancialObservationQuery,
} from '../observation/financial-observation.types';

/**
 * P0-01 evidence: the exporter must page through the ENTIRE observation source
 * with a cursor and filter by period on the full result. The fake below
 * reproduces the real in-memory adapter contract (sorted by observationId,
 * strictly greater than afterObservationId, capped by limit), so a single-page
 * implementation cannot pass these tests.
 */

const row = (id: string, observedAt: string): FinancialObservationRowView => ({
  observationId: id,
  ownerScope: 'PLATFORM',
  tenantId: null,
  accountCode: 'REVENUE',
  sourceEventId: '01JTESTEVENT00000000000001',
  amountMinor: '12345',
  currency: 'USD',
  providerReference: null,
  payloadSha256: 'a'.repeat(64),
  observedAt,
  factMode: 'SIMULATED_MOCK_ONLY',
});

/** Zero-padded ULID-like ids so lexical order == numeric order. */
function id(n: number): string {
  return `01J${String(n).padStart(23, '0')}`;
}

function makeService(
  state: string,
  allRows: FinancialObservationRowView[],
  options: {
    readError?: Error;
    breakCursor?: boolean; // return a stale id on page 2 => non-advancing cursor
  } = {},
): FinanceExportService {
  const governance = {
    periodState: async () => ({ period: '2026-12', state, lockedAt: null, lockedBy: null }),
  } as unknown as FinanceGovernanceService;
  const observations = {
    read: async (query: FinancialObservationQuery) => {
      if (options.readError) throw options.readError;
      const sorted = [...allRows].sort((a, b) => a.observationId.localeCompare(b.observationId));
      const after = query.afterObservationId;
      let filtered = sorted.filter((r) => (after === null ? true : r.observationId > after));
      if (options.breakCursor && after !== null && filtered.length > 0) {
        // Simulate a broken adapter: first id on later pages <= cursor.
        filtered = [{ ...filtered[0], observationId: after }, ...filtered.slice(1)];
      }
      return {
        factMode: 'SIMULATED_MOCK_ONLY' as const,
        rows: filtered.slice(0, Math.max(0, query.limit)),
      };
    },
  } as unknown as FinancialObservationReadService;
  return new FinanceExportService(governance, observations);
}

describe('P0-01 FinanceExportService cursor pagination', () => {
  it('exports a locked period scoped by observedAt (single page)', async () => {
    const svc = makeService('LOCKED', [
      row(id(1), '2026-12-15T10:00:00.000Z'),
      row(id(2), '2026-11-01T00:00:00.000Z'),
    ]);
    const v = await svc.exportPeriod('2026-12');
    expect(v.allowed).toBe(true);
    if (!v.allowed) return;
    expect(v.rowCount).toBe(1);
    expect(v.csv).toContain('2026-12-15T10:00:00.000Z');
    expect(v.csv).not.toContain('2026-11-01T00:00:00.000Z');
  });

  it('exports a target period with MORE than one page of in-scope rows', async () => {
    // 2500 December rows + 500 November rows, all interleaved by observedAt.
    const rows: FinancialObservationRowView[] = [];
    for (let n = 1; n <= 3000; n++) {
      const month = n % 6 === 0 ? '2026-11' : '2026-12';
      rows.push(row(id(n), `${month}-15T10:00:00.000Z`));
    }
    const svc = makeService('LOCKED', rows);
    const v = await svc.exportPeriod('2026-12');
    expect(v.allowed).toBe(true);
    if (!v.allowed) return;
    // n divisible by 6 => 500 November rows; 2500 December rows.
    expect(v.rowCount).toBe(2500);
    const lines = v.csv.split('\r\n').filter(Boolean);
    expect(lines).toHaveLength(2501); // header + 2500
    expect(v.csv).not.toContain('2026-11-15T10:00:00.000Z');
  });

  it('finds target-period rows that are NOT in the first page', async () => {
    // 1500 November rows first, then 3 December rows at the end.
    const rows: FinancialObservationRowView[] = [];
    for (let n = 1; n <= 1500; n++) rows.push(row(id(n), '2026-11-15T10:00:00.000Z'));
    rows.push(row(id(1501), '2026-12-20T10:00:00.000Z'));
    rows.push(row(id(1502), '2026-12-21T10:00:00.000Z'));
    rows.push(row(id(1503), '2026-12-22T10:00:00.000Z'));
    const svc = makeService('LOCKED', rows);
    const v = await svc.exportPeriod('2026-12');
    expect(v.allowed).toBe(true);
    if (!v.allowed) return;
    expect(v.rowCount).toBe(3);
    expect(v.csv).toContain('2026-12-20T10:00:00.000Z');
    expect(v.csv).toContain('2026-12-22T10:00:00.000Z');
  });

  it('handles multi-period mixed data spanning several pages with no dup/omit', async () => {
    const rows: FinancialObservationRowView[] = [];
    for (let n = 1; n <= 2500; n++) {
      const month = n % 3 === 0 ? '2026-10' : n % 3 === 1 ? '2026-11' : '2026-12';
      rows.push(row(id(n), `${month}-05T08:00:00.000Z`));
    }
    const svc = makeService('LOCKED', rows);
    const v = await svc.exportPeriod('2026-12');
    expect(v.allowed).toBe(true);
    if (!v.allowed) return;
    // n % 3 === 2 -> 833 December rows (n=2,5,...,2498)
    const expected = rows.filter((r) => r.observedAt.startsWith('2026-12')).length;
    expect(v.rowCount).toBe(expected);
    const ids = v.csv.split('\r\n').filter(Boolean).slice(1).map((l) => l.split(',')[1]);
    expect(new Set(ids).size).toBe(ids.length); // no duplicates
    expect(ids.length).toBe(expected); // no omissions
  });

  it('handles a last page with fewer than PAGE_SIZE rows', async () => {
    const rows: FinancialObservationRowView[] = [];
    for (let n = 1; n <= FINANCE_EXPORT_PAGE_SIZE + 5; n++) {
      rows.push(row(id(n), '2026-12-15T10:00:00.000Z'));
    }
    const svc = makeService('LOCKED', rows);
    const v = await svc.exportPeriod('2026-12');
    expect(v.allowed).toBe(true);
    if (!v.allowed) return;
    expect(v.rowCount).toBe(FINANCE_EXPORT_PAGE_SIZE + 5);
  });

  it('rejects when there is no data in the period (empty scan)', async () => {
    const svc = makeService('LOCKED', [row(id(1), '2026-10-01T00:00:00.000Z')]);
    const v = await svc.exportPeriod('2026-12');
    expect(v).toMatchObject({ allowed: false, code: 'FINANCE_EXPORT_EMPTY' });
  });

  it('rejects an OPEN period before scanning', async () => {
    const svc = makeService('OPEN', [row(id(1), '2026-12-01T00:00:00.000Z')]);
    const v = await svc.exportPeriod('2026-12');
    expect(v).toMatchObject({ allowed: false, code: 'FINANCE_EXPORT_PERIOD_OPEN' });
  });

  it('fails closed on pagination read errors', async () => {
    const svc = makeService('LOCKED', [row(id(1), '2026-12-01T00:00:00.000Z')], {
      readError: new Error('DB down'),
    });
    const v = await svc.exportPeriod('2026-12');
    expect(v).toMatchObject({ allowed: false, code: 'FINANCE_EXPORT_PAGINATION_FAILED' });
  });

  it('fails closed on a non-advancing/duplicate cursor anomaly', async () => {
    const rows: FinancialObservationRowView[] = [];
    for (let n = 1; n <= 1500; n++) rows.push(row(id(n), '2026-12-15T10:00:00.000Z'));
    const svc = makeService('LOCKED', rows, { breakCursor: true });
    const v = await svc.exportPeriod('2026-12');
    expect(v).toMatchObject({ allowed: false, code: 'FINANCE_EXPORT_PAGINATION_FAILED' });
  });

  it('rejects when in-scope rows exceed the safety cap (no silent truncation)', async () => {
    // Build just over MAX_ROWS by faking rows with a tiny in-memory set is
    // expensive; instead use a source that returns MAX_ROWS+1 unique ids on
    // the fly via a custom read stub.
    const governance = {
      periodState: async () => ({ period: '2026-12', state: 'LOCKED' as const, lockedAt: null, lockedBy: null }),
    } as unknown as FinanceGovernanceService;
    let emitted = 0;
    const observations = {
      read: async (query: FinancialObservationQuery) => {
        const rows: FinancialObservationRowView[] = [];
        const start = query.afterObservationId === null ? 0 : Number(query.afterObservationId) + 1;
        for (let n = start; n < start + FINANCE_EXPORT_PAGE_SIZE; n++) {
          if (emitted >= 100_001) break;
          rows.push(row(String(n).padStart(26, '0'), '2026-12-15T10:00:00.000Z'));
          emitted += 1;
        }
        return { factMode: 'SIMULATED_MOCK_ONLY' as const, rows };
      },
    } as unknown as FinancialObservationReadService;
    const v = await new FinanceExportService(governance, observations).exportPeriod('2026-12');
    expect(v).toMatchObject({ allowed: false, code: 'FINANCE_EXPORT_TOO_LARGE' });
  });
});
