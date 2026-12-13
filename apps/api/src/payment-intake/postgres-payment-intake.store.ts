/**
 * Production PostgreSQL adapter for PAY-EI.
 *
 * SOURCE IMPLEMENTATION ONLY. No SQL is executed at import time. Real database
 * execution requires the separately approved 0023 Migration and PG16 runtime
 * validation. This adapter never connects to a Provider and never moves funds.
 *
 * Transaction contract:
 *  - statement failure before COMMIT => ROLLED_BACK
 *  - successful COMMIT => COMMITTED
 *  - COMMIT result unavailable => UNKNOWN; never treated as success or failure
 *
 * Operation outcome status is finalized in a separate, fenced transaction after
 * the intake COMMIT result is known. This keeps business facts atomic while
 * still allowing listUnknownOperations() to observe UNKNOWN operations.
 *
 * Lock order is always operation_control -> operation_attempt.
 */

import { Inject, Injectable } from '@nestjs/common';
import type { Pool, PoolClient } from 'pg';
import { DATABASE_POOL, withTenant } from '../db/database.module';
import type { PaymentIntakeStore } from './payment-intake.store';
import type {
  AlertRecord,
  AlertType,
  CommitIntakeInput,
  CommitIntakeResult,
  EventIdentityOutcome,
  PaymentOperationRecord,
  PaymentStateRecord,
  ProviderEventRecord,
  TransactionResult,
  TransitionAuditRecord,
  WorkerTaskRecord,
} from './types';
import type { PaymentState, PaymentTransitionReason } from '@gcos/contracts';

type DbRow = Record<string, unknown>;

export const PAY_EI_CONSTRAINTS = {
  providerEventL1: 'provider_event_inbox_l1_uq',
  providerEventL1Pk: 'provider_event_inbox_pkey',
  eventConflict: 'event_conflict_first_conflict_uq',
  alertDedupe: 'alert_outbox_dedupe_uq',
  workerTaskPk: 'worker_task_pkey',
  transitionAuditEvent: 'payment_state_transition_audit_event_uq',
  operationPk: 'payment_operation_pkey',
  controlPk: 'operation_control_pkey',
} as const;

export type PayEiConstraintName = (typeof PAY_EI_CONSTRAINTS)[keyof typeof PAY_EI_CONSTRAINTS];

const PAY_EI_INTAKE_IDENTITY_SAVEPOINT = 'pay_ei_provider_event_identity';

const PROVIDER_EVENT_L1_IDENTITY_CONSTRAINTS: ReadonlySet<PayEiConstraintName> = new Set([
  PAY_EI_CONSTRAINTS.providerEventL1,
  PAY_EI_CONSTRAINTS.providerEventL1Pk,
]);

function isProviderEventL1Collision(
  constraint: PayEiConstraintName | 'OTHER_23505' | null,
): constraint is PayEiConstraintName {
  return (
    constraint !== null &&
    constraint !== 'OTHER_23505' &&
    PROVIDER_EVENT_L1_IDENTITY_CONSTRAINTS.has(constraint)
  );
}

/** node-postgres exposes PostgreSQL constraint_name as `constraint`. */
export function classifyPgUniqueViolation(
  error: unknown,
): PayEiConstraintName | 'OTHER_23505' | null {
  if (typeof error !== 'object' || error === null) return null;
  const candidate = error as { code?: unknown; constraint?: unknown };
  if (candidate.code !== '23505') return null;
  const values = Object.values(PAY_EI_CONSTRAINTS) as readonly string[];
  if (typeof candidate.constraint === 'string' && values.includes(candidate.constraint)) {
    return candidate.constraint as PayEiConstraintName;
  }
  return 'OTHER_23505';
}

function asRow(value: unknown): DbRow {
  if (typeof value !== 'object' || value === null) {
    throw new TypeError('PAY-EI repository: invalid database row');
  }
  return value as DbRow;
}

function firstRow<T extends DbRow>(rows: readonly T[]): DbRow | null {
  return rows.length > 0 ? asRow(rows[0]) : null;
}

function asString(value: unknown, field: string): string {
  if (typeof value !== 'string' || value.length === 0) {
    throw new TypeError(`PAY-EI repository: ${field} must be a non-empty string`);
  }
  return value;
}

function asId(value: unknown, field: string): string {
  return asString(value, field).trim();
}

function asNullableString(value: unknown, field: string): string | null {
  if (value === null || value === undefined) return null;
  return asString(value, field);
}

