import { describe, expect, it } from 'vitest';
import { PostgresOutboxWriter } from '../adapters/postgres-outbox-writer';
import { withTenant } from '../../db/database.module';
import type { NotificationEnqueueInput } from '../ops.types';

const INPUT: NotificationEnqueueInput = {
  dedupeKey: 'phase6:outbox:dedupe:1',
  scope: 'PLATFORM',
  principalId: 'PLATFORM_SUPPORT',
  type: 'PHASE6_TEST',
  title: 'Phase 6 outbox test',
  body: 'internal only',
  sourceId: 'case-1',
};

const ROW = {
  id: '01JTEST0000000000000000000',
  dedupe_key: INPUT.dedupeKey,
  scope: INPUT.scope,
  principal_id: INPUT.principalId,
  type: INPUT.type,
  title: INPUT.title,
  body: INPUT.body,
  source_id: INPUT.sourceId,
  status: 'PENDING',
  attempts: 0,
  last_error: null,
  created_at: new Date('2026-12-06T00:00:00.000Z'),
  updated_at: new Date('2026-12-06T00:00:00.000Z'),
};

class FakeQueryable {
  readonly calls: Array<{ sql: string; params?: unknown[] }> = [];
  constructor(private readonly responses: Array<{ rowCount?: number; rows?: unknown[] }>) {}
  async query(sql: string, params?: unknown[]) {
    this.calls.push({ sql, params });
    return this.responses.shift() ?? { rowCount: 0, rows: [] };
  }
}

describe('Phase 6 PostgreSQL outbox writer', () => {
  it('inserts through the caller client without lifecycle UPDATE', async () => {
    const client = new FakeQueryable([{ rowCount: 1, rows: [ROW] }]);
    const writer = new PostgresOutboxWriter({ query: client.query } as never);
    const entry = await writer.enqueueInTransaction(client as never, INPUT);
    expect(entry.dedupeKey).toBe(INPUT.dedupeKey);
    expect(entry.status).toBe('PENDING');
    expect(client.calls).toHaveLength(1);
    expect(client.calls[0].sql).toContain('INSERT INTO public.ops_outbox_entry');
    expect(client.calls[0].sql).not.toMatch(/UPDATE|DELETE/);
    expect(String(client.calls[0].params?.[0])).toMatch(/^[0-9A-HJKMNP-TV-Z]{26}$/);
  });

  it('resolves an existing row on dedupe conflict', async () => {
    const client = new FakeQueryable([
      { rowCount: 0, rows: [] },
      { rowCount: 1, rows: [ROW] },
    ]);
    const writer = new PostgresOutboxWriter({ query: client.query } as never);
    const entry = await writer.enqueueInTransaction(client as never, INPUT);
    expect(entry.id).toBe(ROW.id);
    expect(client.calls).toHaveLength(2);
    expect(client.calls[1].sql).toContain('WHERE dedupe_key = $1');
  });

  it('rolls back outbox insert when the business callback throws in the same transaction', async () => {
    const calls: string[] = [];
    const client = {
      query: async (sql: string) => {
        calls.push(sql.replace(/\s+/g, ' ').trim());
        if (sql.includes('INSERT INTO public.ops_outbox_entry')) {
          return { rowCount: 1, rows: [ROW] };
        }
        return { rowCount: 0, rows: [] };
      },
      release: () => undefined,
    };
    const pool = { connect: async () => client } as never;
    const writer = new PostgresOutboxWriter(pool);
    await expect(
      withTenant(pool, { tenantId: '01JTEST0000000000000000001' }, async (tx) => {
        await writer.enqueueInTransaction(tx, INPUT);
        throw new Error('BUSINESS_WRITE_FAILED');
      }),
    ).rejects.toThrow('BUSINESS_WRITE_FAILED');
    expect(calls.some((sql) => sql.startsWith('BEGIN'))).toBe(true);
    expect(calls.some((sql) => sql.startsWith('ROLLBACK'))).toBe(true);
    expect(calls.some((sql) => sql.startsWith('COMMIT'))).toBe(false);
  });
});
