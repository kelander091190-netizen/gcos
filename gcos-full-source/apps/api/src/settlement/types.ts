/**
 * Phase 13 P0-B: read-only seven-domain settlement contract.
 *
 * This module intentionally has NO money-amount fields, NO wallet semantics,
 * NO transfer execution and NO stored-value claim. Provider funds are a
 * separate external fact and are never represented as GCOS-owned money.
 */

export const SETTLEMENT_DOMAINS = [
  'provider_funds_status',
  'fulfillment_status',
  'dispute_status',
  'observation_status',
  'settlement_eligibility',
  'settlement_request_status',
  'payout_status',
] as const;

export type SettlementDomain = (typeof SETTLEMENT_DOMAINS)[number];

export type SettlementFactMode = 'UNVERIFIED' | 'MOCK' | 'OBSERVATION_ONLY';
export type ObservationFactMode = 'SIMULATED_MOCK_ONLY' | 'OBSERVATION_ONLY' | 'UNVERIFIED';

export const SETTLEMENT_INELIGIBLE_REASONS = [
  'PROVIDER_FUNDS_NOT_VERIFIED',
  'CAPABILITY_NOT_ENABLED',
  'FULFILLMENT_INCOMPLETE',
  'REFUND_IN_PROGRESS',
  'DISPUTE_OPEN',
  'OBSERVATION_PERIOD_NOT_SATISFIED',
] as const;

export type SettlementIneligibleReason = (typeof SETTLEMENT_INELIGIBLE_REASONS)[number];

export interface SettlementDomainStatus {
  readonly status: string;
  readonly description: string;
  readonly source: string;
  readonly observed_at: string | null;
}

export interface SettlementSource {
  readonly domain: SettlementDomain;
  readonly table: string;
  readonly note: string;
  readonly observed_at: string | null;
}

export interface SettlementTimelineEntry {
  readonly at: string;
  readonly domain: SettlementDomain;
  readonly event: string;
  readonly detail: string;
}

export interface SettlementApplicationView {
  readonly application_id: string;
  readonly order_no: string;
  readonly status: 'REQUESTED' | 'REJECTED' | 'CANCELLED';
  readonly fact_mode: SettlementFactMode;
  readonly requested_at: string;
}

export interface SettlementCenterView {
  readonly provider_funds_status: SettlementDomainStatus;
  readonly fulfillment_status: SettlementDomainStatus;
  readonly dispute_status: SettlementDomainStatus;
  readonly observation_status: SettlementDomainStatus;
  readonly settlement_eligibility: SettlementDomainStatus & {
    readonly eligible: boolean;
    readonly reasons: readonly string[];
  };
  readonly settlement_request_status: SettlementDomainStatus & {
    readonly application_count: number;
  };
  readonly payout_status: SettlementDomainStatus;
  readonly sources: readonly SettlementSource[];
  readonly timeline: readonly SettlementTimelineEntry[];
  readonly ineligible_reasons: readonly string[];
  readonly fact_mode: SettlementFactMode;
}

/** Inputs consumed by the pure eligibility policy. No client input is trusted. */
export interface SettlementPolicyInput {
  readonly capabilityEnabled: boolean;
  readonly providerFunds: {
    readonly payoutEligibilityStatus: string;
    readonly statusSource: string;
    readonly verifiedAt: string | null;
  };
  readonly fulfillment: {
    readonly total: number;
    readonly fulfilled: number;
  };
  readonly refunds: {
    readonly active: number;
  };
  readonly disputes: {
    readonly open: number;
  };
  readonly observation: {
    readonly count: number;
    readonly factMode: ObservationFactMode;
  };
}

export interface SettlementEligibilityDecision {
  readonly eligible: boolean;
  readonly reasons: readonly SettlementIneligibleReason[];
  readonly factMode: SettlementFactMode;
}

export interface SettlementPrincipal {
  readonly tenantId: string;
  readonly userId?: string;
}

export interface CreateSettlementApplicationInput {
  readonly orderNo: string;
  readonly reason: string;
  readonly idempotencyKey: string;
}