function intFromDb(value: unknown, field: string, min = 0): number {
  let parsed: number;
  if (typeof value === 'number') parsed = value;
  else if (typeof value === 'bigint') parsed = Number(value);
  else if (typeof value === 'string' && /^-?\d+$/.test(value)) parsed = Number(value);
  else throw new RangeError(`PAY-EI repository: ${field} must be an integer`);
  if (!Number.isSafeInteger(parsed) || parsed < min) {
    throw new RangeError(`PAY-EI repository: ${field} out of allowed range`);
  }
  return parsed;
}

function boolFromDb(value: unknown, field: string): boolean {
  if (typeof value !== 'boolean') {
    throw new TypeError(`PAY-EI repository: ${field} must be boolean`);
  }
  return value;
}

function jsonStringArray(value: unknown, field: string): Set<string> {
  if (!Array.isArray(value) || value.some((item) => typeof item !== 'string')) {
    throw new TypeError(`PAY-EI repository: ${field} must be a JSON string array`);
  }
  return new Set(value as string[]);
}

function jsonStringRecord(value: unknown, field: string): Record<string, string> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new TypeError(`PAY-EI repository: ${field} must be a JSON object`);
  }
  const out: Record<string, string> = {};
  for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
    if (typeof item !== 'string') {
      throw new TypeError(`PAY-EI repository: ${field} contains a non-string value`);
    }
    out[key] = item;
  }
  return out;
}

function jsonPayload(value: unknown): Readonly<Record<string, unknown>> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return {};
  return value as Record<string, unknown>;
}

function mapProviderEvent(row: DbRow): ProviderEventRecord {
  return {
    provider: asString(row.provider, 'provider'),
    external_event_id: asString(row.external_event_id, 'external_event_id'),
    l1_key: asString(row.l1_key, 'l1_key'),
    tenant_id: asId(row.tenant_id, 'tenant_id'),
    payment_intent_id: asId(row.payment_intent_id, 'payment_intent_id'),
    first_digest: asString(row.first_digest, 'first_digest'),
    first_summary: asString(row.first_summary, 'first_summary'),
    event_type: asString(row.event_type, 'event_type'),
    created_at_ms: intFromDb(row.created_at_ms, 'created_at_ms'),
    immutable: true,
  };
}

function mapPaymentState(row: DbRow): PaymentStateRecord {
  return {
    tenant_id: asId(row.tenant_id, 'tenant_id'),
    payment_intent_id: asId(row.payment_intent_id, 'payment_intent_id'),
    state: asString(row.state, 'state') as PaymentState,
    seenEventIds: jsonStringArray(row.seen_event_ids, 'seen_event_ids'),
    seenEventDigests: jsonStringRecord(row.seen_event_digests, 'seen_event_digests'),
  };
}

function mapAudit(row: DbRow): TransitionAuditRecord {
  return {
    audit_id: asString(row.audit_id, 'audit_id'),
    tenant_id: asId(row.tenant_id, 'tenant_id'),
    payment_intent_id: asId(row.payment_intent_id, 'payment_intent_id'),
    external_event_id: asString(row.external_event_id, 'external_event_id'),
    from_state: asString(row.from_state, 'from_state') as PaymentState,
    to_state: asString(row.to_state, 'to_state') as PaymentState,
    event_type: asString(row.event_type, 'event_type'),
    reason: asString(row.reason, 'reason') as PaymentTransitionReason,
    fulfillment_signal: asString(row.fulfillment_signal, 'fulfillment_signal') as
      'NONE' | 'CANDIDATE',
    result_kind: asString(row.result_kind, 'result_kind'),
    requires_alert: boolFromDb(row.requires_alert, 'requires_alert'),
    recorded_at_ms: intFromDb(row.recorded_at_ms, 'recorded_at_ms'),
  };
}

function mapOperation(row: DbRow): PaymentOperationRecord {
  return {
    operation_id: asString(row.operation_id, 'operation_id'),
    tenant_id: asId(row.tenant_id, 'tenant_id'),
    provider: asString(row.provider, 'provider'),
    external_event_id: asString(row.external_event_id, 'external_event_id'),
    payment_intent_id: asId(row.payment_intent_id, 'payment_intent_id'),
    l1_key: asString(row.l1_key, 'l1_key'),
    expected_generation: intFromDb(row.expected_generation, 'expected_generation', 1),
    active_attempt_id: asString(row.active_attempt_id, 'active_attempt_id'),
    status: asString(row.status, 'status') as PaymentOperationRecord['status'],
    side_effect_status: asString(
      row.side_effect_status,
      'side_effect_status',
    ) as PaymentOperationRecord['side_effect_status'],
    updated_at_ms: intFromDb(row.updated_at_ms, 'updated_at_ms'),
  };
}

