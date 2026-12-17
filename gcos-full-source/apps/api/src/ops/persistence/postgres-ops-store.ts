import { Inject, Injectable } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { appendFileSync } from 'node:fs';
import { Pool, PoolClient } from 'pg';
import { newUlid } from '@gcos/shared';
import { PLATFORM_DATABASE_POOL } from '../../db/platform-database.module';
import { opsId, opsNow } from '../ops.ids';
import { PostgresOutboxWriter } from '../adapters/postgres-outbox-writer';
import { OpsDomainError } from '../ops.errors';
import type { NotificationEnqueueInput, OutboxEntry } from '../ops.types';
import type { OpsActor } from '../ops.types';
import { readPlatformSupportPrincipal } from '../ops.platform-recipient';
import { applyOpsActorContext } from './ops-context';

export interface AtomicDisputeInput {
  readonly orderNo: string;
  readonly buyerRef: string;
  readonly reason: string;
  readonly actor: OpsActor;
  readonly requestId?: string;
  readonly idempotencyKey?: string;
}

export interface AtomicTicketInput {
  readonly ownerScope: 'BUYER' | 'MERCHANT';
  readonly ownerId: string;
  readonly tenantId: string | null;
  readonly subject: string;
  readonly body: string;
  readonly actor: OpsActor;
  readonly requestId?: string;
  readonly idempotencyKey?: string;
}

export interface AtomicWriteResult<T> {
  readonly value: T;
  /** null on an idempotent replay: no second logical outbox event is created. */
  readonly outbox: OutboxEntry | null;
  readonly committed: boolean;
  readonly replayed: boolean;
}

export type AtomicMutationOperation =
  | 'DISPUTE_EVIDENCE_APPEND'
  | 'TICKET_REPLY'
  | 'TICKET_REOPEN'
  | 'NOTIFICATION_READ'
  | 'DISPUTE_STATUS'
  | 'TICKET_STATUS';

export interface AtomicMutationInput {
  readonly operation: AtomicMutationOperation;
  readonly actor: OpsActor;
  readonly tenantId: string | null;
  readonly targetId: string;
  readonly requestId?: string;
  readonly idempotencyKey?: string;
  readonly reason?: string;
  readonly body?: string;
  readonly content?: string;
  readonly nextStatus?: string;
  readonly notification?: NotificationEnqueueInput;
}

export interface AtomicMutationResult {
  readonly targetId: string;
  readonly status: string | null;
  readonly outbox: OutboxEntry | null;
  readonly committed: boolean;
  readonly replayed: boolean;
}

const MUTATION_AUDIT_ACTION: Record<AtomicMutationOperation, string> = {
  DISPUTE_EVIDENCE_APPEND: 'DISPUTE_EVIDENCE_APPENDED',
  TICKET_REPLY: 'TICKET_REPLIED',
  TICKET_REOPEN: 'TICKET_REOPENED',
  NOTIFICATION_READ: 'NOTIFICATION_READ',
  DISPUTE_STATUS: 'DISPUTE_STATUS_CHANGED',
  TICKET_STATUS: 'TICKET_STATUS_CHANGED',
};

interface IdempotencyClaim {
  readonly replayed: boolean;
  readonly resultRef?: string;
}

type IdempotencyOperation = 'DISPUTE_CREATE' | 'TICKET_CREATE' | AtomicMutationOperation;

interface IdempotencyInput {
  readonly client: PoolClient;
  readonly actor: OpsActor;
  readonly tenantId: string | null;
  readonly operation: IdempotencyOperation;
  readonly callerKey: string | undefined;
  readonly payload: Record<string, unknown>;
  readonly resultRef: string;
}

/**
 * Phase 7 atomic Ops write path. Business HEAD row + 0031 outbox INSERT + audit
 * row are written through ONE PoolClient inside ONE transaction. No in-memory
 * business authority is involved in postgres mode.
 *
 * gcos_app has no DELETE grant on these tables; evidence/audit are append-only.
 */
@Injectable()
export class PostgresOpsStore {
  private readonly writer: PostgresOutboxWriter;

  constructor(@Inject(PLATFORM_DATABASE_POOL) private readonly pool: Pool) {
    this.writer = new PostgresOutboxWriter(pool);
  }

