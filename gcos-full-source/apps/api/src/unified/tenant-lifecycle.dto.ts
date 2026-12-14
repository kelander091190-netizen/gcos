import { ApiPropertyOptional } from '@nestjs/swagger';
import {
  ArrayMaxSize,
  IsArray,
  IsEnum,
  IsIn,
  IsNumberString,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
} from 'class-validator';

/** Scopes the tenant-lifecycle domain accepts for an export request. */
export const TENANT_EXPORT_SCOPES = [
  'ORDERS',
  'PRODUCTS',
  'CUSTOMERS',
  'FINANCIAL_OBSERVATION',
  'AUDIT',
] as const;

const REASON = /^[\s\S]{1,500}$/;

/**
 * Tenant-level closure eligibility is evaluated from a server-supplied business
 * snapshot. No tenantId is accepted from the client — SessionGuard injects it
 * (req.auth.tenantId) and the controller overwrites the domain input. Booleans
 * arrive as strings on a GET query and are validated explicitly (never coerced
 * via Boolean("false"), which would be true).
 */
export class TenantClosureCheckQueryDto {
  @IsIn(['true', 'false'])
  legalHold!: 'true' | 'false';

  @IsNumberString()
  openOrders!: string;

  @IsNumberString()
  pendingRefunds!: string;

  @IsNumberString()
  unsettledFinancialRecords!: string;

  @IsNumberString()
  activeEntitlements!: string;

  @IsIn(['true', 'false'])
  requiredEvidenceComplete!: 'true' | 'false';
}

export class TenantExportRequestDto {
  @IsArray()
  @ArrayMaxSize(5)
  @IsEnum(TENANT_EXPORT_SCOPES, { each: true })
  scopes!: Array<(typeof TENANT_EXPORT_SCOPES)[number]>;

  @ApiPropertyOptional({ description: 'ISO-8601 export expiry; null means no expiry' })
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}T/)
  expiresAt?: string;

  @IsString()
  @Matches(REASON)
  @MaxLength(500)
  reason!: string;
}

export class TenantClosureRequestDto {
  @IsString()
  @Matches(REASON)
  @MaxLength(500)
  reason!: string;
}
