import { Inject, Injectable } from '@nestjs/common';
import type { Pool, PoolClient } from 'pg';
import { PLATFORM_DATABASE_POOL } from '../../db/platform-database.module';
import { PostgresOutboxWriter } from '../adapters/postgres-outbox-writer';
import type {
  Dispute,
  DisputeEvidence,
  OutboxEntry,
  OpsAuditEntry,
  PlatformUser,
  SupportTicket,
  SystemSetting,
  TicketReply,
  UserNotification,
} from '../ops.types';
import type { OpsActor } from '../ops.types';
import type { OpsRepositoryBundle } from './ops-repository-resolver';
import { applyBuyerAssertionContext, applyOpsActorContext, applyOpsPlatformReadContext } from './ops-context';

/**
 * Durable PostgreSQL adapters for the six internal-ops ports.
 *
 * These adapters extend the existing atomic partial path: all business rows
 * live in the 0031/0032 PostgreSQL tables, are written with parameterized SQL
 * on the single shared pool, and never fall back to memory. In `postgres` mode
 * the caller (resolveOpsRepository) refuses to bind unless ALL six adapters are
 * present; no adapter here ever delegates to an in-memory store.
 *
 * Append-only history (evidence / replies / notifications / audit) is INSERT +
 * SELECT only at the application layer; gcos_app has no DELETE grant (0032).
 * Tenant scoping uses the same `app.tenant_id` GUC + FORCE RLS as 0032; the
 * platform aggregation paths require a transaction-local `app.platform_context`.
 */

type Row = Record<string, unknown>;

function stamp(value: unknown): string {
  return value instanceof Date ? value.toISOString() : String(value);
}

function nullable(value: unknown): string | null {
  return value === null || value === undefined ? null : String(value);
}

function toDisputeEvidence(r: Row): DisputeEvidence {
  return {
    id: String(r.id),
    authorScope: String(r.author_scope) as DisputeEvidence['authorScope'],
    authorId: String(r.author_id),
    content: String(r.content),
    sha256: String(r.sha256),
    createdAt: stamp(r.created_at),
  };
}

function toDispute(r: Row, evidence: readonly DisputeEvidence[]): Dispute {
  return {
    id: String(r.id),
    orderNo: String(r.order_no),
    tenantId: nullable(r.tenant_id),
    buyerRef: String(r.buyer_ref),
    reason: String(r.reason),
    status: String(r.status) as Dispute['status'],
    evidence: [...evidence],
    resolutionReason: nullable(r.resolution_reason),
    resolvedBy: nullable(r.resolved_by),
    createdAt: stamp(r.created_at),
    updatedAt: stamp(r.updated_at),
  };
}

function toTicketReply(r: Row): TicketReply {
  return {
    id: String(r.id),
    authorScope: String(r.author_scope) as TicketReply['authorScope'],
    authorId: String(r.author_id),
    body: String(r.body),
    createdAt: stamp(r.created_at),
  };
}

function toTicket(r: Row, replies: readonly TicketReply[]): SupportTicket {
  return {
    id: String(r.id),
    ownerScope: String(r.owner_scope) as SupportTicket['ownerScope'],
    ownerId: String(r.owner_id),
    tenantId: nullable(r.tenant_id),
    subject: String(r.subject),
    body: String(r.body),
    status: String(r.status) as SupportTicket['status'],
    assigneeId: nullable(r.assignee_id),
    replies: [...replies],
    createdAt: stamp(r.created_at),
    updatedAt: stamp(r.updated_at),
  };
}

function toNotification(r: Row): UserNotification {
  return {
    id: String(r.id),
    scope: String(r.scope) as UserNotification['scope'],
    principalId: String(r.principal_id),
    type: String(r.type),
    title: String(r.title),
    body: String(r.body),
    sourceId: nullable(r.source_id),
    readAt: r.read_at === null || r.read_at === undefined ? null : stamp(r.read_at),
    createdAt: stamp(r.created_at),
  };
}

