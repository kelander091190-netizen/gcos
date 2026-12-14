/**
 * Phase33 read-only payment query / timeline service.
 *
 * Boundary (frozen semantics preserved):
 *  - Read-only. No commitIntake / settlement / operation mutation calls.
 *  - `state` comes exclusively from PaymentStateRecord written by the single
 *    PAY-EI consumer of fact.to (PaymentIntakeService). No second success path.
 *  - TenantGate runs before any store read; tenant id is never trusted from a
 *    DTO or an event payload.
 */
import type { PaymentState } from '@gcos/contracts';
import type { PaymentIntakeStore } from './payment-intake.store';
import type {
  PaymentDetailDto,
  PaymentStatusDto,
  PaymentTimelineEntryDto,
} from './payment-query.dto';
import type { TenantGate, TransitionAuditRecord } from './types';

export class PaymentQueryService {
  constructor(
    private readonly store: PaymentIntakeStore,
    private readonly tenantGate: TenantGate,
  ) {}

  async getStatus(tenantId: string, paymentIntentId: string): Promise<PaymentStatusDto> {
    this.tenantGate.assertTenant(tenantId);
    const record = await this.store.readPaymentState(tenantId, paymentIntentId);
    return {
      tenant_id: tenantId,
      payment_intent_id: paymentIntentId,
      found: record !== null,
      state: record ? (record.state as PaymentState) : null,
    };
  }

  async getTimeline(tenantId: string, paymentIntentId: string): Promise<PaymentTimelineEntryDto[]> {
    this.tenantGate.assertTenant(tenantId);
    const audits = await this.store.listAuditsByPaymentIntent(tenantId, paymentIntentId);
    return audits.map((audit) => PaymentQueryService.toTimelineEntry(audit));
  }

  async getDetail(tenantId: string, paymentIntentId: string): Promise<PaymentDetailDto> {
    this.tenantGate.assertTenant(tenantId);
    const record = await this.store.readPaymentState(tenantId, paymentIntentId);
    const timeline = await this.getTimeline(tenantId, paymentIntentId);
    return {
      tenant_id: tenantId,
      payment_intent_id: paymentIntentId,
      found: record !== null,
      state: record ? (record.state as PaymentState) : null,
      seen_event_count: record?.seenEventIds.size ?? 0,
      timeline,
    };
  }

  private static toTimelineEntry(audit: TransitionAuditRecord): PaymentTimelineEntryDto {
    return {
      audit_id: audit.audit_id,
      external_event_id: audit.external_event_id,
      from_state: audit.from_state,
      to_state: audit.to_state,
      event_type: audit.event_type,
      reason: audit.reason,
      fulfillment_signal: audit.fulfillment_signal,
      result_kind: audit.result_kind,
      requires_alert: audit.requires_alert,
      recorded_at_ms: audit.recorded_at_ms,
    };
  }
}
