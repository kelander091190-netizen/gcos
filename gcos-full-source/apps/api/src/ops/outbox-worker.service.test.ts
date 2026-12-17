import { describe, expect, it, vi } from 'vitest';
import {
  computeOutboxBackoffMs,
  OutboxWorkerService,
  readOutboxWorkerConfig,
} from './outbox-worker.service';
import type { NotificationSinkPort, SinkQueryResult } from './ops.ports';
import type { DeliveryResult } from './ops.types';
import {
  classifyDeliveryError,
  isAmbiguousDeliveryError,
  outboxIdempotencyKey,
} from './outbox/outbox-v3';

const ENTRY_ID = '01J00000000000000000000001';

const row = (over: Record<string, unknown> = {}) => ({
  id: ENTRY_ID,
  dedupe_key: 'k1',
  scope: 'BUYER',
  principal_id: 'u1',
  type: 'ORDER',
  title: 't',
  body: 'b',
  source_id: null,
  status: 'PENDING',
  attempts: 0,
  last_error: null,
  generation: 7,
  lease_until_ms: 1000 + 30_000,
  created_at: new Date(),
  updated_at: new Date(),
  ...over,
});

interface FakeOpts {
  rows?: Array<Record<string, unknown>>;
  failComplete?: boolean;
  completeFenced?: boolean;
  failMark?: boolean;
  markStatus?: string;
  auditFails?: boolean;
  claimThrows?: Error;
}

function fakePool(opts: FakeOpts = {}) {
  const calls: Array<{ sql: string; params?: unknown[] }> = [];
  const pool = {
    query: vi.fn(async (sql: string, params?: unknown[]) => {
      calls.push({ sql, params });
      if (sql.includes('gcos_ops_outbox_claim_v3')) {
        if (opts.claimThrows) throw opts.claimThrows;
        return { rows: opts.rows ?? [row()] };
      }
      if (sql.includes('gcos_ops_outbox_complete_v3')) {
        if (opts.completeFenced) {
          const err = new Error('OPS_OUTBOX_FENCED') as Error & { code: string };
          err.code = '40001';
          throw err;
        }
        if (opts.failComplete) {
          const err = new Error('connection terminated') as Error & { code: string };
          err.code = '08006';
          throw err;
        }
        return { rows: [{ gcos_ops_outbox_complete_v3: 'SENT' }] };
      }
      if (sql.includes('gcos_ops_outbox_fail_v3')) {
        if (opts.failMark) throw new Error('mark failed');
        return { rows: [{ status: opts.markStatus ?? 'PENDING' }] };
      }
      if (sql.includes('ops_outbox_delivery_attempt')) {
        return { rows: [{ id: 'attempt-1' }] };
      }
      if (sql.includes('ops_audit_entry')) {
        if (opts.auditFails) throw new Error('audit relation missing');
        return { rows: [] };
      }
      if (sql.includes('GROUP BY status')) {
        return {
          rows: [
            { status: 'PENDING', n: 2, oldest: new Date('2026-01-01T00:00:00Z'), expired: 1 },
            { status: 'DEAD_LETTER', n: 1, expired: 0 },
          ],
        };
      }
      return { rows: [] };
    }),
  };
  return { pool: pool as never, calls, query: pool.query };
}

class TestSink implements NotificationSinkPort {
  delivered: string[] = [];
  constructor(
    private readonly behaviour: 'ok' | 'throw' | 'timeout' = 'ok',
    private readonly reconcile: SinkQueryResult | null | 'throw' = null,
  ) {}

  deliver(_entry: unknown, context?: { idempotencyKey: string }): DeliveryResult {
    const key = context?.idempotencyKey ?? 'no-key';
    if (this.behaviour === 'throw') throw new Error('sink boom');
    if (this.behaviour === 'timeout') throw new Error('ETIMEDOUT while sending');
    this.delivered.push(key);
    return { status: 'LOCAL_DELIVERED', sink: 'NOOP', deliveredAt: new Date().toISOString() };
  }

