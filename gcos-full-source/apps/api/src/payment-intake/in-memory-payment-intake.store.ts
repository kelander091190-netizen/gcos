/**
 * Deterministic in-memory repository for PAY-EI tests and Mock/Sandbox runtime.
 *
 * IMPORTANT: this is NOT durable persistence. A real Postgres adapter requires
 * an approved Migration; see DECISION_REQUEST_PAYMENT_EVENT_PERSISTENCE.md.
 * The implementation nevertheless enforces the same uniqueness, immutability,
 * fencing and lease semantics that the DB adapter must preserve.
 */

import type { PaymentIntakeStore } from './payment-intake.store';
import type {
  AlertRecord,
  CommitIntakeInput,
  CommitIntakeResult,
  PaymentOperationRecord,
  PaymentStateRecord,
  ProviderEventRecord,
  TransitionAuditRecord,
  WorkerTaskRecord,
} from './types';
import type { TransactionResult } from './types';

// Alias kept local so a future DB adapter can replace only this file.
type Audit = TransitionAuditRecord;

function cloneState(value: PaymentStateRecord): PaymentStateRecord {
  return {
    tenant_id: value.tenant_id,
    payment_intent_id: value.payment_intent_id,
    state: value.state,
    seenEventIds: new Set(value.seenEventIds),
    seenEventDigests: { ...value.seenEventDigests },
  };
}

export class InMemoryPaymentIntakeStore implements PaymentIntakeStore {
  private readonly events = new Map<string, ProviderEventRecord>();
  private readonly states = new Map<string, PaymentStateRecord>();
  private readonly audits = new Map<string, Audit>();
  private readonly alerts = new Map<string, AlertRecord>();
  private readonly dedupe = new Map<string, string>();
  private readonly operations = new Map<string, PaymentOperationRecord>();
  private readonly tasks = new Map<string, WorkerTaskRecord>();

  /** Fault injection for "DB committed but worker did not observe the result". */
  commitOutcomeOverride: TransactionResult | null = null;

  private stateKey(tenantId: string, paymentIntentId: string): string {
    return `${tenantId}:${paymentIntentId}`;
  }

  async getProviderEvent(
    tenantId: string,
    provider: string,
    externalEventId: string,
  ): Promise<ProviderEventRecord | null> {
    const record = this.events.get(`${provider}:${externalEventId}`);
    return record && record.tenant_id === tenantId ? { ...record } : null;
  }

  async readPaymentState(
    tenantId: string,
    paymentIntentId: string,
  ): Promise<PaymentStateRecord | null> {
    const record = this.states.get(this.stateKey(tenantId, paymentIntentId));
    return record ? cloneState(record) : null;
  }

  async commitIntake(input: CommitIntakeInput): Promise<CommitIntakeResult> {
    const outcome = this.commitOutcomeOverride;
    const existing = this.events.get(input.record.l1_key);
    let eventOutcome: CommitIntakeResult['eventOutcome'];

    if (existing) {
      if (existing.tenant_id !== input.record.tenant_id) {
        return { eventOutcome: 'EVENT_ID_CONFLICT', transactionResult: 'ROLLED_BACK' };
      }
      eventOutcome =
        existing.first_digest === input.record.first_digest ? 'DUPLICATE' : 'EVENT_ID_CONFLICT';
    } else {
      eventOutcome = 'INSERTED';
    }

    if (outcome === 'ROLLED_BACK') {
      input.operation.status = 'CONFIRMED_ROLLED_BACK';
      this.operations.set(input.operation.operation_id, { ...input.operation });
      return { eventOutcome, transactionResult: 'ROLLED_BACK' };
    }

    // All business writes happen as one deterministic batch. A duplicate event
    // never overwrites the first record, digest or summary.
    if (!existing) {
      this.events.set(input.record.l1_key, { ...input.record });
    }
    if (eventOutcome !== 'DUPLICATE') {
      if (input.state)
        this.states.set(
          this.stateKey(input.normalized.event.tenant_id, input.normalized.event.payment_intent_id),
          cloneState(input.state),
        );
      if (input.audit) this.audits.set(input.audit.audit_id, { ...input.audit });
      if (input.alert) this.enqueueAlert(input.alert);
    }

    input.operation.status = outcome === 'UNKNOWN' ? 'UNKNOWN' : 'CONFIRMED_COMMITTED';
    this.operations.set(input.operation.operation_id, { ...input.operation });
    return { eventOutcome, transactionResult: outcome ?? 'COMMITTED' };
  }

