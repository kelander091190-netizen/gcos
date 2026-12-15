import { ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsString,
  IsInt,
  IsOptional,
  IsIn,
  Min,
  Max,
  MinLength,
  MaxLength,
  Matches,
} from 'class-validator';

/**
 * Product DTOs. tenant_id / store_id ownership is NEVER accepted from the
 * client for authorization — store_id is a target selector validated against
 * the authenticated tenant. Money uses integer minor units only (invariant 12).
 */

const CURRENCY_RE = /^[A-Z]{3}$/;
const MAX_MINOR = 9007199254740991; // Number.MAX_SAFE_INTEGER, matches DB CHECK

export class CreateProductDto {
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  name!: string;

  @IsOptional()
  @IsString()
  @MaxLength(4000)
  description?: string;

  @IsString()
  @MinLength(26)
  @MaxLength(26)
  storeId!: string;

  @IsOptional()
  @IsString()
  @MinLength(26)
  @MaxLength(26)
  coverFileId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(26)
  digitalFileId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  category?: string;

  @IsInt()
  @Min(0)
  @Max(MAX_MINOR)
  amountMinor!: number;

  @IsString()
  @Matches(CURRENCY_RE, { message: 'pricingCurrency must be 3 uppercase letters' })
  pricingCurrency!: string;

  @IsIn(['digital', 'physical'])
  type!: 'digital' | 'physical';

  @IsOptional()
  @IsIn(['draft', 'active'])
  status?: 'draft' | 'active';
}

export class UpdateProductDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  name?: string;

  @IsOptional()
  @IsString()
  @MaxLength(4000)
  description?: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  category?: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(MAX_MINOR)
  amountMinor?: number;

  @IsOptional()
  @IsString()
  @Matches(CURRENCY_RE, { message: 'pricingCurrency must be 3 uppercase letters' })
  pricingCurrency?: string;

  @IsOptional()
  @IsString()
  @MinLength(26)
  @MaxLength(26)
  coverFileId?: string;

  @IsOptional()
  @IsString()
  @MinLength(26)
  @MaxLength(26)
  digitalFileId?: string;
}

export interface ProductView {
  id: string;
  tenant_id: string;
  store_id: string;
  name: string;
  description: string | null;
  cover_file_id: string | null;
  digital_file_id: string | null;
  category: string | null;
  amount_minor: number;
  pricing_currency: string;
  /** ISO-4217 minor-unit exponent (null when the currency is unusable). */
  currency_exponent: number | null;
  /** Unified display string ('$299.00'); null when it cannot be built. */
  display_amount: string | null;
  /** 'OK' or the MoneyIssue code; never a fabricated amount. */
  amount_status: string;
  type: string;
  status: string;
  created_at: string;
  updated_at: string;
  archived_at: string | null;
}
