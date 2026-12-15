import { Inject, Injectable } from '@nestjs/common';
import { isUlid, newUlid } from '@gcos/shared';
import type { Pool, PoolClient } from 'pg';
import { DATABASE_POOL } from '../db/database.module';
import { OpsAuditService } from './ops.audit';
import { opsForbidden, opsNotFound, opsStateConflict } from './ops.errors';
import type { OpsActor } from './ops.types';

/**
 * Platform task centre read/write model.
 *
 * Uses the already-migrated 0048 `public.ops_task` + append-only
 * `public.ops_task_event` tables. No static arrays, no new domain state
 * machine: the SQL CHECK constraints own the five legal states. Platform rows
 * are read under the fail-closed PLATFORM RLS branch (both GUCs set locally in
 * one transaction); tenant rows stay invisible here.
 *
 * NOT a payment/fulfillment/refund state machine. SLA timestamps come from the
 * stored `due_at`; no SLA business policy is invented by this service.
 */

export const OPS_TASK_STATES = ['OPEN', 'ASSIGNED', 'IN_PROGRESS', 'DONE', 'CANCELLED'] as const;
export type OpsTaskState = (typeof OPS_TASK_STATES)[number];
export const OPS_TASK_PRIORITIES = ['LOW', 'NORMAL', 'HIGH', 'URGENT'] as const;
export type OpsTaskPriority = (typeof OPS_TASK_PRIORITIES)[number];

export interface OpsTaskView {
  readonly id: string;
  readonly scope: 'PLATFORM';
  readonly taskType: string;
  readonly title: string;
  readonly state: OpsTaskState;
  readonly priority: OpsTaskPriority;
  readonly createdByRef: string;
  readonly assigneeRef: string | null;
  readonly source: string | null;
  readonly relatedDisputeId: string | null;
  readonly relatedRefundId: string | null;
  readonly payload: Readonly<Record<string, unknown>>;
  readonly dueAt: string | null;
  readonly slaOverdue: boolean;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface OpsTaskListQuery {
  readonly state?: string;
  readonly priority?: string;
  readonly assigneeRef?: string;
  readonly limit?: number;
  readonly offset?: number;
}

export interface OpsTaskAuditInput {
  readonly actor: OpsActor;
  readonly action: string;
  readonly taskId: string;
  readonly requestId?: string;
}

const OPEN_STATES: readonly OpsTaskState[] = ['OPEN', 'ASSIGNED', 'IN_PROGRESS'];

const TRANSITIONS: Readonly<Record<OpsTaskState, readonly OpsTaskState[]>> = Object.freeze({
  OPEN: ['ASSIGNED', 'CANCELLED'],
  ASSIGNED: ['IN_PROGRESS', 'OPEN', 'CANCELLED'],
  IN_PROGRESS: ['DONE', 'ASSIGNED', 'CANCELLED'],
  DONE: [],
  CANCELLED: [],
});

const EVENTS: Readonly<Record<string, string>> = Object.freeze({
  'OPEN->ASSIGNED': 'ASSIGN',
  'ASSIGNED->OPEN': 'UNASSIGN',
  'ASSIGNED->IN_PROGRESS': 'START',
  'IN_PROGRESS->ASSIGNED': 'UNASSIGN',
  'IN_PROGRESS->DONE': 'COMPLETE',
  'OPEN->CANCELLED': 'CANCEL',
  'ASSIGNED->CANCELLED': 'CANCEL',
  'IN_PROGRESS->CANCELLED': 'CANCEL',
});

function toView(row: Record<string, unknown>): OpsTaskView {
  const state = String(row.state) as OpsTaskState;
  const payload = (row.payload && typeof row.payload === 'object' ? row.payload : {}) as Record<
    string,
    unknown
  >;
  const dueAt = row.due_at ? new Date(row.due_at as Date | string).toISOString() : null;
  return Object.freeze({
    id: String(row.id).trim(),
    scope: 'PLATFORM',
    taskType: String(row.task_type),
    title: String(row.title),
    state,
    priority: String(row.priority) as OpsTaskPriority,
    createdByRef: String(row.created_by_ref).trim(),
    assigneeRef: row.assignee_ref ? String(row.assignee_ref).trim() : null,
    source: typeof payload.source === 'string' ? payload.source : null,
    relatedDisputeId: typeof payload.disputeId === 'string' ? payload.disputeId : null,
    relatedRefundId: typeof payload.refundId === 'string' ? payload.refundId : null,
    payload: Object.freeze(payload),
    dueAt,
    slaOverdue: Boolean(dueAt && OPEN_STATES.includes(state) && new Date(dueAt).getTime() < Date.now()),
    createdAt: new Date(row.created_at as Date | string).toISOString(),
    updatedAt: new Date(row.updated_at as Date | string).toISOString(),
  });
}

@Injectable()
export class OpsTaskService {
  constructor(
    @Inject(DATABASE_POOL) private readonly pool: Pool,
    private readonly audit: OpsAuditService,
  ) {}

