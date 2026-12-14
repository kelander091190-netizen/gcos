/**
 * PAY-EI intake orchestration.
 *
 * Frozen inputs:
 *  - PAY-SM reducer from @gcos/contracts is the ONLY state authority.
 *  - DEC-003-1: same external_event_id with different content => EVENT_ID_CONFLICT,
 *    first digest retained, needs_review, no fulfillment, alert required.
 *
 * This service never calls a Provider Live API, never moves real funds, and
 * never marks an order paid without the separate idempotent SettlementPort.
 */

import {
  reducePayment,
  stateOf,
  type PaymentReducerState,
  type PaymentState,
} from '@gcos/contracts';
import { normalizePaymentEvent, PaymentIntakeError } from './payment-event-normalizer';
import type { PaymentIntakeStore } from './payment-intake.store';
import type {
  AlertType,
  Clock,
  ExpectedEvidenceProvider,
  IntakeResult,
  NormalizedPaymentEvent,
  PaymentOperationRecord,
  PaymentStateRecord,
  RawPaymentEvent,
  SettlementPort,
  TenantGate,
  TransitionAuditRecord,
} from './types';

const INITIAL_STATE: PaymentReducerState = {
  state: 'requires_payment',
  seenEventIds: new Set<string>(),
  seenEventDigests: {},
};

export interface PaymentIntakeServiceOptions {
  readonly store: PaymentIntakeStore;
  readonly tenantGate: TenantGate;
  readonly expectedEvidence: ExpectedEvidenceProvider;
  readonly settlement: SettlementPort;
  readonly clock: Clock;
}

export class PaymentIntakeService {
  private seq = 1;

  constructor(private readonly options: PaymentIntakeServiceOptions) {}

