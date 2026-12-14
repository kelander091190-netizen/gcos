import { createHash } from 'node:crypto';
import {
  BadRequestException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { Pool } from 'pg';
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
 * the existing pure domain rules. A decision is admissible only when the
 * authenticated reviewer differs from the recorded requester and the period
 * is OPEN.
 */
@Injectable()
export class FinanceGovernanceService {
  constructor(@Inject(DATABASE_POOL) private readonly pool: Pool) {}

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
    const event: GovernanceEvent = {
      kind: KIND,
      eventType: 'APPROVAL_REQUEST',
      applicationId: input.applicationId,
      period: input.period,
      requestedBy: input.requestedBy,
      status: 'REQUESTED',
      eventAt: Date.now(),
    };
    await this.append(APPROVAL_PREFIX, input.applicationId, event);
    return this.approvalView(event);
  }

  async decideApproval(input: {
    applicationId: string;
    reviewerId: string;
    action: ApprovalAction;
    reason: string;
  }): Promise<Record<string, unknown>> {
    const events = await this.load(APPROVAL_PREFIX, input.applicationId);
    if (events.some((event) => event.eventType === 'APPROVAL_DECISION')) {
      fail('FINANCE_APPROVAL_DECIDED', 'Approval request has already been decided');
    }
    const request = events.find((event) => event.eventType === 'APPROVAL_REQUEST');
    if (!request?.requestedBy) {
      throw new NotFoundException('Approval request not found');
    }
    const period = await this.periodState(request.period);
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
    await this.append(APPROVAL_PREFIX, input.applicationId, event);
    return this.approvalView(event);
  }

  async getApproval(applicationId: string): Promise<Record<string, unknown>> {
    const latest = await this.latest(APPROVAL_PREFIX, applicationId);
    if (!latest) throw new NotFoundException('Approval request not found');
    return this.approvalView(latest);
  }

  async periodState(period: string): Promise<PeriodLockState> {
    const latest = await this.latest(PERIOD_PREFIX, period);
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

  async lockPeriod(input: {
    period: string;
    target: Exclude<PeriodState, 'OPEN'>;
    actorId: string;
  }): Promise<PeriodLockState> {
    const current = await this.periodState(input.period);
    const next = transitionPeriod(current, input.target, input.actorId, new Date().toISOString());
    if (!next)
      fail('FINANCE_PERIOD_TRANSITION_INVALID', 'Period lock transition is not admissible');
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
    await this.append(PERIOD_PREFIX, input.period, event);
    return next;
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

  private async append(prefix: string, key: string, event: GovernanceEvent): Promise<void> {
    const digest = payloadHash(event);
    await this.pool.query(
      `INSERT INTO public.ops_idempotency_request
         (id, scope, principal_id, tenant_id, tenant_key, operation,
          idempotency_key, request_hash, result_ref, created_at)
       VALUES ($1,'PLATFORM',$2,NULL,'PLATFORM','TICKET_STATUS',$3,$4,$5, to_timestamp($6 / 1000.0))`,
      [
        newUlid(),
        `${prefix}${key}`,
        `${event.eventType}:${newUlid()}`,
        digest,
        JSON.stringify({ ...event, requestHash: digest }),
        event.eventAt,
      ],
    );
  }

  private async load(prefix: string, key: string): Promise<GovernanceEvent[]> {
    const result = await this.pool.query<{ result_ref: string }>(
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

  private async latest(prefix: string, key: string): Promise<GovernanceEvent | null> {
    const events = await this.load(prefix, key);
    return events.length === 0 ? null : events[events.length - 1];
  }
}
