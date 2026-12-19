import { createHash } from 'node:crypto';
import {
  BadRequestException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { Pool, PoolClient } from 'pg';
import { newUlid } from '@gcos/shared';
import { DATABASE_POOL } from '../../db/database.module';
import {
  evaluateApproval,
  transitionPeriod,
  type ApprovalAction,
  type PeriodLockState,
  type PeriodState,
} from '../domain/approval-and-period-lock';
import { apiError } from '../../common/api-error';

const KIND = 'finance_governance_v1';
const APPROVAL_PREFIX = 'finance-approval:';
const PERIOD_PREFIX = 'finance-period:';

type GovernanceEventType = 'APPROVAL_REQUEST' | 'APPROVAL_DECISION' | 'PERIOD_LOCK';

interface GovernanceEvent {
  readonly kind: typeof KIND;
  readonly eventType: GovernanceEventType;
  readonly applicationId?: string;
  readonly period: string;
  readonly requestedBy?: string;
  readonly reviewerId?: string;
  readonly action?: ApprovalAction;
  readonly reason?: string;
  readonly state?: PeriodState;
  readonly lockedAt?: string | null;
  readonly lockedBy?: string | null;
  readonly status: string;
  readonly eventAt: number;
}

type StoredGovernanceEvent = GovernanceEvent & { requestHash?: string };

/**
 * Minimal query surface shared by Pool and PoolClient. Every mutating method
 * works on a checked-out client inside one transaction so the advisory lock,
 * the guard claim and the audit append commit atomically.
 */
interface Queryable {
  query(
    sql: string,
    params?: readonly unknown[],
  ): Promise<{ rows: Array<Record<string, unknown>>; rowCount: number | null }>;
}

function asQueryable(source: Pool | PoolClient): Queryable {
  return source as unknown as Queryable;
}

function payloadHash(event: GovernanceEvent): string {
  return createHash('sha256').update(JSON.stringify(event)).digest('hex');
}

function parseEvent(value: unknown): GovernanceEvent | null {
  if (typeof value !== 'string') return null;
  try {
    const stored = JSON.parse(value) as StoredGovernanceEvent;
    if (
      stored.kind !== KIND ||
      typeof stored.period !== 'string' ||
      typeof stored.eventAt !== 'number'
    ) {
      return null;
    }
    const storedHash = stored.requestHash;
    const event: Record<string, unknown> = { ...stored };
    delete event.requestHash;
    if (
      typeof storedHash !== 'string' ||
      payloadHash(event as unknown as GovernanceEvent) !== storedHash
    ) {
      return null;
    }
    return event as unknown as GovernanceEvent;
  } catch {
    return null;
  }
}

function fail(code: string, message: string, forbidden = false): never {
  const envelope = apiError(code as never, message, 'finance-governance');
  if (forbidden) throw new ForbiddenException(JSON.stringify(envelope));
  throw new BadRequestException(JSON.stringify(envelope));
}

/**
 * Phase 24 C4/C5 persistence adapter.
 *
 * Approval and accounting-period governance are append-only events in the
 * controlled `ops_idempotency_request` store (INSERT/SELECT granted to
 * gcos_app). This module performs NO money movement and NO ledger mutation;
 * it only records authorization decisions and monotonic period states using
 * the existing pure domain rules.
 *
 * P0-03 concurrency contract (migration 0071 required):
 *   - every mutation runs in ONE transaction behind a transaction-scoped
 *     advisory lock keyed by the application/period;
 *   - a unique-key guard claim (INSERT ... ON CONFLICT DO NOTHING RETURNING)
 *     decides the winner at the database level, not in application memory;
 *   - a losing concurrent claimant gets an explicit finance error code and
 *     writes no second decision/period state;
 *   - audit events remain append-only and the winning event is fully retained.
 */
@Injectable()
export class FinanceGovernanceService {
  constructor(@Inject(DATABASE_POOL) private readonly pool: Pool) {}

  /** Serialize a logical governance key at the database, not in this process. */
  private async withQueueLock<T>(
    lockKey: string,
    fn: (client: PoolClient) => Promise<T>,
  ): Promise<T> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('SELECT pg_advisory_xact_lock(hashtext($1)::bigint)', [lockKey]);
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

  async createApprovalRequest(input: {
    applicationId: string;
    requestedBy: string;
    period: string;
  }): Promise<Record<string, unknown>> {
    if (!/^[0-9A-HJKMNP-TV-Z]{26}$/.test(input.applicationId)) {
      fail('FINANCE_APPLICATION_INVALID', 'Invalid application id');
    }
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(input.period)) {
      fail('FINANCE_PERIOD_INVALID', 'Invalid accounting period');
    }
    if (!/^[0-9A-HJKMNP-TV-Z]{26}$/.test(input.requestedBy)) {
      fail('FINANCE_REQUESTER_INVALID', 'Invalid requester');
    }
    return this.withQueueLock(`finance-governance:approval:${input.applicationId}`, async (client) => {
      const exec = asQueryable(client);
      const existing = await this.latestOn(exec, APPROVAL_PREFIX, input.applicationId);
      if (existing?.eventType === 'APPROVAL_REQUEST') {
        return this.approvalView(existing);
      }
      const event: GovernanceEvent = {
        kind: KIND,
        eventType: 'APPROVAL_REQUEST',
        applicationId: input.applicationId,
        period: input.period,
        requestedBy: input.requestedBy,
        status: 'REQUESTED',
        eventAt: Date.now(),
      };
      const inserted = await this.appendOn(
        exec,
        APPROVAL_PREFIX,
        input.applicationId,
        event,
        `FINANCE_REQUEST:${input.applicationId}`,
      );
      if (!inserted) {
        // A concurrent equal-key request won; never fabricate a view with this
        // caller's requester when a different request is already persisted.
        const winner = await this.latestOn(exec, APPROVAL_PREFIX, input.applicationId);
        if (winner) return this.approvalView(winner);
        fail('VALIDATION_ERROR', 'Approval request write conflict');
      }
      return this.approvalView(event);
    });
  }

  async decideApproval(input: {
    applicationId: string;
    reviewerId: string;
    action: ApprovalAction;
    reason: string;
  }): Promise<Record<string, unknown>> {
    return this.withQueueLock(`finance-governance:approval:${input.applicationId}`, async (client) => {
      const exec = asQueryable(client);
      const events = await this.loadOn(exec, APPROVAL_PREFIX, input.applicationId);
      if (events.some((event) => event.eventType === 'APPROVAL_DECISION')) {
        fail('FINANCE_APPROVAL_DECIDED', 'Approval request has already been decided');
      }
      const request = events.find((event) => event.eventType === 'APPROVAL_REQUEST');
      if (!request?.requestedBy) {
        throw new NotFoundException('Approval request not found');
      }
      const period = await this.periodStateOn(exec, request.period);
      const verdict = evaluateApproval({
        applicationId: input.applicationId,
        requestedBy: request.requestedBy,
        reviewerId: input.reviewerId,
        action: input.action,
        reason: input.reason,
        period: request.period,
        periodState: period.state,
      });
      if (!verdict.allowed) fail(verdict.code ?? 'FINANCE_APPROVAL_DENIED', verdict.message);

      const event: GovernanceEvent = {
        kind: KIND,
        eventType: 'APPROVAL_DECISION',
        applicationId: input.applicationId,
        period: request.period,
        requestedBy: request.requestedBy,
        reviewerId: input.reviewerId,
        action: input.action,
        reason: input.reason,
        status: input.action === 'APPROVE' ? 'APPROVED' : 'REJECTED',
        eventAt: Date.now(),
      };
      const eventId = newUlid();
      // The guard claim is the DB-level winner election (0071). A loser fails
      // here before appending any second decision event.
      if (
        !(await this.claimDecision(
          exec,
          input.applicationId,
          eventId,
          event.status as 'APPROVED' | 'REJECTED',
        ))
      ) {
        fail('FINANCE_APPROVAL_DECIDED', 'Approval request has already been decided');
      }
      if (
        !(await this.appendOn(
          exec,
          APPROVAL_PREFIX,
          input.applicationId,
          event,
          `FINANCE_DECISION:${input.applicationId}`,
          eventId,
        ))
      ) {
        fail('FINANCE_APPROVAL_DECIDED', 'Approval request has already been decided');
      }
      return this.approvalView(event);
    });
  }

  async getApproval(applicationId: string): Promise<Record<string, unknown>> {
    const latest = await this.latestOn(this.pool, APPROVAL_PREFIX, applicationId);
    if (!latest) throw new NotFoundException('Approval request not found');
    return this.approvalView(latest);
  }

  async periodState(period: string): Promise<PeriodLockState> {
    return this.periodStateOn(this.pool, period);
  }

  async lockPeriod(input: {
    period: string;
    target: Exclude<PeriodState, 'OPEN'>;
    actorId: string;
  }): Promise<PeriodLockState> {
    return this.withQueueLock(`finance-governance:period:${input.period}`, async (client) => {
      const exec = asQueryable(client);
      const current = await this.periodStateOn(exec, input.period);
      const changedAt = new Date().toISOString();
      const next = transitionPeriod(current, input.target, input.actorId, changedAt);
      if (!next)
        fail('FINANCE_PERIOD_TRANSITION_INVALID', 'Period lock transition is not admissible');

      const eventId = newUlid();
      if (
        !(await this.claimPeriodState(
          exec,
          input.period,
          next.state as 'LOCKED' | 'CLOSED',
          eventId,
        ))
      ) {
        fail('FINANCE_PERIOD_TRANSITION_INVALID', 'Period transition was concurrently claimed');
      }
      const event: GovernanceEvent = {
        kind: KIND,
        eventType: 'PERIOD_LOCK',
        period: input.period,
        state: next.state,
        lockedAt: next.lockedAt,
        lockedBy: next.lockedBy,
        status: next.state,
        eventAt: Date.now(),
      };
      if (
        !(await this.appendOn(
          exec,
          PERIOD_PREFIX,
          input.period,
          event,
          `FINANCE_PERIOD:${input.period}:${next.state}`,
          eventId,
        ))
      ) {
        fail('FINANCE_PERIOD_TRANSITION_INVALID', 'Period transition was concurrently written');
      }
      return next;
    });
  }

  private approvalView(event: GovernanceEvent): Record<string, unknown> {
    return {
      application_id: event.applicationId,
      period: event.period,
      requested_by: event.requestedBy ?? null,
      reviewer_id: event.reviewerId ?? null,
      action: event.action ?? null,
      reason: event.reason ?? null,
      status: event.status,
      updated_at: new Date(event.eventAt).toISOString(),
    };
  }

  /**
   * Append one governance audit event with a deterministic logical key.
   * ON CONFLICT DO NOTHING + RETURNING makes the write result observable inside
   * the transaction: rowCount 0 means a logical duplicate already exists.
   */
  private async appendOn(
    exec: Queryable,
    prefix: string,
    key: string,
    event: GovernanceEvent,
    idempotencyKey: string,
    eventId: string = newUlid(),
  ): Promise<boolean> {
    const digest = payloadHash(event);
    const result = await exec.query(
      `INSERT INTO public.ops_idempotency_request
         (id, scope, principal_id, tenant_id, tenant_key, operation,
          idempotency_key, request_hash, result_ref, created_at)
       VALUES ($1,'PLATFORM',$2,NULL,'PLATFORM','TICKET_STATUS',$3,$4,$5, to_timestamp($6 / 1000.0))
       ON CONFLICT (scope, principal_id, tenant_key, operation, idempotency_key)
       DO NOTHING RETURNING id`,
      [
        eventId,
        `${prefix}${key}`,
        idempotencyKey,
        digest,
        JSON.stringify({ ...event, requestHash: digest }),
        event.eventAt,
      ],
    );
    return (result.rowCount ?? 0) > 0;
  }

  private async claimDecision(
    exec: Queryable,
    applicationId: string,
    eventId: string,
    status: 'APPROVED' | 'REJECTED',
  ): Promise<boolean> {
    const result = await exec.query(
      `INSERT INTO public.finance_governance_decision_guard
         (application_id, decision_event_id, status)
       VALUES ($1, $2, $3)
       ON CONFLICT (application_id) DO NOTHING RETURNING application_id`,
      [applicationId, eventId, status],
    );
    return (result.rowCount ?? 0) > 0;
  }

  private async claimPeriodState(
    exec: Queryable,
    period: string,
    state: 'LOCKED' | 'CLOSED',
    eventId: string,
  ): Promise<boolean> {
    const result = await exec.query(
      `INSERT INTO public.finance_governance_period_guard
         (period, state, transition_event_id)
       VALUES ($1, $2, $3)
       ON CONFLICT (period, state) DO NOTHING RETURNING period`,
      [period, state, eventId],
    );
    return (result.rowCount ?? 0) > 0;
  }

  private async loadOn(exec: Queryable, prefix: string, key: string): Promise<GovernanceEvent[]> {
    const result = await exec.query(
      `SELECT result_ref FROM public.ops_idempotency_request
        WHERE scope = 'PLATFORM' AND principal_id = $1
          AND operation IN ('TICKET_CREATE','TICKET_STATUS')
        ORDER BY created_at ASC`,
      [`${prefix}${key}`],
    );
    return result.rows
      .map((row) => parseEvent(row.result_ref))
      .filter((e): e is GovernanceEvent => e !== null);
  }

  private async latestOn(exec: Queryable, prefix: string, key: string): Promise<GovernanceEvent | null> {
    const events = await this.loadOn(exec, prefix, key);
    return events.length === 0 ? null : events[events.length - 1];
  }

  private async periodStateOn(exec: Queryable, period: string): Promise<PeriodLockState> {
    const latest = await this.latestOn(exec, PERIOD_PREFIX, period);
    if (latest) {
      return {
        period,
        state: (latest.state ?? 'OPEN') as PeriodState,
        lockedAt: latest.lockedAt ?? null,
        lockedBy: latest.lockedBy ?? null,
      };
    }
    return { period, state: 'OPEN', lockedAt: null, lockedBy: null };
  }

}
