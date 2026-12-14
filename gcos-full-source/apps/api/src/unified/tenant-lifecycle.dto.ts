import { ApiPropertyOptional } from '@nestjs/swagger';
import {
  ArrayMaxSize,
  IsArray,
  IsEnum,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
} from 'class-validator';

/**
 * Scopes the tenant-lifecycle domain accepts for an export request. Kept for
 * the domain contract only — this release has NO approved persistence or
 * export-delivery path, so the controller never performs an export.
 */
export const TENANT_EXPORT_SCOPES = [
  'ORDERS',
  'PRODUCTS',
  'CUSTOMERS',
  'FINANCIAL_OBSERVATION',
  'AUDIT',
] as const;

const REASON = /^[\s\S]{1,500}$/;

/**
 * AUDIT REMEDIATION: closure eligibility no longer accepts any client-supplied
 * business counters. There is no server-side authoritative source wired yet,
 * so `closure-eligibility` is GET with no parameters and always returns a
 * fail-closed UNVERIFIED decision. The former TenantClosureCheckQueryDto
 * (legalHold/openOrders/pendingRefunds/unsettledFinancialRecords/
 * activeEntitlements/requiredEvidenceComplete) was REMOVED because a client
 * could forge legalHold=false and bypass retention obligations.
 */
export class TenantExportRequestDto {
  // Optional: the current web client posts only { reason }. Accepting an absent
  // scopes array avoids a spurious 422; the endpoint is fail-closed regardless.
  @ApiPropertyOptional()
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(5)
  @IsEnum(TENANT_EXPORT_SCOPES, { each: true })
  scopes?: Array<(typeof TENANT_EXPORT_SCOPES)[number]>;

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