function mapAlert(row: DbRow): AlertRecord {
  return {
    alert_id: asString(row.alert_id, 'alert_id'),
    tenant_id: asId(row.tenant_id, 'tenant_id'),
    dedupe_key: asString(row.dedupe_key, 'dedupe_key'),
    type: asString(row.type, 'type') as AlertType,
    external_event_id: asString(row.external_event_id, 'external_event_id'),
    payment_intent_id: asId(row.payment_intent_id, 'payment_intent_id'),
    payload: jsonPayload(row.payload),
    state: asString(row.state, 'state') as AlertRecord['state'],
    attempts: intFromDb(row.attempts, 'attempts'),
    available_at_ms: intFromDb(row.available_at_ms, 'available_at_ms'),
    lease_owner: asNullableString(row.lease_owner, 'lease_owner'),
    lease_until_ms:
      row.lease_until_ms === null || row.lease_until_ms === undefined
        ? null
        : intFromDb(row.lease_until_ms, 'lease_until_ms'),
    generation: intFromDb(row.generation, 'generation', 1),
    last_error: asNullableString(row.last_error, 'last_error'),
  };
}

function mapTask(row: DbRow): WorkerTaskRecord {
  return {
    task_id: asString(row.task_id, 'task_id'),
    type: asString(row.type, 'type') as WorkerTaskRecord['type'],
    tenant_id: asId(row.tenant_id, 'tenant_id'),
    operation_id: asString(row.operation_id, 'operation_id'),
    external_event_id: asString(row.external_event_id, 'external_event_id'),
    payment_intent_id: asId(row.payment_intent_id, 'payment_intent_id'),
    state: asString(row.state, 'state') as WorkerTaskRecord['state'],
    generation: intFromDb(row.generation, 'generation', 1),
    attempt_id: asNullableString(row.attempt_id, 'attempt_id'),
    lease_owner: asNullableString(row.lease_owner, 'lease_owner'),
    lease_until_ms:
      row.lease_until_ms === null || row.lease_until_ms === undefined
        ? null
        : intFromDb(row.lease_until_ms, 'lease_until_ms'),
    attempts: intFromDb(row.attempts, 'attempts'),
    last_error: asNullableString(row.last_error, 'last_error'),
    created_at_ms: intFromDb(row.created_at_ms, 'created_at_ms'),
  };
}

type AlertInput = Omit<
  AlertRecord,
  | 'state'
  | 'attempts'
  | 'available_at_ms'
  | 'lease_owner'
  | 'lease_until_ms'
  | 'generation'
  | 'last_error'
>;

@Injectable()
export class PostgresPaymentIntakeStore implements PaymentIntakeStore {
  constructor(@Inject(DATABASE_POOL) private readonly pool: Pool) {}

  async getProviderEvent(
    tenantId: string,
    provider: string,
    externalEventId: string,
  ): Promise<ProviderEventRecord | null> {
    return withTenant(this.pool, { tenantId }, async (client) => {
      const result = await client.query(
        `SELECT l1_key, provider, external_event_id, tenant_id, payment_intent_id,
                first_digest, first_summary, event_type, created_at_ms
           FROM public.provider_event_inbox
          WHERE tenant_id = $1 AND provider = $2 AND external_event_id = $3`,
        [tenantId, provider, externalEventId],
      );
      const row = firstRow(result.rows);
      return row ? mapProviderEvent(row) : null;
    });
  }

  async readPaymentState(
    tenantId: string,
    paymentIntentId: string,
  ): Promise<PaymentStateRecord | null> {
    return withTenant(this.pool, { tenantId }, async (client) => {
      const result = await client.query(
        `SELECT tenant_id, payment_intent_id, state, seen_event_ids, seen_event_digests, updated_at_ms
           FROM public.payment_state
          WHERE tenant_id = $1 AND payment_intent_id = $2`,
        [tenantId, paymentIntentId],
      );
      const row = firstRow(result.rows);
      return row ? mapPaymentState(row) : null;
    });
  }

