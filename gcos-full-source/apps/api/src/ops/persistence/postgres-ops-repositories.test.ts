import { describe, expect, it, vi } from 'vitest';
import { newUlid } from '@gcos/shared';
import {
  PostgresDisputeRepository,
  PostgresNotificationRepository,
  PostgresOpsAuditRepository,
  PostgresOpsRepositoryBundle,
  PostgresPlatformAdminRepository,
  PostgresTicketRepository,
} from './postgres-ops-repositories';
import type {
  Dispute,
  OpsAuditEntry,
  PlatformUser,
  SupportTicket,
  UserNotification,
} from '../ops.types';

type Query = { sql: string; params?: unknown[] };

function fakePool(options: { rows?: unknown[] } = {}) {
  const calls: Query[] = [];
  const client = {
    query: vi.fn(async (sql: string, params?: unknown[]) => {
      calls.push({ sql, params });
      return { rowCount: 1, rows: options.rows ?? [] };
    }),
    release: vi.fn(),
  };
  const pool = {
    query: vi.fn(async (sql: string, params?: unknown[]) => {
      calls.push({ sql, params });
      return { rowCount: 1, rows: options.rows ?? [] };
    }),
    connect: vi.fn(async () => client),
  };
  return { pool: pool as never, calls, client };
}

const NOW = '2026-12-13T00:00:00.000Z';
const DISPUTE: Dispute = {
  id: 'opsdisp_1', orderNo: 'GC-20260101-ABC12345', tenantId: null,
  buyerRef: 'guest_01J00000000000000000000001', reason: '未交付', status: 'OPEN',
  evidence: [], resolutionReason: null, resolvedBy: null, createdAt: NOW, updatedAt: NOW,
};
const TICKET: SupportTicket = {
  id: 'opstkt_1', ownerScope: 'BUYER', ownerId: 'guest_1', tenantId: null,
  subject: 'subj', body: 'body', status: 'OPEN', assigneeId: null,
  replies: [], createdAt: NOW, updatedAt: NOW,
};
const NOTIFICATION: UserNotification = {
  id: 'notif_1', scope: 'PLATFORM', principalId: 'support', type: 'DISPUTE_CREATED',
  title: 't', body: 'b', sourceId: null, readAt: null, createdAt: NOW,
};
const USER: PlatformUser = {
  id: 'opsusr_1', email: 'a@b.c', displayName: 'A', role: 'PLATFORM_ADMIN',
  status: 'ACTIVE', createdAt: NOW,
};
const AUDIT: OpsAuditEntry = {
  id: 'opsaudit_1', actorScope: 'PLATFORM', actorId: 'actor', actorRole: 'PLATFORM_OWNER',
  action: 'X', target: 't', reason: null, result: 'success', requestId: null, createdAt: NOW,
};

function sql(calls: Query[]): string[] {
  return calls.map((c) => c.sql.replace(/\s+/g, ' ').trim());
}

