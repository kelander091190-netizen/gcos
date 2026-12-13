import { describe, expect, it, vi } from 'vitest';
import { PostgresFeatureFlagRepository } from './postgres-feature-flag.repository';
import { resolveFeatureFlagRepository } from './resolve-feature-flag-repository';
import { InMemoryFeatureFlagRepository } from './feature-flag.memory-repository';
import type { FlagAtomicChange } from './feature-flag.types';
import { newUlid } from '@gcos/shared';

type Query = { sql: string; params?: unknown[] };

function fakePool(opts: { flagRows?: unknown[]; scopeRows?: unknown[]; eventRows?: unknown[]; claimRows?: unknown[] } = {}) {
  const calls: Query[] = [];
  const client = {
    query: vi.fn(async (sql: string, params?: unknown[]) => {
      calls.push({ sql, params });
      if (sql.includes('FOR UPDATE')) return { rowCount: opts.claimRows?.length ?? 1, rows: opts.claimRows ?? [{ version: 1 }] };
      if (sql.includes('FROM public.platform_feature_flag_scope')) return { rowCount: (opts.scopeRows ?? []).length, rows: opts.scopeRows ?? [] };
      if (sql.includes('FROM public.platform_feature_flag_event')) return { rowCount: (opts.eventRows ?? []).length, rows: opts.eventRows ?? [] };
      if (sql.includes('FROM public.platform_feature_flag')) return { rowCount: (opts.flagRows ?? []).length, rows: opts.flagRows ?? [] };
      if (sql.includes('ON CONFLICT')) return { rowCount: 1, rows: [{ id: newUlid() }] };
      return { rowCount: 1, rows: [] };
    }),
    release: vi.fn(),
  };
  const pool = { connect: vi.fn(async () => client), query: vi.fn() };
  return { pool: pool as never, calls, client };
}

const NOW = '2026-12-13T00:00:00.000Z';
const FLAG = {
  id: newUlid(), key: 'checkout.kill', description: 'kill', module: 'CHECKOUT' as const,
  kind: 'KILL_SWITCH' as const, defaultEnabled: false, state: 'DRAFT' as const, version: 1,
  effectiveFrom: null, expiresAt: null, createdAt: NOW, updatedAt: NOW,
  createdBy: 'a', updatedBy: 'a', submittedBy: null, approvedBy: null, approvedRole: null,
  approvedAt: null, scopes: [],
};
const CHANGE: FlagAtomicChange = {
  flag: FLAG, expectedVersion: 0, created: true,
  event: {
    id: newUlid(), flagId: FLAG.id, flagVersion: 1, event: 'CREATE',
    fromState: 'DRAFT', toState: 'DRAFT', actorId: 'a', actorRole: 'PLATFORM_OWNER',
    approverId: null, approverRole: null, reason: 'init', evidenceRef: null,
    requestId: newUlid(), occurredAt: NOW,
  },
  audit: {
    id: newUlid(), actorScope: 'PLATFORM', actorId: 'a', actorRole: 'PLATFORM_OWNER',
    action: 'CREATE', target: 'feature-flag:checkout.kill', reason: 'init',
    result: 'CREATE', requestId: null, createdAt: NOW,
  },
};

describe('WG32-06 PostgresFeatureFlagRepository', () => {
  it('is durable and sets fail-closed platform GUCs on read', async () => {
    const { pool, calls } = fakePool();
    const repo = new PostgresFeatureFlagRepository(pool);
    expect(repo.isDurable()).toBe(true);
    await repo.findByKey('checkout.kill');
    const sqls = calls.map((c) => c.sql.replace(/\s+/g, ' '));
    expect(sqls.some((s) => s.includes("set_config('app.platform_ops_scope', '1', true)"))).toBe(true);
    expect(sqls.some((s) => s.includes('BEGIN'))).toBe(true);
    expect(sqls.some((s) => s.startsWith('COMMIT'))).toBe(true);
  });

  it('commit() writes flag + event + audit in ONE transaction', async () => {
    const { pool, calls, client } = fakePool();
    const repo = new PostgresFeatureFlagRepository(pool);
    const result = await repo.commit(CHANGE);
    expect(result.committed).toBe(true);
    const stmts = calls.map((c) => c.sql.replace(/\s+/g, ' ').trim());
    expect(stmts.filter((s) => s === 'BEGIN')).toHaveLength(1);
    expect(stmts.filter((s) => s.startsWith('COMMIT'))).toHaveLength(1);
    expect(stmts.some((s) => s.includes('INSERT INTO public.platform_feature_flag'))).toBe(true);
    expect(stmts.some((s) => s.includes('INSERT INTO public.platform_feature_flag_event'))).toBe(true);
    expect(stmts.some((s) => s.includes('INSERT INTO public.ops_audit_entry'))).toBe(true);
    expect(client.release).toHaveBeenCalledTimes(1);
  });

  it('commit() reports conflict and rolls back when optimistic lock fails', async () => {
    const { pool, calls } = fakePool({ claimRows: [] });
    const repo = new PostgresFeatureFlagRepository(pool);
    const result = await repo.commit({ ...CHANGE, created: false, expectedVersion: 9 });
    expect(result).toMatchObject({ committed: false, conflict: true, flag: null });
    expect(calls.map((c) => c.sql).some((s) => s.startsWith('ROLLBACK'))).toBe(true);
  });
});

describe('WG32-06 feature flag repository factory', () => {
  const memory = new InMemoryFeatureFlagRepository();
  const durable = new PostgresFeatureFlagRepository(fakePool().pool);

  it('defaults to memory in memory mode', () => {
    expect(resolveFeatureFlagRepository('memory', memory, durable)).toBe(memory);
  });

  it('requires a durable adapter in postgres mode and fails closed otherwise', () => {
    expect(resolveFeatureFlagRepository('postgres', memory, durable)).toBe(durable);
    expect(() => resolveFeatureFlagRepository('postgres', memory, null)).toThrow('FLAG_PERSISTENCE_UNAVAILABLE');
  });

  it('rejects an invalid mode', () => {
    expect(() => resolveFeatureFlagRepository('bad' as never, memory, durable)).toThrow('OPS_PERSISTENCE_MODE_INVALID');
  });
});
