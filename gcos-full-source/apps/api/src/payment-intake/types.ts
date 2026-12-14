/**
 * PAY-EI intake implementation types — GCOS-MVP05-PAYMENT-EVENT-INTAKE-IMPLEMENTATION-001.
 *
 * Boundary:
 *  - PAY-SM contracts are consumed, never redefined or modified.
 *  - This module does not authorize fulfillment by itself. `CANDIDATE` is only
 *    a fact from the frozen reducer; a separate idempotent settlement port is
 *    required before an order can be marked paid.
 *  - Mock / Sandbox only. No Provider Live API, no real funds, no wallets.
 */

import type {
  FulfillmentSignal,
  PaymentEvent,
  PaymentEvidence,
  PaymentReducerState,
  PaymentState,
  PaymentTransitionReason,
} from '@gcos/contracts';

export type ProviderId = string;
export type TransactionResult = 'COMMITTED' | 'ROLLED_BACK' | 'UNKNOWN';
export type EventIdentityOutcome = 'INSERTED' | 'DUPLICATE' | 'EVENT_ID_CONFLICT';

export interface RawPaymentEvent {
  readonly provider: ProviderId;
  readonly external_event_id: string;
  readonly payment_intent_id: string;
  readonly tenant_id: string;
  readonly type: string;
  readonly occurred_at?: string;
  readonly amount_minor?: number;
  readonly currency?: string;
  readonly transaction_currency?: string;
  readonly order_reference?: string;
  readonly provider_reference?: string;
  readonly account_reference?: string;
  readonly retrieve_result?: string;
  readonly is_authoritative?: boolean;
}

export interface NormalizedPaymentEvent {
  readonly provider: ProviderId;
  readonly raw: RawPaymentEvent;
  readonly event: PaymentEvent;
  readonly expected: PaymentEvidence | null;
  /** L1 identity: provider + external_event_id. */
  readonly l1Key: string;
  /** Deterministic digest of the canonical PAY-SM event key. */
  readonly digest: string;
  /** Stable first-summary text retained on conflict. */
  readonly summary: string;
}

export interface ProviderEventRecord {
  readonly provider: ProviderId;
  readonly external_event_id: string;
  readonly l1_key: string;
  readonly tenant_id: string;
  readonly payment_intent_id: string;
  readonly first_digest: string;
  readonly first_summary: string;
  readonly event_type: string;
  readonly created_at_ms: number;
  readonly immutable: true;
}

export interface PaymentStateRecord extends PaymentReducerState {
  readonly tenant_id: string;
  readonly payment_intent_id: string;
}

export interface TransitionAuditRecord {
  readonly audit_id: string;
  readonly tenant_id: string;
  readonly payment_intent_id: string;
  readonly external_event_id: string;
  readonly from_state: PaymentState;
  readonly to_state: PaymentState;
  readonly event_type: string;
  readonly reason: PaymentTransitionReason;
  readonly fulfillment_signal: FulfillmentSignal;
  readonly result_kind: string;
  readonly requires_alert: boolean;
  readonly recorded_at_ms: number;
}

export type AlertType = 'EVENT_ID_CONFLICT' | 'EVIDENCE_MISMATCH_QUARANTINE' | 'UNKNOWN_RECOVERY';

export interface AlertRecord {
  readonly alert_id: string;
  readonly tenant_id: string;
  readonly dedupe_key: string;
  readonly type: AlertType;
  readonly external_event_id: string;
  readonly payment_intent_id: string;
  readonly payload: Readonly<Record<string, unknown>>;
  state: 'PENDING' | 'SENDING' | 'SENT' | 'DEAD_LETTER';
  attempts: number;
  available_at_ms: number;
  lease_owner: string | null;
  lease_until_ms: number | null;
  generation: number;
  last_error: string | null;
}

export type OperationStatus =
  'IN_PROGRESS' | 'CONFIRMED_COMMITTED' | 'CONFIRMED_ROLLED_BACK' | 'UNKNOWN';

export interface PaymentOperationRecord {
  readonly operation_id: string;
  readonly tenant_id: string;
  readonly provider: ProviderId;
  readonly external_event_id: string;
  readonly payment_intent_id: string;
  readonly l1_key: string;
  readonly expected_generation: number;
  readonly active_attempt_id: string;
  status: OperationStatus;
  side_effect_status: 'NONE' | 'FULFILLED' | 'ALREADY_FULFILLED' | 'REJECTED' | 'DEFERRED';
  updated_at_ms: number;
}

export type WorkerTaskType = 'RECOVER_UNKNOWN' | 'FULFILLMENT';

export interface WorkerTaskRecord {
  readonly task_id: string;
  readonly type: WorkerTaskType;
  readonly tenant_id: string;
  readonly operation_id: string;
  readonly external_event_id: string;
  readonly payment_intent_id: string;
  state: 'PENDING' | 'IN_PROGRESS' | 'DONE';
  generation: number;
  attempt_id: string | null;
  lease_owner: string | null;
  lease_until_ms: number | null;
  attempts: number;
  last_error: string | null;
  created_at_ms: number;
}

export interface CommitIntakeInput {
  readonly normalized: NormalizedPaymentEvent;
  readonly record: ProviderEventRecord;
  readonly state: PaymentStateRecord | null;
  readonly audit: TransitionAuditRecord | null;
  readonly alert: Omit<
    AlertRecord,
    | 'state'
    | 'attempts'
    | 'available_at_ms'
    | 'lease_owner'
    | 'lease_until_ms'
    | 'generation'
    | 'last_error'
  > | null;
  readonly operation: PaymentOperationRecord;
  readonly now_ms: number;
}

export interface CommitIntakeResult {
  readonly eventOutcome: EventIdentityOutcome;
  readonly transactionResult: TransactionResult;
}

export interface TenantGate {
  assertTenant(tenantId: string): void;
}

export interface ExpectedEvidenceProvider {
  getEvidence(tenantId: string, paymentIntentId: string): Promise<PaymentEvidence | null>;
}

export type SettlementOutcome = 'FULFILLED' | 'ALREADY_FULFILLED' | 'REJECTED';

export interface SettlementPort {
  markPaidOnce(input: {
    readonly tenantId: string;
    readonly paymentIntentId: string;
    readonly orderReference: string;
    readonly externalEventId: string;
  }): Promise<SettlementOutcome>;
}

export interface Clock {
  nowMs(): number;
}

export interface IntakeResult {
  readonly kind: string;
  readonly eventOutcome: EventIdentityOutcome | 'REJECTED';
  readonly transactionResult: TransactionResult | 'NOT_COMMITTED';
  readonly paymentState: PaymentState | null;
  readonly fulfillmentSignal: FulfillmentSignal;
  readonly settlement: SettlementOutcome | 'NOT_ATTEMPTED';
  readonly alertQueued: boolean;
  readonly operationId: string | null;
  readonly reason?: string;
}

export interface AlertDeliveryResult {
  readonly alertId: string;
  readonly outcome: 'SENT' | 'FAILED' | 'DEAD_LETTER' | 'RETRY_SCHEDULED' | 'NONE';
}

export interface WorkerTickResult {
  processed: number;
  recovered: number;
  failed: number;
}