  queryResult(idempotencyKey: string): SinkQueryResult | null {
    if (this.reconcile === 'throw') throw new Error('query failed');
    if (this.reconcile === null) return null;
    return { ...this.reconcile, externalRef: `${this.reconcile.externalRef}:${idempotencyKey}` };
  }
}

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
  it('defaults disabled', () =>
    expect(readOutboxWorkerConfig({} as NodeJS.ProcessEnv).enabled).toBe(false));
  it('enables only with explicit 1', () =>
    expect(readOutboxWorkerConfig({ OPS_OUTBOX_WORKER_ENABLED: '1' } as NodeJS.ProcessEnv).enabled).toBe(true));
  it('clamps out-of-range settings', () => {
    const c = readOutboxWorkerConfig({ OPS_OUTBOX_BATCH: '9999', OPS_OUTBOX_LEASE_MS: '1' } as NodeJS.ProcessEnv);
    expect(c.batch).toBe(200);
    expect(c.leaseMs).toBe(1000);
  });
  it('ignores non-numeric overrides', () => {
    const c = readOutboxWorkerConfig({ OPS_OUTBOX_MAX_ATTEMPTS: 'abc' } as NodeJS.ProcessEnv);
    expect(c.maxAttempts).toBe(5);
  });
  it('exposes a bounded heartbeat cadence', () => {
    expect(readOutboxWorkerConfig({} as NodeJS.ProcessEnv).heartbeatMs).toBe(5000);
    expect(readOutboxWorkerConfig({ OPS_OUTBOX_HEARTBEAT_MS: '1' } as NodeJS.ProcessEnv).heartbeatMs).toBe(500);
  });
});

describe('outbox v3 pure helpers', () => {
  it('builds a stable idempotency key per entry', () => {
    expect(outboxIdempotencyKey(ENTRY_ID)).toBe(`gcos-outbox:${ENTRY_ID}`);
    expect(outboxIdempotencyKey(ENTRY_ID)).toBe(outboxIdempotencyKey(ENTRY_ID));
  });
  it('treats transport ambiguity as UNKNOWN, not FAILED', () => {
    expect(classifyDeliveryError('ETIMEDOUT')).toBe('UNKNOWN');
    expect(classifyDeliveryError('socket hang up')).toBe('UNKNOWN');
    expect(classifyDeliveryError('sink boom')).toBe('FAILED');
    expect(isAmbiguousDeliveryError('ECONNRESET')).toBe(true);
    expect(isAmbiguousDeliveryError('validation error')).toBe(false);
  });
});

