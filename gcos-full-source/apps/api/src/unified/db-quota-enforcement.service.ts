/**
 * Phase38 R1.1 — DB-backed authoritative quota enforcement + trusted metering.
 *
 * R1's QuotaReservationLedger was a per-process Map/Mutex and was explicitly
 * NOT a distributed guarantee. Here check+reserve run inside ONE PostgreSQL
 * transaction via public.gcos_quota_reserve() under pg_advisory_xact_lock
 * (tenant, metric, period) — a guarantee shared by every app instance.
 *
 * The plan limit is read only from the persisted server-side subscription
 * snapshot; no client field can reach it. idempotency_key = metric:businessRef,
 * so a replay of the same business fact returns the same reservation and can
 * never double count.
 *
 * Wiring contract (same tenant transaction for business success + metering):
 *   reserve -> execute business action -> confirm + append usage (commit)
 *   reserve -> execute FAILED           -> release (commit/rollback)
 */
import { Inject, Injectable } from '@nestjs/common';
import type { Pool, PoolClient } from 'pg';
import { DATABASE_POOL, withTenant } from '../db/database.module';
import { DatabaseQuotaRepository, type QuotaReservation } from './database-quota.repository';
import { computeAuthoritativeQuota, quotaPeriod } from './authoritative-quota';
import { ENTITLED_STATES } from './subscription';
import {
  ACTION_METRIC,
  deriveTrustedUsageEvent,
  type MeteredBusinessAction,
} from './trusted-usage-metering';
import { SubscriptionService } from './subscription.service';
import { UnifiedDomainError } from './unified.errors';
import type { AuthoritativeQuota } from './authoritative-quota';

export interface DbQuotaCheck {
  readonly allowed: boolean;
  readonly code: string;
  readonly quota: AuthoritativeQuota;
}

interface QuotaBasis {
  quotaLimit: number;
  planId: string;
  subscriptionId: string;
  billingPeriod: string;
  periodStart: string;
  periodEnd: string;
  usable: boolean;
}

@Injectable()
export class DbQuotaEnforcementService {
  constructor(
    @Inject(DATABASE_POOL) private readonly pool: Pool,
    // R1.2: explicit DI tokens — type-only injection loses its metadata under
    // esbuild-based runners (vitest), leaving these undefined and failing open.
    @Inject(SubscriptionService) private readonly subscriptions: SubscriptionService,
    @Inject(DatabaseQuotaRepository) private readonly dbQuota: DatabaseQuotaRepository,
  ) {}

  /** Authoritative quota facts from the persisted snapshot. No client field. */
  async basis(tenantId: string, metric: string, now: string): Promise<QuotaBasis> {
    const view = await this.subscriptions.get(tenantId);
    const period = quotaPeriod(view.subscription, now);
    const nowMs = Date.parse(now);
    const expiresAt = view.subscription.expiresAt;
    const expired =
      expiresAt !== null &&
      Number.isFinite(Date.parse(expiresAt)) &&
      nowMs >= Date.parse(expiresAt);
    const usable =
      Number.isFinite(nowMs) &&
      nowMs >= Date.parse(view.subscription.effectiveFrom) &&
      ENTITLED_STATES.includes(view.subscription.state) &&
      !expired;
    const quota = computeAuthoritativeQuota({
      subscriptionId: view.subscription.id,
      plan: view.subscription.plan,
      metric,
      used: 0,
      periodStart: period.start,
      periodEnd: period.end,
    });
    return {
      quotaLimit: usable ? quota.quotaLimit : 0,
      planId: view.subscription.plan.planId,
      subscriptionId: view.subscription.id,
      billingPeriod: view.subscription.billingPeriodKey ?? period.start.slice(0, 7),
      periodStart: period.start,
      periodEnd: period.end,
      usable,
    };
  }

