import { describe, expect, it, vi } from 'vitest';
import {
  PostgresOpsStore,
  type AtomicDisputeInput,
  type AtomicTicketInput,
} from './postgres-ops-store';

const DISPUTE: AtomicDisputeInput = {
  actor: { scope: 'BUYER', id: 'guest_01J00000000000000000000001', role: 'BUYER' },
  buyerRef: 'guest_01J00000000000000000000001',
  orderNo: 'GC-20260101-ABC12345',
  reason: '订单商品未交付',
  requestId: 'req-phase7-atomic',
};

const TICKET: AtomicTicketInput = {
  ownerScope: 'BUYER',
  ownerId: 'guest_01J00000000000000000000001',
  tenantId: null,
  subject: '无法访问订单',
  body: '买家工单',
  actor: DISPUTE.actor,
  requestId: 'req-phase7-atomic',
};

type Call = { sql: string; params?: unknown[] };

interface FakeClientOptions {
  /** SQL fragment that triggers a query error. */
  failOn?: string;
  /** Skip returning rows for the outbox INSERT so the dedupe SELECT is used. */
  outboxConflict?: boolean;
  id?: string;
}

const OUTBOX_ROW = {
  id: '01JTEST0000000000000000000',
  dedupe_key: 'dispute:created',
  scope: 'PLATFORM',
  principal_id: 'PLATFORM_SUPPORT',
  type: 'DISPUTE_CREATED',
  title: 't',
  body: 'b',
  source_id: null,
  status: 'PENDING',
  attempts: 0,
  last_error: null,
  created_at: new Date('2026-12-06T00:00:00.000Z'),
  updated_at: new Date('2026-12-06T00:00:00.000Z'),
};

function fakeClient(options: FakeClientOptions = {}) {
  const calls: Call[] = [];
  const client = {
    calls,
    query: vi.fn(async (sql: string, params?: unknown[]) => {
      calls.push({ sql, params });
      if (options.failOn && sql.includes(options.failOn)) {
        throw new Error(`INJECTED_FAILURE:${options.failOn}`);
      }
      if (sql.includes('INSERT INTO public.ops_outbox_entry')) {
        if (options.outboxConflict) return { rowCount: 0, rows: [] };
        return { rowCount: 1, rows: [{ ...OUTBOX_ROW, id: options.id ?? OUTBOX_ROW.id }] };
      }
      if (sql.includes('FROM public.ops_outbox_entry')) {
        return { rowCount: 1, rows: [OUTBOX_ROW] };
      }
      if (sql.startsWith('SELECT id, order_no')) {
        return {
          rowCount: 1,
          rows: [{ id: options.id ?? 'opsdisp-fake', order_no: DISPUTE.orderNo }],
        };
      }
      if (sql.startsWith('SELECT id, owner_scope')) {
        return { rowCount: 1, rows: [{ id: options.id ?? 'opstkt-fake', owner_scope: 'BUYER' }] };
      }
      return { rowCount: 1, rows: [] };
    }),
    release: vi.fn(),
  };
  return client;
}

function storeWith(client: ReturnType<typeof fakeClient>): PostgresOpsStore {
  return new PostgresOpsStore({ connect: async () => client } as never);
}

function sqlOf(calls: Call[]): string[] {
  return calls.map((c) => c.sql.replace(/\s+/g, ' ').trim());
}