describe('OutboxWorkerService.runOnce (v3)', () => {
  it('claims through claim_v3, delivers outside a transaction and completes via CAS', async () => {
    const { pool, calls } = fakePool();
    const sink = new TestSink('ok');
    const svc = new OutboxWorkerService(pool, sink);
    const out = await svc.runOnce(1000);
    expect(out).toMatchObject({ claimed: 1, sent: 1, failed: 0, dead_lettered: 0, unknown: 0, fenced: 0 });
    expect(calls.some((c) => c.sql.includes('gcos_ops_outbox_claim_v3'))).toBe(true);
    expect(calls.some((c) => c.sql.includes('gcos_ops_outbox_complete_v3'))).toBe(true);
    expect(calls.some((c) => c.sql.includes('gcos_ops_outbox_complete_v2'))).toBe(false);
    // The complete CAS carries owner + generation, not just the owner.
    const complete = calls.find((c) => c.sql.includes('gcos_ops_outbox_complete_v3'));
    expect(complete?.params).toEqual([ENTRY_ID, expect.any(String), 7, 1000]);
    expect(sink.delivered).toEqual([`gcos-outbox:${ENTRY_ID}`]);
  });

  it('opens a delivery attempt before leaving the database and finalizes it after', async () => {
    const { pool, calls } = fakePool();
    const svc = new OutboxWorkerService(pool, new TestSink('ok'));
    await svc.runOnce(1000);
    const open = calls.find((c) => c.sql.includes("'IN_PROGRESS'"));
    const finalize = calls.find((c) => c.sql.includes('UPDATE public.ops_outbox_delivery_attempt'));
    expect(open).toBeDefined();
    expect(finalize).toBeDefined();
    expect(open?.params?.[5]).toBe(`gcos-outbox:${ENTRY_ID}`);
    expect(finalize?.params?.[2]).toBe('SUCCEEDED');
    expect(calls.indexOf(open!)).toBeLessThan(calls.indexOf(finalize!));
  });

  it('records a real audit result for a successful delivery', async () => {
    const { pool, calls } = fakePool();
    const svc = new OutboxWorkerService(pool, new TestSink('ok'));
    await svc.runOnce(1000);
    const audit = calls.find((c) => c.sql.includes('ops_audit_entry'));
    expect(audit?.params?.[5]).toBe('SUCCESS');
  });

  it('records failure with backoff when the sink throws', async () => {
    const { pool, calls } = fakePool();
    const svc = new OutboxWorkerService(pool, new TestSink('throw'));
    const out = await svc.runOnce(1000);
    expect(out.failed).toBe(1);
    const failCall = calls.find((c) => c.sql.includes('gcos_ops_outbox_fail_v3'));
    expect(failCall?.params?.[3]).toContain('sink boom');
    expect(failCall?.params?.[4]).toBe(1000);
    const audit = calls.find((c) => c.sql.includes('ops_audit_entry'));
    expect(audit?.params?.[5]).toBe('FAILURE');
  });

  it('dead-letters when max attempts are reached and audits DEAD_LETTER', async () => {
    const { pool, calls } = fakePool({ markStatus: 'DEAD_LETTER' });
    const svc = new OutboxWorkerService(pool, new TestSink('throw'));
    const out = await svc.runOnce(1000);
    expect(out.dead_lettered).toBe(1);
    expect(out.failed).toBe(0);
    const audit = calls.find((c) => c.sql.includes('ops_audit_entry'));
    expect(audit?.params?.[5]).toBe('DEAD_LETTER');
  });

  it('NEVER treats a transport timeout as a failure (UNKNOWN, no fail_v3)', async () => {
    const { pool, calls } = fakePool();
    const svc = new OutboxWorkerService(pool, new TestSink('timeout', null));
    const out = await svc.runOnce(1000);
    expect(out.unknown).toBe(1);
    expect(out.failed).toBe(0);
    expect(calls.some((c) => c.sql.includes('gcos_ops_outbox_fail_v3'))).toBe(false);
    const finalize = calls.find((c) => c.sql.includes('UPDATE public.ops_outbox_delivery_attempt'));
    expect(finalize?.params?.[2]).toBe('UNKNOWN');
  });

  it('reconciles an UNKNOWN attempt that the sink reports as delivered', async () => {
    const { pool, calls } = fakePool();
    const svc = new OutboxWorkerService(
      pool,
      new TestSink('timeout', { delivered: true, externalRef: 'ext-1' }),
    );
    const out = await svc.runOnce(1000);
    expect(out.sent).toBe(1);
    expect(out.unknown).toBe(0);
    expect(calls.some((c) => c.sql.includes('gcos_ops_outbox_complete_v3'))).toBe(true);
  });

  it('reconciles an UNKNOWN attempt that the sink reports as not delivered', async () => {
    const { pool, calls } = fakePool();
    const svc = new OutboxWorkerService(
      pool,
      new TestSink('timeout', { delivered: false, externalRef: null }),
    );
    const out = await svc.runOnce(1000);
    expect(out.failed).toBe(1);
    expect(calls.some((c) => c.sql.includes('gcos_ops_outbox_fail_v3'))).toBe(true);
  });

  it('keeps an UNKNOWN attempt when the sink cannot answer', async () => {
    const { pool } = fakePool();
    const svc = new OutboxWorkerService(pool, new TestSink('timeout', 'throw'));
    const out = await svc.runOnce(1000);
    expect(out.unknown).toBe(1);
  });

  it('a late worker result is FENCED and must not overwrite the current owner', async () => {
    const { pool, calls } = fakePool({ completeFenced: true });
    const svc = new OutboxWorkerService(pool, new TestSink('ok'));
    const out = await svc.runOnce(1000);
    expect(out.fenced).toBe(1);
    expect(out.sent).toBe(0);
    const finalize = calls.find((c) => c.sql.includes('UPDATE public.ops_outbox_delivery_attempt'));
    expect(finalize?.params?.[2]).toBe('FENCED');
    const audit = calls.find((c) => c.sql.includes('ops_audit_entry'));
    expect(audit?.params?.[5]).toBe('FENCED');
  });

  it('external success + DB unavailable on finalize is NOT a delivery failure', async () => {
    const { pool, calls } = fakePool({ failComplete: true });
    const svc = new OutboxWorkerService(pool, new TestSink('ok'));
    const out = await svc.runOnce(1000);
    expect(out.db_unavailable).toBe(1);
    expect(out.failed).toBe(0);
    expect(out.sent).toBe(0);
    const audit = calls.find((c) => c.sql.includes('ops_audit_entry'));
    expect(audit?.params?.[5]).toBe('DB_UNAVAILABLE');
  });

  it('does not swallow an audit write failure', async () => {
    const { pool } = fakePool({ auditFails: true });
    const svc = new OutboxWorkerService(pool, new TestSink('ok'));
    await expect(svc.runOnce(1000)).rejects.toThrow('OUTBOX_AUDIT_WRITE_FAILED');
    const h = await svc.health();
    expect(h.metrics.audit_failures).toBeGreaterThan(0);
    expect(h.last_error).toContain('OUTBOX_AUDIT_WRITE_FAILED');
  });

  it('does not run concurrently (inFlight guard)', async () => {
    const { pool, query } = fakePool();
    const svc = new OutboxWorkerService(pool, new TestSink('ok'));
    const [a, b] = await Promise.all([svc.runOnce(1), svc.runOnce(1)]);
    expect(a.claimed + b.claimed).toBe(1);
    expect(query.mock.calls.filter((c) => String(c[0]).includes('claim_v3')).length).toBe(1);
  });

  it('returns an empty summary without a pool', async () => {
    const svc = new OutboxWorkerService(undefined);
    expect((await svc.runOnce(1)).claimed).toBe(0);
  });

  it('surfaces a claim error and records last_error', async () => {
    const pool = { query: vi.fn(async () => { throw new Error('relation missing'); }) } as never;
    const svc = new OutboxWorkerService(pool);
    await expect(svc.runOnce(1)).rejects.toThrow('relation missing');
    expect((await svc.health()).last_error).toContain('relation missing');
  });

  it('a lease taken over by a second worker leaves the first worker fenced', async () => {
    // Same entry, generation bumped by the takeover: the first worker's CAS fails.
    const { pool } = fakePool({ rows: [row({ generation: 8 })], completeFenced: true });
    const svc = new OutboxWorkerService(pool, new TestSink('ok'));
    const out = await svc.runOnce(1000);
    expect(out.fenced).toBe(1);
  });
});