function toOutbox(r: Row): OutboxEntry {
  return {
    id: String(r.id),
    dedupeKey: String(r.dedupe_key),
    scope: String(r.scope) as OutboxEntry['scope'],
    principalId: String(r.principal_id),
    type: String(r.type),
    title: String(r.title),
    body: String(r.body),
    sourceId: nullable(r.source_id),
    status: String(r.status) as OutboxEntry['status'],
    attempts: Number(r.attempts),
    lastError: nullable(r.last_error),
    createdAt: stamp(r.created_at),
    updatedAt: stamp(r.updated_at),
  };
}

function toAudit(r: Row): OpsAuditEntry {
  return {
    id: String(r.id),
    actorScope: String(r.actor_scope) as OpsAuditEntry['actorScope'],
    actorId: String(r.actor_id),
    actorRole: nullable(r.actor_role),
    action: String(r.action),
    target: String(r.target),
    reason: nullable(r.reason),
    result: String(r.result),
    requestId: nullable(r.request_id),
    createdAt: stamp(r.created_at),
  };
}

const DISPUTE_COLS = `id, order_no, tenant_id, buyer_ref, reason, status,
  resolution_reason, resolved_by, created_at, updated_at`;
const TICKET_COLS = `id, owner_scope, owner_id, tenant_id, subject, body, status,
  assignee_id, created_at, updated_at`;
const NOTIFICATION_COLS = `id, scope, principal_id, type, title, body, source_id, read_at, created_at`;
const OUTBOX_COLS = `id, dedupe_key, scope, principal_id, type, title, body, source_id,
  status, attempts, last_error, created_at, updated_at`;
const AUDIT_COLS = `id, actor_scope, actor_id, actor_role, action, target, reason,
  result, request_id, created_at`;

@Injectable()
export class PostgresDisputeRepository {
  constructor(@Inject(PLATFORM_DATABASE_POOL) private readonly pool: Pool) {}

