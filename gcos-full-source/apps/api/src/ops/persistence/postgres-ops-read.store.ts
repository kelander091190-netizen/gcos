import { Inject, Injectable } from '@nestjs/common';
import type { Pool, PoolClient } from 'pg';
import { isUlid } from '@gcos/shared';
import { DATABASE_POOL } from '../../db/database.module';
import { PLATFORM_DATABASE_POOL } from '../../db/platform-database.module';
import type {
  DisputeRepositoryPort,
  NotificationRepositoryPort,
  OutboxRepositoryPort,
  TicketRepositoryPort,
} from '../ops.ports';
import type { TicketView, TicketViewReply } from '../ops.types';
import type { OpsPersistenceMode } from './ops-persistence-mode';
import {
  applyBuyerAssertionContext,
  applyOpsPlatformReadContext,
  applyOpsTenantReadContext,
} from './ops-context';
import {
  OPS_DISPUTE_REPOSITORY,
  OPS_NOTIFICATION_REPOSITORY,
  OPS_OUTBOX_REPOSITORY,
  OPS_TICKET_REPOSITORY,
} from '../ops.tokens';

/** DI token for the read-only governance/reporting view. Writes never use it. */
export const OPS_READ_STORE = 'OPS_READ_STORE';

export interface OpsReadFilter {
  readonly tenantId?: string;
  readonly buyerRef?: string;
  readonly ownerScope?: 'BUYER' | 'MERCHANT';
  readonly ownerId?: string;
  readonly scope?: string;
  readonly principalId?: string;
  readonly limit?: number;
  /** Platform governance only; never derived from client input by itself. */
  readonly platform?: boolean;
}

export interface OpsDisputeReadRow {
  id: string;
  orderNo: string;
  tenantId: string | null;
  buyerRef: string;
  status: string;
  reason: string;
  createdAt: string;
  updatedAt: string;
}

export interface OpsTicketReadRow {
  id: string;
  ownerScope: string;
  ownerId: string;
  tenantId: string | null;
  subject: string;
  status: string;
  createdAt: string;
  updatedAt: string;
}

export interface OpsNotificationReadRow {
  id: string;
  scope: string;
  principalId: string;
  type: string;
  title: string;
  sourceId: string | null;
  readAt: string | null;
  createdAt: string;
}

export interface OpsReadSnapshot {
  readonly disputes: Readonly<Record<string, number>>;
  readonly tickets: Readonly<Record<string, number>>;
  readonly notifications: {
    readonly total: number;
    readonly unread: number;
  };
  readonly outbox: Readonly<Record<string, number>>;
  readonly lastErrorReasons: readonly { readonly reason: string; readonly count: number }[];
}

/**
 * Read-only port. It is intentionally separate from the write repository
 * ports: binding a read-only adapter to save()/append() would mix in-memory
 * authority with PostgreSQL rows and is forbidden in Phase 13.
 */
export interface OpsReadStorePort {
  readonly mode: 'memory' | 'postgres';
  listDisputes(filter: OpsReadFilter): Promise<readonly OpsDisputeReadRow[]>;
  findDispute(id: string, filter?: OpsReadFilter): Promise<OpsDisputeReadRow | null>;
  listTickets(filter: OpsReadFilter): Promise<readonly OpsTicketReadRow[]>;
  findTicket(id: string, filter?: OpsReadFilter): Promise<OpsTicketReadRow | null>;
  /** Full domain views for authenticated read paths; scope filters are mandatory. */
  listTicketViews(filter: OpsReadFilter): Promise<readonly TicketView[]>;
  findTicketView(id: string, filter: OpsReadFilter): Promise<TicketView | null>;
  listNotifications(filter: OpsReadFilter): Promise<readonly OpsNotificationReadRow[]>;
  findNotification(
    id: string,
    scope: string,
    principalId: string,
  ): Promise<OpsNotificationReadRow | null>;
  snapshot(): Promise<OpsReadSnapshot>;
}

function safeLimit(limit: number | undefined): number {
  return Number.isFinite(limit) ? Math.min(500, Math.max(1, Math.trunc(limit ?? 100))) : 100;
}

function stamp(value: unknown): string {
  if (value instanceof Date) return value.toISOString();
  return value == null ? '' : String(value);
}

function countBy(rows: readonly { status: string }[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const row of rows) out[row.status] = (out[row.status] ?? 0) + 1;
  return out;
}

