/**
 * ORD-007 decision persistence. Append-only: a decision is never edited. The
 * port is backed by an in-memory adapter for INTERNAL_SIMULATION and by the
 * existing `ops_idempotency_request` table in production (no new migration).
 */
import { Inject, Injectable } from '@nestjs/common';
import { createHash } from 'node:crypto';
import type { Pool } from 'pg';
import { newUlid } from '@gcos/shared';
import { DATABASE_POOL } from '../db/database.module';
import type { AcceptanceCode } from '../unified/order-acceptance';

export interface AcceptanceDecisionRecord {
  readonly decisionId: string;
  readonly tenantId: string;
  readonly orderNo: string;
  readonly code: AcceptanceCode;
  readonly accepted: boolean;
  readonly stateChanged: boolean;
  readonly actorRef: string;
  readonly decidedAt: string;
}

export interface AcceptanceDecisionStorePort {
  append(record: AcceptanceDecisionRecord): Promise<void>;
  list(tenantId: string, orderNo: string): Promise<readonly AcceptanceDecisionRecord[]>;
}

export const ACCEPTANCE_DECISION_STORE = 'ACCEPTANCE_DECISION_STORE';

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function recordHash(record: AcceptanceDecisionRecord): string {
  return createHash('sha256').update(JSON.stringify(record)).digest('hex');
}

@Injectable()
export class InMemoryAcceptanceDecisionStore implements AcceptanceDecisionStorePort {
  private readonly rows = new Map<string, AcceptanceDecisionRecord[]>();

  async append(record: AcceptanceDecisionRecord): Promise<void> {
    const key = `${record.tenantId}|${record.orderNo}`;
    const bucket = this.rows.get(key) ?? [];
    if (bucket.some((row) => row.decisionId === record.decisionId)) {
      throw new Error('ACCEPTANCE_DECISION_CONFLICT');
    }
    bucket.push(clone(record));
    this.rows.set(key, bucket);
  }

  async list(tenantId: string, orderNo: string): Promise<readonly AcceptanceDecisionRecord[]> {
    return (this.rows.get(`${tenantId}|${orderNo}`) ?? []).map(clone);
  }
}

@Injectable()
export class PostgresAcceptanceDecisionStore implements AcceptanceDecisionStorePort {
  constructor(@Inject(DATABASE_POOL) private readonly pool: Pool) {}

  async append(record: AcceptanceDecisionRecord): Promise<void> {
    const digest = recordHash(record);
    await this.pool.query(
      `INSERT INTO public.ops_idempotency_request
         (id, scope, principal_id, tenant_id, tenant_key, operation,
          idempotency_key, request_hash, result_ref, created_at)
       VALUES ($1,'PLATFORM',$2,NULL,'PLATFORM','TICKET_STATUS',$3,$4,$5, to_timestamp($6 / 1000.0))
       ON CONFLICT (scope, principal_id, tenant_key, operation, idempotency_key) DO NOTHING`,
      [
        newUlid(),
        `order-acceptance:${record.tenantId}:${record.orderNo}`,
        record.decisionId,
        digest,
        JSON.stringify({ ...record, requestHash: digest }),
        Date.parse(record.decidedAt),
      ],
    );
  }

  async list(tenantId: string, orderNo: string): Promise<readonly AcceptanceDecisionRecord[]> {
    const r = await this.pool.query<{ result_ref: string }>(
      `SELECT result_ref FROM public.ops_idempotency_request
        WHERE scope='PLATFORM' AND principal_id=$1 AND operation='TICKET_STATUS'
        ORDER BY created_at ASC`,
      [`order-acceptance:${tenantId}:${orderNo}`],
    );
    const out: AcceptanceDecisionRecord[] = [];
    for (const row of r.rows) {
      try {
        const stored = JSON.parse(row.result_ref) as AcceptanceDecisionRecord & { requestHash?: string };
        const hash = stored.requestHash;
        delete stored.requestHash;
        if (hash === recordHash(stored)) out.push(stored);
      } catch {
        continue;
      }
    }
    return out;
  }
}
