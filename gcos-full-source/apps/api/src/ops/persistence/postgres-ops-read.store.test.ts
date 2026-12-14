import { describe, expect, it, vi } from 'vitest';
import {
  InMemoryOpsReadStore,
  PostgresOpsReadStore,
  resolveOpsReadStore,
  type OpsReadStorePort,
} from './postgres-ops-read.store';

const TENANT = '01J00000000000000000000001';
const BUYER = 'guest_01J00000000000000000000002';

type Call = { sql: string; params?: unknown[] };

function fakePool(rowsByMarker: Record<string, unknown[]> = {}) {
  const calls: Call[] = [];
  const query = vi.fn(async (sql: string, params?: unknown[]) => {
    calls.push({ sql, params });
    const marker = Object.keys(rowsByMarker).find((key) => sql.includes(key));
    return {
      rowCount: rowsByMarker[marker ?? '']?.length ?? 0,
      rows: rowsByMarker[marker ?? ''] ?? [],
    };
  });
  return { calls, query, pool: { query } as never };
}

const DISPUTE_ROW = {
  id: 'opsdisp-1',
  orderNo: 'GC-20261201-ABC12345',
  tenantId: TENANT,
  buyerRef: BUYER,
  status: 'OPEN',
  reason: '未交付',
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
};

describe('Phase 13 Ops read-store mode routing', () => {
  const memory = { mode: 'memory' } as OpsReadStorePort;
  const postgres = { mode: 'postgres' } as OpsReadStorePort;

  it('memory and shadow keep the in-memory read authority', () => {
    expect(resolveOpsReadStore('memory', memory, postgres)).toBe(memory);
    expect(resolveOpsReadStore('shadow', memory, postgres)).toBe(memory);
  });

  it('postgres is the only mode that binds the PG read store', () => {
    expect(resolveOpsReadStore('postgres', memory, postgres)).toBe(postgres);
  });

  it('invalid runtime mode is rejected by the existing fail-closed parser', async () => {
    const { readOpsPersistenceMode } = await import('./ops-persistence-mode');
    expect(() => readOpsPersistenceMode({ OPS_PERSISTENCE_MODE: 'shadow' })).not.toThrow();
    expect(() => readOpsPersistenceMode({ OPS_PERSISTENCE_MODE: 'bogus' })).toThrow(
      'OPS_PERSISTENCE_MODE_INVALID',
    );
  });
});