  /** Read-only authoritative quota including live DB reservations. */
  async check(
    tenantId: string,
    metric: string,
    now = new Date().toISOString(),
  ): Promise<DbQuotaCheck> {
    const b = await this.basis(tenantId, metric, now);
    const view = await this.subscriptions.get(tenantId);
    const usedResult = await this.pool.query(
      `SELECT COALESCE(SUM(quantity),0)::int AS used FROM public.usage_event
        WHERE tenant_id=$1 AND metric=$2 AND occurred_at >= $3 AND occurred_at < $4`,
      [tenantId, metric, b.periodStart, b.periodEnd],
    );
    const used = Number(usedResult.rows[0]?.used ?? 0);
    const quota = computeAuthoritativeQuota({
      subscriptionId: b.subscriptionId,
      plan: view.subscription.plan,
      metric,
      used,
      periodStart: b.periodStart,
      periodEnd: b.periodEnd,
    });
    const allowed = b.usable && used < b.quotaLimit;
    return {
      allowed,
      code: !b.usable ? 'UNAVAILABLE' : allowed ? 'ALLOWED' : 'EXCEEDED',
      quota: { ...quota, quotaLimit: b.quotaLimit },
    };
  }

  /**
   * Atomically reserve inside a caller-supplied tenant transaction. The caller
   * must confirmOn() on business success or releaseOn() on failure using the
   * SAME PoolClient / transaction.
   */
  async reserveOn(
    client: PoolClient,
    tenantId: string,
    action: MeteredBusinessAction,
    businessRef: string,
    quantity = 1,
    correlationId = '',
    now = new Date().toISOString(),
  ): Promise<QuotaReservation> {
    const metric = ACTION_METRIC[action];
    const b = await this.basis(tenantId, metric, now);
    if (!b.usable || b.quotaLimit <= 0) {
      throw new UnifiedDomainError(
        'USAGE_FORBIDDEN',
        `Subscription not entitled for ${metric}`,
        403,
      );
    }
    const decision = await this.dbQuota.reserveOn(client, {
      tenantId,
      metric,
      billingPeriod: b.billingPeriod,
      periodStart: b.periodStart,
      periodEnd: b.periodEnd,
      quantity,
      businessRef,
      correlationId,
      quotaLimit: b.quotaLimit,
      planId: b.planId,
      subscriptionId: b.subscriptionId,
    });
    if (!decision.allowed || !decision.reservation) {
      throw new UnifiedDomainError(
        'USAGE_FORBIDDEN',
        `Authoritative quota exceeded for ${metric} (${decision.code})`,
        403,
      );
    }
    return decision.reservation;
  }

  /** Reserve within a fresh tenant transaction (entry-point pre-check). */
  async reserve(
    tenantId: string,
    userId: string,
    action: MeteredBusinessAction,
    businessRef: string,
    quantity = 1,
    correlationId = '',
  ): Promise<QuotaReservation> {
    return withTenant(this.pool, { tenantId, userId }, async (client) =>
      this.reserveOn(client, tenantId, action, businessRef, quantity, correlationId),
    );
  }

  /** Append a trusted usage event in the SAME transaction, idempotently. */
  async appendUsageOn(
    client: PoolClient,
    tenantId: string,
    action: MeteredBusinessAction,
    businessRef: string,
    occurredAt: string,
    sizeBytes?: number,
  ): Promise<{ eventId: string; inserted: boolean }> {
    const derived = deriveTrustedUsageEvent({
      action,
      businessRef,
      tenantId,
      occurredAt,
      sizeBytes,
    });
    if (!derived.event) {
      throw new UnifiedDomainError(
        'USAGE_INVALID',
        `Trusted metering rejected: ${derived.code}`,
        422,
      );
    }
    const r = await client.query(
      `INSERT INTO public.usage_event (id, tenant_id, event_id, metric, quantity, occurred_at)
       VALUES ($1,$2,$3,$4,$5,$6)
       ON CONFLICT (tenant_id, event_id) DO NOTHING
       RETURNING event_id`,
      [
        // 26-char ULID for id column; stable event_id below carries idempotency.
        `M${Buffer.from(derived.event.eventId).toString('hex').slice(0, 25).padEnd(25, '0')}`,
        tenantId,
        derived.event.eventId,
        derived.event.metric,
        derived.event.quantity,
        derived.event.occurredAt,
      ],
    );
    return { eventId: derived.event.eventId, inserted: (r.rowCount ?? 0) === 1 };
  }