describe('WG32-06 six durable PG adapters — per-port SQL contract', () => {
  it('Dispute port: save + findById + appendEvidence use 0032 tables in one transaction', async () => {
    const { pool, calls } = fakePool();
    const repo = new PostgresDisputeRepository(pool);
    await repo.save(DISPUTE);
    expect(sql(calls).some((s) => s.includes('INSERT INTO public.ops_dispute'))).toBe(true);
    calls.length = 0;
    await repo.listByBuyer(DISPUTE.buyerRef);
    expect(sql(calls).some((s) => s.includes('WHERE buyer_ref = $1'))).toBe(true);
    calls.length = 0;
    await repo.appendEvidence(DISPUTE.id, {
      id: 'opsevid_1', authorScope: 'BUYER', authorId: DISPUTE.buyerRef,
      content: 'x', sha256: 'abc', createdAt: NOW,
    });
    const stmts = sql(calls);
    expect(stmts.filter((s) => s === 'BEGIN')).toHaveLength(1);
    expect(stmts.filter((s) => s.startsWith('COMMIT'))).toHaveLength(1);
    expect(stmts.some((s) => s.includes('INSERT INTO public.ops_dispute_evidence'))).toBe(true);
  });

  it('Ticket port: save/listByOwner/appendReply target ops_ticket + ops_ticket_reply', async () => {
    const { pool, calls } = fakePool();
    const repo = new PostgresTicketRepository(pool);
    await repo.save(TICKET);
    expect(sql(calls).some((s) => s.includes('INSERT INTO public.ops_ticket'))).toBe(true);
    calls.length = 0;
    await repo.listByOwner('BUYER', 'guest_1');
    expect(sql(calls).some((s) => s.includes('owner_scope = $1 AND owner_id = $2'))).toBe(true);
    calls.length = 0;
    await repo.appendReply(TICKET.id, {
      id: 'r1', authorScope: 'BUYER', authorId: 'guest_1', body: 'ok', createdAt: NOW,
    });
    expect(sql(calls).some((s) => s.includes('INSERT INTO public.ops_ticket_reply'))).toBe(true);
  });

  it('Notification port: list/findOwned/markRead use scope+principal and 0032 table', async () => {
    const { pool, calls } = fakePool();
    const repo = new PostgresNotificationRepository(pool);
    await repo.append(NOTIFICATION);
    expect(sql(calls).some((s) => s.includes('INSERT INTO public.ops_notification'))).toBe(true);
    calls.length = 0;
    await repo.listUnread('PLATFORM', 'support');
    expect(sql(calls).some((s) => s.includes('read_at IS NULL'))).toBe(true);
    calls.length = 0;
    await repo.markRead('notif_1', NOW);
    expect(sql(calls).some((s) => s.includes('UPDATE public.ops_notification SET read_at'))).toBe(true);
  });

  it('Outbox port: enqueue goes through dedupe-key writer on ops_outbox_entry', async () => {
    const { calls } = fakePool({ rows: [] });
    const poolWithDedupe = {
      query: async (sqlText: string, params?: unknown[]) => {
        calls.push({ sql: sqlText, params });
        if (sqlText.includes('INSERT INTO public.ops_outbox_entry')) {
          return {
            rowCount: 1,
            rows: [{
              id: newUlid(), dedupe_key: 'k', scope: 'PLATFORM', principal_id: 'p',
              type: 'T', title: 't', body: 'b', source_id: null, status: 'PENDING',
              attempts: 0, last_error: null, created_at: NOW, updated_at: NOW,
            }],
          };
        }
        return { rowCount: 0, rows: [] };
      },
      connect: async () => ({ query: async () => ({ rowCount: 0, rows: [] }), release: vi.fn() }),
    };
    const { PostgresOutboxRepository } = await import('./postgres-ops-repositories');
    const repo = new PostgresOutboxRepository(poolWithDedupe as never);
    const entry = await repo.enqueue({
      id: newUlid(), dedupeKey: 'k', scope: 'PLATFORM', principalId: 'p',
      type: 'T', title: 't', body: 'b', sourceId: null, status: 'PENDING',
      attempts: 0, lastError: null, createdAt: NOW, updatedAt: NOW,
    });
    expect(entry.status).toBe('PENDING');
    expect(sql(calls).some((s) => s.includes('INSERT INTO public.ops_outbox_entry'))).toBe(true);
  });

  it('Admin port: users/settings use 0050 durable tables with no DELETE path', async () => {
    const { pool, calls } = fakePool();
    const repo = new PostgresPlatformAdminRepository(pool);
    await repo.listUsers();
    expect(sql(calls).some((s) => s.includes('FROM public.ops_platform_user'))).toBe(true);
    calls.length = 0;
    await repo.saveSetting({ key: 'k', value: 'v', updatedAt: NOW, updatedBy: 'actor' });
    expect(sql(calls).some((s) => s.includes('INSERT INTO public.ops_platform_setting'))).toBe(true);
    expect(sql(calls).every((s) => !s.includes('DELETE'))).toBe(true);
    void USER;
  });

  it('Audit port: append-only INSERT + ordered list on ops_audit_entry', async () => {
    const { pool, calls } = fakePool();
    const repo = new PostgresOpsAuditRepository(pool);
    await repo.append(AUDIT);
    expect(sql(calls).some((s) => s.includes('INSERT INTO public.ops_audit_entry'))).toBe(true);
    calls.length = 0;
    await repo.list();
    expect(sql(calls).some((s) => s.includes('FROM public.ops_audit_entry'))).toBe(true);
    expect(sql(calls).every((s) => !s.includes('DELETE'))).toBe(true);
  });

  it('Bundle exposes all six initialized adapters as one authority set', () => {
    const { pool } = fakePool();
    const bundle = new PostgresOpsRepositoryBundle(pool).asBundle();
    for (const key of ['disputes', 'tickets', 'notifications', 'outbox', 'admin', 'audit'] as const) {
      expect(bundle[key]).toBeDefined();
    }
  });
});