/**
 * PostgreSQL read adapter over 0032 (dispute/ticket/notification) and 0031
 * (outbox). Every SQL statement is parameterized; detail/list calls require a
 * server-derived scope filter so a bare "list everything" read is impossible.
 * No INSERT/UPDATE/DELETE is issued from this class.
 */
@Injectable()
export class PostgresOpsReadStore implements OpsReadStorePort {
  readonly mode = 'postgres' as const;

  /**
   * R1.3.3.4 (P1-01): the two pools are distinct trust boundaries.
   *  - `appPool` (`DATABASE_POOL`, role gcos_app) serves ORDINARY merchant and
   *    buyer reads. Isolation is by signed Tenant/Buyer Assertion + RLS.
   *  - `platformPool` (`PLATFORM_DATABASE_POOL`, role gcos_platform_app) serves
   *    ONLY platform governance reads. It is never selected for a merchant or
   *    buyer scoped read, so a merchant/buyer cannot inherit platform-level
   *    visibility by virtue of the connection role.
   */
  constructor(
    @Inject(DATABASE_POOL) private readonly appPool: Pool,
    @Inject(PLATFORM_DATABASE_POOL) private readonly platformPool: Pool,
  ) {}

  /**
   * Select the pool for a scope. Platform governance -> platform pool; every
   * merchant (tenantId) / buyer (buyerRef) scope -> ordinary app pool.
   * Fail closed: an unscoped request never reaches the platform pool.
   */
  private poolFor(ctx: { tenantId?: string; buyerRef?: string; platform?: boolean }): Pool {
    return ctx.platform === true ? this.platformPool : this.appPool;
  }

