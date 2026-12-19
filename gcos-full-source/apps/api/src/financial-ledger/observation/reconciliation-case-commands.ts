/**
 * FIN-003 + FIN-006 command service.
 *
 * FIN-003: detect a three-way difference with the frozen pure function and,
 *   only when a real difference exists, persist a case through the existing
 *   ReconciliationService -> ReconciliationPort (Postgres SECURITY DEFINER).
 * FIN-006: record human escalation events through an append-only store. No
 *   journal is posted, no case is auto-resolved and no fund is moved.
 */
import { Inject, Injectable } from '@nestjs/common';
import { createHash } from 'node:crypto';
import type { Pool } from 'pg';
import { newUlid } from '@gcos/shared';
import { DATABASE_POOL } from '../../db/database.module';
import { reconcileThreeWay, type OrderObservation, type PaymentObservation, type LedgerObservation } from '../../unified/reconciliation';
import { ReconciliationService } from '../services/reconciliation.service';
import {
  evaluateCaseEscalation,
  type CaseEscalationAction,
  type CaseEscalationCode,
  type CaseEscalationState,
  type CaseEscalationVerdict,
} from './reconciliation-escalation';

export interface OpenCaseFromDiffInput {
  readonly tenantId: string | null;
  readonly sourceEventId: string | null;
  /** Platform actor opening the case; recorded as the separation-of-duties anchor. */
  readonly actorId: string;
  readonly order: OrderObservation;
  readonly payments: readonly PaymentObservation[];
  readonly ledger: readonly LedgerObservation[];
  readonly evidenceRefs: readonly string[];
}

export type OpenCaseResult =
  | {
      readonly opened: true;
      readonly caseId: string;
      readonly code: string;
      readonly differences: readonly string[];
      readonly factMode: 'OBSERVATION_ONLY';
    }
  | {
      readonly opened: false;
      readonly code: 'CONSISTENT' | 'NO_EVIDENCE';
      readonly differences: readonly string[];
      readonly factMode: 'OBSERVATION_ONLY';
    };

export interface EscalationEvent {
  readonly eventId: string;
  readonly caseId: string;
  readonly actorId: string;
  readonly action: CaseEscalationAction;
  readonly reason: string;
  readonly fromState: CaseEscalationState;
  readonly toState: CaseEscalationState;
  readonly createdAt: string;
}

export interface EscalationStorePort {
  append(event: EscalationEvent): Promise<void>;
  list(caseId: string): Promise<readonly EscalationEvent[]>;
  openedBy(caseId: string): Promise<string | null>;
  setOpenedBy(caseId: string, actorId: string): Promise<void>;
}

export const ESCALATION_STORE = 'ESCALATION_STORE';

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function eventHash(event: EscalationEvent): string {
  return createHash('sha256').update(JSON.stringify(event)).digest('hex');
}

export class InMemoryEscalationStore implements EscalationStorePort {
  private readonly events = new Map<string, EscalationEvent[]>();
  private readonly openers = new Map<string, string>();

  async append(event: EscalationEvent): Promise<void> {
    const bucket = this.events.get(event.caseId) ?? [];
    if (bucket.some((item) => item.eventId === event.eventId)) {
      throw new Error('ESCALATION_EVENT_CONFLICT');
    }
    bucket.push(clone(event));
    this.events.set(event.caseId, bucket);
  }

  async list(caseId: string): Promise<readonly EscalationEvent[]> {
    return (this.events.get(caseId) ?? []).map(clone);
  }

  async openedBy(caseId: string): Promise<string | null> {
    return this.openers.get(caseId) ?? null;
  }

  async setOpenedBy(caseId: string, actorId: string): Promise<void> {
    if (!this.openers.has(caseId)) this.openers.set(caseId, actorId);
  }
}

export class PostgresEscalationStore implements EscalationStorePort {
  constructor(@Inject(DATABASE_POOL) private readonly pool: Pool) {}

  async append(event: EscalationEvent): Promise<void> {
    const digest = eventHash(event);
    await this.pool.query(
      `INSERT INTO public.ops_idempotency_request
         (id, scope, principal_id, tenant_id, tenant_key, operation,
          idempotency_key, request_hash, result_ref, created_at)
       VALUES ($1,'PLATFORM',$2,NULL,'PLATFORM','TICKET_STATUS',$3,$4,$5, to_timestamp($6 / 1000.0))
       ON CONFLICT (scope, principal_id, tenant_key, operation, idempotency_key) DO NOTHING`,
      [
        newUlid(),
        `recon-escalation:${event.caseId}`,
        event.eventId,
        digest,
        JSON.stringify({ ...event, requestHash: digest }),
        Date.parse(event.createdAt),
      ],
    );
  }

  async list(caseId: string): Promise<readonly EscalationEvent[]> {
    const r = await this.pool.query<{ result_ref: string }>(
      `SELECT result_ref FROM public.ops_idempotency_request
        WHERE scope='PLATFORM' AND principal_id=$1 AND operation='TICKET_STATUS'
        ORDER BY created_at ASC`,
      [`recon-escalation:${caseId}`],
    );
    const out: EscalationEvent[] = [];
    for (const row of r.rows) {
      try {
        const stored = JSON.parse(row.result_ref) as EscalationEvent & { requestHash?: string };
        const hash = stored.requestHash;
        delete stored.requestHash;
        if (hash === eventHash(stored)) out.push(stored);
      } catch {
        continue;
      }
    }
    return out;
  }

