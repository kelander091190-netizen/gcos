/**
 * Merchant SaaS subscription lifecycle — INTERNAL_SIMULATION only.
 *
 * This module is a pure domain layer: it never charges money, never contacts a
 * payment provider and never runs a second payment state machine. Renewal and
 * plan-change events are *intent* records; if a real charge is ever required it
 * must be wired through Payment Core by the integrator (see D report).
 *
 * The original five states and five events remain legal and behave identically
 * to pre-Phase33. New states/events are additive so existing callers keep working.
 */

export const LEGACY_SUBSCRIPTION_STATES = [
  'TRIALING',
  'ACTIVE',
  'PAUSED',
  'EXPIRED',
  'CANCELED',
] as const;

export const SUBSCRIPTION_STATES = [
  ...LEGACY_SUBSCRIPTION_STATES,
  'RENEWING',
  'PAST_DUE',
  'GRACE_PERIOD',
] as const;

export type SubscriptionState = (typeof SUBSCRIPTION_STATES)[number];

export const SUBSCRIPTION_EVENTS = [
  'ACTIVATE',
  'PAUSE',
  'RESUME',
  'CANCEL',
  'EXPIRE',
  'RENEW_START',
  'RENEW_SUCCEEDED',
  'RENEW_FAILED',
  'ENTER_GRACE',
  'SUSPEND',
  'RESUME_FROM_GRACE',
  'UPGRADE',
  'DOWNGRADE',
] as const;

export type SubscriptionEvent = (typeof SUBSCRIPTION_EVENTS)[number];

export interface PlanSnapshot {
  readonly planId: string;
  readonly version: string;
  readonly features: readonly string[];
  readonly entitlements: readonly string[];
  readonly usageLimits: Readonly<Record<string, number>>;
  readonly allowPause: boolean;
  readonly allowDowngrade: boolean;
}

export interface SubscriptionHistoryEntry {
  readonly at: string;
  readonly event: SubscriptionEvent;
  readonly from: SubscriptionState;
  readonly to: SubscriptionState;
}

export interface Subscription {
  readonly id: string;
  readonly tenantId: string;
  readonly plan: PlanSnapshot;
  readonly state: SubscriptionState;
  readonly effectiveFrom: string;
  readonly expiresAt: string | null;
  readonly history: readonly SubscriptionHistoryEntry[];
  /**
   * INTERNAL_SIMULATION renewal metadata. `billingPeriodKey` is the last period
   * whose entitlement grant was applied; `appliedRenewalKeys` is the set of
   * event idempotency keys already consumed. Both are optional so historic rows
   * and the original five-state callers remain valid. Durable persistence in PG
   * mode requires a Phase33 migration (see D report interface requests).
   */
  readonly billingPeriodKey?: string;
  readonly appliedRenewalKeys?: readonly string[];
}

export interface EntitlementDecision {
  readonly allowed: boolean;
  readonly code:
    | 'ALLOWED'
    | 'INACTIVE_SUBSCRIPTION'
    | 'EXPIRED_SUBSCRIPTION'
    | 'NOT_ENTITLED'
    | 'NOT_EFFECTIVE'
    | 'PAST_DUE';
  readonly mode: 'INTERNAL_SIMULATION';
  /** Only emitted for the two new "conditional access" states. */
  readonly accessSource?: 'GRACE_PERIOD' | 'RENEWAL_PENDING';
}

export interface PlanChangePreview {
  readonly allowed: boolean;
  readonly code:
    | 'ALLOWED'
    | 'SAME_VERSION'
    | 'DOWNGRADE_NOT_ALLOWED'
    | 'INVALID_TARGET_VERSION'
    | 'INVALID_CURRENT_STATE';
  readonly lostEntitlements: readonly string[];
  readonly gainedEntitlements: readonly string[];
  /** Metrics whose target quota is lower than the current quota (over-limit hint). */
  readonly overLimitMetrics: readonly string[];
  readonly direction: 'UPGRADE' | 'DOWNGRADE';
  readonly mode: 'INTERNAL_SIMULATION';
}

/** Optional payload carried by non-trivial transitions (renewal / plan change). */
export interface SubscriptionTransitionContext {
  readonly nextPlan?: PlanSnapshot;
  readonly billingPeriodKey?: string;
  readonly nextExpiresAt?: string | null;
}

