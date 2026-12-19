import { Type } from 'class-transformer';
import {
  IsArray,
  IsBoolean,
  IsISO8601,
  IsInt,
  IsIn,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
  Matches,
} from 'class-validator';

/** SEC-005: read-only unified audit query. Merchant path ignores client sources. */
export class AuditSearchQueryDto {
  @IsOptional()
  @IsArray()
  @IsIn(
    ['platform_audit_log', 'ops_audit_entry', 'identity_access_audit', 'provider_webhook_audit'],
    { each: true },
  )
  sources?: string[];

  @IsOptional()
  @IsString()
  @Matches(/^[A-Za-z0-9_.:-]{1,128}$/)
  tenant_id?: string;

  @IsOptional()
  @IsIn(['PLATFORM', 'MERCHANT', 'BUYER', 'SYSTEM'])
  actor_scope?: 'PLATFORM' | 'MERCHANT' | 'BUYER' | 'SYSTEM';

  @IsOptional()
  @IsString()
  @Matches(/^[A-Za-z0-9_.:-]{1,128}$/)
  actor_id?: string;

  @IsOptional()
  @IsString()
  @Matches(/^[A-Za-z0-9_.%:*-]{1,128}$/)
  action?: string;

  @IsOptional()
  @IsISO8601({ strict: true })
  from?: string;

  @IsOptional()
  @IsISO8601({ strict: true })
  to?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(200)
  limit?: number;

  @IsOptional()
  @IsISO8601({ strict: true })
  cursor_at?: string;

  @IsOptional()
  @IsString()
  @Matches(/^[A-Za-z0-9_.:-]{1,128}$/)
  cursor_id?: string;
}

/** OPS-001: bounded probe timeout; server clamps again regardless of DTO. */
export class DependencyCheckQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(100)
  @Max(10_000)
  timeout_ms?: number;
}

/** OPS-004: internal recovery drill request. No production target is accepted. */
export class RecoveryDrillDto {
  @IsString()
  @MinLength(4)
  @MaxLength(80)
  @Matches(/^[A-Za-z0-9_-]+$/)
  drill_id!: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  notes?: string;
}

/** ADM-003: locale/country capability query. */
export class CapabilityQueryDto {
  @IsString()
  @MinLength(2)
  @MaxLength(2)
  @Matches(/^[A-Za-z]{2}$/)
  country!: string;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  capability?: string;
}

/** ADM-003: internal capability decision record. */
export class SetCapabilityDto {
  @IsString()
  @MinLength(2)
  @MaxLength(64)
  @Matches(/^[A-Za-z][A-Za-z0-9_]*$/)
  capability!: string;

  @IsIn(['PENDING_BUSINESS_DECISION', 'INTERNAL_ENABLED', 'INTERNAL_DISABLED'])
  decision!: 'PENDING_BUSINESS_DECISION' | 'INTERNAL_ENABLED' | 'INTERNAL_DISABLED';
}

/** ADM-005: internal risk scoring input. */
export class RiskScoreDto {
  @IsString()
  @MinLength(2)
  @MaxLength(64)
  subject_type!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(128)
  subject_id!: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(1_000_000)
  dispute_count?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(1_000_000)
  sla_breach_count?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(1_000_000)
  outbox_dead_letter_count?: number;

  @IsOptional()
  @IsIn(['LOW', 'MEDIUM', 'HIGH'])
  merchant_risk_band?: 'LOW' | 'MEDIUM' | 'HIGH';

  @IsOptional()
  @IsBoolean()
  identity_verified?: boolean;
}

export class RiskQueueQueryDto {
  @IsOptional()
  @IsIn(['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'])
  severity?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(200)
  limit?: number;
}