  async ingest(raw: RawPaymentEvent): Promise<IntakeResult> {
    this.options.tenantGate.assertTenant(raw.tenant_id);

    let normalized: NormalizedPaymentEvent;
    try {
      normalized = normalizePaymentEvent(raw);
    } catch (error) {
      if (error instanceof PaymentIntakeError) {
        return {
          kind: 'REJECTED',
          eventOutcome: 'REJECTED',
          transactionResult: 'NOT_COMMITTED',
          paymentState: null,
          fulfillmentSignal: 'NONE',
          settlement: 'NOT_ATTEMPTED',
          alertQueued: false,
          operationId: null,
          reason: error.reason,
        };
      }
      throw error;
    }

    // Expected evidence MUST come from the trusted local source. Never fall
    // back to evidence carried by the event itself, otherwise an authoritative
    // event could self-certify its own amount/currency/order reference.
    const expectedEvidence = await this.options.expectedEvidence.getEvidence(
      raw.tenant_id,
      raw.payment_intent_id,
    );
    if (!expectedEvidence) {
      return {
        kind: 'REJECTED',
        eventOutcome: 'REJECTED',
        transactionResult: 'NOT_COMMITTED',
        paymentState: null,
        fulfillmentSignal: 'NONE',
        settlement: 'NOT_ATTEMPTED',
        alertQueued: false,
        operationId: null,
        reason: 'EXPECTED_EVIDENCE_MISSING',
      };
    }

    const current = await this.options.store.readPaymentState(raw.tenant_id, raw.payment_intent_id);
    const reducerState: PaymentReducerState = current ?? INITIAL_STATE;
    const result = reducePayment(reducerState, normalized.event, expectedEvidence);
    const nowMs = this.options.clock.nowMs();
    const operation = this.buildOperation(normalized, nowMs);

    const persistState = result.kind !== 'DUPLICATE_NOOP' && result.kind !== 'REJECTED_ILLEGAL';
    const stateRecord: PaymentStateRecord | null = persistState
      ? {
          tenant_id: raw.tenant_id,
          payment_intent_id: raw.payment_intent_id,
          state: result.state.state,
          seenEventIds: new Set(result.state.seenEventIds),
          seenEventDigests: { ...result.state.seenEventDigests },
        }
      : null;

    const audit: TransitionAuditRecord | null =
      result.kind === 'DUPLICATE_NOOP'
        ? null
        : {
            audit_id: `${operation.operation_id}-audit`,
            tenant_id: raw.tenant_id,
            payment_intent_id: raw.payment_intent_id,
            external_event_id: raw.external_event_id,
            from_state: result.fact.from,
            to_state: result.fact.to,
            event_type: result.fact.event,
            reason: result.fact.reason,
            fulfillment_signal: result.fulfillment_signal,
            result_kind: result.kind,
            requires_alert: 'requires_alert' in result,
            recorded_at_ms: nowMs,
          };

    const alert =
      'requires_alert' in result && result.requires_alert
        ? {
            alert_id: `${operation.operation_id}-alert`,
            tenant_id: raw.tenant_id,
            dedupe_key: `${raw.tenant_id}:${normalized.l1Key}:${result.fact.reason}`,
            type: (result.kind === 'EVENT_ID_CONFLICT'
              ? 'EVENT_ID_CONFLICT'
              : 'EVIDENCE_MISMATCH_QUARANTINE') as AlertType,
            external_event_id: raw.external_event_id,
            payment_intent_id: raw.payment_intent_id,
            payload: {
              reason: result.fact.reason,
              first_digest_retained: true,
              fulfillment_signal: result.fulfillment_signal,
            },
          }
        : null;

    const commit = await this.options.store.commitIntake({
      normalized,
      record: {
        provider: normalized.provider,
        external_event_id: raw.external_event_id,
        l1_key: normalized.l1Key,
        tenant_id: raw.tenant_id,
        payment_intent_id: raw.payment_intent_id,
        first_digest: normalized.digest,
        first_summary: normalized.summary,
        event_type: normalized.event.type,
        created_at_ms: nowMs,
        immutable: true,
      },
      state: stateRecord,
      audit,
      alert,
      operation,
      now_ms: nowMs,
    });

    if (commit.transactionResult === 'UNKNOWN') {
      // UNKNOWN is authoritative neither for success nor failure. No settlement,
      // no success/failure notification; a new-transaction recovery task owns it.
      await this.options.store.createTask({
        task_id: `${operation.operation_id}-recover`,
        type: 'RECOVER_UNKNOWN',
        tenant_id: raw.tenant_id,
        operation_id: operation.operation_id,
        external_event_id: raw.external_event_id,
        payment_intent_id: raw.payment_intent_id,
        created_at_ms: nowMs,
      });
      return {
        kind: 'INTAKE_UNKNOWN',
        eventOutcome: commit.eventOutcome,
        transactionResult: 'UNKNOWN',
        paymentState: null,
        fulfillmentSignal: 'NONE',
        settlement: 'NOT_ATTEMPTED',
        alertQueued: Boolean(alert),
        operationId: operation.operation_id,
        reason: 'COMMIT_RESULT_UNKNOWN_RECOVERY_PENDING',
      };
    }

    if (commit.transactionResult === 'ROLLED_BACK') {
      return {
        kind: 'INTAKE_ROLLED_BACK',
        eventOutcome: commit.eventOutcome,
        transactionResult: 'ROLLED_BACK',
        paymentState: null,
        fulfillmentSignal: 'NONE',
        settlement: 'NOT_ATTEMPTED',
        alertQueued: false,
        operationId: operation.operation_id,
        reason: 'COMMIT_ROLLED_BACK',
      };
    }

    if (commit.eventOutcome === 'DUPLICATE') {
      return {
        kind: 'DUPLICATE_NOOP',
        eventOutcome: 'DUPLICATE',
        transactionResult: 'COMMITTED',
        paymentState: stateOf(result) as PaymentState,
        fulfillmentSignal: 'NONE',
        settlement: 'NOT_ATTEMPTED',
        alertQueued: false,
        operationId: operation.operation_id,
      };
    }

    if (commit.eventOutcome === 'EVENT_ID_CONFLICT') {
      return {
        kind: 'EVENT_ID_CONFLICT',
        eventOutcome: 'EVENT_ID_CONFLICT',
        transactionResult: 'COMMITTED',
        paymentState: 'needs_review',
        fulfillmentSignal: 'NONE',
        settlement: 'NOT_ATTEMPTED',
        alertQueued: Boolean(alert),
        operationId: operation.operation_id,
      };
    }

    const settlement = await this.applySettlementIfAuthorized(result.kind, result, operation, raw);
    return {
      kind: result.kind,
      eventOutcome: 'INSERTED',
      transactionResult: 'COMMITTED',
      paymentState: stateOf(result),
      fulfillmentSignal: result.fulfillment_signal,
      settlement,
      alertQueued: Boolean(alert),
      operationId: operation.operation_id,
    };
  }

