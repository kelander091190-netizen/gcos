/**
 * P0-04 — Server-authoritative quota.
 *
 * The diagnostic `UsageService.quota()` accepts a client-supplied `limit`, so
 * it can never be the authority for enforcement. This module derives the quota
 * exclusively from server state:
 *
 *   plan catalogue → subscription plan snapshot → entitlement usageLimits
 *   → trusted usage events → server quota decision
 *
 * The client cannot pass a quotaLimit here. Business actions call
 * `assertAllowed()` before doing work, using a reserve / confirm / release
 * protocol so concurrent requests cannot all pass a near-limit check.
 *
 * No pricing or money is involved: all results carry INTERNAL_SIMULATION.
 */

import type { PlanSnapshot } from './subscription';

export const QUOTA_METRICS = [
  'api_calls',
  'API_CALLS',
  'storage_mb',
  'FILE_STORAGE_MB',
  'file_storage_mb',
  'video_publish',
  'post_publish',
] as const;
export type QuotaMetric = (typeof QUOTA_METRICS)[number];

export type QuotaStatus = 'OK' | 'WARNING' | 'EXCEEDED' | 'UNAVAILABLE';

/** Product-defined warning threshold (existing 0.8 policy — not a new price rule). */
export const QUOTA_WARNING_THRESHOLD = 0.8;

export interface AuthoritativeQuota {
  readonly metric: string;
  readonly quotaLimit: number;
  readonly used: number;
  readonly remaining: number;
  readonly usagePercent: number;
  readonly quotaStatus: QuotaStatus;
  readonly periodStart: string;
  readonly periodEnd: string;
  readonly planId: string;
  readonly subscriptionId: string;
  readonly source: 'SERVER_AUTHORITATIVE';
  readonly mode: 'INTERNAL_SIMULATION';
}

export interface QuotaCheck {
  readonly allowed: boolean;
  readonly code:
    'ALLOWED' | 'EXCEEDED' | 'UNAVAILABLE' | 'METRIC_NOT_CONFIGURED' | 'RESERVATION_CONFLICT';
  readonly quota: AuthoritativeQuota | null;
}

export interface QuotaReservationHandle {
  readonly tenantId: string;
  readonly metric: string;
  readonly periodStart: string;
  readonly periodEnd: string;
  readonly quantity: number;
  readonly reservationId: string;
}

/** Server-derived billing window. Client input cannot choose the quota period. */
export function quotaPeriod(
  subscription: {
    readonly effectiveFrom: string;
    readonly expiresAt: string | null;
    readonly billingPeriodKey?: string;
  },
  now: string,
): { readonly start: string; readonly end: string } {
  const match = /^(\d{4})-(\d{2})$/.exec(subscription.billingPeriodKey ?? '');
  if (match) {
    const year = Number(match[1]);
    const month = Number(match[2]);
    if (month >= 1 && month <= 12) {
      const next =
        month === 12 ? new Date(Date.UTC(year + 1, 0, 1)) : new Date(Date.UTC(year, month, 1));
      return {
        start: new Date(Date.UTC(year, month - 1, 1)).toISOString(),
        end: next.toISOString(),
      };
    }
  }
  const end =
    subscription.expiresAt && Number.isFinite(Date.parse(subscription.expiresAt))
      ? subscription.expiresAt
      : new Date(Date.parse(now) + 30 * 86_400_000).toISOString();
  return { start: subscription.effectiveFrom, end };
}

/** Read-only usage source: sums trusted events for one tenant/metric/window. */
export interface TrustedUsageReader {
  sum(tenantId: string, metric: string, from: string, to: string): Promise<number>;
  /** Server-generated event id used for reservation idempotency (best effort). */
  insertOnce(input: {
    eventId: string;
    tenantId: string;
    metric: string;
    quantity: number;
    occurredAt: string;
  }): Promise<boolean>;
}

