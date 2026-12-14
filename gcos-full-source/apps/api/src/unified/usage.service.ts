import { Inject, Injectable } from '@nestjs/common';
import {
  createUsageMeteringService,
  type QuotaDecision,
  type RecordResult,
  type UsageBill,
  type UsageEvent,
} from './usage-metering';
import { USAGE_REPOSITORY, type UsageStorePort } from './usage.repository';
import { UnifiedDomainError } from './unified.errors';
import type { RecordUsageDto, UsageBillQueryDto, UsageRangeQueryDto } from './subscription.dto';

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

  constructor(@Inject(USAGE_REPOSITORY) repository: UsageStorePort) {
    this.metering = createUsageMeteringService(repository);
  }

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

  async quota(tenantId: string, query: UsageRangeQueryDto): Promise<QuotaDecision> {
    assertRange(query.from, query.to);
    const rawLimit = query.limit;
    if (rawLimit === undefined || !/^[0-9]{1,12}$/.test(rawLimit)) {
      throw new UnifiedDomainError(
        'USAGE_INVALID',
        'limit is required and must be a non-negative integer',
        422,
      );
    }
    return this.metering.quota(tenantId, query.metric, query.from, query.to, Number(rawLimit));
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