  /**
   * Resolve UNKNOWN operations from a fresh authoritative read. Absence of a
   * row is NOT treated as rollback; the operation stays UNKNOWN.
   */
  async recoverUnknownOperations(): Promise<number> {
    let recovered = 0;
    for (const operation of await this.options.store.listUnknownOperations()) {
      const event = await this.options.store.getProviderEvent(
        operation.tenant_id,
        operation.provider,
        operation.external_event_id,
      );
      const audit = await this.options.store.findAuditByExternalEvent(
        operation.tenant_id,
        operation.external_event_id,
      );
      if (!event || !audit) continue;

      await this.applySettlementFromAudit(operation, audit, event.first_summary);
      operation.status = 'CONFIRMED_COMMITTED';
      operation.updated_at_ms = this.options.clock.nowMs();
      await this.options.store.updateOperation(operation);
      recovered += 1;
    }
    return recovered;
  }

  private buildOperation(
    normalized: NormalizedPaymentEvent,
    nowMs: number,
  ): PaymentOperationRecord {
    const id = `${normalized.raw.external_event_id}-op-${String(this.seq++).padStart(6, '0')}`;
    return {
      operation_id: id,
      tenant_id: normalized.raw.tenant_id,
      provider: normalized.provider,
      external_event_id: normalized.raw.external_event_id,
      payment_intent_id: normalized.raw.payment_intent_id,
      l1_key: normalized.l1Key,
      expected_generation: 1,
      active_attempt_id: `${id}-attempt-1`,
      status: 'IN_PROGRESS',
      side_effect_status: 'NONE',
      updated_at_ms: nowMs,
    };
  }

  private async applySettlementIfAuthorized(
    kind: string,
    result: Awaited<ReturnType<typeof reducePayment>>,
    operation: PaymentOperationRecord,
    raw: RawPaymentEvent,
  ): Promise<IntakeResult['settlement']> {
    operation.status = 'CONFIRMED_COMMITTED';
    if (
      kind !== 'APPLIED' ||
      result.fulfillment_signal !== 'CANDIDATE' ||
      result.fact.to !== 'succeeded'
    ) {
      operation.side_effect_status = 'NONE';
      operation.updated_at_ms = this.options.clock.nowMs();
      await this.options.store.updateOperation(operation);
      return 'NOT_ATTEMPTED';
    }
    const outcome = await this.options.settlement.markPaidOnce({
      tenantId: raw.tenant_id,
      paymentIntentId: raw.payment_intent_id,
      orderReference: raw.order_reference ?? '',
      externalEventId: raw.external_event_id,
    });
    operation.side_effect_status = outcome === 'REJECTED' ? 'REJECTED' : outcome;
    operation.updated_at_ms = this.options.clock.nowMs();
    await this.options.store.updateOperation(operation);
    return outcome;
  }

  private async applySettlementFromAudit(
    operation: PaymentOperationRecord,
    audit: TransitionAuditRecord,
    firstSummary: string,
  ): Promise<void> {
    if (audit.to_state !== 'succeeded' || audit.fulfillment_signal !== 'CANDIDATE') {
      operation.side_effect_status =
        operation.side_effect_status === 'NONE' ? 'NONE' : operation.side_effect_status;
      return;
    }
    let orderReference = '';
    try {
      orderReference = String(JSON.parse(firstSummary).order_reference ?? '');
    } catch {
      orderReference = '';
    }
    const outcome = await this.options.settlement.markPaidOnce({
      tenantId: operation.tenant_id,
      paymentIntentId: operation.payment_intent_id,
      orderReference,
      externalEventId: operation.external_event_id,
    });
    operation.side_effect_status = outcome === 'REJECTED' ? 'REJECTED' : outcome;
  }
}
