import { ApiPropertyOptional } from '@nestjs/swagger';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsEnum,
  IsISO8601,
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

const PLAN_ID = /^[a-z0-9][a-z0-9_.-]{1,63}$/;
const PLAN_VERSION = /^v[0-9]+(\.[0-9]+){0,3}$/;
const METRIC = /^[a-z0-9_.:-]{1,64}$/;
const BILLING_PERIOD = /^[0-9]{4}-[0-9]{2}$/;

export class CreateTrialSubscriptionDto {
  @IsString()
  @Matches(PLAN_ID, { message: 'planId must be a lowercase plan key' })
  planId!: string;

  @IsString()
  @Matches(PLAN_VERSION, { message: 'planVersion must look like v1 or v1.2.3' })
  planVersion!: string;

  @IsArray()
  @ArrayMaxSize(50)
  @IsString({ each: true })
  @MaxLength(64, { each: true })
  features!: string[];

  @IsArray()
  @ArrayMaxSize(50)
  @IsString({ each: true })
  @MaxLength(64, { each: true })
  entitlements!: string[];

  @ApiPropertyOptional()
  @IsOptional()
  @IsObject()
  usageLimits?: Record<string, number>;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  allowPause?: boolean;

  @ApiPropertyOptional()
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
 * Renewal intent derived from a Payment Core fact / outbox event. This DTO
 * carries no money and never charges: RENEW_SUCCEEDED only extends the simulated
 * entitlement period. `eventKey` must be the stable upstream idempotency key.
 */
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

  @IsArray()
  @ArrayMaxSize(50)
  @IsString({ each: true })
  @MaxLength(64, { each: true })
  features!: string[];

  @IsArray()
  @ArrayMaxSize(50)
  @IsString({ each: true })
  @MaxLength(64, { each: true })
  entitlements!: string[];

  @ApiPropertyOptional()
  @IsOptional()
  @IsObject()
  usageLimits?: Record<string, number>;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  allowPause?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  allowDowngrade?: boolean;

  @IsEnum(['UPGRADE', 'DOWNGRADE'])
  direction!: 'UPGRADE' | 'DOWNGRADE';
}

/** Plan change intent: preview is recomputed and enforced on the backend. */
export class PlanChangeDto extends PlanPreviewDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(200)
  reason?: string;
}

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

export class UsageRangeQueryDto {
  @IsString()
  @Matches(METRIC, { message: 'metric must match [a-z0-9_.:-]{1,64}' })
  metric!: string;

  @IsISO8601()
  from!: string;

  @IsISO8601()
  to!: string;

  @ApiPropertyOptional({ description: 'Integer usage limit used for the quota decision' })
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
