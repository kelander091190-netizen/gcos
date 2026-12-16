import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

export class CreateSlaRuleDto {
  @IsString()
  @Matches(/^[A-Za-z][A-Za-z0-9_]{2,63}$/)
  code!: string;

  @IsString()
  @MinLength(2)
  @MaxLength(64)
  business_type!: string;

  @IsString()
  @MinLength(2)
  @MaxLength(64)
  trigger_event!: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(60)
  @Max(2592000)
  duration_seconds?: number;

  @IsOptional()
  @IsBoolean()
  pause_allowed?: boolean;

  @IsOptional()
  @IsIn(['LOW', 'MEDIUM', 'HIGH', 'URGENT'])
  priority?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  warn_percent?: number;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  escalation_role?: string;

  @IsOptional()
  @IsIn(['APPROVED', 'PENDING_BUSINESS_DECISION'])
  decision_status?: 'APPROVED' | 'PENDING_BUSINESS_DECISION';

  @IsOptional()
  @IsBoolean()
  enabled?: boolean;
}

export class SetSlaRuleEnabledDto {
  @IsBoolean()
  enabled!: boolean;
}

export class StartSlaInstanceDto {
  @IsString()
  @Matches(/^[A-Z][A-Z0-9_]{2,63}$/)
  rule_code!: string;

  @IsString()
  @MinLength(2)
  @MaxLength(64)
  business_type!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(128)
  business_ref!: string;

  @IsOptional()
  @IsString()
  @Matches(/^[0-9A-HJKMNP-TV-Z]{26}$/)
  tenant_id?: string;
}

export class SlaInstanceListQueryDto {
  @IsOptional()
  @IsIn(['RUNNING', 'PAUSED', 'WARNED', 'BREACHED', 'MET', 'CANCELLED'])
  status?: string;

  @IsOptional()
  @IsString()
  @Matches(/^[0-9A-HJKMNP-TV-Z]{26}$/)
  tenant_id?: string;
}

export class SlaCompleteDto {
  @IsIn(['MET', 'CANCELLED'])
  outcome!: 'MET' | 'CANCELLED';
}

