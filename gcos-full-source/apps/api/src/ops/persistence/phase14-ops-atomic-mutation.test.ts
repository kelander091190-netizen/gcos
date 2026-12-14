import { describe, expect, it, vi } from 'vitest';
import { PostgresOpsStore, type AtomicMutationInput } from './postgres-ops-store';
import { OpsDomainError } from '../ops.errors';

/**
 * Phase 14 P0-A: unit tests for the six atomic non-create Ops mutations.
 * Each mutation must run business write + audit (+ optional outbox) on ONE
 * PoolClient transaction, be idempotent by claim key, and roll back on error.
 * Uses a fake client (no live DB); DB-level idempotency is additionally
 * verified by the 0040 migration and the isolated PG16 lifecycle evidence.
 */

type Call = { sql: string; params?: unknown[] };

interface FakeOptions {
  failOn?: string;
  /** idempotency claim loses the INSERT and returns a prior result_ref. */
  replay?: { resultRef: string; requestHash: string };
  /** row payload returned for the FOR UPDATE business SELECT. */
  businessRow?: Record<string, unknown>;
  /** row payload returned for the notification ownership SELECT. */
  notificationRow?: Record<string, unknown>;
  /** row payload returned for UPDATE ... RETURNING status. */
  returningRow?: Record<string, unknown>;
}

const BUYER = { scope: 'BUYER' as const, id: 'guest_01J00000000000000000000001', role: 'BUYER' };
const PLATFORM = {
  scope: 'PLATFORM' as const,
  id: 'plat_01J00000000000000000000002',
  role: 'ADMIN',
};
const TARGET = '01J00000000000000000000009';