  async commitIntake(input: CommitIntakeInput): Promise<CommitIntakeResult> {
    const tenantId = input.normalized.raw.tenant_id;
    const client = await this.pool.connect();
    let value: EventIdentityOutcome = 'INSERTED';
    let transactionResult: TransactionResult = 'ROLLED_BACK';

    try {
      await client.query('BEGIN');
      await client.query('SELECT set_config($1, $2, true)', ['app.tenant_id', tenantId]);
      value = await this.commitIntakeInTransaction(client, input);
      try {
        await client.query('COMMIT');
        transactionResult = 'COMMITTED';
      } catch {
        // COMMIT outcome is not authoritative. Do not rollback blindly and do
        // not report success; a later authoritative read must resolve it.
        transactionResult = 'UNKNOWN';
      }
    } catch {
      try {
        await client.query('ROLLBACK');
      } catch {
        /* connection already lost */
      }
      transactionResult = 'ROLLED_BACK';
    } finally {
      client.release();
    }

    // Outcome mirroring is deliberately outside the intake transaction and is
    // best effort: a failure here must never rewrite the authoritative result.
    const outcomeStatus =
      transactionResult === 'COMMITTED'
        ? 'CONFIRMED_COMMITTED'
        : transactionResult === 'ROLLED_BACK'
          ? 'CONFIRMED_ROLLED_BACK'
          : 'UNKNOWN';
    try {
      await this.finalizeOperationStatus(input.operation, outcomeStatus, input.now_ms);
    } catch {
      // The transaction result above remains authoritative.
    }

    return { eventOutcome: value, transactionResult };
  }

  async findAuditByExternalEvent(
    tenantId: string,
    externalEventId: string,
  ): Promise<TransitionAuditRecord | null> {
    return withTenant(this.pool, { tenantId }, async (client) => {
      const result = await client.query(
        `SELECT audit_id, tenant_id, payment_intent_id, external_event_id, operation_id,
                from_state, to_state, event_type, reason, fulfillment_signal,
                result_kind, requires_alert, recorded_at_ms
           FROM public.payment_state_transition_audit
          WHERE tenant_id = $1 AND external_event_id = $2
          ORDER BY recorded_at_ms DESC LIMIT 1`,
        [tenantId, externalEventId],
      );
      const row = firstRow(result.rows);
      return row ? mapAudit(row) : null;
    });
  }

  async listAuditsByPaymentIntent(
    tenantId: string,
    paymentIntentId: string,
  ): Promise<TransitionAuditRecord[]> {
    return withTenant(this.pool, { tenantId }, async (client) => {
      const result = await client.query(
        `SELECT audit_id, tenant_id, payment_intent_id, external_event_id, operation_id,
                from_state, to_state, event_type, reason, fulfillment_signal,
                result_kind, requires_alert, recorded_at_ms
           FROM public.payment_state_transition_audit
          WHERE tenant_id = $1 AND payment_intent_id = $2
          ORDER BY recorded_at_ms ASC, audit_id ASC`,
        [tenantId, paymentIntentId],
      );
      return result.rows.map(mapAudit);
    });
  }

  async getOperation(operationId: string): Promise<PaymentOperationRecord | null> {
    const result = await this.pool.query('SELECT * FROM public.gcos_pay_ei_get_operation($1)', [
      operationId,
    ]);
    const row = firstRow(result.rows);
    return row ? mapOperation(row) : null;
  }

  async findOperationByEvent(
    tenantId: string,
    externalEventId: string,
  ): Promise<PaymentOperationRecord | null> {
    return withTenant(this.pool, { tenantId }, async (client) => {
      const result = await client.query(
        `SELECT operation_id, tenant_id, provider, external_event_id, payment_intent_id,
                l1_key, expected_generation, active_attempt_id, status,
                side_effect_status, updated_at_ms
           FROM public.payment_operation
          WHERE tenant_id = $1 AND external_event_id = $2
          ORDER BY updated_at_ms DESC LIMIT 1`,
        [tenantId, externalEventId],
      );
      const row = firstRow(result.rows);
      return row ? mapOperation(row) : null;
    });
  }

  async updateOperation(operation: PaymentOperationRecord): Promise<void> {
    await withTenant(this.pool, { tenantId: operation.tenant_id }, async (client) => {
      // Unified lock order: operation_control -> operation_attempt.
      const control = await client.query(
        `SELECT operation_id FROM public.operation_control
          WHERE tenant_id = $1 AND operation_id = $2 FOR UPDATE`,
        [operation.tenant_id, operation.operation_id],
      );
      if (control.rowCount === 0) throw new Error('OPERATION_MISSING');
      await client.query(
        `SELECT attempt_id FROM public.operation_attempt
          WHERE tenant_id = $1 AND operation_id = $2 AND generation = $3 FOR UPDATE`,
        [operation.tenant_id, operation.operation_id, operation.expected_generation],
      );
      const updated = await client.query(
        `UPDATE public.payment_operation
            SET status = $3, side_effect_status = $4, updated_at_ms = $5
          WHERE tenant_id = $1 AND operation_id = $2 AND expected_generation = $6
          RETURNING operation_id`,
        [
          operation.tenant_id,
          operation.operation_id,
          operation.status,
          operation.side_effect_status,
          operation.updated_at_ms,
          operation.expected_generation,
        ],
      );
      if (updated.rowCount === 0) throw new Error('OPERATION_GENERATION_CONFLICT');
      await client.query(
        `UPDATE public.operation_control
            SET status = $3, updated_at_ms = $4
          WHERE tenant_id = $1 AND operation_id = $2 AND expected_generation = $5`,
        [
          operation.tenant_id,
          operation.operation_id,
          operation.status,
          operation.updated_at_ms,
          operation.expected_generation,
        ],
      );
    });
  }