  /**
   * 0056 RLS context: open the transaction and apply the server-derived actor
   * context (platform dual GUC / buyer-own user GUC / merchant tenant GUC).
   */
  private async beginAs(
    client: PoolClient,
    actor: OpsActor | undefined,
    tenantId?: string | null,
  ): Promise<void> {
    await client.query('BEGIN');
    await applyOpsActorContext(client, actor, tenantId);
  }

  /**
   * Phase 9 process-level fault injection. INERT unless GCOS_P9_API_FAULT_HOOK
   * equals PRE_COMMIT. It only writes a marker and optionally sleeps; it never
   * changes SQL, business data, transaction boundaries or commit semantics.
   */
  private async preCommitFaultHook(): Promise<void> {
    if (process.env.GCOS_P9_API_FAULT_HOOK !== 'PRE_COMMIT') return;
    const signal = process.env.GCOS_P9_API_FAULT_SIGNAL_FILE;
    if (signal) {
      appendFileSync(signal, `PRE_COMMIT|${process.pid}|${new Date().toISOString()}\n`);
    }
    const pause = Number(process.env.GCOS_P9_API_FAULT_PAUSE_MS ?? '0');
    if (Number.isFinite(pause) && pause > 0) {
      await new Promise<void>((resolve) => setTimeout(resolve, pause));
    }
  }

  /**
   * Phase 10 post-commit fault injection. INERT unless GCOS_P9_API_FAULT_HOOK
   * equals POST_COMMIT. It only signals/sleeps after COMMIT and before the
   * response is returned; it never alters transaction or business semantics.
   */
  private async postCommitFaultHook(): Promise<void> {
    if (process.env.GCOS_P9_API_FAULT_HOOK !== 'POST_COMMIT') return;
    const signal = process.env.GCOS_P9_API_FAULT_SIGNAL_FILE;
    if (signal) {
      appendFileSync(signal, `POST_COMMIT|${process.pid}|${new Date().toISOString()}\n`);
    }
    const pause = Number(process.env.GCOS_P9_API_FAULT_PAUSE_MS ?? '0');
    if (Number.isFinite(pause) && pause > 0) {
      await new Promise<void>((resolve) => setTimeout(resolve, pause));
    }
  }

