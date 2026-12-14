import type { OpsAuditEntry } from '../ops.types';

/**
 * ADM-006 feature flag domain (Phase31 WS-B redesign).
 *
 * Table dependency (candidate design in
 * docs/internal-readiness/phase31/decision-review/03_ADM006_PERSISTENCE_DECISION.md §6):
 *   public.platform_feature_flag
 *   public.platform_feature_flag_scope
 *   public.platform_feature_flag_event
 * These tables are NOT created by this work package (data-impl owns migrations;
 * no 0046+ migration currently defines them). Production path is FAIL-CLOSED
 * until a durable repository is bound; the in-memory repository is for tests.
 */

export const FLAG_MODULES = [
  'CHECKOUT',
  'PAYMENT',
  'PROVIDER',
  'FEE',
  'WEBSITE',
  'ONBOARDING',
  'OPS',
] as const;
export type FlagModule = (typeof FLAG_MODULES)[number];

export const FLAG_KINDS = ['BOOLEAN', 'ROLLOUT_PERCENT', 'KILL_SWITCH'] as const;
export type FlagKind = (typeof FLAG_KINDS)[number];

export const FLAG_STATES = [
  'DRAFT',
  'PENDING_APPROVAL',
  'ENABLED',
  'DISABLED',
  'ARCHIVED',
] as const;
export type FlagState = (typeof FLAG_STATES)[number];

export const FLAG_EVENTS = [
  'CREATE',
  'SUBMIT',
  'APPROVE',
  'REJECT',
  'ENABLE',
  'DISABLE',
  'ROLLBACK',
  'ARCHIVE',
  'EVALUATE',
] as const;
export type FlagEventType = (typeof FLAG_EVENTS)[number];

/** Five-dimension scope: environment / country / tenant / provider / module. */
export interface FlagScopeDims {
  readonly environment?: string;
  readonly countryCode?: string;
  readonly tenantId?: string;
  readonly providerCode?: string;
  readonly module?: FlagModule;
}

export interface FeatureFlagScope extends FlagScopeDims {
  readonly enabled: boolean;
  readonly rolloutPercent: number | null;
}

export interface FeatureFlag {
  readonly id: string;
  readonly key: string;
  readonly description: string;
  readonly module: FlagModule;
  readonly kind: FlagKind;
  /** PRD: default is always OFF; production forbids an enabled default. */
  readonly defaultEnabled: boolean;
  readonly state: FlagState;
  /** Optimistic-lock version; every committed mutation increments it. */
  readonly version: number;
  readonly effectiveFrom: string | null;
  readonly expiresAt: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly createdBy: string;
  readonly updatedBy: string;
  /** Maker-checker trail; null until SUBMIT/APPROVE happen. */
  readonly submittedBy: string | null;
  readonly approvedBy: string | null;
  readonly approvedRole: string | null;
  readonly approvedAt: string | null;
  readonly scopes: readonly FeatureFlagScope[];
}

export interface FeatureFlagEvent {
  readonly id: string;
  readonly flagId: string;
  readonly flagVersion: number;
  readonly event: FlagEventType;
  readonly fromState: FlagState;
  readonly toState: FlagState;
  readonly actorId: string;
  readonly actorRole: string;
  readonly approverId: string | null;
  readonly approverRole: string | null;
  readonly reason: string;
  readonly evidenceRef: string | null;
  readonly requestId: string;
  readonly occurredAt: string;
}

export interface FlagEvaluation {
  readonly key: string;
  readonly enabled: boolean;
  readonly version: number;
  readonly matchedScope: FeatureFlagScope | null;
  readonly kind: FlagKind;
  readonly rolloutPercent: number | null;
  readonly state: FlagState;
}

/** One atomic unit: flag head update + event + audit in a single transaction. */
export interface FlagAtomicChange {
  readonly flag: FeatureFlag;
  readonly expectedVersion: number;
  readonly event: FeatureFlagEvent;
  readonly audit: OpsAuditEntry;
  readonly created: boolean;
}

export interface FlagCommitResult {
  readonly committed: boolean;
  readonly conflict: boolean;
  readonly flag: FeatureFlag | null;
}
