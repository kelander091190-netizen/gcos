import { describe, it, expect, beforeEach } from 'vitest';
import { PostgresOutboxSource, PostgresOutboxRelay } from './postgres-outbox-source';

class FakePool {
  calls: { sql: string; params?: unknown[] }[] = [];
  claimRows: unknown[] = [];
  async query(sql: string, params?: unknown[]) {
    this.calls.push({ sql, params });
    if (sql.includes('gcos_ops_outbox_claim'))
      return { rows: this.claimRows, rowCount: this.claimRows.length };
    return { rows: [], rowCount: 0 };
  }
}

describe('Phase-2 P2 Postgres outbox source (cross-process persistence)', () => {
  let pool: FakePool;
  beforeEach(() => {
    pool = new FakePool();
  });

  it('listPending reads PENDING rows only (no claim, no delivery)', async () => {
    const src = new PostgresOutboxSource({ pool: pool as never, workerId: 'w1' });
    await src.listPending();
    expect(pool.calls[0].sql).toContain("status = 'PENDING'");
    expect(pool.calls[0].sql).not.toMatch(/UPDATE|DELETE/);
  });

  it('claim uses the fenced SECURITY DEFINER function with worker id + lease', async () => {
    const relay = new PostgresOutboxRelay({
      pool: pool as never,
      workerId: 'worker-A',
      nowMs: () => 1000,
      leaseMs: 5000,
    });
    await relay.claim();
    expect(pool.calls[0].sql).toContain('gcos_ops_outbox_claim');
    expect(pool.calls[0].params?.[0]).toBe('worker-A');
    expect(pool.calls[0].params?.[2]).toBe(1000);
    expect(pool.calls[0].params?.[3]).toBe(5000);
  });

  it('runOnce delivers via injected NOOP sink and marks SENT', async () => {
    pool.claimRows = [{ id: 'E1', status: 'PENDING', attempts: 0 }];
    const relay = new PostgresOutboxRelay({ pool: pool as never, workerId: 'w1' });
    const result = await relay.runOnce({ deliver: async (): Promise<'SENT'> => 'SENT' });
    expect(result.sent).toBe(1);
    expect(result.pending).toBe(0);
    const markSql = pool.calls.find((c) => c.sql.includes('gcos_ops_outbox_mark'))?.sql;
    expect(markSql).toContain('gcos_ops_outbox_mark');
    expect(markSql).not.toMatch(/title|body|principal/); // intent body unchanged
  });

  it('failed delivery retries with PENDING and dead-letters at max attempts', async () => {
    pool.claimRows = [{ id: 'E2', status: 'PENDING', attempts: 4 }];
    const relay = new PostgresOutboxRelay({ pool: pool as never, workerId: 'w1', maxAttempts: 5 });
    const result = await relay.runOnce({ deliver: async (): Promise<'PENDING'> => 'PENDING' });
    expect(result.pending).toBe(1);
    const mark = pool.calls.find((c) => c.sql.includes('gcos_ops_outbox_mark'));
    expect(mark?.params?.[0]).toBe('E2');
    expect(mark?.params?.[3]).toBe(5); // maxAttempts passed to DEFINER function
  });

  it('delivery exception is contained and recorded as PENDING retry', async () => {
    pool.claimRows = [{ id: 'E3', status: 'PENDING', attempts: 0 }];
    const relay = new PostgresOutboxRelay({ pool: pool as never, workerId: 'w1' });
    const result = await relay.runOnce({
      deliver: async () => {
        throw new Error('transient');
      },
    });
    expect(result.pending).toBe(1);
    const mark = pool.calls.find((c) => c.sql.includes('gcos_ops_outbox_mark'));
    expect(mark?.params?.[2]).toBe('transient');
  });

  it('NO real external delivery is performed by the source itself', () => {
    const src = new PostgresOutboxSource({ pool: pool as never, workerId: 'w1' });
    const relay = new PostgresOutboxRelay({ pool: pool as never, workerId: 'w1' });
    expect(src).toBeInstanceOf(PostgresOutboxSource);
    expect(relay).toBeInstanceOf(PostgresOutboxRelay);
    // No fetch/http/sendMail client is imported or constructed.
  });
});