describe('OutboxWorkerService.replay (v3)', () => {
  function replayPool(opts: { forbidden?: boolean; missing?: boolean } = {}) {
    const calls: Array<{ sql: string; params?: unknown[] }> = [];
    const client = {
      query: vi.fn(async (sql: string, params?: unknown[]) => {
        calls.push({ sql, params });
        if (sql.includes('gcos_ops_outbox_replay_v3')) {
          if (opts.forbidden) {
            const err = new Error('OPS_OUTBOX_REPLAY_FORBIDDEN') as Error & { code: string };
            err.code = '42501';
            throw err;
          }
          if (opts.missing) return { rows: [] };
          return { rows: [row({ status: 'PENDING', attempts: 0 })] };
        }
        return { rows: [] };
      }),
      release: vi.fn(),
    };
    const pool = { query: vi.fn(), connect: vi.fn(async () => client) };
    return { pool: pool as never, calls, client };
  }

  it('replays inside a platform double-GUC transaction through replay_v3', async () => {
    const { pool, calls, client } = replayPool();
    const svc = new OutboxWorkerService(pool);
    const r = await svc.replay(ENTRY_ID, 'manual fix verified', 'opsusr_1', 'req-1');
    expect(r.entry.status).toBe('PENDING');
    expect(r.audit.result).toBe('REPLAY');
    expect(r.audit.request_id).toBe('req-1');
    expect(calls.some((c) => c.sql.includes('app.platform_ops_scope'))).toBe(true);
    expect(calls.some((c) => c.sql.includes('set_config($1, $2, true)') && c.params?.[0] === 'app.platform_actor_id' && c.params?.[1] === 'opsusr_1')).toBe(true);
    const call = calls.find((c) => c.sql.includes('gcos_ops_outbox_replay_v3'));
    expect(call?.params).toEqual([ENTRY_ID, 'manual fix verified']);
    expect(calls.some((c) => c.params?.[0] === 'app.request_id' && c.params?.[1] === 'req-1')).toBe(true);
    expect(calls.some((c) => c.params?.[0] === 'app.platform_actor_role')).toBe(true);
    // 0061 replay_v3 writes the audit row itself: no duplicate insert here.
    expect(calls.some((c) => c.sql.includes('INSERT INTO public.ops_audit_entry'))).toBe(false);
    expect(r.audit.target).toBe(ENTRY_ID);
    expect(client.release).toHaveBeenCalled();
  });

  it('never calls the un-authorized v2 replay function', async () => {
    const { pool, calls } = replayPool();
    const svc = new OutboxWorkerService(pool);
    await svc.replay(ENTRY_ID, 'reason', 'opsusr_1', 'req-1');
    expect(calls.some((c) => c.sql.includes('gcos_ops_outbox_replay('))).toBe(false);
  });

  it('maps the database-side authorization failure to a forbidden error', async () => {
    const { pool } = replayPool({ forbidden: true });
    const svc = new OutboxWorkerService(pool);
    await expect(svc.replay(ENTRY_ID, 'reason', 'opsusr_1', 'req-1')).rejects.toThrow(
      'OPS_OUTBOX_REPLAY_FORBIDDEN',
    );
  });

  it('throws when the row is missing', async () => {
    const { pool } = replayPool({ missing: true });
    const svc = new OutboxWorkerService(pool);
    await expect(svc.replay('x', 'reason', 'opsusr_1', 'req-1')).rejects.toThrow('OPS_OUTBOX_NOT_FOUND');
  });
});

describe('OutboxWorkerService.health', () => {
  it('reports backlog, expired leases and delivery attempt distribution', async () => {
    const { pool } = fakePool();
    const svc = new OutboxWorkerService(pool);
    const h = await svc.health();
    expect(h.backlog.available).toBe(true);
    expect(h.backlog.pending).toBe(2);
    expect(h.backlog.dead_letter).toBe(1);
    expect(h.backlog.expired_leases).toBe(1);
    expect(h.enabled).toBe(false);
    expect(h.delivery_attempts.available).toBe(true);
    expect(h.pool.fallback_to_shared_pool).toBe(false);
  });

  it('degrades gracefully on DB error', async () => {
    const pool = { query: vi.fn(async () => { throw new Error('down'); }) } as never;
    const svc = new OutboxWorkerService(pool);
    const h = await svc.health();
    expect(h.backlog.available).toBe(false);
    expect(h.backlog.error).toContain('down');
    expect(h.delivery_attempts.available).toBe(false);
  });
});
