import { Type } from 'class-transformer';
import {
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsISO8601,
  IsOptional,
  IsString,
  Length,
  Matches,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';
import {
  FLAG_KINDS,
  FLAG_MODULES,
  type FlagScopeDims,
} from '../feature-flag/feature-flag.types';
import { FLAG_MUTATIONS } from '../feature-flag/feature-flag.service';

const KEY_PATTERN = /^[a-z0-9_.:-]{1,128}$/;
const ENVIRONMENTS = ['development', 'preproduction', 'production'] as const;

export class FeatureFlagScopeDto implements FlagScopeDims {
  @IsOptional()
  @IsIn(ENVIRONMENTS)
  environment?: string;

  @IsOptional()
  @Matches(/^[A-Z]{2}$/)
  countryCode?: string;

  @IsOptional()
  @IsString()
  tenantId?: string;

  @IsOptional()
  @IsString()
  @Length(1, 64)
  providerCode?: string;

  @IsOptional()
  @IsIn(FLAG_MODULES)
  module?: (typeof FLAG_MODULES)[number];

  @IsBoolean()
  enabled!: boolean;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(100)
  rolloutPercent?: number | null;
}

export class FeatureFlagCreateDto {
  @IsString()
  @Matches(KEY_PATTERN)
  key!: string;

  @IsString()
  @Length(1, 500)
  description!: string;

  @IsIn(FLAG_MODULES)
  module!: (typeof FLAG_MODULES)[number];

  @IsIn(FLAG_KINDS)
  kind!: (typeof FLAG_KINDS)[number];

  @IsBoolean()
  defaultEnabled!: boolean;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => FeatureFlagScopeDto)
  scopes?: FeatureFlagScopeDto[];

  @IsOptional()
  @IsISO8601()
  effectiveFrom?: string;

  @IsOptional()
  @IsISO8601()
  expiresAt?: string;

  @IsString()
  @Length(3, 500)
  reason!: string;
}

export class FeatureFlagMutationDto {
  @IsString()
  @Matches(KEY_PATTERN)
  key!: string;

  @IsIn(FLAG_MUTATIONS)
  action!: (typeof FLAG_MUTATIONS)[number];

  @IsInt()
  @Min(1)
  expectedVersion!: number;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => FeatureFlagScopeDto)
  scopes?: FeatureFlagScopeDto[];

  @IsOptional()
  @IsISO8601()
  effectiveFrom?: string;

  @IsOptional()
  @IsISO8601()
  expiresAt?: string;

  @IsString()
  @Length(3, 500)
  reason!: string;
}

export class FeatureFlagEvaluationQueryDto implements FlagScopeDims {
  @IsOptional()
  @IsIn(ENVIRONMENTS)
  environment?: string;

  @IsOptional()
  @Matches(/^[A-Z]{2}$/)
  countryCode?: string;

  @IsOptional()
  @IsString()
  tenantId?: string;

  @IsOptional()
  @IsString()
  providerCode?: string;

  @IsOptional()
  @IsIn(FLAG_MODULES)
  module?: (typeof FLAG_MODULES)[number];
}