const ALLOWED_TRANSITIONS: Readonly<Record<SubscriptionState, readonly SubscriptionEvent[]>> = {
  // Original five states: unchanged event sets (backward compatible).
  TRIALING: ['ACTIVATE', 'CANCEL', 'EXPIRE'],
  ACTIVE: ['PAUSE', 'CANCEL', 'EXPIRE', 'RENEW_START', 'UPGRADE', 'DOWNGRADE'],
  PAUSED: ['RESUME', 'CANCEL', 'EXPIRE'],
  EXPIRED: [],
  CANCELED: [],
  // Additive lifecycle states.
  RENEWING: ['RENEW_SUCCEEDED', 'RENEW_FAILED', 'CANCEL'],
  PAST_DUE: ['RENEW_SUCCEEDED', 'ENTER_GRACE', 'SUSPEND', 'CANCEL'],
  GRACE_PERIOD: ['RESUME_FROM_GRACE', 'RENEW_SUCCEEDED', 'SUSPEND', 'EXPIRE', 'CANCEL'],
};

const EVENT_TARGET: Readonly<Record<SubscriptionEvent, SubscriptionState>> = {
  ACTIVATE: 'ACTIVE',
  PAUSE: 'PAUSED',
  RESUME: 'ACTIVE',
  CANCEL: 'CANCELED',
  EXPIRE: 'EXPIRED',
  RENEW_START: 'RENEWING',
  RENEW_SUCCEEDED: 'ACTIVE',
  RENEW_FAILED: 'PAST_DUE',
  ENTER_GRACE: 'GRACE_PERIOD',
  SUSPEND: 'PAUSED',
  RESUME_FROM_GRACE: 'ACTIVE',
  UPGRADE: 'ACTIVE',
  DOWNGRADE: 'ACTIVE',
};

export const ENTITLED_STATES: readonly SubscriptionState[] = [
  'TRIALING',
  'ACTIVE',
  'RENEWING',
  'GRACE_PERIOD',
];

function validTime(value: string): boolean {
  return Number.isFinite(Date.parse(value));
}

function validPlanSnapshot(plan: PlanSnapshot): boolean {
  return (
    typeof plan.planId === 'string' &&
    plan.planId.length > 0 &&
    typeof plan.version === 'string' &&
    plan.version.length > 0 &&
    Array.isArray(plan.features) &&
    Array.isArray(plan.entitlements) &&
    plan.usageLimits !== null &&
    typeof plan.usageLimits === 'object' &&
    !Array.isArray(plan.usageLimits) &&
    Object.values(plan.usageLimits).every(
      (value) => Number.isInteger(value) && (value as number) >= 0,
    )
  );
}

export function transitionSubscription(
  subscription: Subscription,
  event: SubscriptionEvent,
  at: string,
  context: SubscriptionTransitionContext = {},
): Subscription | null {
  if (!validTime(at) || !ALLOWED_TRANSITIONS[subscription.state].includes(event)) {
    return null;
  }
  // A plan change without a target snapshot would silently grant nothing; fail closed.
  if ((event === 'UPGRADE' || event === 'DOWNGRADE') && !context.nextPlan) {
    return null;
  }
  if (
    context.nextExpiresAt !== undefined &&
    context.nextExpiresAt !== null &&
    !validTime(context.nextExpiresAt)
  ) {
    return null;
  }

  const target = EVENT_TARGET[event];
  return {
    ...subscription,
    plan: context.nextPlan ?? subscription.plan,
    state: target,
    expiresAt: context.nextExpiresAt !== undefined ? context.nextExpiresAt : subscription.expiresAt,
    billingPeriodKey:
      context.billingPeriodKey !== undefined
        ? context.billingPeriodKey
        : subscription.billingPeriodKey,
    history: [...subscription.history, { at, event, from: subscription.state, to: target }],
  };
}

/* -------------------------------------------------------------------------- */
/* Renewal idempotency (pure)                                                 */
/* -------------------------------------------------------------------------- */

export interface RenewalInput {
  readonly subscription: Subscription;
  readonly event: 'RENEW_SUCCEEDED' | 'RENEW_FAILED';
  /** Provider / outbox event idempotency key. Must be stable across redelivery. */
  readonly eventKey: string;
  /** Target billing period, e.g. `2026-12`. Lexicographically ordered. */
  readonly billingPeriodKey: string;
  readonly at: string;
  /** Only required (and used) for RENEW_SUCCEEDED. */
  readonly nextExpiresAt?: string | null;
  readonly nextPlan?: PlanSnapshot;
}