  /**
   * 0056/0077 RLS context for read paths, now pool-aware (R1.3.3.4 P1-01).
   * Every ops_dispute query runs inside one transaction on the pool chosen by
   * `poolFor` with a server-derived context (tenant / buyer-own / platform).
   * Merchant reads present a SIGNED tenant assertion (0076/0077 trust); buyer
   * reads present a SIGNED buyer assertion; platform reads use the dedicated
   * platform role. Raw GUCs alone are never treated as identity.
   */
  private async withReadCtx<T>(
    ctx: { tenantId?: string; buyerRef?: string; platform?: boolean },
    fn: (client: PoolClient) => Promise<T>,
  ): Promise<T> {
    const client = await this.poolFor(ctx).connect();
    try {
      await client.query('BEGIN');
      if (ctx.platform) {
        await applyOpsPlatformReadContext(client);
      } else if (ctx.tenantId) {
        await applyOpsTenantReadContext(client, ctx.tenantId);
      } else if (ctx.buyerRef) {
        await applyBuyerAssertionContext(client, ctx.buyerRef);
      }
      const out = await fn(client);
      await client.query('COMMIT');
      return out;
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  /**
   * Derive the trust context from a server-built filter. This is the single
   * source of truth for BOTH the RLS context and the pool selection, so a
   * merchant/buyer filter can never accidentally select the platform pool.
   */
  private ctxFromFilter(filter: OpsReadFilter): {
    tenantId?: string;
    buyerRef?: string;
    platform?: boolean;
  } {
    if (filter.platform === true) return { platform: true };
    if (filter.tenantId) return { tenantId: filter.tenantId };
    if (filter.ownerScope === 'BUYER' && filter.ownerId) return { buyerRef: filter.ownerId };
    if (filter.buyerRef) return { buyerRef: filter.buyerRef };
    return {};
  }

  private stampView(value: unknown): string {
    return value instanceof Date ? value.toISOString() : stamp(value);
  }

  /**
   * Hydrate read rows into the same TicketView shape used by the memory path.
   * Replies are append-only and ordered by creation time; no write is issued.
   * R1.3.3.4: hydration runs on the SAME pool/context as the scoped list read.
   */
  private async hydrateTicketViews(
    rows: readonly OpsTicketReadRow[],
    ctx: { tenantId?: string; buyerRef?: string; platform?: boolean },
  ): Promise<TicketView[]> {
    if (rows.length === 0) return [];
    const ids = rows.map((r) => r.id);
    const placeholders = ids.map((_, i) => `$${i + 1}`).join(',');
    const [details, replies] = await this.withReadCtx(ctx, async (client) => {
      const d = await client.query(
        `SELECT id, owner_scope, subject, body, status, assignee_id, created_at, updated_at
           FROM public.ops_ticket WHERE id IN (${placeholders})`,
        ids,
      );
      const r = await client.query(
        `SELECT id, ticket_id, author_scope, body, created_at
           FROM public.ops_ticket_reply WHERE ticket_id IN (${placeholders})
          ORDER BY created_at ASC`,
        ids,
      );
      return [d, r] as const;
    });
    const detailById = new Map(
      (details.rows as Array<Record<string, unknown>>).map((r) => [String(r.id), r]),
    );
    const repliesByTicket = new Map<string, TicketViewReply[]>();
    for (const r of replies.rows as Array<Record<string, unknown>>) {
      const ticketId = String(r.ticket_id);
      const list = repliesByTicket.get(ticketId) ?? [];
      list.push({
        id: String(r.id),
        authorScope: String(r.author_scope) as TicketViewReply['authorScope'],
        body: String(r.body ?? ''),
        createdAt: this.stampView(r.created_at),
      });
      repliesByTicket.set(ticketId, list);
    }
    return rows.map((row) => {
      const d = detailById.get(row.id);
      return {
        id: row.id,
        ownerScope: row.ownerScope as TicketView['ownerScope'],
        subject: row.subject,
        body: d ? String(d.body ?? '') : '',
        status: row.status as TicketView['status'],
        assigneeId: d && d.assignee_id != null ? String(d.assignee_id) : null,
        replies: repliesByTicket.get(row.id) ?? [],
        createdAt: this.stampView(d?.created_at ?? row.createdAt),
        updatedAt: this.stampView(d?.updated_at ?? row.updatedAt),
      } satisfies TicketView;
    });
  }

  async listDisputes(filter: OpsReadFilter): Promise<readonly OpsDisputeReadRow[]> {
    if (!filter.tenantId && !filter.buyerRef) return [];
    const where: string[] = [];
    const params: unknown[] = [];
    if (filter.tenantId) {
      params.push(filter.tenantId);
      where.push(`tenant_id = $${params.length}`);
    }
    if (filter.buyerRef) {
      params.push(filter.buyerRef);
      where.push(`buyer_ref = $${params.length}`);
    }
    params.push(safeLimit(filter.limit));
    return this.withReadCtx(
      { platform: filter.platform === true, tenantId: filter.tenantId, buyerRef: filter.buyerRef },
      async (client) => {
        const r = await client.query(
          `SELECT id, order_no AS "orderNo", tenant_id AS "tenantId", buyer_ref AS "buyerRef",
                  status, reason, created_at AS "createdAt", updated_at AS "updatedAt"
             FROM public.ops_dispute
            WHERE ${where.join(' AND ')}
            ORDER BY created_at DESC LIMIT $${params.length}`,
          params,
        );
        return r.rows as OpsDisputeReadRow[];
      },
    );
  }

  async findDispute(id: string, filter: OpsReadFilter = {}): Promise<OpsDisputeReadRow | null> {
    if (!id) return null;
    // Platform governance detail read by default; a tenant/buyer filter narrows
    // the RLS context to that single server-derived scope.
    const platform = !filter.tenantId && !filter.buyerRef;
    return this.withReadCtx(
      { platform, tenantId: filter.tenantId, buyerRef: filter.buyerRef },
      async (client) => {
        const r = await client.query(
          `SELECT id, order_no AS "orderNo", tenant_id AS "tenantId", buyer_ref AS "buyerRef",
                  status, reason, created_at AS "createdAt", updated_at AS "updatedAt"
             FROM public.ops_dispute WHERE id = $1`,
          [id],
        );
        return (r.rowCount ?? 0) > 0 ? (r.rows[0] as OpsDisputeReadRow) : null;
      },
    );
  }

  async listTickets(filter: OpsReadFilter): Promise<readonly OpsTicketReadRow[]> {
    if (!filter.platform && !filter.ownerId && !filter.tenantId) return [];
    const where: string[] = [];
    const params: unknown[] = [];
    if (filter.ownerScope) {
      params.push(filter.ownerScope);
      where.push(`owner_scope = $${params.length}`);
    }
    if (filter.ownerId) {
      params.push(filter.ownerId);
      where.push(`owner_id = $${params.length}`);
    }
    if (filter.tenantId) {
      params.push(filter.tenantId);
      where.push(`tenant_id = $${params.length}`);
    }
    params.push(safeLimit(filter.limit));
    const ctx = this.ctxFromFilter(filter);
    const r = await this.withReadCtx(ctx, (client) =>
      client.query(
        `SELECT id, owner_scope AS "ownerScope", owner_id AS "ownerId", tenant_id AS "tenantId",
                subject, status, created_at AS "createdAt", updated_at AS "updatedAt"
           FROM public.ops_ticket
          ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
          ORDER BY created_at DESC LIMIT $${params.length}`,
        params,
      ),
    );
    return r.rows as OpsTicketReadRow[];
  }

  async findTicket(id: string, filter: OpsReadFilter = {}): Promise<OpsTicketReadRow | null> {
    if (!id) return null;
    const where = ['id = $1'];
    const params: unknown[] = [id];
    if (filter.ownerScope) {
      params.push(filter.ownerScope);
      where.push(`owner_scope = $${params.length}`);
    }
    if (filter.ownerId) {
      params.push(filter.ownerId);
      where.push(`owner_id = $${params.length}`);
    }
    if (filter.tenantId) {
      params.push(filter.tenantId);
      where.push(`tenant_id = $${params.length}`);
    }
    const ctx = this.ctxFromFilter(filter);
    const r = await this.withReadCtx(ctx, (client) =>
      client.query(
        `SELECT id, owner_scope AS "ownerScope", owner_id AS "ownerId", tenant_id AS "tenantId",
                subject, status, created_at AS "createdAt", updated_at AS "updatedAt"
           FROM public.ops_ticket WHERE ${where.join(' AND ')} LIMIT 1`,
        params,
      ),
    );
    return (r.rowCount ?? 0) > 0 ? (r.rows[0] as OpsTicketReadRow) : null;
  }

  async listTicketViews(filter: OpsReadFilter): Promise<readonly TicketView[]> {
    return this.hydrateTicketViews(await this.listTickets(filter), this.ctxFromFilter(filter));
  }

  async findTicketView(id: string, filter: OpsReadFilter): Promise<TicketView | null> {
    const row = await this.findTicket(id, filter);
    if (!row) return null;
    const [view] = await this.hydrateTicketViews([row], this.ctxFromFilter(filter));
    return view ?? null;
  }

  async listNotifications(filter: OpsReadFilter): Promise<readonly OpsNotificationReadRow[]> {
    if (!filter.scope || !filter.principalId) return [];
    const ctx: { platform?: boolean; tenantId?: string; buyerRef?: string } =
      filter.scope === 'PLATFORM'
        ? { platform: true }
        : filter.scope === 'MERCHANT' && isUlid(filter.principalId)
          ? { tenantId: filter.principalId }
          : /^guest_/.test(filter.principalId)
            ? { buyerRef: filter.principalId }
            : {};
    const r = await this.withReadCtx(ctx, (client) =>
      client.query(
        `SELECT id, scope, principal_id AS "principalId", type, title, source_id AS "sourceId",
                read_at AS "readAt", created_at AS "createdAt"
           FROM public.ops_notification
          WHERE scope = $1 AND principal_id = $2
          ORDER BY created_at DESC LIMIT $3`,
        [filter.scope, filter.principalId, safeLimit(filter.limit)],
      ),
    );
    return r.rows as OpsNotificationReadRow[];
  }

  async findNotification(
    id: string,
    scope: string,
    principalId: string,
  ): Promise<OpsNotificationReadRow | null> {
    if (!id || !scope || !principalId) return null;
    const ctx: { platform?: boolean; tenantId?: string; buyerRef?: string } =
      scope === 'PLATFORM'
        ? { platform: true }
        : scope === 'MERCHANT' && isUlid(principalId)
          ? { tenantId: principalId }
          : /^guest_/.test(principalId)
            ? { buyerRef: principalId }
            : {};
    const r = await this.withReadCtx(ctx, (client) =>
      client.query(
        `SELECT id, scope, principal_id AS "principalId", type, title, source_id AS "sourceId",
                read_at AS "readAt", created_at AS "createdAt"
           FROM public.ops_notification
          WHERE id = $1 AND scope = $2 AND principal_id = $3`,
        [id, scope, principalId],
      ),
    );
    return (r.rowCount ?? 0) > 0 ? (r.rows[0] as OpsNotificationReadRow) : null;
  }

  async snapshot(): Promise<OpsReadSnapshot> {
    const [disputes, tickets, notifications, outbox, errors] = await this.withReadCtx(
      { platform: true },
      (client) =>
        Promise.all([
          client.query(`SELECT status FROM public.ops_dispute`),
          client.query(`SELECT status FROM public.ops_ticket`),
          client.query(`SELECT (read_at IS NULL) AS unread FROM public.ops_notification`),
          client.query(`SELECT status, last_error AS reason FROM public.ops_outbox_entry`),
          client.query(
            `SELECT last_error AS reason, COUNT(*)::int AS count
               FROM public.ops_outbox_entry
              WHERE status = 'DEAD_LETTER' AND last_error IS NOT NULL
              GROUP BY last_error ORDER BY count DESC, last_error LIMIT 20`,
          ),
        ]),
    );
    const outboxRows = outbox.rows as Array<{ status: string; reason: string | null }>;
    return {
      disputes: countBy(disputes.rows as Array<{ status: string }>),
      tickets: countBy(tickets.rows as Array<{ status: string }>),
      notifications: {
        total: notifications.rows.length,
        unread: (notifications.rows as Array<{ unread: boolean }>).filter((r) => r.unread).length,
      },
      outbox: countBy(outboxRows),
      lastErrorReasons: errors.rows as Array<{ reason: string; count: number }>,
    };
  }
}

/** Memory-mode read view. Never claims persisted facts. */
@Injectable()
export class InMemoryOpsReadStore implements OpsReadStorePort {
  readonly mode = 'memory' as const;

  constructor(
    @Inject(OPS_DISPUTE_REPOSITORY) private readonly disputes: DisputeRepositoryPort,
    @Inject(OPS_TICKET_REPOSITORY) private readonly tickets: TicketRepositoryPort,
    @Inject(OPS_NOTIFICATION_REPOSITORY) private readonly notifications: NotificationRepositoryPort,
    @Inject(OPS_OUTBOX_REPOSITORY) private readonly outbox: OutboxRepositoryPort,
  ) {}

  async listDisputes(filter: OpsReadFilter): Promise<readonly OpsDisputeReadRow[]> {
    if (!filter.tenantId && !filter.buyerRef) return [];
    return this.disputes
      .list()
      .filter(
        (d) =>
          (!filter.tenantId || d.tenantId === filter.tenantId) &&
          (!filter.buyerRef || d.buyerRef === filter.buyerRef),
      )
      .slice(0, safeLimit(filter.limit))
      .map((d) => ({
        id: d.id,
        orderNo: d.orderNo,
        tenantId: d.tenantId,
        buyerRef: d.buyerRef,
        status: d.status,
        reason: d.reason,
        createdAt: d.createdAt,
        updatedAt: d.updatedAt,
      }));
  }

  async findDispute(id: string): Promise<OpsDisputeReadRow | null> {
    const d = this.disputes.findById(id);
    return d
      ? {
          id: d.id,
          orderNo: d.orderNo,
          tenantId: d.tenantId,
          buyerRef: d.buyerRef,
          status: d.status,
          reason: d.reason,
          createdAt: d.createdAt,
          updatedAt: d.updatedAt,
        }
      : null;
  }

  async listTickets(filter: OpsReadFilter): Promise<readonly OpsTicketReadRow[]> {
    if (!filter.platform && !filter.ownerId && !filter.tenantId) return [];
    return this.tickets
      .list()
      .filter(
        (t) =>
          (!filter.ownerScope || t.ownerScope === filter.ownerScope) &&
          (!filter.ownerId || t.ownerId === filter.ownerId) &&
          (!filter.tenantId || t.tenantId === filter.tenantId),
      )
      .slice(0, safeLimit(filter.limit))
      .map((t) => ({
        id: t.id,
        ownerScope: t.ownerScope,
        ownerId: t.ownerId,
        tenantId: t.tenantId,
        subject: t.subject,
        status: t.status,
        createdAt: t.createdAt,
        updatedAt: t.updatedAt,
      }));
  }

  async findTicket(id: string, filter: OpsReadFilter = {}): Promise<OpsTicketReadRow | null> {
    const t = this.tickets.findById(id);
    if (!t) return null;
    if (filter.ownerScope && t.ownerScope !== filter.ownerScope) return null;
    if (filter.ownerId && t.ownerId !== filter.ownerId) return null;
    if (filter.tenantId && t.tenantId !== filter.tenantId) return null;
    return {
      id: t.id,
      ownerScope: t.ownerScope,
      ownerId: t.ownerId,
      tenantId: t.tenantId,
      subject: t.subject,
      status: t.status,
      createdAt: t.createdAt,
      updatedAt: t.updatedAt,
    };
  }

  async listTicketViews(filter: OpsReadFilter): Promise<readonly TicketView[]> {
    const rows = await this.listTickets(filter);
    return rows
      .map((row) => {
        const t = this.tickets.findById(row.id);
        if (!t) return null;
        return {
          id: t.id,
          ownerScope: t.ownerScope,
          subject: t.subject,
          body: t.body,
          status: t.status,
          assigneeId: t.assigneeId,
          replies: t.replies.map((r) => ({
            id: r.id,
            authorScope: r.authorScope,
            body: r.body,
            createdAt: r.createdAt,
          })),
          createdAt: t.createdAt,
          updatedAt: t.updatedAt,
        } satisfies TicketView;
      })
      .filter((v): v is TicketView => v !== null);
  }

  async findTicketView(id: string, filter: OpsReadFilter): Promise<TicketView | null> {
    const t = this.tickets.findById(id);
    if (!t) return null;
    if (filter.ownerScope && t.ownerScope !== filter.ownerScope) return null;
    if (filter.ownerId && t.ownerId !== filter.ownerId) return null;
    if (filter.tenantId && t.tenantId !== filter.tenantId) return null;
    return {
      id: t.id,
      ownerScope: t.ownerScope,
      subject: t.subject,
      body: t.body,
      status: t.status,
      assigneeId: t.assigneeId,
      replies: t.replies.map((r) => ({
        id: r.id,
        authorScope: r.authorScope,
        body: r.body,
        createdAt: r.createdAt,
      })),
      createdAt: t.createdAt,
      updatedAt: t.updatedAt,
    } satisfies TicketView;
  }

  async listNotifications(filter: OpsReadFilter): Promise<readonly OpsNotificationReadRow[]> {
    if (!filter.scope || !filter.principalId) return [];
    return this.notifications
      .list(filter.scope, filter.principalId)
      .slice(0, safeLimit(filter.limit))
      .map((n) => ({
        id: n.id,
        scope: n.scope,
        principalId: n.principalId,
        type: n.type,
        title: n.title,
        sourceId: n.sourceId,
        readAt: n.readAt,
        createdAt: n.createdAt,
      }));
  }

  async findNotification(
    id: string,
    scope: string,
    principalId: string,
  ): Promise<OpsNotificationReadRow | null> {
    const n = this.notifications.findOwned(id, scope, principalId);
    return n
      ? {
          id: n.id,
          scope: n.scope,
          principalId: n.principalId,
          type: n.type,
          title: n.title,
          sourceId: n.sourceId,
          readAt: n.readAt,
          createdAt: n.createdAt,
        }
      : null;
  }

  async snapshot(): Promise<OpsReadSnapshot> {
    const disputes = this.disputes.list();
    const tickets = this.tickets.list();
    const outbox = this.outbox.list();
    // Notification lists are scope-owned: platform governance deliberately
    // reports only outbox state, never a global notification count.
    const failures = outbox.filter((e) => e.status === 'DEAD_LETTER' && e.lastError);
    const byReason = new Map<string, number>();
    for (const entry of failures) {
      byReason.set(entry.lastError!, (byReason.get(entry.lastError!) ?? 0) + 1);
    }
    return {
      disputes: countBy(disputes.map((d) => ({ status: d.status }))),
      tickets: countBy(tickets.map((t) => ({ status: t.status }))),
      notifications: { total: 0, unread: 0 },
      outbox: countBy(outbox.map((e) => ({ status: e.status }))),
      lastErrorReasons: [...byReason.entries()]
        .map(([reason, count]) => ({ reason, count }))
        .sort((a, b) => b.count - a.count)
        .slice(0, 20),
    };
  }
}

/**
 * Explicit mode routing. `postgres` is the ONLY mode that reads PostgreSQL;
 * `shadow` keeps memory authoritative and never enables a new read default.
 */
export function resolveOpsReadStore(
  mode: OpsPersistenceMode,
  memory: OpsReadStorePort,
  postgres: OpsReadStorePort,
): OpsReadStorePort {
  return mode === 'postgres' ? postgres : memory;
}

export { stamp as opsReadStamp };
