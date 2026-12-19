import { Inject, Injectable, Optional } from '@nestjs/common';
import {
  createUsageMeteringService,
  type QuotaDecision,
  type RecordResult,
  type UsageBill,
  type UsageEvent,
} from './usage-metering';
import { USAGE_REPOSITORY, type UsageStorePort } from './usage.repository';
import { UnifiedDomainError } from './unified.errors';
import { computeAuthoritativeQuota, quotaPeriod } from './authoritative-quota';
import { deriveTrustedUsageEvent } from './trusted-usage-metering';
import type { MeteredBusinessAction } from './trusted-usage-metering';
import type { SubscriptionView } from './subscription.service';
import { SubscriptionService } from './subscription.service';
import type {
  InternalQuotaQueryDto,
  RecordUsageDto,
  UsageBillQueryDto,
  UsageRangeQueryDto,
} from './subscription.dto';

const METRIC_PATTERN = /^[a-z0-9_.:-]{1,64}$/;

/** Fixed disclosure: usage units are never priced and never move money. */
export const USAGE_SIMULATION = {
  mode: 'INTERNAL_SIMULATION',
  chargeStatus: 'NOT_PRICED',
  monetaryEffect: 'NONE',
} as const;

function assertRange(from: string, to: string): void {
  const start = Date.parse(from);
  const end = Date.parse(to);
  if (!Number.isFinite(start) || !Number.isFinite(end) || start >= end) {
    throw new UnifiedDomainError('USAGE_INVALID', 'from must precede to', 422);
  }
}

@Injectable()
export class UsageService {
  private readonly metering: ReturnType<typeof createUsageMeteringService>;

  constructor(
    @Inject(USAGE_REPOSITORY) repository: UsageStorePort,
    @Optional() private readonly subscriptions?: SubscriptionService,
  ) {
    this.metering = createUsageMeteringService(repository);
  }

  /**
   * Internal diagnostic ingest only. The merchant HTTP route no longer exposes
   * this; trusted metering must go through recordBusinessAction().
   */
  async record(tenantId: string, dto: RecordUsageDto): Promise<RecordResult> {
    const event: UsageEvent = {
      eventId: dto.eventId,
      tenantId,
      metric: dto.metric,
      quantity: dto.quantity,
      occurredAt: dto.occurredAt,
    };
    const result = await this.metering.record(event);
    if (result.status === 'REJECTED') {
      throw new UnifiedDomainError('USAGE_INVALID', `Usage event rejected: ${result.code}`, 422);
    }
    return result;
  }

  /** P0-03: derive every metering field from a trusted business action fact. */
  async recordBusinessAction(
    tenantId: string,
    action: MeteredBusinessAction,
    businessRef: string,
    occurredAt: string = new Date().toISOString(),
    sizeBytes?: number,
  ): Promise<RecordResult> {
    const derived = deriveTrustedUsageEvent({
      action,
      businessRef,
      tenantId,
      occurredAt,
      sizeBytes,
    });
    if (!derived.event || derived.code !== 'DERIVED') {
      throw new UnifiedDomainError(
        'USAGE_INVALID',
        `Trusted metering rejected: ${derived.code}`,
        422,
      );
    }
    const result = await this.metering.record(derived.event);
    if (result.status === 'REJECTED') {
      throw new UnifiedDomainError('USAGE_INVALID', `Usage event rejected: ${result.code}`, 422);
    }
    return result;
  }

  /** Diagnostic quota read. The client-supplied limit is NOT authoritative. */
  async quota(tenantId: string, query: UsageRangeQueryDto): Promise<QuotaDecision> {
    assertRange(query.from, query.to);
    const rawLimit = query.limit;
    if (rawLimit === undefined || !/^[0-9]{1,12}$/.test(rawLimit)) {
      throw new UnifiedDomainError(
        'USAGE_INVALID',
        'limit is required for the diagnostic quota read',
        422,
      );
    }
    return this.metering.quota(tenantId, query.metric, query.from, query.to, Number(rawLimit));
  }

  /** Server-authoritative subscription lookup for quota enforcement. */
  async authoritativeSubscription(tenantId: string): Promise<SubscriptionView | null> {
    if (!this.subscriptions) return null;
    try {
      return await this.subscriptions.get(tenantId);
    } catch {
      return null;
    }
  }

  /** Sum trusted events only; no client input reaches this method. */
  async sumTrusted(tenantId: string, metric: string, from: string, to: string): Promise<number> {
    assertRange(from, to);
    const events = await this.metering.list(tenantId, metric, from, to);
    return events.reduce((sum, event) => sum + event.quantity, 0);
  }

  /** Server-authoritative quota read used by enforcement and internal diagnostics. */
  async authoritativeQuota(tenantId: string, query: InternalQuotaQueryDto) {
    const view = await this.authoritativeSubscription(tenantId);
    if (!view) {
      throw new UnifiedDomainError(
        'SUBSCRIPTION_NOT_FOUND',
        'No subscription for this tenant',
        404,
      );
    }
    const now = new Date().toISOString();
    const period = quotaPeriod(view.subscription, now);
    const used = await this.sumTrusted(tenantId, query.metric, period.start, period.end);
    return computeAuthoritativeQuota({
      subscriptionId: view.subscription.id,
      plan: view.subscription.plan,
      metric: query.metric,
      used,
      periodStart: period.start,
      periodEnd: period.end,
    });
  }

  async bill(tenantId: string, query: UsageBillQueryDto): Promise<UsageBill> {
    assertRange(query.from, query.to);
    const metrics = (query.metrics ?? '')
      .split(',')
      .map((item) => item.trim())
      .filter((item) => item.length > 0);
    for (const metric of metrics) {
      if (!METRIC_PATTERN.test(metric)) {
        throw new UnifiedDomainError('USAGE_INVALID', `Invalid metric: ${metric}`, 422);
      }
    }
    return this.metering.buildBill(tenantId, query.from, query.to, metrics);
  }
}