export type RenewalCode =
  | 'RENEWAL_APPLIED'
  | 'DUPLICATE_EVENT'
  | 'DUPLICATE_PERIOD'
  | 'STALE_PERIOD'
  | 'INVALID_INPUT'
  | 'ILLEGAL_TRANSITION';

export interface RenewalResult {
  readonly status: 'APPLIED' | 'DUPLICATE_IGNORED' | 'REJECTED';
  readonly code: RenewalCode;
  readonly subscription: Subscription;
  readonly mode: 'INTERNAL_SIMULATION';
}

function renewalResult(
  status: RenewalResult['status'],
  code: RenewalCode,
  subscription: Subscription,
): RenewalResult {
  return { status, code, subscription, mode: 'INTERNAL_SIMULATION' };
}

/**
 * Apply one renewal event at most once per (eventKey) and at most once per
 * billing period. A repeated RENEW_SUCCEEDED never re-grants entitlements:
 * it returns the *unchanged* aggregate with a DUPLICATE_* code.
 */
export function applyRenewal(input: RenewalInput): RenewalResult {
  const { subscription, event, eventKey, billingPeriodKey, at } = input;

  if (
    typeof eventKey !== 'string' ||
    eventKey.length === 0 ||
    eventKey.length > 120 ||
    typeof billingPeriodKey !== 'string' ||
    billingPeriodKey.length === 0 ||
    billingPeriodKey.length > 64 ||
    !validTime(at)
  ) {
    return renewalResult('REJECTED', 'INVALID_INPUT', subscription);
  }

  // Layer 1: event-level idempotency. Ordered before the state-machine check so
  // a redelivered event never produces a second audit entry, whatever the state.
  if (subscription.appliedRenewalKeys?.includes(eventKey)) {
    return renewalResult('DUPLICATE_IGNORED', 'DUPLICATE_EVENT', subscription);
  }

  if (event === 'RENEW_SUCCEEDED') {
    const nextExpiresAt = input.nextExpiresAt;
    if (
      !nextExpiresAt ||
      !validTime(nextExpiresAt) ||
      Date.parse(nextExpiresAt) <= Date.parse(at)
    ) {
      return renewalResult('REJECTED', 'INVALID_INPUT', subscription);
    }

    // Layer 2: period-level idempotency (guards a different eventKey for the
    // same period). String comparison assumes zero-padded period keys.
    const currentPeriod = subscription.billingPeriodKey;
    if (currentPeriod === billingPeriodKey) {
      return renewalResult('DUPLICATE_IGNORED', 'DUPLICATE_PERIOD', subscription);
    }
    if (currentPeriod !== undefined && currentPeriod > billingPeriodKey) {
      return renewalResult('DUPLICATE_IGNORED', 'STALE_PERIOD', subscription);
    }
    // Durable fallback for PG rows predating the billingPeriodKey column:
    // a period whose end is already covered must not be granted again.
    if (
      subscription.expiresAt &&
      validTime(subscription.expiresAt) &&
      Date.parse(subscription.expiresAt) >= Date.parse(nextExpiresAt)
    ) {
      return renewalResult('DUPLICATE_IGNORED', 'DUPLICATE_PERIOD', subscription);
    }
  }

  const next = transitionSubscription(subscription, event, at, {
    nextExpiresAt: event === 'RENEW_SUCCEEDED' ? input.nextExpiresAt : undefined,
    billingPeriodKey: event === 'RENEW_SUCCEEDED' ? billingPeriodKey : undefined,
    nextPlan: input.nextPlan,
  });
  if (!next) {
    return renewalResult('REJECTED', 'ILLEGAL_TRANSITION', subscription);
  }

  const applied: Subscription = {
    ...next,
    appliedRenewalKeys: [...(subscription.appliedRenewalKeys ?? []), eventKey],
  };
  return renewalResult('APPLIED', 'RENEWAL_APPLIED', applied);
}

/* -------------------------------------------------------------------------- */
/* Entitlement + plan change                                                  */
/* -------------------------------------------------------------------------- */

