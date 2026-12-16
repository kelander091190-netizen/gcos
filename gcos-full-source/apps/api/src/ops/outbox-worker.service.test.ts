import { describe, expect, it, vi } from 'vitest';
import {
  computeOutboxBackoffMs,
  OutboxWorkerService,
  readOutboxWorkerConfig,
} from './outbox-worker.service';

function fakePool(rows: Array<Record<string, unknown>>, opts: { failComplete?: boolean; failMark?: boolean; markStatus?: string } = {}) {
  const calls: Array<{ sql: string; params?: unknown[] }> = [];
  const pool = {
    query: vi.fn(async (sql: string, params?: unknown[]) => {
      calls.push({ sql, params });
      if (sql.includes('gcos_ops_outbox_claim_v2')) return { rows };
      if (sql.includes('gcos_ops_outbox_complete_v2')) {
        if (opts.failComplete) throw new Error('db down');
        return { rows: [] };
      }
      if (sql.includes('gcos_ops_outbox_fail_v2')) {
        if (opts.failMark) throw new Error('mark failed');
        return { rows: [{ status: opts.markStatus ?? 'PENDING' }] };
      }
      if (sql.includes('GROUP BY status')) {
        return { rows: [{ status: 'PENDING', n: 2, oldest: new Date('2026-01-01T00:00:00Z') }, { status: 'DEAD_LETTER', n: 1 }] };
      }
      return { rows: [] };
    }),
  };
  return { pool: pool as never, calls, query: pool.query };
}

const row = (over: Record<string, unknown> = {}) => ({
  id: '01J00000000000000000000001', dedupe_key: 'k1', scope: 'BUYER', principal_id: 'u1',
  type: 'ORDER', title: 't', body: 'b', source_id: null, status: 'PENDING', attempts: 0,
  last_error: null, created_at: new Date(), updated_at: new Date(), ...over,
});

describe('computeOutboxBackoffMs', () => {
  it('exponential 1s,2s,4s,8s', () => {
    expect([1, 2, 3, 4].map((n) => computeOutboxBackoffMs(n))).toEqual([1000, 2000, 4000, 8000]);
  });
  it('caps at 300s', () => expect(computeOutboxBackoffMs(20)).toBe(300000));
  it('clamps invalid/zero attempts to 1', () => {
    expect(computeOutboxBackoffMs(0)).toBe(1000);
    expect(computeOutboxBackoffMs(Number.NaN)).toBe(1000);
  });
  it('honours custom base and cap', () => expect(computeOutboxBackoffMs(3, 500, 1500)).toBe(1500));
});

describe('readOutboxWorkerConfig', () => {
  it('defaults disabled', () => expect(readOutboxWorkerConfig({} as NodeJS.ProcessEnv).enabled).toBe(false));
  it('enables only with explicit 1', () => expect(readOutboxWorkerConfig({ OPS_OUTBOX_WORKER_ENABLED: '1' } as NodeJS.ProcessEnv).enabled).toBe(true));
  it('clamps out-of-range settings', () => {
    const c = readOutboxWorkerConfig({ OPS_OUTBOX_BATCH: '9999', OPS_OUTBOX_LEASE_MS: '1' } as NodeJS.ProcessEnv);
    expect(c.batch).toBe(200);
    expect(c.leaseMs).toBe(1000);
  });
  it('ignores non-numeric overrides', () => {
    const c = readOutboxWorkerConfig({ OPS_OUTBOX_MAX_ATTEMPTS: 'abc' } as NodeJS.ProcessEnv);
    expect(c.maxAttempts).toBe(5);
  });
});

describe('OutboxWorkerService.runOnce', () => {
  it('claims and marks SENT via NOOP sink', async () => {
    const { pool, calls } = fakePool([row()]);
    const svc = new OutboxWorkerService(pool);
    const out = await svc.runOnce(1000);
    expect(out).toMatchObject({ claimed: 1, sent: 1, failed: 0, dead_lettered: 0 });
    expect(calls.some((c) => c.sql.includes('gcos_ops_outbox_complete_v2'))).toBe(true);
  });
  it('records failure with backoff when sink throws', async () => {
    const { pool, calls } = fakePool([row()]);
    const svc = new OutboxWorkerService(pool);
    // force sink to throw by injecting a broken sink via cast
    (svc as unknown as { sink: { deliver: () => void } }).sink = { deliver: () => { throw new Error('sink boom'); } };
    const out = await svc.runOnce(1000);
    expect(out.failed).toBe(1);
    const failCall = calls.find((c) => c.sql.includes('gcos_ops_outbox_fail_v2'));
    expect(failCall?.params?.[2]).toContain('sink boom');
    expect(failCall?.params?.[3]).toBe(1000);
  });
  it('dead-letters when max attempts reached', async () => {
    const { pool } = fakePool([row({ attempts: 0 })], { markStatus: 'DEAD_LETTER' });
    const svc = new OutboxWorkerService(pool);
    (svc as unknown as { sink: { deliver: () => void } }).sink = { deliver: () => { throw new Error('x'); } };
    const out = await svc.runOnce(1000);
    expect(out.dead_lettered).toBe(1);
    expect(out.failed).toBe(0);
  });
  it('does not run concurrently (inFlight guard)', async () => {
    const { pool, query } = fakePool([row()]);
    const svc = new OutboxWorkerService(pool);
    const [a, b] = await Promise.all([svc.runOnce(1), svc.runOnce(1)]);
    expect(a.claimed + b.claimed).toBe(1);
    expect(query.mock.calls.filter((c) => String(c[0]).includes('claim_v2')).length).toBe(1);
  });
  it('returns empty summary without pool', async () => {
    const svc = new OutboxWorkerService(undefined);
    expect((await svc.runOnce(1)).claimed).toBe(0);
  });
  it('surfaces claim error and records last_error', async () => {
    const pool = { query: vi.fn(async () => { throw new Error('relation missing'); }) } as never;
    const svc = new OutboxWorkerService(pool);
    await expect(svc.runOnce(1)).rejects.toThrow('relation missing');
    expect((await svc.health()).last_error).toContain('relation missing');
  });
});

describe('OutboxWorkerService.replay', () => {
  it('replays dead letter row', async () => {
    const pool = {
      query: vi.fn(async (sql: string) => {
        if (sql.includes('gcos_ops_outbox_replay')) return { rows: [row({ status: 'PENDING', attempts: 0 })] };
        return { rows: [] };
      }),
    } as never;
    const svc = new OutboxWorkerService(pool);
    const e = await svc.replay('01J00000000000000000000001');
    expect(e.status).toBe('PENDING');
  });
  it('throws when row missing', async () => {
    const pool = { query: vi.fn(async () => ({ rows: [] })) } as never;
    const svc = new OutboxWorkerService(pool);
    await expect(svc.replay('x')).rejects.toThrow('OPS_OUTBOX_NOT_FOUND');
  });
});

describe('OutboxWorkerService.health', () => {
  it('reports backlog counts from DB', async () => {
    const { pool } = fakePool([]);
    const svc = new OutboxWorkerService(pool);
    const h = await svc.health();
    expect(h.backlog.available).toBe(true);
    expect(h.backlog.pending).toBe(2);
    expect(h.backlog.dead_letter).toBe(1);
    expect(h.enabled).toBe(false);
  });
  it('degrades gracefully on DB error', async () => {
    const pool = { query: vi.fn(async () => { throw new Error('down'); }) } as never;
    const svc = new OutboxWorkerService(pool);
    const h = await svc.health();
    expect(h.backlog.available).toBe(false);
    expect(h.backlog.error).toContain('down');
  });
});