describe('PostgresOpsReadStore (read-only)', () => {
  it('parameterizes dispute list/detail by tenant and buyer, never interpolates', async () => {
    const { calls, pool } = fakePool({ 'FROM public.ops_dispute': [DISPUTE_ROW] });
    const store = new PostgresOpsReadStore(pool);
    const rows = await store.listDisputes({ tenantId: TENANT, buyerRef: BUYER, limit: 25 });

    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ id: 'opsdisp-1', orderNo: DISPUTE_ROW.orderNo });
    expect(calls[0].sql).toContain('tenant_id = $1');
    expect(calls[0].sql).toContain('buyer_ref = $2');
    expect(calls[0].params?.slice(0, 2)).toEqual([TENANT, BUYER]);
    expect(calls[0].sql).not.toContain(TENANT);

    await store.findDispute('opsdisp-1');
    expect(calls[1].sql).toContain('WHERE id = $1');
    expect(calls[1].params).toEqual(['opsdisp-1']);
  });

  it('fails closed when no scope filter is supplied', async () => {
    const { calls, pool } = fakePool();
    const store = new PostgresOpsReadStore(pool);
    expect(await store.listDisputes({})).toEqual([]);
    expect(await store.listTickets({})).toEqual([]);
    expect(await store.listNotifications({ scope: 'PLATFORM' })).toEqual([]);
    expect(calls).toHaveLength(0);
  });

  it('P15: hydrates ticket views with scope filters and append-only replies', async () => {
    const ticketId = 'opstkt-p15-0000000000001';
    const stamp = '2026-12-07T00:00:00.000Z';
    const row = {
      id: ticketId,
      ownerScope: 'MERCHANT',
      ownerId: TENANT,
      tenantId: TENANT,
      subject: 'P15 持久化验证',
      status: 'OPEN',
      createdAt: stamp,
      updatedAt: stamp,
    };
    const { calls, pool } = fakePool({
      'WHERE id = $1': [row],
      'WHERE id IN': [
        {
          id: ticketId,
          owner_scope: 'MERCHANT',
          subject: row.subject,
          body: 'P15 工单正文',
          status: 'OPEN',
          assignee_id: null,
          created_at: stamp,
          updated_at: stamp,
        },
      ],
      ops_ticket_reply: [
        {
          id: 'opsreply-1',
          ticket_id: ticketId,
          author_scope: 'MERCHANT',
          body: 'P15 回复',
          created_at: stamp,
        },
      ],
    });
    const store = new PostgresOpsReadStore(pool);
    const view = await store.findTicketView(ticketId, {
      ownerScope: 'MERCHANT',
      ownerId: TENANT,
      tenantId: TENANT,
    });

    expect(view).not.toBeNull();
    expect(view?.body).toBe('P15 工单正文');
    expect(view?.replies).toEqual([
      { id: 'opsreply-1', authorScope: 'MERCHANT', body: 'P15 回复', createdAt: stamp },
    ]);
    expect(calls[0].sql).toContain('owner_scope = $2');
    expect(calls[0].sql).toContain('owner_id = $3');
    expect(calls[0].sql).toContain('tenant_id = $4');
    expect(calls[0].params?.slice(0, 4)).toEqual([ticketId, 'MERCHANT', TENANT, TENANT]);
    expect(calls.every((c) => !/\b(INSERT|UPDATE|DELETE)\b/.test(c.sql.toUpperCase()))).toBe(true);
  });

  it('scopes notification reads to an owner, and reports outbox status counts', async () => {
    const { calls, pool } = fakePool({
      'FROM public.ops_notification': [
        {
          id: 'n1',
          scope: 'PLATFORM',
          principalId: 'PLATFORM_SUPPORT',
          type: 'T',
          title: 't',
          sourceId: null,
          readAt: null,
          createdAt: '2026-12-01T00:00:00.000Z',
        },
      ],
      'GROUP BY last_error': [{ reason: 'NOOP', count: 2 }],
      'FROM public.ops_outbox_entry': [{ status: 'PENDING', reason: null }],
      'GROUP BY status': [{ status: 'OPEN' }],
      'FROM public.ops_dispute': [{ status: 'OPEN' }],
      'FROM public.ops_ticket': [{ status: 'OPEN' }],
    });
    const store = new PostgresOpsReadStore(pool);
    const notifications = await store.listNotifications({
      scope: 'PLATFORM',
      principalId: 'PLATFORM_SUPPORT',
    });
    expect(notifications).toHaveLength(1);
    expect(calls[0].params).toEqual(['PLATFORM', 'PLATFORM_SUPPORT', 100]);

    const snapshot = await store.snapshot();
    expect(snapshot.outbox).toEqual({ PENDING: 1 });
    expect(snapshot.disputes).toEqual({ OPEN: 1 });
    expect(snapshot.lastErrorReasons).toEqual([{ reason: 'NOOP', count: 2 }]);

    const allSql = calls.map((c) => c.sql.toUpperCase()).join('\n');
    expect(allSql).not.toMatch(/\b(INSERT|UPDATE|DELETE)\b/);
  });
});

describe('InMemoryOpsReadStore routing target', () => {
  it('never fabricates a persisted read model', () => {
    const memory = new InMemoryOpsReadStore(
      { list: () => [], findById: () => null } as never,
      { list: () => [], findById: () => null } as never,
      { list: () => [], findOwned: () => null } as never,
      { list: () => [] } as never,
    );
    expect(memory.mode).toBe('memory');
  });
});