  async listUnknownOperations(): Promise<PaymentOperationRecord[]> {
    const result = await this.pool.query(
      'SELECT * FROM public.gcos_pay_ei_list_unknown_operations()',
    );
    return result.rows.map((row) => mapOperation(asRow(row)));
  }

  async enqueueAlert(
    alert: Omit<
      AlertRecord,
      | 'state'
      | 'attempts'
      | 'available_at_ms'
      | 'lease_owner'
      | 'lease_until_ms'
      | 'generation'
      | 'last_error'
    >,
  ): Promise<AlertRecord> {
    return withTenant(this.pool, { tenantId: alert.tenant_id }, async (client) => {
      return this.insertAlert(client, alert);
    });
  }

  async listDueAlerts(nowMs: number, limit = 20): Promise<AlertRecord[]> {
    const result = await this.pool.query(
      'SELECT * FROM public.gcos_pay_ei_list_due_alerts($1, $2)',
      [String(nowMs), limit],
    );
    return result.rows.map((row) => mapAlert(asRow(row)));
  }

  async claimAlert(
    alertId: string,
    workerId: string,
    nowMs: number,
    leaseMs: number,
  ): Promise<AlertRecord | null> {
    const result = await this.pool.query(
      'SELECT * FROM public.gcos_pay_ei_claim_alert($1, $2, $3, $4)',
      [alertId, workerId, String(nowMs), String(leaseMs)],
    );
    const row = firstRow(result.rows);
    return row ? mapAlert(row) : null;
  }

  async markAlertSent(alertId: string, workerId: string, generation: number): Promise<boolean> {
    const result = await this.pool.query(
      'SELECT public.gcos_pay_ei_mark_alert_sent($1, $2, $3) AS ok',
      [alertId, workerId, generation],
    );
    const row = firstRow(result.rows);
    return row ? boolFromDb(row.ok, 'ok') : false;
  }

  async markAlertFailed(
    alertId: string,
    workerId: string,
    generation: number,
    error: string,
    maxAttempts: number,
    retryDelayMs: number,
    nowMs: number,
  ): Promise<void> {
    await this.pool.query(
      'SELECT public.gcos_pay_ei_mark_alert_failed($1, $2, $3, $4, $5, $6, $7) AS ok',
      [alertId, workerId, generation, error, maxAttempts, String(retryDelayMs), String(nowMs)],
    );
  }

  async createTask(
    task: Omit<
      WorkerTaskRecord,
      | 'state'
      | 'generation'
      | 'attempt_id'
      | 'lease_owner'
      | 'lease_until_ms'
      | 'attempts'
      | 'last_error'
    >,
  ): Promise<WorkerTaskRecord> {
    return withTenant(this.pool, { tenantId: task.tenant_id }, async (client) => {
      const inserted = await client.query(
        `INSERT INTO public.worker_task (
           task_id, type, tenant_id, operation_id, external_event_id,
           payment_intent_id, state, generation, attempts, created_at_ms
         ) VALUES ($1,$2,$3,$4,$5,$6,'PENDING',1,0,$7)
         ON CONFLICT (task_id) DO NOTHING
         RETURNING task_id, type, tenant_id, operation_id, external_event_id,
                   payment_intent_id, state, generation, attempt_id, lease_owner,
                   lease_until_ms, attempts, last_error, created_at_ms`,
        [
          task.task_id,
          task.type,
          task.tenant_id,
          task.operation_id,
          task.external_event_id,
          task.payment_intent_id,
          String(task.created_at_ms),
        ],
      );
      const row = firstRow(inserted.rows);
      if (row) return mapTask(row);
      const existing = await client.query(
        `SELECT task_id, type, tenant_id, operation_id, external_event_id,
                payment_intent_id, state, generation, attempt_id, lease_owner,
                lease_until_ms, attempts, last_error, created_at_ms
           FROM public.worker_task WHERE task_id = $1`,
        [task.task_id],
      );
      const existingRow = firstRow(existing.rows);
      if (!existingRow) throw new Error('WORKER_TASK_INSERT_LOST');
      return mapTask(existingRow);
    });
  }