  async findAuditByExternalEvent(
    tenantId: string,
    externalEventId: string,
  ): Promise<TransitionAuditRecord | null> {
    let found: Audit | null = null;
    for (const audit of this.audits.values()) {
      if (audit.tenant_id === tenantId && audit.external_event_id === externalEventId)
        found = audit;
    }
    return found ? { ...found } : null;
  }

  async listAuditsByPaymentIntent(
    tenantId: string,
    paymentIntentId: string,
  ): Promise<TransitionAuditRecord[]> {
    return [...this.audits.values()]
      .filter(
        (audit) => audit.tenant_id === tenantId && audit.payment_intent_id === paymentIntentId,
      )
      .sort((a, b) => a.recorded_at_ms - b.recorded_at_ms || a.audit_id.localeCompare(b.audit_id))
      .map((audit) => ({ ...audit }));
  }

  async getOperation(operationId: string): Promise<PaymentOperationRecord | null> {
    const record = this.operations.get(operationId);
    return record ? { ...record } : null;
  }

  async findOperationByEvent(
    tenantId: string,
    externalEventId: string,
  ): Promise<PaymentOperationRecord | null> {
    let found: PaymentOperationRecord | null = null;
    for (const record of this.operations.values()) {
      if (record.tenant_id === tenantId && record.external_event_id === externalEventId)
        found = record;
    }
    return found ? { ...found } : null;
  }

  async updateOperation(operation: PaymentOperationRecord): Promise<void> {
    const current = this.operations.get(operation.operation_id);
    if (!current) throw new Error('OPERATION_MISSING');
    if (current.expected_generation !== operation.expected_generation) {
      throw new Error('OPERATION_GENERATION_CONFLICT');
    }
    this.operations.set(operation.operation_id, { ...operation });
  }

  async listUnknownOperations(): Promise<PaymentOperationRecord[]> {
    return [...this.operations.values()]
      .filter((item) => item.status === 'UNKNOWN')
      .map((item) => ({ ...item }));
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
    const existingId = this.dedupe.get(alert.dedupe_key);
    if (existingId) {
      const existing = this.alerts.get(existingId);
      if (existing) return { ...existing };
    }
    const record: AlertRecord = {
      ...alert,
      state: 'PENDING',
      attempts: 0,
      available_at_ms: 0,
      lease_owner: null,
      lease_until_ms: null,
      generation: 1,
      last_error: null,
    };
    this.alerts.set(record.alert_id, record);
    this.dedupe.set(record.dedupe_key, record.alert_id);
    return { ...record };
  }

  async listDueAlerts(nowMs: number, limit = 20): Promise<AlertRecord[]> {
    return [...this.alerts.values()]
      .filter(
        (item) =>
          item.state === 'PENDING' ||
          (item.state === 'SENDING' && (item.lease_until_ms ?? 0) <= nowMs),
      )
      .filter((item) => item.available_at_ms <= nowMs)
      .slice(0, limit)
      .map((item) => ({ ...item }));
  }

  async claimAlert(
    alertId: string,
    workerId: string,
    nowMs: number,
    leaseMs: number,
  ): Promise<AlertRecord | null> {
    const record = this.alerts.get(alertId);
    if (!record) return null;
    if (record.state === 'SENT' || record.state === 'DEAD_LETTER') return null;
    if (record.state === 'SENDING' && (record.lease_until_ms ?? 0) > nowMs) return null;
    record.state = 'SENDING';
    record.lease_owner = workerId;
    record.lease_until_ms = nowMs + leaseMs;
    record.generation += 1;
    return { ...record };
  }

