import { ApiPropertyOptional } from '@nestjs/swagger';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsEnum,
  IsISO8601,
  IsIn,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import { SUBSCRIPTION_EVENTS, type SubscriptionEvent } from './subscription';
import { TRUSTED_RENEWAL_SOURCES } from './trusted-renewal';
import { METERED_BUSINESS_ACTIONS } from './trusted-usage-metering';

const PLAN_ID = /^[a-z0-9][a-z0-9_.-]{1,63}$/;
const PLAN_VERSION = /^v[0-9]+(\.[0-9]+){0,3}$/;
const METRIC = /^[a-z0-9_.:-]{1,64}$/;
const BILLING_PERIOD = /^[0-9]{4}-[0-9]{2}$/;

/**
 * P0-01: the client may only name a plan. The following four fields are kept
 * OPTIONAL and DEPRECATED purely for wire compatibility with older callers;
 * SubscriptionService never reads them. The authoritative snapshot is resolved
 * from the server-side plan catalogue by (planId, planVersion).
 */
export class CreateTrialSubscriptionDto {
  @IsString()
  @Matches(PLAN_ID, { message: 'planId must be a lowercase plan key' })
  planId!: string;

  @IsString()
  @Matches(PLAN_VERSION, { message: 'planVersion must look like v1 or v1.2.3' })
  planVersion!: string;

  /** @deprecated ignored — server catalogue is authoritative */
  @ApiPropertyOptional({ deprecated: true })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @IsString({ each: true })
  @MaxLength(64, { each: true })
  features?: string[];

  /** @deprecated ignored — server catalogue is authoritative */
  @ApiPropertyOptional({ deprecated: true })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @IsString({ each: true })
  @MaxLength(64, { each: true })
  entitlements?: string[];

  /** @deprecated ignored — server catalogue is authoritative */
  @ApiPropertyOptional({ deprecated: true })
  @IsOptional()
  @IsObject()
  usageLimits?: Record<string, number>;

  /** @deprecated ignored — server catalogue is authoritative */
  @ApiPropertyOptional({ deprecated: true })
  @IsOptional()
  @IsBoolean()
  allowPause?: boolean;

  /** @deprecated ignored — server catalogue is authoritative */
  @ApiPropertyOptional({ deprecated: true })
  @IsOptional()
  @IsBoolean()
  allowDowngrade?: boolean;

  @IsInt()
  @Min(1)
  @Max(30)
  trialDays!: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(200)
  reason?: string;

  /** Optional client idempotency token for create retries. */
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(120)
  idempotencyKey?: string;
}

export class SubscriptionTransitionDto {
  @IsEnum(SUBSCRIPTION_EVENTS)
  event!: SubscriptionEvent;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(200)
  reason?: string;
}

/**
 * P0-02: merchant-facing renewal INTENT only. A merchant may ask to start a
 * renewal; it can never submit the RENEW_SUCCEEDED fact. eventKey,
 * billingPeriodKey and nextExpiresAt are deliberately absent.
 */
export class RenewalIntentDto {
  @IsIn(['RENEW_START'])
  event!: 'RENEW_START';

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(200)
  reason?: string;
}

/** Legacy internal renewal DTO — retained for the trusted internal service. */
export class SubscriptionRenewalDto {
  @IsEnum(['RENEW_SUCCEEDED', 'RENEW_FAILED'])
  event!: 'RENEW_SUCCEEDED' | 'RENEW_FAILED';

  @IsString()
  @MinLength(1)
  @MaxLength(120)
  eventKey!: string;

  @IsString()
  @Matches(BILLING_PERIOD, { message: 'billingPeriodKey must look like YYYY-MM' })
  billingPeriodKey!: string;

  @ApiPropertyOptional({ description: 'New simulated period end (ISO-8601, required on success)' })
  @IsOptional()
  @IsISO8601()
  nextExpiresAt?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(200)
  reason?: string;
}

/**
 * P0-02 internal-only trusted renewal event envelope. The `source` and
 * `factMode` fields make the event origin explicit and are validated in
 * trusted-renewal.ts. No Payment Core fact can be claimed while unauthorised.
 */
export class InternalRenewalEventDto {
  @IsString()
  @Matches(/^[a-z0-9][a-z0-9_.:-]{0,63}$/)
  tenantId!: string;

  @IsEnum(['RENEW_SUCCEEDED', 'RENEW_FAILED'])
  event!: 'RENEW_SUCCEEDED' | 'RENEW_FAILED';

  @IsIn([...TRUSTED_RENEWAL_SOURCES])
  source!: (typeof TRUSTED_RENEWAL_SOURCES)[number];