  async listDueTasks(nowMs: number, limit = 20): Promise<WorkerTaskRecord[]> {
    const result = await this.pool.query(
      'SELECT * FROM public.gcos_pay_ei_list_due_tasks($1, $2)',
      [String(nowMs), limit],
    );
    return result.rows.map((row) => mapTask(asRow(row)));
  }

  async claimTask(
    taskId: string,
    workerId: string,
    nowMs: number,
    leaseMs: number,
  ): Promise<WorkerTaskRecord | null> {
    const result = await this.pool.query(
      'SELECT * FROM public.gcos_pay_ei_claim_task($1, $2, $3, $4)',
      [taskId, workerId, String(nowMs), String(leaseMs)],
    );
    const row = firstRow(result.rows);
    return row ? mapTask(row) : null;
  }

  async completeTask(taskId: string, workerId: string, generation: number): Promise<boolean> {
    const result = await this.pool.query(
      'SELECT public.gcos_pay_ei_complete_task($1, $2, $3) AS ok',
      [taskId, workerId, generation],
    );
    const row = firstRow(result.rows);
    return row ? boolFromDb(row.ok, 'ok') : false;
  }

  async failTask(
    taskId: string,
    workerId: string,
    generation: number,
    error: string,
  ): Promise<void> {
    await this.pool.query('SELECT public.gcos_pay_ei_fail_task($1, $2, $3, $4) AS ok', [
      taskId,
      workerId,
      generation,
      error,
    ]);
  }

  async reapExpiredTasks(nowMs: number): Promise<number> {
    const result = await this.pool.query(
      'SELECT public.gcos_pay_ei_reap_expired_tasks($1) AS reaped',
      [String(nowMs)],
    );
    const row = firstRow(result.rows);
    return row ? intFromDb(row.reaped, 'reaped') : 0;
  }