  /** Fail-closed PLATFORM-scope transaction; tenant rows are never visible. */
  private async withPlatform<T>(actor: OpsActor, fn: (client: PoolClient) => Promise<T>): Promise<T> {
    if (!isUlid(actor.id)) throw opsForbidden('平台任务需要有效的平台身份');
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(`SELECT set_config('app.platform_ops_scope', '1', true)`);
      await client.query(`SELECT set_config('app.platform_actor_id', $1, true)`, [actor.id]);
      const result = await fn(client);
      await client.query('COMMIT');
      return result;
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  async list(actor: OpsActor, query: OpsTaskListQuery): Promise<readonly OpsTaskView[]> {
    return this.withPlatform(actor, async (client) => {
      const limit = Math.min(200, Math.max(1, Math.trunc(query.limit ?? 50)));
      const offset = Math.max(0, Math.trunc(query.offset ?? 0));
      const r = await client.query(
        `SELECT * FROM public.ops_task
          WHERE scope='PLATFORM'
            AND ($1::text IS NULL OR state = $1)
            AND ($2::text IS NULL OR priority = $2)
            AND ($3::text IS NULL OR assignee_ref = $3)
          ORDER BY (due_at IS NOT NULL AND due_at < now()) DESC, created_at DESC, id ASC
          LIMIT $4 OFFSET $5`,
        [query.state ?? null, query.priority ?? null, query.assigneeRef ?? null, limit, offset],
      );
      return (r.rows ?? []).map((row) => toView(row as Record<string, unknown>));
    });
  }

  async get(actor: OpsActor, id: string): Promise<OpsTaskView | null> {
    return this.withPlatform(actor, async (client) => {
      const r = await client.query(
        `SELECT * FROM public.ops_task WHERE scope='PLATFORM' AND id=$1`,
        [id],
      );
      const row = r.rows[0];
      return row ? toView(row as Record<string, unknown>) : null;
    });
  }

  /** Apply one of the DB-owned state transitions + append one audit event. */
  async transition(
    actor: OpsActor,
    id: string,
    target: OpsTaskState,
    assigneeRef: string | null,
    audit: OpsTaskAuditInput,
  ): Promise<OpsTaskView> {
    if (assigneeRef !== null && !isUlid(assigneeRef)) {
      throw opsForbidden('任务负责人必须是有效的用户 ID');
    }
    return this.withPlatform(actor, async (client) => {
      const r = await client.query(
        `SELECT * FROM public.ops_task WHERE scope='PLATFORM' AND id=$1 FOR UPDATE`,
        [id],
      );
      const row = r.rows[0] as Record<string, unknown> | undefined;
      if (!row) throw opsNotFound('ops_task');
      const from = String(row.state) as OpsTaskState;
      if (!TRANSITIONS[from].includes(target)) {
        throw opsStateConflict(from, target);
      }
      const event = EVENTS[`${from}->${target}`];
      if (!event) throw opsStateConflict(from, target);

      await client.query(
        `UPDATE public.ops_task
            SET state=$3, assignee_ref=CASE WHEN $4::text IS NULL THEN assignee_ref ELSE $4 END,
                updated_at=now()
          WHERE id=$1 AND scope='PLATFORM' AND state=$2`,
        [id, from, target, assigneeRef],
      );
      await client.query(
        `INSERT INTO public.ops_task_event
           (id, tenant_id, scope, task_id, event, from_state, to_state, actor_ref, note, occurred_at)
         VALUES ($1,NULL,'PLATFORM',$2,$3,$4,$5,$6,$7,now())`,
        [
          newUlid(),
          id,
          event,
          from,
          target,
          actor.id,
          `${audit.action}:${audit.requestId ?? 'no-request-id'}`,
        ],
      );
      this.audit.record({
        actor,
        action: audit.action,
        target: `ops_task:${id}`,
        requestId: audit.requestId,
      });
      const updated = await client.query(
        `SELECT * FROM public.ops_task WHERE scope='PLATFORM' AND id=$1`,
        [id],
      );
      return toView(updated.rows[0] as Record<string, unknown>);
    });
  }
}