  /**
   * Run fn inside ONE transaction carrying the server-derived 0056 RLS
   * context. Every read/write of ops_dispute / ops_dispute_evidence goes
   * through this helper so FORCE RLS never sees an unset context.
   */
  private async withCtx<T>(
    ctx: {
      actor?: OpsActor;
      tenantId?: string | null;
      buyerRef?: string | null;
      platform?: boolean;
    },
    fn: (client: PoolClient) => Promise<T>,
  ): Promise<T> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      if (ctx.actor) {
        await applyOpsActorContext(client, ctx.actor, ctx.tenantId ?? null);
      } else if (ctx.platform) {
        await applyOpsPlatformReadContext(client);
      } else if (ctx.tenantId) {
        await client.query(`SELECT set_config('app.tenant_id', $1, true)`, [ctx.tenantId]);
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

  private async hydrate(client: PoolClient, rows: readonly Row[]): Promise<Dispute[]> {
    if (rows.length === 0) return [];
    const ids = rows.map((r) => String(r.id));
    const placeholders = ids.map((_, i) => `$${i + 1}`).join(',');
    const result = await client.query(
      `SELECT id, dispute_id, author_scope, author_id, content, sha256, created_at
         FROM public.ops_dispute_evidence WHERE dispute_id IN (${placeholders})
        ORDER BY created_at ASC`,
      ids,
    );
    const byDispute = new Map<string, DisputeEvidence[]>();
    for (const row of result.rows as Row[]) {
      const key = String(row.dispute_id);
      const list = byDispute.get(key) ?? [];
      list.push(toDisputeEvidence(row));
      byDispute.set(key, list);
    }
    return rows.map((r) => toDispute(r, byDispute.get(String(r.id)) ?? []));
  }

  async save(dispute: Dispute, actor?: OpsActor): Promise<Dispute> {
    return this.withCtx(
      { actor, tenantId: dispute.tenantId, buyerRef: dispute.buyerRef },
      async (client) => {
        await client.query(
          `INSERT INTO public.ops_dispute
             (id, order_no, tenant_id, buyer_ref, reason, status,
              resolution_reason, resolved_by, created_at, updated_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
           ON CONFLICT (id) DO UPDATE SET
              status=EXCLUDED.status, tenant_id=EXCLUDED.tenant_id,
              resolution_reason=EXCLUDED.resolution_reason, resolved_by=EXCLUDED.resolved_by,
              updated_at=EXCLUDED.updated_at`,
          [
            dispute.id, dispute.orderNo, dispute.tenantId, dispute.buyerRef, dispute.reason,
            dispute.status, dispute.resolutionReason, dispute.resolvedBy,
            dispute.createdAt, dispute.updatedAt,
          ],
        );
        const result = await client.query(
          `SELECT ${DISPUTE_COLS} FROM public.ops_dispute WHERE id = $1`, [dispute.id],
        );
        const hydrated = await this.hydrate(client, result.rows as Row[]);
        return hydrated[0] ?? dispute;
      },
    );
  }

  /** Platform-only detail read when no actor is supplied; actor-scoped otherwise. */
  async findById(id: string, actor?: OpsActor): Promise<Dispute | null> {
    return this.withCtx({ actor, platform: !actor }, async (client) => {
      const result = await client.query(
        `SELECT ${DISPUTE_COLS} FROM public.ops_dispute WHERE id = $1`, [id],
      );
      const hydrated = await this.hydrate(client, result.rows as Row[]);
      return hydrated[0] ?? null;
    });
  }

  async list(): Promise<Dispute[]> {
    return this.withCtx({ platform: true }, async (client) => {
      const result = await client.query(
        `SELECT ${DISPUTE_COLS} FROM public.ops_dispute ORDER BY created_at DESC LIMIT 500`,
      );
      return this.hydrate(client, result.rows as Row[]);
    });
  }

  async listByBuyer(buyerRef: string): Promise<Dispute[]> {
    return this.withCtx({ buyerRef }, async (client) => {
      const result = await client.query(
        `SELECT ${DISPUTE_COLS} FROM public.ops_dispute
          WHERE buyer_ref = $1 ORDER BY created_at DESC LIMIT 500`, [buyerRef],
      );
      return this.hydrate(client, result.rows as Row[]);
    });
  }

  async listByTenant(tenantId: string): Promise<Dispute[]> {
    return this.withCtx({ tenantId }, async (client) => {
      const result = await client.query(
        `SELECT ${DISPUTE_COLS} FROM public.ops_dispute
          WHERE tenant_id = $1 ORDER BY created_at DESC LIMIT 500`, [tenantId],
      );
      return this.hydrate(client, result.rows as Row[]);
    });
  }

  async appendEvidence(
    disputeId: string,
    evidence: DisputeEvidence,
    actor?: OpsActor,
  ): Promise<Dispute> {
    const ctxActor: OpsActor =
      actor ??
      (evidence.authorScope === 'PLATFORM' || evidence.authorScope === 'SYSTEM'
        ? { scope: 'PLATFORM', id: evidence.authorId }
        : evidence.authorScope === 'MERCHANT'
          ? { scope: 'MERCHANT', id: evidence.authorId }
          : { scope: 'BUYER', id: evidence.authorId });
    return this.withCtx({ actor: ctxActor }, async (client) => {
      await client.query(
        `INSERT INTO public.ops_dispute_evidence
           (id, dispute_id, author_scope, author_id, content, sha256, created_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7)
         ON CONFLICT (id) DO NOTHING`,
        [evidence.id, disputeId, evidence.authorScope, evidence.authorId, evidence.content, evidence.sha256, evidence.createdAt],
      );
      await client.query(
        `UPDATE public.ops_dispute SET updated_at = now() WHERE id = $1`, [disputeId],
      );
      const result = await client.query(
        `SELECT ${DISPUTE_COLS} FROM public.ops_dispute WHERE id = $1`, [disputeId],
      );
      const hydrated = await this.hydrate(client, result.rows as Row[]);
      return hydrated[0] as Dispute;
    });
  }
}

@Injectable()
export class PostgresTicketRepository {
  constructor(@Inject(PLATFORM_DATABASE_POOL) private readonly pool: Pool) {}

  private async hydrate(rows: readonly Row[]): Promise<SupportTicket[]> {
    if (rows.length === 0) return [];
    const ids = rows.map((r) => String(r.id));
    const placeholders = ids.map((_, i) => `$${i + 1}`).join(',');
    const result = await this.pool.query(
      `SELECT id, ticket_id, author_scope, author_id, body, created_at
         FROM public.ops_ticket_reply WHERE ticket_id IN (${placeholders})
        ORDER BY created_at ASC`, ids,
    );
    const byTicket = new Map<string, TicketReply[]>();
    for (const row of result.rows as Row[]) {
      const key = String(row.ticket_id);
      const list = byTicket.get(key) ?? [];
      list.push(toTicketReply(row));
      byTicket.set(key, list);
    }
    return rows.map((r) => toTicket(r, byTicket.get(String(r.id)) ?? []));
  }