function fakeClient(options: FakeOptions = {}) {
  const calls: Call[] = [];
  const client = {
    calls,
    query: vi.fn(async (sql: string, params?: unknown[]) => {
      calls.push({ sql, params });
      if (options.failOn && sql.includes(options.failOn)) {
        throw new Error(`INJECTED_FAILURE:${options.failOn}`);
      }
      if (sql.includes('INSERT INTO public.ops_idempotency_request')) {
        if (options.replay) return { rowCount: 0, rows: [] };
        return { rowCount: 1, rows: [] };
      }
      if (sql.includes('SELECT result_ref, request_hash FROM public.ops_idempotency_request')) {
        if (options.replay) {
          return {
            rowCount: 1,
            rows: [
              { result_ref: options.replay.resultRef, request_hash: options.replay.requestHash },
            ],
          };
        }
        return { rowCount: 0, rows: [] };
      }
      if (sql.includes('FOR UPDATE')) {
        if (sql.includes('ops_notification') && options.notificationRow) {
          return { rowCount: 1, rows: [options.notificationRow] };
        }
        if (options.businessRow) return { rowCount: 1, rows: [options.businessRow] };
        return { rowCount: 1, rows: [] };
      }
      if (sql.includes('RETURNING status') && options.returningRow) {
        return { rowCount: 1, rows: [options.returningRow] };
      }
      if (sql.includes('INSERT INTO public.ops_outbox_entry')) {
        return {
          rowCount: 1,
          rows: [
            {
              id: '01JOUTBOX0000000000000000000',
              dedupe_key: 'ticket:reopened',
              scope: 'PLATFORM',
              principal_id: 'PLATFORM_SUPPORT',
              type: 'TICKET_REOPENED',
              title: 't',
              body: 'b',
              source_id: null,
              status: 'PENDING',
              attempts: 0,
              last_error: null,
              created_at: new Date('2026-12-07T00:00:00.000Z'),
              updated_at: new Date('2026-12-07T00:00:00.000Z'),
            },
          ],
        };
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

const BASE: AtomicMutationInput = {
  operation: 'DISPUTE_EVIDENCE_APPEND',
  actor: BUYER,
  tenantId: null,
  targetId: TARGET,
  idempotencyKey: 'req-p14-evidence-1',
  content: 'proof-of-delivery-failure',
};

function expectAtomic(sql: string[]) {
  expect(sql.filter((s) => s === 'BEGIN')).toHaveLength(1);
  expect(sql.filter((s) => s.startsWith('COMMIT'))).toHaveLength(1);
  expect(sql.some((s) => s.startsWith('ROLLBACK'))).toBe(false);
  expect(sql.some((s) => s.includes('INSERT INTO public.ops_audit_entry'))).toBe(true);
  const begin = sql.indexOf('BEGIN');
  const commit = sql.findIndex((s) => s.startsWith('COMMIT'));
  expect(begin).toBeLessThan(commit);
  expect(commit).toBe(sql.length - 1);
}

describe('Phase 14 P0-A atomic non-create Ops mutations', () => {
  it('appendDisputeEvidence writes evidence + audit in one transaction', async () => {
    const client = fakeClient({ businessRow: { id: TARGET, status: 'EVIDENCE_REQUESTED' } });
    const result = await storeWith(client).appendDisputeEvidence(BASE);
    const sql = sqlOf(client.calls);
    expect(result.committed).toBe(true);
    expect(result.replayed).toBe(false);
    expect(result.status).toBe('EVIDENCE_REQUESTED');
    expect(sql.some((s) => s.includes('INSERT INTO public.ops_dispute_evidence'))).toBe(true);
    expect(sql.some((s) => s.includes('sha256'))).toBe(true);
    expectAtomic(sql);
    expect(client.release).toHaveBeenCalledTimes(1);
  });

  it('appendDisputeEvidence rejects a terminal dispute state', async () => {
    const client = fakeClient({ businessRow: { id: TARGET, status: 'RESOLVED_BUYER' } });
    await expect(storeWith(client).appendDisputeEvidence(BASE)).rejects.toBeInstanceOf(
      OpsDomainError,
    );
    expect(sqlOf(client.calls).some((s) => s.startsWith('ROLLBACK'))).toBe(true);
  });

  it('replyTicket enforces ownership and writes reply + status in one transaction', async () => {
    const client = fakeClient({
      businessRow: { id: TARGET, status: 'OPEN', owner_scope: 'BUYER', owner_id: BUYER.id },
    });
    const result = await storeWith(client).replyTicket({
      ...BASE,
      operation: 'TICKET_REPLY',
      actor: PLATFORM,
      body: 'we are looking into it',
    });
    const sql = sqlOf(client.calls);
    expect(result.committed).toBe(true);
    expect(result.status).toBe('WAITING_CUSTOMER');
    expect(sql.some((s) => s.includes('INSERT INTO public.ops_ticket_reply'))).toBe(true);
    expectAtomic(sql);
  });

  it('replyTicket blocks a non-owner non-platform actor', async () => {
    const client = fakeClient({
      businessRow: {
        id: TARGET,
        status: 'OPEN',
        owner_scope: 'MERCHANT',
        owner_id: 'someone-else',
      },
    });
    await expect(
      storeWith(client).replyTicket({ ...BASE, operation: 'TICKET_REPLY', actor: BUYER }),
    ).rejects.toBeInstanceOf(OpsDomainError);
    expect(sqlOf(client.calls).some((s) => s.startsWith('ROLLBACK'))).toBe(true);
  });

  it('reopenTicket writes REOPEN + audit + optional outbox in one transaction', async () => {
    const client = fakeClient({
      businessRow: { id: TARGET, status: 'RESOLVED', owner_id: BUYER.id },
    });
    const result = await storeWith(client).reopenTicket({
      ...BASE,
      operation: 'TICKET_REOPEN',
      notification: {
        dedupeKey: `ticket:${TARGET}:reopened`,
        scope: 'PLATFORM',
        principalId: 'PLATFORM_SUPPORT',
        type: 'TICKET_REOPENED',
        title: 'ticket reopened',
        body: 'reopened by owner',
        sourceId: TARGET,
      },
    });
    const sql = sqlOf(client.calls);
    expect(result.committed).toBe(true);
    expect(result.status).toBe('REOPEN');
    expect(sql.some((s) => s.includes("status='REOPEN'"))).toBe(true);
    expect(result.outbox).not.toBeNull();
    expectAtomic(sql);
  });

  it('markNotificationRead enforces notification ownership', async () => {
    const client = fakeClient({
      notificationRow: { scope: 'BUYER', principal_id: BUYER.id },
    });
    const result = await storeWith(client).markNotificationRead({
      ...BASE,
      operation: 'NOTIFICATION_READ',
    });
    const sql = sqlOf(client.calls);
    expect(result.committed).toBe(true);
    expect(result.status).toBe('READ');
    expect(sql.some((s) => s.includes('read_at=now()'))).toBe(true);
    expectAtomic(sql);
  });

  it('markNotificationRead blocks a foreign notification', async () => {
    const client = fakeClient({
      notificationRow: { scope: 'BUYER', principal_id: 'someone-else' },
    });
    await expect(
      storeWith(client).markNotificationRead({ ...BASE, operation: 'NOTIFICATION_READ' }),
    ).rejects.toBeInstanceOf(OpsDomainError);
  });

  it('transitionDispute requires an explicit target status', async () => {
    const client = fakeClient();
    await expect(
      storeWith(client).transitionDispute({ ...BASE, operation: 'DISPUTE_STATUS' }),
    ).rejects.toBeInstanceOf(OpsDomainError);
  });

  it('transitionDispute records resolution metadata for terminal states', async () => {
    const client = fakeClient({ returningRow: { status: 'RESOLVED_MERCHANT' } });
    const result = await storeWith(client).transitionDispute({
      ...BASE,
      operation: 'DISPUTE_STATUS',
      nextStatus: 'RESOLVED_MERCHANT',
      reason: 'merchant provided proof',
      actor: PLATFORM,
    });
    const sql = sqlOf(client.calls);
    expect(result.committed).toBe(true);
    expect(result.status).toBe('RESOLVED_MERCHANT');
    expect(sql.some((s) => s.includes('resolution_reason'))).toBe(true);
    expectAtomic(sql);
  });

  it('transitionTicket performs a guarded status transition', async () => {
    const client = fakeClient({ returningRow: { status: 'IN_PROGRESS' } });
    const result = await storeWith(client).transitionTicket({
      ...BASE,
      operation: 'TICKET_STATUS',
      nextStatus: 'IN_PROGRESS',
    });
    expect(result.committed).toBe(true);
    expect(result.status).toBe('IN_PROGRESS');
    expectAtomic(sqlOf(client.calls));
  });

  it('replays an idempotent mutation without a second business write', async () => {
    // Canonical hash must match for a replay; recompute it from the same payload.
    const client = fakeClient({ businessRow: { id: TARGET, status: 'OPEN' } });
    const store = storeWith(client);
    // First call to learn the canonical request_hash used by claimIdempotency.
    const first = await store.appendDisputeEvidence(BASE);
    expect(first.replayed).toBe(false);
    const claimInsert = client.calls.find((c) =>
      c.sql.includes('INSERT INTO public.ops_idempotency_request'),
    );
    // INSERT params = [newUlid(), ...claimParams(5), tenantId, requestHash, resultRef]
    // so requestHash is at index 7.
    const requestHash = String(claimInsert?.params?.[7] ?? '');
    expect(requestHash).toMatch(/^[0-9a-f]{64}$/);

    const replayClient = fakeClient({
      replay: { resultRef: TARGET, requestHash },
      businessRow: { id: TARGET, status: 'OPEN' },
    });
    const replay = await storeWith(replayClient).appendDisputeEvidence(BASE);
    const sql = sqlOf(replayClient.calls);
    expect(replay.replayed).toBe(true);
    expect(replay.committed).toBe(false);
    expect(sql.some((s) => s.includes('INSERT INTO public.ops_dispute_evidence'))).toBe(false);
    expect(sql.some((s) => s.includes('INSERT INTO public.ops_audit_entry'))).toBe(false);
    expect(sql.some((s) => s.startsWith('ROLLBACK'))).toBe(true);
    expect(sql.some((s) => s.startsWith('COMMIT'))).toBe(false);
  });

  it('rolls back the full transaction when the audit insert fails', async () => {
    const client = fakeClient({
      businessRow: { id: TARGET, status: 'OPEN' },
      failOn: 'INSERT INTO public.ops_audit_entry',
    });
    await expect(storeWith(client).appendDisputeEvidence(BASE)).rejects.toThrow(
      'INJECTED_FAILURE:INSERT INTO public.ops_audit_entry',
    );
    const sql = sqlOf(client.calls);
    expect(sql.some((s) => s.startsWith('ROLLBACK'))).toBe(true);
    expect(sql.some((s) => s.startsWith('COMMIT'))).toBe(false);
    expect(client.release).toHaveBeenCalledTimes(1);
  });
});