  @IsIn(['INTERNAL_SIMULATION'])
  factMode!: 'INTERNAL_SIMULATION';

  @IsString()
  @MinLength(1)
  @MaxLength(120)
  eventKey!: string;

  @IsString()
  @Matches(BILLING_PERIOD)
  billingPeriodKey!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsISO8601()
  nextExpiresAt?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(200)
  reason?: string;
}

export class EntitlementQueryDto {
  @IsString()
  @MinLength(1)
  @MaxLength(64)
  feature!: string;

  @ApiPropertyOptional({ description: 'Evaluation instant (defaults to server now)' })
  @IsOptional()
  @IsISO8601()
  at?: string;
}

export class PlanPreviewDto {
  @IsString()
  @Matches(PLAN_ID)
  targetPlanId!: string;

  @IsString()
  @Matches(PLAN_VERSION)
  targetVersion!: string;

  /** @deprecated ignored — server catalogue is authoritative */
  @ApiPropertyOptional({ deprecated: true })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @IsString({ each: true })
  @MaxLength(64, { each: true })
  features?: string[];

  /** @deprecated ignored — server catalogue is authoritative */
  @ApiPropertyOptional({ deprecated: true })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @IsString({ each: true })
  @MaxLength(64, { each: true })
  entitlements?: string[];

  /** @deprecated ignored — server catalogue is authoritative */
  @ApiPropertyOptional({ deprecated: true })
  @IsOptional()
  @IsObject()
  usageLimits?: Record<string, number>;

  /** @deprecated ignored — server catalogue is authoritative */
  @ApiPropertyOptional({ deprecated: true })
  @IsOptional()
  @IsBoolean()
  allowPause?: boolean;

  /** @deprecated ignored — server catalogue is authoritative */
  @ApiPropertyOptional({ deprecated: true })
  @IsOptional()
  @IsBoolean()
  allowDowngrade?: boolean;

  @IsEnum(['UPGRADE', 'DOWNGRADE'])
  direction!: 'UPGRADE' | 'DOWNGRADE';
}

/** Plan change intent: target is resolved from the catalogue, not the body. */
export class PlanChangeDto extends PlanPreviewDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(200)
  reason?: string;
}

/**
 * @deprecated P0-03: direct merchant usage-event submission is no longer a
 * trusted measurement source. Kept only so the internal diagnostic adapter
 * compiles; the merchant HTTP route rejects it. Use the trusted business
 * action endpoint instead.
 */
export class RecordUsageDto {
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  eventId!: string;

  @IsString()
  @Matches(METRIC, { message: 'metric must match [a-z0-9_.:-]{1,64}' })
  metric!: string;

  @IsInt()
  @Min(1)
  @Max(1_000_000)
  quantity!: number;

  @IsISO8601()
  occurredAt!: string;
}

/** P0-03: trusted business-action ingest DTO. No metric/quantity/eventId. */
export class RecordBusinessActionDto {
  @IsIn([...METERED_BUSINESS_ACTIONS])
  action!: (typeof METERED_BUSINESS_ACTIONS)[number];

  @IsString()
  @MinLength(1)
  @MaxLength(200)
  businessRef!: string;
}

/** Internal-only envelope: PlatformGuard authorises on behalf of a tenant. */
export class InternalBusinessActionDto extends RecordBusinessActionDto {
  @IsString()
  @Matches(/^[a-z0-9][a-z0-9_.:-]{0,63}$/)
  tenantId!: string;

  /** INTERNAL_SIMULATION fault injection only; never grants quota or entitlement. */
  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  simulateFailure?: boolean;
}

export class InternalQuotaQueryDto {
  @IsString()
  @Matches(/^[a-z0-9][a-z0-9_.:-]{0,63}$/)
  tenantId!: string;

  @IsString()
  @Matches(METRIC)
  metric!: string;
}

export class UsageRangeQueryDto {
  @IsString()
  @Matches(METRIC, { message: 'metric must match [a-z0-9_.:-]{1,64}' })
  metric!: string;

  @IsISO8601()
  from!: string;

  @IsISO8601()
  to!: string;

  /** @deprecated diagnostic only — never used for authoritative quota */
  @ApiPropertyOptional({ deprecated: true })
  @IsOptional()
  @IsString()
  @MaxLength(12)
  limit?: string;
}

export class UsageBillQueryDto {
  @IsISO8601()
  from!: string;

  @IsISO8601()
  to!: string;

  @ApiPropertyOptional({ description: 'Comma separated metric list' })
  @IsOptional()
  @IsString()
  @MaxLength(400)
  metrics?: string;
}