  async save(ticket: SupportTicket): Promise<SupportTicket> {
    await this.pool.query(
      `INSERT INTO public.ops_ticket
         (id, owner_scope, owner_id, tenant_id, subject, body, status,
          assignee_id, created_at, updated_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
       ON CONFLICT (id) DO UPDATE SET
          status=EXCLUDED.status, assignee_id=EXCLUDED.assignee_id,
          updated_at=EXCLUDED.updated_at`,
      [ticket.id, ticket.ownerScope, ticket.ownerId, ticket.tenantId, ticket.subject, ticket.body,
        ticket.status, ticket.assigneeId, ticket.createdAt, ticket.updatedAt],
    );
    return (await this.findById(ticket.id)) ?? ticket;
  }

  async findById(id: string): Promise<SupportTicket | null> {
    const result = await this.pool.query(
      `SELECT ${TICKET_COLS} FROM public.ops_ticket WHERE id = $1`, [id],
    );
    const hydrated = await this.hydrate(result.rows as Row[]);
    return hydrated[0] ?? null;
  }

  async list(): Promise<SupportTicket[]> {
    const result = await this.pool.query(
      `SELECT ${TICKET_COLS} FROM public.ops_ticket ORDER BY created_at DESC LIMIT 500`,
    );
    return this.hydrate(result.rows as Row[]);
  }

  async listByOwner(scope: 'BUYER' | 'MERCHANT', ownerId: string): Promise<SupportTicket[]> {
    const result = await this.pool.query(
      `SELECT ${TICKET_COLS} FROM public.ops_ticket
        WHERE owner_scope = $1 AND owner_id = $2 ORDER BY created_at DESC LIMIT 500`,
      [scope, ownerId],
    );
    return this.hydrate(result.rows as Row[]);
  }

  async appendReply(ticketId: string, reply: TicketReply): Promise<SupportTicket> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(
        `INSERT INTO public.ops_ticket_reply
           (id, ticket_id, author_scope, author_id, body, created_at)
         VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT (id) DO NOTHING`,
        [reply.id, ticketId, reply.authorScope, reply.authorId, reply.body, reply.createdAt],
      );
      await client.query(`UPDATE public.ops_ticket SET updated_at = now() WHERE id = $1`, [ticketId]);
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
    return (await this.findById(ticketId)) as SupportTicket;
  }
}

@Injectable()
export class PostgresNotificationRepository {
  constructor(@Inject(PLATFORM_DATABASE_POOL) private readonly pool: Pool) {}

  async append(notification: UserNotification): Promise<UserNotification> {
    await this.pool.query(
      `INSERT INTO public.ops_notification
         (id, scope, principal_id, type, title, body, source_id, read_at, created_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
       ON CONFLICT (id) DO UPDATE SET read_at = EXCLUDED.read_at`,
      [notification.id, notification.scope, notification.principalId, notification.type,
        notification.title, notification.body, notification.sourceId, notification.readAt, notification.createdAt],
    );
    return (await this.findOwned(notification.id, notification.scope, notification.principalId)) ?? notification;
  }

  async list(scope: string, principalId: string): Promise<UserNotification[]> {
    const result = await this.pool.query(
      `SELECT ${NOTIFICATION_COLS} FROM public.ops_notification
        WHERE scope = $1 AND principal_id = $2
        ORDER BY created_at DESC LIMIT 500`, [scope, principalId],
    );
    return (result.rows as Row[]).map(toNotification);
  }

  async listUnread(scope: string, principalId: string): Promise<UserNotification[]> {
    const result = await this.pool.query(
      `SELECT ${NOTIFICATION_COLS} FROM public.ops_notification
        WHERE scope = $1 AND principal_id = $2 AND read_at IS NULL
        ORDER BY created_at DESC LIMIT 500`, [scope, principalId],
    );
    return (result.rows as Row[]).map(toNotification);
  }