  async openedBy(caseId: string): Promise<string | null> {
    const r = await this.pool.query<{ result_ref: string }>(
      `SELECT result_ref FROM public.ops_idempotency_request
        WHERE scope='PLATFORM' AND principal_id=$1 AND operation='TICKET_CREATE'
        ORDER BY created_at ASC LIMIT 1`,
      [`recon-opener:${caseId}`],
    );
    const raw = r.rows[0]?.result_ref;
    if (!raw) return null;
    try {
      const parsed = JSON.parse(raw) as { actorId?: string };
      return typeof parsed.actorId === 'string' ? parsed.actorId : null;
    } catch {
      return null;
    }
  }

  async setOpenedBy(caseId: string, actorId: string): Promise<void> {
    // Append-only; the unique key makes a reassignment attempt a no-op.
    await this.pool.query(
      `INSERT INTO public.ops_idempotency_request
         (id, scope, principal_id, tenant_id, tenant_key, operation,
          idempotency_key, request_hash, result_ref, created_at)
       VALUES ($1,'PLATFORM',$2,NULL,'PLATFORM','TICKET_CREATE',$3,$4,$5, now())
       ON CONFLICT (scope, principal_id, tenant_key, operation, idempotency_key) DO NOTHING`,
      [
        newUlid(),
        `recon-opener:${caseId}`,
        caseId,
        createHash('sha256').update(`${caseId}:${actorId}`).digest('hex'),
        JSON.stringify({ caseId, actorId }),
      ],
    );
  }
}

@Injectable()
export class ReconciliationCaseCommandService {
  constructor(
    private readonly reconciliation: ReconciliationService,
    @Inject(ESCALATION_STORE) private readonly store: EscalationStorePort,
  ) {}

  /** FIN-003: detect and persist a case only when a real difference exists. */
  async openFromDiff(input: OpenCaseFromDiffInput): Promise<OpenCaseResult> {
    const result = reconcileThreeWay(input.order, input.payments, input.ledger);
    if (result.consistent) {
      return {
        opened: false,
        code: 'CONSISTENT',
        differences: result.differences,
        factMode: 'OBSERVATION_ONLY',
      };
    }
    if (input.evidenceRefs.length === 0) {
      return {
        opened: false,
        code: 'NO_EVIDENCE',
        differences: result.differences,
        factMode: 'OBSERVATION_ONLY',
      };
    }
    const actualMinor = BigInt(input.payments[0]?.amountMinor ?? 0);
    const expectedMinor = BigInt(input.order.amountMinor);
    const caseId = await this.reconciliation.openCase({
      tenantId: input.tenantId,
      sourceEventId: input.sourceEventId,
      expectedMinor,
      actualMinor,
      currency: input.order.currency,
      reasonCode: result.code,
      evidenceRefs: input.evidenceRefs,
    });
    await this.store.setOpenedBy(caseId, input.actorId);
    return {
      opened: true,
      caseId,
      code: result.code,
      differences: result.differences,
      factMode: 'OBSERVATION_ONLY',
    };
  }

  /** FIN-006: record a human escalation decision with separation of duties. */
  async escalate(input: {
    caseId: string;
    actorId: string;
    action: CaseEscalationAction;
    reason: string;
    nowIso?: string;
  }): Promise<CaseEscalationVerdict> {
    const events = await this.store.list(input.caseId);
    const currentState: CaseEscalationState =
      events.length === 0 ? 'OPEN' : events[events.length - 1].toState;
    const openedBy = (await this.store.openedBy(input.caseId)) ?? input.actorId;
    const verdict = evaluateCaseEscalation({
      caseId: input.caseId,
      currentState,
      openedBy,
      actorId: input.actorId,
      action: input.action,
      reason: input.reason,
      nowIso: input.nowIso ?? new Date().toISOString(),
    });
    if (verdict.allowed && verdict.nextState) {
      const event: EscalationEvent = {
        eventId: newUlid(),
        caseId: input.caseId,
        actorId: input.actorId,
        action: input.action,
        reason: input.reason,
        fromState: currentState,
        toState: verdict.nextState,
        createdAt: input.nowIso ?? new Date().toISOString(),
      };
      await this.store.append(event);
      await this.store.setOpenedBy(input.caseId, openedBy);
    }
    return verdict;
  }

  async escalationView(caseId: string): Promise<Record<string, unknown>> {
    const events = await this.store.list(caseId);
    const state: CaseEscalationState = events.length === 0 ? 'OPEN' : events[events.length - 1].toState;
    return {
      case_id: caseId,
      state,
      events: events.map((event) => ({
        action: event.action,
        actor_id: event.actorId,
        from_state: event.fromState,
        to_state: event.toState,
        reason: event.reason,
        created_at: event.createdAt,
      })),
      fact_mode: 'OBSERVATION_ONLY',
    };
  }
}

export function escalationErrorCode(code: CaseEscalationCode): string {
  return code;
}
