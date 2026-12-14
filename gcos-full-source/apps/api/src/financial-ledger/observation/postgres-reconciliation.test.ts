import { describe, it, expect, beforeEach } from 'vitest';
import { PostgresReconciliationReadAdapter } from './postgres-reconciliation-read.adapter';
import { PostgresReconciliationWriteAdapter } from './postgres-reconciliation-write.adapter';
import { ReconciliationService } from '../services/reconciliation.service';

class FakePool {
  calls: { sql: string; params?: unknown[] }[] = [];
  rows: unknown[] = [];
  fail = false;
  async query(sql: string, params?: unknown[]) {
    this.calls.push({ sql, params });
    if (this.fail) throw new Error('DB_UNAVAILABLE');
    return { rows: this.rows, rowCount: this.rows.length };
  }
}

describe('Phase-2 P1 reconciliation Postgres adapters (observation-only)', () => {
  let pool: FakePool;
  beforeEach(() => {
    pool = new FakePool();
  });

  it('read adapter executes SELECT only (never mutates a ledger row)', async () => {
    pool.rows = [
      {
        case_id: 'CASE1',
        tenant_id: null,
        source_event_id: 'EVT1',
        expected_minor: '1000',
        actual_minor: '900',
        currency: 'USD',
        reason_code: 'MISMATCH',
        status: 'OPEN',
        created_at: new Date(),
      },
    ];
    const adapter = new PostgresReconciliationReadAdapter(pool as never);
    const cases = await adapter.list();
    expect(cases).toHaveLength(1);
    expect(cases[0].expectedMinor).toBe('1000');
    expect(cases[0].actualMinor).toBe('900'); // difference stays visible
    expect(pool.calls[0].sql).toMatch(/^SELECT/);
    expect(pool.calls[0].sql).toContain('gcos_reconciliation_case_list_v2');
    expect(pool.calls[0].sql).not.toMatch(/UPDATE|DELETE|INSERT/);
  });

  it('read adapter fails closed when the table is unreadable (not "no differences")', async () => {
    pool.fail = true;
    const adapter = new PostgresReconciliationReadAdapter(pool as never);
    await expect(adapter.list()).rejects.toThrow();
  });

  it('write adapter opens a case via the existing SECURITY DEFINER function only', async () => {
    pool.rows = [{ case_id: 'CASE2' }];
    const adapter = new PostgresReconciliationWriteAdapter(pool as never);
    const svc = new ReconciliationService(adapter);
    const id = await svc.openCase({
      tenantId: null,
      sourceEventId: 'EVT2',
      expectedMinor: 1000n,
      actualMinor: 900n,
      currency: 'USD',
      reasonCode: 'MISMATCH',
      evidenceRefs: ['ev-1'],
    });
    expect(id).toBe('CASE2');
    expect(pool.calls[0].sql).toContain('gcos_financial_open_reconciliation');
    const payload = JSON.parse(String(pool.calls[0].params?.[0]));
    expect(payload.differenceMinor).toBe('100');
    expect(payload.ownerScope).toBe('PLATFORM');
    expect(pool.calls[0].sql).not.toMatch(/journal|financial_event/);
  });

  it('write adapter carries tenant scope from input (never client-supplied)', async () => {
    pool.rows = [{ case_id: 'CASE3' }];
    const adapter = new PostgresReconciliationWriteAdapter(pool as never);
    await adapter.openCase({
      tenantId: '01J0000000000000000000001',
      sourceEventId: null,
      expectedMinor: 1n,
      actualMinor: 1n,
      currency: 'USD',
      reasonCode: 'X',
      evidenceRefs: ['e'],
    });
    const payload = JSON.parse(String(pool.calls[0].params?.[0]));
    expect(payload.ownerScope).toBe('TENANT');
  });

  it('service rejects invalid amounts and missing evidence before touching DB', async () => {
    const svc = new ReconciliationService(new PostgresReconciliationWriteAdapter(pool as never));
    expect(() =>
      svc.openCase({
        tenantId: null,
        sourceEventId: null,
        expectedMinor: -1n,
        actualMinor: 0n,
        currency: 'USD',
        reasonCode: 'X',
        evidenceRefs: ['e'],
      }),
    ).toThrow();
    expect(() =>
      svc.openCase({
        tenantId: null,
        sourceEventId: null,
        expectedMinor: 1n,
        actualMinor: 0n,
        currency: 'USD',
        reasonCode: 'X',
        evidenceRefs: [],
      }),
    ).toThrow();
    expect(pool.calls).toHaveLength(0);
  });
});