  async markAlertSent(alertId: string, workerId: string, generation: number): Promise<boolean> {
    const record = this.alerts.get(alertId);
    if (!record || record.lease_owner !== workerId || record.generation !== generation)
      return false;
    record.state = 'SENT';
    record.lease_owner = null;
    record.lease_until_ms = null;
    return true;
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
    const record = this.alerts.get(alertId);
    if (!record || record.lease_owner !== workerId || record.generation !== generation) return;
    record.attempts += 1;
    record.last_error = error;
    record.lease_owner = null;
    record.lease_until_ms = null;
    if (record.attempts >= maxAttempts) {
      record.state = 'DEAD_LETTER';
    } else {
      record.state = 'PENDING';
      record.available_at_ms = nowMs + retryDelayMs;
    }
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
    const record: WorkerTaskRecord = {
      ...task,
      state: 'PENDING',
      generation: 1,
      attempt_id: null,
      lease_owner: null,
      lease_until_ms: null,
      attempts: 0,
      last_error: null,
    };
    this.tasks.set(record.task_id, record);
    return { ...record };
  }

  async listDueTasks(nowMs: number, limit = 20): Promise<WorkerTaskRecord[]> {
    return [...this.tasks.values()]
      .filter(
        (item) =>
          item.state === 'PENDING' ||
          (item.state === 'IN_PROGRESS' && (item.lease_until_ms ?? 0) <= nowMs),
      )
      .slice(0, limit)
      .map((item) => ({ ...item }));
  }

  async claimTask(
    taskId: string,
    workerId: string,
    nowMs: number,
    leaseMs: number,
  ): Promise<WorkerTaskRecord | null> {
    const record = this.tasks.get(taskId);
    if (!record || record.state === 'DONE') return null;
    if (record.state === 'IN_PROGRESS' && (record.lease_until_ms ?? 0) > nowMs) return null;
    record.state = 'IN_PROGRESS';
    record.lease_owner = workerId;
    record.lease_until_ms = nowMs + leaseMs;
    record.attempt_id = `attempt-${record.task_id}-${record.generation}`;
    return { ...record };
  }

  async completeTask(taskId: string, workerId: string, generation: number): Promise<boolean> {
    const record = this.tasks.get(taskId);
    if (!record || record.state !== 'IN_PROGRESS') return false;
    if (record.lease_owner !== workerId || record.generation !== generation) return false;
    record.state = 'DONE';
    record.lease_owner = null;
    record.lease_until_ms = null;
    return true;
  }

  async failTask(
    taskId: string,
    workerId: string,
    generation: number,
    error: string,
  ): Promise<void> {
    const record = this.tasks.get(taskId);
    if (!record || record.state !== 'IN_PROGRESS') return;
    if (record.lease_owner !== workerId || record.generation !== generation) return;
    record.state = 'PENDING';
    record.lease_owner = null;
    record.lease_until_ms = null;
    record.attempt_id = null;
    record.attempts += 1;
    record.last_error = error;
  }

  async reapExpiredTasks(nowMs: number): Promise<number> {
    let count = 0;
    for (const record of this.tasks.values()) {
      if (record.state !== 'IN_PROGRESS') continue;
      if ((record.lease_until_ms ?? 0) > nowMs) continue;
      record.state = 'PENDING';
      record.lease_owner = null;
      record.lease_until_ms = null;
      record.attempt_id = null;
      record.generation += 1;
      count += 1;
    }
    return count;
  }

  // Test-only introspection.
  snapshot(): {
    events: number;
    states: number;
    audits: number;
    alerts: number;
    operations: number;
    tasks: number;
  } {
    return {
      events: this.events.size,
      states: this.states.size,
      audits: this.audits.size,
      alerts: this.alerts.size,
      operations: this.operations.size,
      tasks: this.tasks.size,
    };
  }
}