export function evaluateEntitlement(
  subscription: Subscription,
  feature: string,
  now: string,
): EntitlementDecision {
  if (!validTime(now) || Date.parse(now) < Date.parse(subscription.effectiveFrom)) {
    return { allowed: false, code: 'NOT_EFFECTIVE', mode: 'INTERNAL_SIMULATION' };
  }

  if (subscription.state === 'PAST_DUE') {
    // Renewal failed and no grace has been granted: backend denies, not the UI.
    return { allowed: false, code: 'PAST_DUE', mode: 'INTERNAL_SIMULATION' };
  }

  if (!ENTITLED_STATES.includes(subscription.state)) {
    return { allowed: false, code: 'INACTIVE_SUBSCRIPTION', mode: 'INTERNAL_SIMULATION' };
  }

  if (
    subscription.expiresAt !== null &&
    validTime(subscription.expiresAt) &&
    Date.parse(now) >= Date.parse(subscription.expiresAt)
  ) {
    return { allowed: false, code: 'EXPIRED_SUBSCRIPTION', mode: 'INTERNAL_SIMULATION' };
  }

  if (
    !subscription.plan.features.includes(feature) &&
    !subscription.plan.entitlements.includes(feature)
  ) {
    return { allowed: false, code: 'NOT_ENTITLED', mode: 'INTERNAL_SIMULATION' };
  }

  const allowed: EntitlementDecision = {
    allowed: true,
    code: 'ALLOWED',
    mode: 'INTERNAL_SIMULATION',
  };
  if (subscription.state === 'GRACE_PERIOD') {
    return { ...allowed, accessSource: 'GRACE_PERIOD' };
  }
  if (subscription.state === 'RENEWING') {
    return { ...allowed, accessSource: 'RENEWAL_PENDING' };
  }
  return allowed;
}

export function previewPlanChange(
  current: Subscription,
  target: PlanSnapshot,
  direction: 'UPGRADE' | 'DOWNGRADE',
): PlanChangePreview {
  const empty = (code: PlanChangePreview['code']): PlanChangePreview => ({
    allowed: false,
    code,
    lostEntitlements: [],
    gainedEntitlements: [],
    overLimitMetrics: [],
    direction,
    mode: 'INTERNAL_SIMULATION',
  });

  if (!validPlanSnapshot(target)) return empty('INVALID_TARGET_VERSION');

  if (current.plan.planId === target.planId && current.plan.version === target.version) {
    return empty('SAME_VERSION');
  }

  if (direction === 'DOWNGRADE' && !current.plan.allowDowngrade) {
    return empty('DOWNGRADE_NOT_ALLOWED');
  }

  const before = new Set([...current.plan.features, ...current.plan.entitlements]);
  const after = new Set([...target.features, ...target.entitlements]);
  const lostEntitlements = [...before].filter((item) => !after.has(item));
  const gainedEntitlements = [...after].filter((item) => !before.has(item));
  const overLimitMetrics = Object.entries(current.plan.usageLimits)
    .filter(([metric, limit]) => (target.usageLimits[metric] ?? 0) < limit)
    .map(([metric]) => metric);

  return {
    allowed: true,
    code: 'ALLOWED',
    lostEntitlements,
    gainedEntitlements,
    overLimitMetrics,
    direction,
    mode: 'INTERNAL_SIMULATION',
  };
}

export interface PlanChangeResult {
  readonly status: 'APPLIED' | 'REJECTED';
  readonly preview: PlanChangePreview;
  readonly subscription: Subscription;
  readonly mode: 'INTERNAL_SIMULATION';
}

/**
 * Backend-authoritative plan change: the preview is recomputed server-side and
 * the target snapshot is what actually replaces the old plan (revoking lost
 * entitlements). No frontend flag can grant an entitlement.
 */
export function applyPlanChange(
  current: Subscription,
  target: PlanSnapshot,
  direction: 'UPGRADE' | 'DOWNGRADE',
  at: string,
): PlanChangeResult {
  const preview = previewPlanChange(current, target, direction);
  if (!preview.allowed) {
    return { status: 'REJECTED', preview, subscription: current, mode: 'INTERNAL_SIMULATION' };
  }
  const next = transitionSubscription(current, direction, at, { nextPlan: target });
  if (!next) {
    return {
      status: 'REJECTED',
      preview: { ...preview, allowed: false, code: 'INVALID_CURRENT_STATE' },
      subscription: current,
      mode: 'INTERNAL_SIMULATION',
    };
  }
  return { status: 'APPLIED', preview, subscription: next, mode: 'INTERNAL_SIMULATION' };
}