describe('Phase 7 PostgresOpsStore atomic path', () => {
  it('writes dispute + audit + outbox on ONE client and commits exactly once', async () => {
    const client = fakeClient();
    const result = await storeWith(client).createDispute(DISPUTE);
    const sql = sqlOf(client.calls);

    expect(result.committed).toBe(true);
    expect(result.replayed).toBe(false);
    expect(client.release).toHaveBeenCalledTimes(1);
    expect(sql.filter((s) => s === 'BEGIN')).toHaveLength(1);
    expect(sql.filter((s) => s.startsWith('COMMIT'))).toHaveLength(1);
    expect(sql.some((s) => s.startsWith('ROLLBACK'))).toBe(false);
    expect(sql.some((s) => s.includes('INSERT INTO public.ops_dispute'))).toBe(true);
    expect(sql.some((s) => s.includes('INSERT INTO public.ops_audit_entry'))).toBe(true);
    expect(sql.some((s) => s.includes('INSERT INTO public.ops_outbox_entry'))).toBe(true);

    const beginIndex = sql.findIndex((s) => s === 'BEGIN');
    const commitIndex = sql.findIndex((s) => s.startsWith('COMMIT'));
    expect(beginIndex).toBeLessThan(commitIndex);
    expect(commitIndex).toBe(sql.length - 1);
  });

  it('rolls back the entire transaction when the outbox insert fails', async () => {
    const client = fakeClient({ failOn: 'INSERT INTO public.ops_outbox_entry' });
    await expect(storeWith(client).createDispute(DISPUTE)).rejects.toThrow(
      'INJECTED_FAILURE:INSERT INTO public.ops_outbox_entry',
    );
    const sql = sqlOf(client.calls);
    expect(sql.some((s) => s.startsWith('ROLLBACK'))).toBe(true);
    expect(sql.some((s) => s.startsWith('COMMIT'))).toBe(false);
    expect(client.release).toHaveBeenCalledTimes(1);
  });

  it('rolls back the entire transaction when the business INSERT fails', async () => {
    const client = fakeClient({ failOn: 'INSERT INTO public.ops_dispute' });
    await expect(storeWith(client).createDispute(DISPUTE)).rejects.toThrow(
      'INJECTED_FAILURE:INSERT INTO public.ops_dispute',
    );
    const sql = sqlOf(client.calls);
    expect(sql.some((s) => s.includes('INSERT INTO public.ops_outbox_entry'))).toBe(false);
    expect(sql.some((s) => s.startsWith('ROLLBACK'))).toBe(true);
    expect(sql.some((s) => s.startsWith('COMMIT'))).toBe(false);
  });

  it('resolves an outbox dedupe conflict inside the SAME transaction', async () => {
    const client = fakeClient({ outboxConflict: true });
    const result = await storeWith(client).createDispute(DISPUTE);
    const sql = sqlOf(client.calls);
    expect(result.outbox!.id).toBe(OUTBOX_ROW.id);
    expect(sql.some((s) => s.includes('WHERE dedupe_key = $1'))).toBe(true);
    expect(sql.filter((s) => s.startsWith('COMMIT'))).toHaveLength(1);
  });

  it('creates a ticket + audit + outbox atomically', async () => {
    const client = fakeClient();
    const result = await storeWith(client).createTicket(TICKET);
    const sql = sqlOf(client.calls);
    expect(result.committed).toBe(true);
    expect(result.replayed).toBe(false);
    expect(sql.some((s) => s.includes('INSERT INTO public.ops_ticket'))).toBe(true);
    expect(sql.some((s) => s.includes('INSERT INTO public.ops_audit_entry'))).toBe(true);
    expect(sql.some((s) => s.includes('INSERT INTO public.ops_outbox_entry'))).toBe(true);
    expect(sql.filter((s) => s.startsWith('COMMIT'))).toHaveLength(1);
  });

  it('shadow projection runs the full sequence but NEVER commits', async () => {
    const client = fakeClient();
    const result = await storeWith(client).projectDispute(DISPUTE);
    const sql = sqlOf(client.calls);
    expect(result.wouldSucceed).toBe(true);
    expect(sql.some((s) => s.includes('INSERT INTO public.ops_dispute'))).toBe(true);
    expect(sql.some((s) => s.includes('INSERT INTO public.ops_outbox_entry'))).toBe(true);
    expect(sql.some((s) => s.startsWith('ROLLBACK'))).toBe(true);
    expect(sql.some((s) => s.startsWith('COMMIT'))).toBe(false);
  });

  it('shadow projection fails closed and releases the client', async () => {
    const client = fakeClient({ failOn: 'INSERT INTO public.ops_audit_entry' });
    await expect(storeWith(client).projectDispute(DISPUTE)).rejects.toThrow('INJECTED_FAILURE');
    const sql = sqlOf(client.calls);
    expect(sql.some((s) => s.startsWith('ROLLBACK'))).toBe(true);
    expect(sql.some((s) => s.startsWith('COMMIT'))).toBe(false);
    expect(client.release).toHaveBeenCalledTimes(1);
  });
});