  async findOwned(id: string, scope: string, principalId: string): Promise<UserNotification | null> {
    const result = await this.pool.query(
      `SELECT ${NOTIFICATION_COLS} FROM public.ops_notification
        WHERE id = $1 AND scope = $2 AND principal_id = $3`, [id, scope, principalId],
    );
    return (result.rows as Row[]).map(toNotification)[0] ?? null;
  }

  async markRead(id: string, at: string): Promise<UserNotification> {
    await this.pool.query(
      `UPDATE public.ops_notification SET read_at = $2 WHERE id = $1 AND read_at IS NULL`,
      [id, at],
    );
    const result = await this.pool.query(
      `SELECT ${NOTIFICATION_COLS} FROM public.ops_notification WHERE id = $1`, [id],
    );
    return (result.rows as Row[]).map(toNotification)[0] as UserNotification;
  }
}

@Injectable()
export class PostgresOutboxRepository {
  private readonly writer: PostgresOutboxWriter;
  constructor(@Inject(PLATFORM_DATABASE_POOL) private readonly pool: Pool) {
    this.writer = new PostgresOutboxWriter(pool);
  }

  async enqueue(entry: OutboxEntry): Promise<OutboxEntry> {
    return this.writer.enqueue({
      dedupeKey: entry.dedupeKey,
      scope: entry.scope,
      principalId: entry.principalId,
      type: entry.type,
      title: entry.title,
      body: entry.body,
      ...(entry.sourceId !== null ? { sourceId: entry.sourceId } : {}),
    });
  }

  async findByDedupeKey(key: string): Promise<OutboxEntry | null> {
    const result = await this.pool.query(
      `SELECT ${OUTBOX_COLS} FROM public.ops_outbox_entry WHERE dedupe_key = $1`, [key],
    );
    return (result.rows as Row[]).map(toOutbox)[0] ?? null;
  }

  async findById(id: string): Promise<OutboxEntry | null> {
    const result = await this.pool.query(
      `SELECT ${OUTBOX_COLS} FROM public.ops_outbox_entry WHERE id = $1`, [id],
    );
    return (result.rows as Row[]).map(toOutbox)[0] ?? null;
  }

  async list(): Promise<OutboxEntry[]> {
    const result = await this.pool.query(
      `SELECT ${OUTBOX_COLS} FROM public.ops_outbox_entry ORDER BY created_at DESC LIMIT 500`,
    );
    return (result.rows as Row[]).map(toOutbox);
  }

  async listPending(): Promise<OutboxEntry[]> {
    const result = await this.pool.query(
      `SELECT ${OUTBOX_COLS} FROM public.ops_outbox_entry
        WHERE status = 'PENDING' ORDER BY created_at ASC LIMIT 500`,
    );
    return (result.rows as Row[]).map(toOutbox);
  }

  async update(entry: OutboxEntry): Promise<OutboxEntry> {
    // Lifecycle transitions (status/attempts/lease) are owned by the 0031
    // SECURITY DEFINER functions in the Worker path; gcos_app has no direct
    // UPDATE grant. This method resolves the authoritative row for API reads.
    return (await this.findById(entry.id)) ?? entry;
  }
}

@Injectable()
export class PostgresPlatformAdminRepository {
  constructor(@Inject(PLATFORM_DATABASE_POOL) private readonly pool: Pool) {}

  async listUsers(): Promise<PlatformUser[]> {
    const result = await this.pool.query(
      `SELECT id, email, role, status, display_name, created_at
         FROM public.ops_platform_user WHERE deleted_at IS NULL
        ORDER BY created_at ASC LIMIT 500`,
    );
    return (result.rows as Row[]).map(toPlatformUser);
  }

  async findUser(id: string): Promise<PlatformUser | null> {
    const result = await this.pool.query(
      `SELECT id, email, role, status, display_name, created_at
         FROM public.ops_platform_user WHERE id = $1 AND deleted_at IS NULL`, [id],
    );
    return (result.rows as Row[]).map(toPlatformUser)[0] ?? null;
  }

