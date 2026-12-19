import { Injectable, Optional } from '@nestjs/common';
import { newUlid } from '@gcos/shared';
import {
  QuotaReservationLedger,
  computeAuthoritativeQuota,
  quotaPeriod,
  type AuthoritativeQuota,
  type QuotaCheck,
  type QuotaReservationHandle,
} from './authoritative-quota';
import { ENTITLED_STATES } from './subscription';
import type { MeteredBusinessAction } from './trusted-usage-metering';
import { ACTION_METRIC } from './trusted-usage-metering';
import { UsageService } from './usage.service';
import type { RecordResult } from './usage-metering';
import { UnifiedDomainError } from './unified.errors';

/**
 * P0-04 — server-authoritative quota enforcement.
 *
 * The quota limit is read only from the persisted subscription snapshot; the
 * client never supplies it. A business action must reserve quota before doing
 * work, then confirm (meter) on success or release on failure. The ledger's
 * mutex serialises check+reserve inside this process. Multi-process deployments
 * still require a DB lock and are NOT claimed as covered here.
 */
@Injectable()
export class QuotaEnforcementService {
  private readonly uploadReservations = new Map<string, QuotaReservationHandle>();

  constructor(
    private readonly usage: UsageService,
    @Optional() private readonly ledger: QuotaReservationLedger = new QuotaReservationLedger(),
  ) {}

  private async quotaFor(
    tenantId: string,
    metric: string,
    now: string,
  ): Promise<AuthoritativeQuota> {
    const view = await this.usage.authoritativeSubscription(tenantId);
    if (!view) {
      return {
        metric,
        quotaLimit: 0,
        used: 0,
        remaining: 0,
        usagePercent: 0,
        quotaStatus: 'UNAVAILABLE',
        periodStart: now,
        periodEnd: now,
        planId: 'UNKNOWN',
        subscriptionId: 'UNKNOWN',
        source: 'SERVER_AUTHORITATIVE',
        mode: 'INTERNAL_SIMULATION',
      };
    }
    const { subscription } = view;
    // Quota is a *usage limit*, not a feature entitlement. A plan may meter a
    // metric without listing it in features/entitlements, so reuse only the
    // lifecycle/time validity portion of the entitlement rule here.
    const nowMs = Date.parse(now);
    const expired =
      subscription.expiresAt !== null &&
      Number.isFinite(Date.parse(subscription.expiresAt)) &&
      nowMs >= Date.parse(subscription.expiresAt);
    const usable =
      Number.isFinite(nowMs) &&
      nowMs >= Date.parse(subscription.effectiveFrom) &&
      subscription.state !== 'PAST_DUE' &&
      ENTITLED_STATES.includes(subscription.state) &&
      !expired;
    if (!usable) {
      return {
        metric,
        quotaLimit: 0,
        used: 0,
        remaining: 0,
        usagePercent: 0,
        quotaStatus: 'UNAVAILABLE',
        periodStart: subscription.effectiveFrom,
        periodEnd: subscription.expiresAt ?? now,
        planId: subscription.plan.planId,
        subscriptionId: subscription.id,
        source: 'SERVER_AUTHORITATIVE',
        mode: 'INTERNAL_SIMULATION',
      };
    }
    const period = quotaPeriod(subscription, now);
    const used = await this.usage.sumTrusted(tenantId, metric, period.start, period.end);
    return computeAuthoritativeQuota({
      subscriptionId: subscription.id,
      plan: subscription.plan,
      metric,
      used,
      periodStart: period.start,
      periodEnd: period.end,
    });
  }