  /**
   * Mirror the authoritative COMMIT outcome onto operation/control rows using a
   * new transaction and expected-generation fencing. Rows may be absent when
   * COMMIT outcome was UNKNOWN, so this path is an upsert, not a blind update.
   */
  private async finalizeOperationStatus(
    operation: PaymentOperationRecord,
    status: 'CONFIRMED_COMMITTED' | 'CONFIRMED_ROLLED_BACK' | 'UNKNOWN',
    nowMs: number,
  ): Promise<void> {
    await withTenant(this.pool, { tenantId: operation.tenant_id }, async (client) => {
      // Unified lock order: operation_control -> operation_attempt.
      const control = await client.query(
        `SELECT operation_id FROM public.operation_control
          WHERE tenant_id = $1 AND operation_id = $2 FOR UPDATE`,
        [operation.tenant_id, operation.operation_id],
      );
      if (control.rowCount === 0) {
        await client.query(
          `INSERT INTO public.operation_control (
             operation_id, tenant_id, expected_generation, active_attempt_id, status, updated_at_ms
           ) VALUES ($1,$2,$3,$4,$5,$6)`,
          [
            operation.operation_id,
            operation.tenant_id,
            operation.expected_generation,
            operation.active_attempt_id,
            status,
            String(nowMs),
          ],
        );
      } else {
        const updatedControl = await client.query(
          `UPDATE public.operation_control
              SET status = $3, updated_at_ms = $4
            WHERE tenant_id = $1 AND operation_id = $2 AND expected_generation = $5
            RETURNING operation_id`,
          [
            operation.tenant_id,
            operation.operation_id,
            status,
            String(nowMs),
            operation.expected_generation,
          ],
        );
        if (updatedControl.rowCount === 0) throw new Error('OPERATION_GENERATION_CONFLICT');
      }

      const attempt = await client.query(
        `SELECT attempt_id FROM public.operation_attempt
          WHERE tenant_id = $1 AND operation_id = $2 AND generation = $3 FOR UPDATE`,
        [operation.tenant_id, operation.operation_id, operation.expected_generation],
      );
      if (attempt.rowCount === 0) {
        await client.query(
          `INSERT INTO public.operation_attempt (
             attempt_id, tenant_id, operation_id, generation, state,
             lease_owner, lease_until_ms, created_at_ms, updated_at_ms
           ) VALUES ($1,$2,$3,$4,'PENDING',NULL,NULL,$5,$5)`,
          [
            operation.active_attempt_id,
            operation.tenant_id,
            operation.operation_id,
            operation.expected_generation,
            String(nowMs),
          ],
        );
      }

      const updatedOperation = await client.query(
        `UPDATE public.payment_operation
            SET status = $3, updated_at_ms = $4
          WHERE tenant_id = $1 AND operation_id = $2 AND expected_generation = $5
          RETURNING operation_id`,
        [
          operation.tenant_id,
          operation.operation_id,
          status,
          String(nowMs),
          operation.expected_generation,
        ],
      );
      if (updatedOperation.rowCount === 0) {
        await client.query(
          `INSERT INTO public.payment_operation (
             operation_id, tenant_id, provider, external_event_id, payment_intent_id,
             l1_key, expected_generation, active_attempt_id, status,
             side_effect_status, updated_at_ms
           ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
          [
            operation.operation_id,
            operation.tenant_id,
            operation.provider,
            operation.external_event_id,
            operation.payment_intent_id,
            operation.l1_key,
            operation.expected_generation,
            operation.active_attempt_id,
            status,
            operation.side_effect_status,
            String(nowMs),
          ],
        );
      }
    });
  }

  private async commitIntakeInTransaction(
    client: PoolClient,
    input: CommitIntakeInput,
  ): Promise<EventIdentityOutcome> {
    const record = input.record;
    let eventOutcome: EventIdentityOutcome = 'INSERTED';

    // A real PostgreSQL statement error aborts the surrounding transaction.
    // The identity probe therefore runs in its own savepoint; an expected L1
    // collision is rolled back to that savepoint before the first-digest read.
    await client.query(`SAVEPOINT ${PAY_EI_INTAKE_IDENTITY_SAVEPOINT}`);
    try {
      await client.query(
        `INSERT INTO public.provider_event_inbox (
           l1_key, provider, external_event_id, tenant_id, payment_intent_id,
           first_digest, first_summary, event_type, created_at_ms, immutable
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,TRUE)`,
        [
          record.l1_key,
          record.provider,
          record.external_event_id,
          record.tenant_id,
          record.payment_intent_id,
          record.first_digest,
          record.first_summary,
          record.event_type,
          String(record.created_at_ms),
        ],
      );
      await client.query(`RELEASE SAVEPOINT ${PAY_EI_INTAKE_IDENTITY_SAVEPOINT}`);
    } catch (error) {
      const constraint = classifyPgUniqueViolation(error);
      if (!isProviderEventL1Collision(constraint)) throw error;
      await client.query(`ROLLBACK TO SAVEPOINT ${PAY_EI_INTAKE_IDENTITY_SAVEPOINT}`);
      await client.query(`RELEASE SAVEPOINT ${PAY_EI_INTAKE_IDENTITY_SAVEPOINT}`);
      const existing = await client.query(
        `SELECT l1_key, provider, external_event_id, tenant_id, payment_intent_id,
                first_digest, first_summary, event_type, created_at_ms
           FROM public.provider_event_inbox
          WHERE provider = $1 AND external_event_id = $2`,
        [record.provider, record.external_event_id],
      );
      const existingRow = firstRow(existing.rows);
      if (!existingRow) throw new Error('PROVIDER_EVENT_CONFLICT_ROW_MISSING');
      const prior = mapProviderEvent(existingRow);
      eventOutcome = prior.first_digest === record.first_digest ? 'DUPLICATE' : 'EVENT_ID_CONFLICT';
      if (eventOutcome === 'EVENT_ID_CONFLICT') {
        try {
          await client.query(
            `INSERT INTO public.event_conflict_record (
               conflict_id, tenant_id, provider, external_event_id,
               first_digest, conflict_digest, reason, created_at_ms
             ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
             ON CONFLICT ON CONSTRAINT event_conflict_first_conflict_uq DO NOTHING`,
            [
              `${record.l1_key}:conflict:${record.first_digest}`,
              record.tenant_id,
              record.provider,
              record.external_event_id,
              prior.first_digest,
              record.first_digest,
              'EVENT_ID_CONTENT_CONFLICT',
              String(input.now_ms),
            ],
          );
        } catch (conflictError) {
          if (classifyPgUniqueViolation(conflictError) !== PAY_EI_CONSTRAINTS.eventConflict) {
            throw conflictError;
          }
        }
      }
    }

    if (eventOutcome !== 'DUPLICATE') {
      if (input.state) {
        await client.query(
          `INSERT INTO public.payment_state (
             tenant_id, payment_intent_id, state, seen_event_ids, seen_event_digests, updated_at_ms
           ) VALUES ($1,$2,$3,$4::jsonb,$5::jsonb,$6)
           ON CONFLICT (tenant_id, payment_intent_id) DO UPDATE
              SET state = EXCLUDED.state,
                  seen_event_ids = EXCLUDED.seen_event_ids,
                  seen_event_digests = EXCLUDED.seen_event_digests,
                  updated_at_ms = EXCLUDED.updated_at_ms`,
          [
            input.state.tenant_id,
            input.state.payment_intent_id,
            input.state.state,
            JSON.stringify([...input.state.seenEventIds]),
            JSON.stringify(input.state.seenEventDigests),
            String(input.now_ms),
          ],
        );
      }
      if (input.audit) {
        await client.query(
          `INSERT INTO public.payment_state_transition_audit (
             audit_id, tenant_id, payment_intent_id, external_event_id, operation_id,
             from_state, to_state, event_type, reason, fulfillment_signal,
             result_kind, requires_alert, recorded_at_ms
           ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
          [
            input.audit.audit_id,
            input.audit.tenant_id,
            input.audit.payment_intent_id,
            input.audit.external_event_id,
            input.operation.operation_id,
            input.audit.from_state,
            input.audit.to_state,
            input.audit.event_type,
            input.audit.reason,
            input.audit.fulfillment_signal,
            input.audit.result_kind,
            input.audit.requires_alert,
            String(input.audit.recorded_at_ms),
          ],
        );
      }
      if (input.alert) {
        await this.insertAlert(client, input.alert);
      }
    }

    const operation = input.operation;
    await client.query(
      `INSERT INTO public.payment_operation (
         operation_id, tenant_id, provider, external_event_id, payment_intent_id,
         l1_key, expected_generation, active_attempt_id, status,
         side_effect_status, updated_at_ms
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
      [
        operation.operation_id,
        operation.tenant_id,
        operation.provider,
        operation.external_event_id,
        operation.payment_intent_id,
        operation.l1_key,
        operation.expected_generation,
        operation.active_attempt_id,
        operation.status,
        operation.side_effect_status,
        String(operation.updated_at_ms),
      ],
    );
    // operation_control is locked before operation_attempt by every writer.
    await client.query(
      `INSERT INTO public.operation_control (
         operation_id, tenant_id, expected_generation, active_attempt_id, status, updated_at_ms
       ) VALUES ($1,$2,$3,$4,$5,$6)`,
      [
        operation.operation_id,
        operation.tenant_id,
        operation.expected_generation,
        operation.active_attempt_id,
        operation.status,
        String(operation.updated_at_ms),
      ],
    );
    await client.query(
      `INSERT INTO public.operation_attempt (
         attempt_id, tenant_id, operation_id, generation, state,
         lease_owner, lease_until_ms, created_at_ms, updated_at_ms
       ) VALUES ($1,$2,$3,$4,'PENDING',NULL,NULL,$5,$5)`,
      [
        operation.active_attempt_id,
        operation.tenant_id,
        operation.operation_id,
        operation.expected_generation,
        String(operation.updated_at_ms),
      ],
    );

    return eventOutcome;
  }

  private async insertAlert(client: PoolClient, alert: AlertInput): Promise<AlertRecord> {
    const inserted = await client.query(
      `INSERT INTO public.alert_outbox (
         alert_id, tenant_id, dedupe_key, type, external_event_id,
         payment_intent_id, payload, state, attempts, available_at_ms,
         generation
       ) VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,'PENDING',0,0,1)
       ON CONFLICT ON CONSTRAINT alert_outbox_dedupe_uq DO NOTHING
       RETURNING alert_id, tenant_id, dedupe_key, type, external_event_id,
                 payment_intent_id, payload, state, attempts, available_at_ms,
                 lease_owner, lease_until_ms, generation, last_error, created_at_ms`,
      [
        alert.alert_id,
        alert.tenant_id,
        alert.dedupe_key,
        alert.type,
        alert.external_event_id,
        alert.payment_intent_id,
        JSON.stringify(alert.payload ?? {}),
      ],
    );
    const row = firstRow(inserted.rows);
    if (row) return mapAlert(row);
    const existing = await client.query(
      `SELECT alert_id, tenant_id, dedupe_key, type, external_event_id,
              payment_intent_id, payload, state, attempts, available_at_ms,
              lease_owner, lease_until_ms, generation, last_error, created_at_ms
         FROM public.alert_outbox WHERE tenant_id = $1 AND dedupe_key = $2`,
      [alert.tenant_id, alert.dedupe_key],
    );
    const existingRow = firstRow(existing.rows);
    if (!existingRow) throw new Error('ALERT_INSERT_LOST');
    return mapAlert(existingRow);
  }
}
