/**
 * Phase33 read-only payment query DTOs.
 *
 * These DTOs are projections of PAY-EI's own immutable audit/state records.
 * They never invent order or ledger facts: `state` is the frozen PAY-SM
 * PaymentState read from the single state record, and `timeline` is derived
 * from TransitionAuditRecord rows only.
 */
import type { PaymentState, PaymentTransitionReason } from '@gcos/contracts';

export interface PaymentStatusDto {
  readonly tenant_id: string;
  readonly payment_intent_id: string;
  /** false when no PAY-EI state record exists for this intent. */
  readonly found: boolean;
  /** null when not found; never defaulted to a fabricated state. */
  readonly state: PaymentState | null;
}

export interface PaymentTimelineEntryDto {
  readonly audit_id: string;
  readonly external_event_id: string;
  readonly from_state: PaymentState;
  readonly to_state: PaymentState;
  readonly event_type: string;
  readonly reason: PaymentTransitionReason;
  readonly fulfillment_signal: 'NONE' | 'CANDIDATE';
  readonly result_kind: string;
  readonly requires_alert: boolean;
  readonly recorded_at_ms: number;
}

export interface PaymentDetailDto extends PaymentStatusDto {
  readonly seen_event_count: number;
  readonly timeline: readonly PaymentTimelineEntryDto[];
}