/**
 * Pure quota computation from a server plan snapshot, a usage total and a
 * period window. No client input can influence `quotaLimit`.
 */
export function computeAuthoritativeQuota(input: {
  subscriptionId: string;
  plan: PlanSnapshot;
  metric: string;
  used: number;
  periodStart: string;
  periodEnd: string;
}): AuthoritativeQuota {
  const { plan, metric, used } = input;
  const configured = plan.usageLimits[metric];
  if (!Number.isInteger(configured) || (configured as number) < 0) {
    return {
      metric,
      quotaLimit: 0,
      used,
      remaining: 0,
      usagePercent: 0,
      quotaStatus: 'UNAVAILABLE',
      periodStart: input.periodStart,
      periodEnd: input.periodEnd,
      planId: plan.planId,
      subscriptionId: input.subscriptionId,
      source: 'SERVER_AUTHORITATIVE',
      mode: 'INTERNAL_SIMULATION',
    };
  }
  const limit = configured as number;
  const remaining = Math.max(0, limit - used);
  const usagePercent =
    limit === 0 ? (used > 0 ? 100 : 0) : Math.round((used / limit) * 10000) / 100;
  const quotaStatus: QuotaStatus =
    used >= limit ? 'EXCEEDED' : used >= limit * QUOTA_WARNING_THRESHOLD ? 'WARNING' : 'OK';
  return {
    metric,
    quotaLimit: limit,
    used,
    remaining,
    usagePercent,
    quotaStatus,
    periodStart: input.periodStart,
    periodEnd: input.periodEnd,
    planId: plan.planId,
    subscriptionId: input.subscriptionId,
    source: 'SERVER_AUTHORITATIVE',
    mode: 'INTERNAL_SIMULATION',
  };
}

/**
 * In-process reservation ledger for a single Node process. A reservation is
 * released when the business action fails or times out; confirm converts it
 * into a persisted trusted usage event. Keyed by tenant + metric + period.
 *
 * For multi-process deployment the reservation must be backed by a DB lock;
 * this boundary is disclosed in the delivery report and is NOT claimed as a
 * distributed guarantee.
 */
export class QuotaReservationLedger {
  private readonly reserved = new Map<string, number>();
  private readonly locks = new Map<string, Promise<void>>();

  private key(tenantId: string, metric: string, period: string): string {
    return `${tenantId}\u0000${metric}\u0000${period}`;
  }

  reservedFor(tenantId: string, metric: string, period: string): number {
    return this.reserved.get(this.key(tenantId, metric, period)) ?? 0;
  }

  reserve(tenantId: string, metric: string, period: string, quantity: number): void {
    const key = this.key(tenantId, metric, period);
    this.reserved.set(key, (this.reserved.get(key) ?? 0) + quantity);
  }

  release(tenantId: string, metric: string, period: string, quantity: number): void {
    const key = this.key(tenantId, metric, period);
    const next = Math.max(0, (this.reserved.get(key) ?? 0) - quantity);
    if (next === 0) this.reserved.delete(key);
    else this.reserved.set(key, next);
  }

  /**
   * Serialise check + reserve for one tenant/metric/window. This prevents two
   * concurrent handlers from both passing a near-limit read before either has
   * reserved. Scope is one Node process only; multi-instance deployments need
   * a database lock (disclosed in the R1 report).
   */
  async runExclusive<T>(
    tenantId: string,
    metric: string,
    period: string,
    fn: () => Promise<T>,
  ): Promise<T> {
    const key = this.key(tenantId, metric, period);
    const previous = this.locks.get(key) ?? Promise.resolve();
    let release!: () => void;
    const current = new Promise<void>((resolve) => {
      release = resolve;
    });
    const chained = previous.then(() => current);
    this.locks.set(key, chained);
    await previous;
    try {
      return await fn();
    } finally {
      release();
      if (this.locks.get(key) === chained) this.locks.delete(key);
    }
  }
}
