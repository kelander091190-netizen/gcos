/** Repository boundary for PAY-EI. Runtime DB adapter requires an approved Migration. */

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

export interface PaymentIntakeStore {
  getProviderEvent(
    tenantId: string,
    provider: string,
    externalEventId: string,
  ): Promise<ProviderEventRecord | null>;

  readPaymentState(tenantId: string, paymentIntentId: string): Promise<PaymentStateRecord | null>;

  commitIntake(input: CommitIntakeInput): Promise<CommitIntakeResult>;

  findAuditByExternalEvent(
    tenantId: string,
    externalEventId: string,
  ): Promise<TransitionAuditRecord | null>;

  /** Read-only: ordered transition audits for one payment intent (timeline source). */
  listAuditsByPaymentIntent(
    tenantId: string,
    paymentIntentId: string,
  ): Promise<TransitionAuditRecord[]>;

  getOperation(operationId: string): Promise<PaymentOperationRecord | null>;
  findOperationByEvent(
    tenantId: string,
    externalEventId: string,
  ): Promise<PaymentOperationRecord | null>;
  updateOperation(operation: PaymentOperationRecord): Promise<void>;
  listUnknownOperations(): Promise<PaymentOperationRecord[]>;

  enqueueAlert(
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
  ): Promise<AlertRecord>;
  listDueAlerts(nowMs: number, limit?: number): Promise<AlertRecord[]>;
  claimAlert(
    alertId: string,
    workerId: string,
    nowMs: number,
    leaseMs: number,
  ): Promise<AlertRecord | null>;
  markAlertSent(alertId: string, workerId: string, generation: number): Promise<boolean>;
  markAlertFailed(
    alertId: string,
    workerId: string,
    generation: number,
    error: string,
    maxAttempts: number,
    retryDelayMs: number,
    nowMs: number,
  ): Promise<void>;

  createTask(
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
  ): Promise<WorkerTaskRecord>;
  listDueTasks(nowMs: number, limit?: number): Promise<WorkerTaskRecord[]>;
  claimTask(
    taskId: string,
    workerId: string,
    nowMs: number,
    leaseMs: number,
  ): Promise<WorkerTaskRecord | null>;
  completeTask(taskId: string, workerId: string, generation: number): Promise<boolean>;
  failTask(taskId: string, workerId: string, generation: number, error: string): Promise<void>;
  reapExpiredTasks(nowMs: number): Promise<number>;
}