  /** Confirm reservation + append usage in ONE transaction (business success). */
  async confirmAndMeterOn(
    client: PoolClient,
    tenantId: string,
    reservation: QuotaReservation,
    occurredAt: string,
    sizeBytes?: number,
  ): Promise<{ confirmCode: string; usage: { eventId: string; inserted: boolean } }> {
    if (reservation.tenantId !== tenantId) {
      throw new UnifiedDomainError('USAGE_FORBIDDEN', 'Reservation tenant mismatch', 409);
    }
    // The action MUST come from the server-created reservation metric. Never
    // infer it from a business-reference prefix: POST_PUBLISH was previously
    // misclassified as VIDEO_PUBLISH by the fallback.
    const actionByMetric: Readonly<Record<string, MeteredBusinessAction>> = Object.freeze({
      [ACTION_METRIC.VIDEO_PUBLISH]: 'VIDEO_PUBLISH',
      [ACTION_METRIC.POST_PUBLISH]: 'POST_PUBLISH',
      [ACTION_METRIC.FILE_STORED]: 'FILE_STORED',
    });
    const action = actionByMetric[reservation.metric];
    if (!action) {
      throw new UnifiedDomainError(
        'USAGE_INVALID',
        `Unsupported reservation metric: ${reservation.metric}`,
        422,
      );
    }
    const confirmCode = await this.dbQuota.confirmOn(client, tenantId, reservation.reservationId);
    const usage = await this.appendUsageOn(
      client,
      tenantId,
      action,
      reservation.businessRef,
      occurredAt,
      sizeBytes,
    );
    return { confirmCode, usage };
  }

  async confirmOn(
    client: PoolClient,
    tenantId: string,
    reservation: QuotaReservation,
  ): Promise<string> {
    return this.dbQuota.confirmOn(client, tenantId, reservation.reservationId);
  }

  async releaseOn(
    client: PoolClient,
    tenantId: string,
    reservation: QuotaReservation,
  ): Promise<string> {
    return this.dbQuota.releaseOn(client, tenantId, reservation.reservationId);
  }

  /** Full Reserve -> Execute -> Confirm/Release inside ONE tenant transaction. */
  async execute<T>(
    tenantId: string,
    userId: string,
    action: MeteredBusinessAction,
    businessRef: string,
    execute: (client: PoolClient) => Promise<T>,
    sizeBytes?: number,
  ): Promise<{
    result: T;
    reservation: QuotaReservation;
    usage: { eventId: string; inserted: boolean };
  }> {
    return withTenant(this.pool, { tenantId, userId }, async (client) => {
      const reservation = await this.reserveOn(
        client,
        tenantId,
        action,
        businessRef,
        1,
        'DB_QUOTA_EXECUTE',
      );
      try {
        const result = await execute(client);
        const confirmCode = await this.dbQuota.confirmOn(
          client,
          tenantId,
          reservation.reservationId,
        );
        if (confirmCode === 'INVALID_STATE' || confirmCode === 'NOT_FOUND') {
          throw new UnifiedDomainError(
            'USAGE_FORBIDDEN',
            `Quota confirm failed: ${confirmCode}`,
            409,
          );
        }
        const usage = await this.appendUsageOn(
          client,
          tenantId,
          action,
          businessRef,
          new Date().toISOString(),
          sizeBytes,
        );
        return { result, reservation, usage };
      } catch (error) {
        await this.dbQuota
          .releaseOn(client, tenantId, reservation.reservationId)
          .catch(() => undefined);
        throw error;
      }
    });
  }
}