  /** Stable, order-independent digest of the canonical request body. */
  private canonicalHash(payload: Record<string, unknown>): string {
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(payload).sort()) sorted[key] = payload[key];
    return createHash('sha256').update(JSON.stringify(sorted)).digest('hex');
  }

  /**
   * Atomic idempotency claim. INSERT ... ON CONFLICT DO NOTHING is the only
   * gate; no SELECT-then-INSERT race. The row is written in the SAME
   * transaction as business/audit/outbox, so any rollback removes the claim.
   */
  private async claimIdempotency(input: IdempotencyInput): Promise<IdempotencyClaim> {
    const requestHash = this.canonicalHash(input.payload);
    const key = input.callerKey ?? `auto:${requestHash}`;
    const scope = input.actor.scope;
    // Merchant actor.id is the tenant; actor.role is the acting user.
    const principalId =
      input.actor.scope === 'MERCHANT' && input.actor.role ? input.actor.role : input.actor.id;
    const tenantKey = input.tenantId ?? 'GLOBAL';
    const params = [scope, principalId, tenantKey, input.operation, key];

    const inserted = await input.client.query(
      `       INSERT INTO public.ops_idempotency_request
         (id, scope, principal_id, tenant_key, operation,
          idempotency_key, tenant_id, request_hash, result_ref)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
       ON CONFLICT (scope, principal_id, tenant_key, operation, idempotency_key)
       DO NOTHING
       RETURNING id`,
      [newUlid(), ...params, input.tenantId, requestHash, input.resultRef],
    );
    if ((inserted.rowCount ?? 0) === 1) return { replayed: false };

    const existing = await input.client.query(
      `SELECT result_ref, request_hash FROM public.ops_idempotency_request
        WHERE scope=$1 AND principal_id=$2 AND tenant_key=$3 AND operation=$4 AND idempotency_key=$5`,
      params,
    );
    if ((existing.rowCount ?? 0) === 0) {
      throw new Error('OPS_IDEMPOTENCY_CLAIM_LOST');
    }
    const row = existing.rows[0] as { result_ref: string; request_hash: string };
    if (row.request_hash !== requestHash) {
      throw new OpsDomainError(
        'OPS_IDEMPOTENCY_CONFLICT',
        'Idempotency key was already used with a different request body',
      );
    }
    return { replayed: true, resultRef: row.result_ref };
  }

  /** Create a buyer dispute + outbox + audit atomically. Buyer rows have no tenant. */
  async createDispute(input: AtomicDisputeInput): Promise<AtomicWriteResult<string>> {
    const client = await this.pool.connect();
    try {
      await this.beginAs(client, input.actor, null);
      const id = opsId('opsdisp');
      const claim = await this.claimIdempotency({
        client,
        actor: input.actor,
        tenantId: null,
        operation: 'DISPUTE_CREATE',
        callerKey: input.idempotencyKey,
        payload: { orderNo: input.orderNo, reason: input.reason },
        resultRef: id,
      });
      if (claim.replayed) {
        await client.query('ROLLBACK');
        return { value: claim.resultRef!, outbox: null, committed: false, replayed: true };
      }
      const now = opsNow();
      await client.query(
        `INSERT INTO public.ops_dispute
           (id, order_no, tenant_id, buyer_ref, reason, status,
            resolution_reason, resolved_by, created_at, updated_at)
         VALUES ($1,$2,NULL,$3,$4,'OPEN',NULL,NULL,$5,$5)`,
        [id, input.orderNo, input.buyerRef, input.reason, now],
      );
      await client.query(
        `INSERT INTO public.ops_audit_entry
           (id, actor_scope, actor_id, actor_role, action, target, reason,
            result, request_id, created_at)
         VALUES ($1,$2,$3,$4,'DISPUTE_CREATED',$5,$6,'success',$7,$8)`,
        [
          opsId('opsaudit'),
          input.actor.scope,
          input.actor.id,
          input.actor.role ?? null,
          `dispute:${id}`,
          input.reason,
          input.requestId ?? null,
          now,
        ],
      );
      const intent: NotificationEnqueueInput = {
        dedupeKey: `dispute:${id}:created`,
        scope: 'PLATFORM',
        principalId: readPlatformSupportPrincipal(),
        type: 'DISPUTE_CREATED',
        title: `新争议 ${id}`,
        body: `订单 ${input.orderNo} 提交争议：${input.reason}`,
        sourceId: id,
      };
      const outbox = await this.writer.enqueueInTransaction(client, intent);
      await this.preCommitFaultHook();
      await client.query('COMMIT');
      await this.postCommitFaultHook();
      return { value: id, outbox, committed: true, replayed: false };
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  /** Create a support ticket + outbox + audit atomically. */
  async createTicket(input: AtomicTicketInput): Promise<AtomicWriteResult<string>> {
    const client = await this.pool.connect();
    try {
      await this.beginAs(client, input.actor, input.tenantId);
      const id = opsId('opstkt');
      const claim = await this.claimIdempotency({
        client,
        actor: input.actor,
        tenantId: input.tenantId,
        operation: 'TICKET_CREATE',
        callerKey: input.idempotencyKey,
        payload: {
          ownerScope: input.ownerScope,
          ownerId: input.ownerId,
          tenantId: input.tenantId,
          subject: input.subject,
          body: input.body,
        },
        resultRef: id,
      });
      if (claim.replayed) {
        await client.query('ROLLBACK');
        return { value: claim.resultRef!, outbox: null, committed: false, replayed: true };
      }
      const now = opsNow();
      await client.query(
        `INSERT INTO public.ops_ticket
           (id, owner_scope, owner_id, tenant_id, subject, body, status,
            assignee_id, created_at, updated_at)
         VALUES ($1,$2,$3,$4,$5,$6,'OPEN',NULL,$7,$7)`,
        [id, input.ownerScope, input.ownerId, input.tenantId, input.subject, input.body, now],
      );
      await client.query(
        `INSERT INTO public.ops_audit_entry
           (id, actor_scope, actor_id, actor_role, action, target, reason,
            result, request_id, created_at)
         VALUES ($1,$2,$3,$4,'TICKET_CREATED',$5,$6,'success',$7,$8)`,
        [
          opsId('opsaudit'),
          input.actor.scope,
          input.actor.id,
          input.actor.role ?? null,
          `ticket:${id}`,
          input.subject,
          input.requestId ?? null,
          now,
        ],
      );
      const targetScope = input.actor.scope === 'PLATFORM' ? input.ownerScope : 'PLATFORM';
      const targetPrincipal = input.actor.scope === 'PLATFORM' ? input.ownerId : readPlatformSupportPrincipal();
      const intent: NotificationEnqueueInput = {
        dedupeKey: `ticket:${id}:created`,
        scope: targetScope,
        principalId: targetPrincipal,
        type: 'TICKET_EVENT',
        title: `工单 ${id} 更新`,
        body: `新工单：${input.subject}`,
        sourceId: id,
      };
      const outbox = await this.writer.enqueueInTransaction(client, intent);
      await this.preCommitFaultHook();
      await client.query('COMMIT');
      await this.postCommitFaultHook();
      return { value: id, outbox, committed: true, replayed: false };
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  /**
   * Phase 14: idempotent non-create Ops mutation. Business mutation, audit row
   * and internal outbox intent are written through ONE PoolClient transaction.
   * Replay returns the prior result reference without a second side effect.
   */
  private async atomicMutation(
    input: AtomicMutationInput,
    apply: (client: PoolClient) => Promise<string | null>,
  ): Promise<AtomicMutationResult> {
    const client = await this.pool.connect();
    try {
      await this.beginAs(client, input.actor, input.tenantId);
      if (input.tenantId) {
        await client.query("SELECT set_config('app.tenant_id', $1, true)", [input.tenantId]);
      }
      const payload = {
        targetId: input.targetId,
        reason: input.reason ?? null,
        body: input.body ?? null,
        content: input.content ?? null,
        nextStatus: input.nextStatus ?? null,
      };
      const claim = await this.claimIdempotency({
        client,
        actor: input.actor,
        tenantId: input.tenantId,
        operation: input.operation,
        callerKey: input.idempotencyKey,
        payload,
        resultRef: input.targetId,
      });
      if (claim.replayed) {
        await client.query('ROLLBACK');
        return {
          targetId: claim.resultRef ?? input.targetId,
          status: null,
          outbox: null,
          committed: false,
          replayed: true,
        };
      }
      const status = await apply(client);
      await client.query(
        `INSERT INTO public.ops_audit_entry
           (id, actor_scope, actor_id, actor_role, action, target, reason,
            result, request_id, created_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,'success',$8,$9)`,
        [
          opsId('opsaudit'),
          input.actor.scope,
          input.actor.id,
          input.actor.role ?? null,
          MUTATION_AUDIT_ACTION[input.operation],
          `${input.operation.toLowerCase()}:${input.targetId}`,
          input.reason ?? input.operation,
          input.requestId ?? null,
          opsNow(),
        ],
      );
      let outbox: OutboxEntry | null = null;
      if (input.notification) {
        outbox = await this.writer.enqueueInTransaction(client, input.notification);
      }
      // Phase 14: keep the same injectable crash windows as the create paths.
      await this.preCommitFaultHook();
      await client.query('COMMIT');
      await this.postCommitFaultHook();
      return { targetId: input.targetId, status, outbox, committed: true, replayed: false };
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  async appendDisputeEvidence(input: AtomicMutationInput): Promise<AtomicMutationResult> {
    return this.atomicMutation(input, async (client) => {
      const current = await client.query(
        `SELECT id, status FROM public.ops_dispute WHERE id = $1 FOR UPDATE`,
        [input.targetId],
      );
      if ((current.rowCount ?? 0) !== 1)
        throw new OpsDomainError('OPS_DISPUTE_NOT_FOUND', '争议不存在');
      const status = String(current.rows[0].status);
      if (!['OPEN', 'EVIDENCE_REQUESTED'].includes(status)) {
        throw new OpsDomainError('OPS_DISPUTE_STATE_CONFLICT', `争议状态 ${status} 不可追加证据`);
      }
      const content = input.content ?? '';
      const digest = createHash('sha256').update(content).digest('hex');
      await client.query(
        `INSERT INTO public.ops_dispute_evidence
           (id, dispute_id, author_scope, author_id, content, sha256, created_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7)`,
        [
          opsId('opsevid'),
          input.targetId,
          input.actor.scope,
          input.actor.id,
          content,
          digest,
          opsNow(),
        ],
      );
      if (input.nextStatus) {
        await client.query(
          `UPDATE public.ops_dispute SET status=$2, updated_at=now() WHERE id=$1`,
          [input.targetId, input.nextStatus],
        );
        return input.nextStatus;
      }
      return status;
    });
  }

  async replyTicket(input: AtomicMutationInput): Promise<AtomicMutationResult> {
    return this.atomicMutation(input, async (client) => {
      const current = await client.query(
        `SELECT id, status, owner_scope, owner_id FROM public.ops_ticket WHERE id = $1 FOR UPDATE`,
        [input.targetId],
      );
      if ((current.rowCount ?? 0) !== 1)
        throw new OpsDomainError('OPS_TICKET_NOT_FOUND', '工单不存在');
      const row = current.rows[0] as { status: string; owner_scope: string; owner_id: string };
      if (['RESOLVED', 'CLOSED'].includes(row.status)) {
        throw new OpsDomainError('OPS_TICKET_STATE_CONFLICT', `工单状态 ${row.status} 不可回复`);
      }
      if (input.actor.scope !== 'PLATFORM' && row.owner_id !== input.actor.id) {
        throw new OpsDomainError('OPS_TICKET_FORBIDDEN', '非工单所有人不可回复');
      }
      await client.query(
        `INSERT INTO public.ops_ticket_reply
           (id, ticket_id, author_scope, author_id, body, created_at)
         VALUES ($1,$2,$3,$4,$5,$6)`,
        [
          opsId('opsreply'),
          input.targetId,
          input.actor.scope,
          input.actor.id,
          input.body ?? '',
          opsNow(),
        ],
      );
      const nextStatus =
        input.actor.scope === 'PLATFORM'
          ? 'WAITING_CUSTOMER'
          : ['ASSIGNED', 'IN_PROGRESS', 'WAITING_CUSTOMER', 'REOPEN'].includes(row.status)
            ? 'IN_PROGRESS'
            : row.status;
      if (nextStatus !== row.status) {
        await client.query(`UPDATE public.ops_ticket SET status=$2, updated_at=now() WHERE id=$1`, [
          input.targetId,
          nextStatus,
        ]);
      }
      return nextStatus;
    });
  }

  async reopenTicket(input: AtomicMutationInput): Promise<AtomicMutationResult> {
    return this.atomicMutation(input, async (client) => {
      const current = await client.query(
        `SELECT id, status, owner_id FROM public.ops_ticket WHERE id = $1 FOR UPDATE`,
        [input.targetId],
      );
      if ((current.rowCount ?? 0) !== 1)
        throw new OpsDomainError('OPS_TICKET_NOT_FOUND', '工单不存在');
      const row = current.rows[0] as { status: string; owner_id: string };
      if (input.actor.scope !== 'PLATFORM' && row.owner_id !== input.actor.id) {
        throw new OpsDomainError('OPS_TICKET_FORBIDDEN', '非工单所有人不可重开');
      }
      await client.query(
        `UPDATE public.ops_ticket SET status='REOPEN', updated_at=now() WHERE id=$1`,
        [input.targetId],
      );
      return 'REOPEN';
    });
  }

  async markNotificationRead(input: AtomicMutationInput): Promise<AtomicMutationResult> {
    return this.atomicMutation(input, async (client) => {
      const owned = await client.query(
        `SELECT scope, principal_id FROM public.ops_notification WHERE id = $1 FOR UPDATE`,
        [input.targetId],
      );
      if ((owned.rowCount ?? 0) !== 1) {
        throw new OpsDomainError('OPS_NOTIFICATION_NOT_FOUND', '通知不存在');
      }
      const row = owned.rows[0] as { scope: string; principal_id: string };
      if (row.scope !== input.actor.scope || row.principal_id !== input.actor.id) {
        throw new OpsDomainError('OPS_NOTIFICATION_FORBIDDEN', '非通知所有人不可标记已读');
      }
      await client.query(
        `UPDATE public.ops_notification SET read_at=now() WHERE id=$1 AND read_at IS NULL`,
        [input.targetId],
      );
      return 'READ';
    });
  }

  async transitionDispute(input: AtomicMutationInput): Promise<AtomicMutationResult> {
    return this.atomicMutation(input, async (client) => {
      const target = input.nextStatus;
      if (!target) throw new OpsDomainError('OPS_STATUS_REQUIRED', '目标状态缺失');
      const r = await client.query(
        `UPDATE public.ops_dispute
            SET status=$2,
                resolution_reason=CASE WHEN $2 IN ('RESOLVED_BUYER','RESOLVED_MERCHANT','CANCELLED') THEN $3 ELSE resolution_reason END,
                resolved_by=CASE WHEN $2 IN ('RESOLVED_BUYER','RESOLVED_MERCHANT','CANCELLED') THEN $4 ELSE resolved_by END,
                updated_at=now()
          WHERE id=$1 RETURNING status`,
        [input.targetId, target, input.reason ?? null, input.actor.id],
      );
      if ((r.rowCount ?? 0) !== 1) throw new OpsDomainError('OPS_DISPUTE_NOT_FOUND', '争议不存在');
      return String(r.rows[0].status);
    });
  }

  async transitionTicket(input: AtomicMutationInput): Promise<AtomicMutationResult> {
    return this.atomicMutation(input, async (client) => {
      const target = input.nextStatus;
      if (!target) throw new OpsDomainError('OPS_STATUS_REQUIRED', '目标状态缺失');
      const r = await client.query(
        `UPDATE public.ops_ticket SET status=$2, updated_at=now() WHERE id=$1 RETURNING status`,
        [input.targetId, target],
      );
      if ((r.rowCount ?? 0) !== 1) throw new OpsDomainError('OPS_TICKET_NOT_FOUND', '工单不存在');
      return String(r.rows[0].status);
    });
  }

  /** Read one dispute by id (buyer rows: no tenant context needed). */
  async readDispute(id: string, actor?: OpsActor): Promise<Record<string, unknown> | null> {
    const sql = `SELECT id, order_no, tenant_id, buyer_ref, reason, status,
              resolution_reason, resolved_by, created_at, updated_at
         FROM public.ops_dispute WHERE id = $1`;
    if (!actor) {
      // No server-resolved actor: caller must already hold a scoped context.
      const r = await this.pool.query(sql, [id]);
      return (r.rowCount ?? 0) > 0 ? (r.rows[0] as Record<string, unknown>) : null;
    }
    const client = await this.pool.connect();
    try {
      await this.beginAs(client, actor, null);
      const r = await client.query(sql, [id]);
      await client.query('COMMIT');
      return (r.rowCount ?? 0) > 0 ? (r.rows[0] as Record<string, unknown>) : null;
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  /** Read one ticket by id. */
  async readTicket(id: string): Promise<Record<string, unknown> | null> {
    const r = await this.pool.query(
      `SELECT id, owner_scope, owner_id, tenant_id, subject, body, status,
              assignee_id, created_at, updated_at
         FROM public.ops_ticket WHERE id = $1`,
      [id],
    );
    return (r.rowCount ?? 0) > 0 ? (r.rows[0] as Record<string, unknown>) : null;
  }

  /**
   * Shadow projection: run the FULL atomic write sequence (business + outbox +
   * audit) then ROLLBACK. Validates that the atomic path would succeed without
   * ever making PostgreSQL an authority. Memory stays authoritative.
   */
  async projectDispute(input: AtomicDisputeInput): Promise<{ wouldSucceed: boolean }> {
    const client = await this.pool.connect();
    try {
      await this.beginAs(client, input.actor, null);
      const id = opsId('opsdisp');
      const now = opsNow();
      await client.query(
        `INSERT INTO public.ops_dispute
           (id, order_no, tenant_id, buyer_ref, reason, status,
            resolution_reason, resolved_by, created_at, updated_at)
         VALUES ($1,$2,NULL,$3,$4,'OPEN',NULL,NULL,$5,$5)`,
        [id, input.orderNo, input.buyerRef, input.reason, now],
      );
      await client.query(
        `INSERT INTO public.ops_audit_entry
           (id, actor_scope, actor_id, actor_role, action, target, reason,
            result, request_id, created_at)
         VALUES ($1,$2,$3,$4,'DISPUTE_CREATED',$5,$6,'success',$7,$8)`,
        [
          opsId('opsaudit'),
          input.actor.scope,
          input.actor.id,
          input.actor.role ?? null,
          `dispute:${id}`,
          input.reason,
          input.requestId ?? null,
          now,
        ],
      );
      await this.writer.enqueueInTransaction(client, {
        dedupeKey: `dispute:${id}:created`,
        scope: 'PLATFORM',
        principalId: readPlatformSupportPrincipal(),
        type: 'DISPUTE_CREATED',
        title: `新争议 ${id}`,
        body: `订单 ${input.orderNo} 提交争议：${input.reason}`,
        sourceId: id,
      });
      await client.query('ROLLBACK');
      return { wouldSucceed: true };
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }
}