  async updateUser(user: PlatformUser): Promise<PlatformUser> {
    await this.pool.query(
      `UPDATE public.ops_platform_user
          SET role = $2, status = $3, display_name = $4
        WHERE id = $1 AND deleted_at IS NULL`,
      [user.id, user.role, user.status, user.displayName],
    );
    return (await this.findUser(user.id)) ?? user;
  }

  async listSettings(): Promise<SystemSetting[]> {
    const result = await this.pool.query(
      `SELECT key, value, updated_at, updated_by
         FROM public.ops_platform_setting ORDER BY key ASC LIMIT 500`,
    );
    return (result.rows as Row[]).map(toSetting);
  }

  async findSetting(key: string): Promise<SystemSetting | null> {
    const result = await this.pool.query(
      `SELECT key, value, updated_at, updated_by
         FROM public.ops_platform_setting WHERE key = $1`, [key],
    );
    return (result.rows as Row[]).map(toSetting)[0] ?? null;
  }

  async saveSetting(setting: SystemSetting): Promise<SystemSetting> {
    await this.pool.query(
      `INSERT INTO public.ops_platform_setting (key, value, updated_at, updated_by)
       VALUES ($1,$2,$3,$4)
       ON CONFLICT (key) DO UPDATE SET
          value=EXCLUDED.value, updated_at=EXCLUDED.updated_at, updated_by=EXCLUDED.updated_by`,
      [setting.key, setting.value, setting.updatedAt, setting.updatedBy],
    );
    return (await this.findSetting(setting.key)) ?? setting;
  }
}

function toPlatformUser(r: Row): PlatformUser {
  return {
    id: String(r.id),
    email: String(r.email),
    displayName: String(r.display_name),
    role: String(r.role) as PlatformUser['role'],
    status: String(r.status) as PlatformUser['status'],
    createdAt: stamp(r.created_at),
  };
}

function toSetting(r: Row): SystemSetting {
  return {
    key: String(r.key),
    value: String(r.value),
    updatedAt: stamp(r.updated_at),
    updatedBy: String(r.updated_by),
  };
}

@Injectable()
export class PostgresOpsAuditRepository {
  constructor(@Inject(PLATFORM_DATABASE_POOL) private readonly pool: Pool) {}

  async append(entry: OpsAuditEntry): Promise<OpsAuditEntry> {
    await this.pool.query(
      `INSERT INTO public.ops_audit_entry
         (id, actor_scope, actor_id, actor_role, action, target, reason,
          result, request_id, created_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
       ON CONFLICT (id) DO NOTHING`,
      [entry.id, entry.actorScope, entry.actorId, entry.actorRole, entry.action, entry.target,
        entry.reason, entry.result, entry.requestId, entry.createdAt],
    );
    return entry;
  }

  async list(): Promise<OpsAuditEntry[]> {
    const result = await this.pool.query(
      `SELECT ${AUDIT_COLS} FROM public.ops_audit_entry
        ORDER BY created_at DESC LIMIT 500`,
    );
    return (result.rows as Row[]).map(toAudit);
  }
}

/**
 * Assemble the durable six-port bundle. Values are the initialized adapter
 * instances; resolveOpsRepository() only runs in postgres mode and fails closed
 * if any constructor above could not be created. No adapter delegates to memory.
 */
@Injectable()
export class PostgresOpsRepositoryBundle {
  readonly disputes: PostgresDisputeRepository;
  readonly tickets: PostgresTicketRepository;
  readonly notifications: PostgresNotificationRepository;
  readonly outbox: PostgresOutboxRepository;
  readonly admin: PostgresPlatformAdminRepository;
  readonly audit: PostgresOpsAuditRepository;

  constructor(@Inject(PLATFORM_DATABASE_POOL) pool: Pool) {
    this.disputes = new PostgresDisputeRepository(pool);
    this.tickets = new PostgresTicketRepository(pool);
    this.notifications = new PostgresNotificationRepository(pool);
    this.outbox = new PostgresOutboxRepository(pool);
    this.admin = new PostgresPlatformAdminRepository(pool);
    this.audit = new PostgresOpsAuditRepository(pool);
  }

  asBundle(): OpsRepositoryBundle {
    return {
      disputes: this.disputes,
      tickets: this.tickets,
      notifications: this.notifications,
      outbox: this.outbox,
      admin: this.admin,
      audit: this.audit,
    };
  }
}