  /** Read-only server-authoritative decision, including current reservations. */
  async check(
    tenantId: string,
    metric: string,
    now: string = new Date().toISOString(),
  ): Promise<QuotaCheck> {
    const quota = await this.quotaFor(tenantId, metric, now);
    if (quota.quotaStatus === 'UNAVAILABLE') {
      return { allowed: false, code: 'UNAVAILABLE', quota };
    }
    const reserved = this.ledger.reservedFor(tenantId, metric, quota.periodStart);
    const projected = quota.used + reserved;
    const code: QuotaCheck['code'] = projected >= quota.quotaLimit ? 'EXCEEDED' : 'ALLOWED';
    return {
      allowed: code === 'ALLOWED',
      code,
      quota: { ...quota, used: projected, remaining: Math.max(0, quota.quotaLimit - projected) },
    };
  }

  /** Atomic within one process: check then reserve under a tenant/metric mutex. */
  async assertAndReserve(
    tenantId: string,
    metric: string,
    quantity: number,
    now: string = new Date().toISOString(),
  ): Promise<QuotaReservationHandle> {
    if (!Number.isInteger(quantity) || quantity <= 0) {
      throw new UnifiedDomainError('USAGE_INVALID', 'Metering quantity must be positive', 422);
    }
    const base = await this.quotaFor(tenantId, metric, now);
    return this.ledger.runExclusive(tenantId, metric, base.periodStart, async () => {
      const reserved = this.ledger.reservedFor(tenantId, metric, base.periodStart);
      const projected = base.used + reserved + quantity;
      if (base.quotaStatus === 'UNAVAILABLE' || projected > base.quotaLimit) {
        throw new UnifiedDomainError(
          'USAGE_FORBIDDEN',
          `Authoritative quota exceeded for ${metric} (limit=${base.quotaLimit}, used=${base.used}, reserved=${reserved})`,
          403,
        );
      }
      const handle: QuotaReservationHandle = {
        tenantId,
        metric,
        periodStart: base.periodStart,
        periodEnd: base.periodEnd,
        quantity,
        reservationId: newUlid(),
      };
      this.ledger.reserve(tenantId, metric, base.periodStart, quantity);
      return handle;
    });
  }

  release(handle: QuotaReservationHandle): void {
    this.ledger.release(handle.tenantId, handle.metric, handle.periodStart, handle.quantity);
  }

  cancelReservation(ref: string): void {
    const handle = this.uploadReservations.get(ref);
    if (!handle) return;
    this.release(handle);
    this.uploadReservations.delete(ref);
  }

  /** Reserve before a file upload intent is issued. */
  async reserveUpload(tenantId: string, fileId: string, quantity: number): Promise<void> {
    const handle = await this.assertAndReserve(tenantId, 'file_storage_mb', quantity);
    this.uploadReservations.set(fileId, handle);
  }

  /** Convert a successful file storage fact into a trusted usage event. */
  async confirmUpload(tenantId: string, fileId: string, sizeBytes: number): Promise<RecordResult> {
    const handle = this.uploadReservations.get(fileId);
    if (!handle || handle.tenantId !== tenantId) {
      throw new UnifiedDomainError('USAGE_INVALID', 'Missing quota reservation for file', 422);
    }
    this.uploadReservations.delete(fileId);
    this.release(handle);
    return this.usage.recordBusinessAction(
      tenantId,
      'FILE_STORED',
      fileId,
      new Date().toISOString(),
      sizeBytes,
    );
  }

  /**
   * Full reserve → business action → confirm/release wrapper used by trusted
   * internal simulation and by real business services.
   */
  async execute<T>(
    tenantId: string,
    action: MeteredBusinessAction,
    businessRef: string,
    businessAction: () => Promise<T>,
    now: string = new Date().toISOString(),
  ): Promise<{ result: T; metering: RecordResult }> {
    const metric = ACTION_METRIC[action];
    const handle = await this.assertAndReserve(tenantId, metric, 1, now);
    try {
      const result = await businessAction();
      const metering = await this.usage.recordBusinessAction(tenantId, action, businessRef, now);
      this.release(handle);
      return { result, metering };
    } catch (error) {
      this.release(handle);
      throw error;
    }
  }
}
