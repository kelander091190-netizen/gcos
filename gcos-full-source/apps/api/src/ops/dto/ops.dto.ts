import { Transform, Type } from 'class-transformer';
import {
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
import { OUTBOX_RELAY_MAX_BATCH, OUTBOX_STATUSES } from '../ops.constants';

/**
 * Every field is explicitly decorated so the global ValidationPipe with
 * `forbidNonWhitelisted: true` rejects unknown fields. Client-supplied
 * tenant_id / buyerRef / actor / role fields are deliberately absent.
 */

export class CreateDisputeDto {
  @IsString()
  @MinLength(1)
  @MaxLength(128)
  orderNo!: string;

  @IsString()
  @MinLength(3)
  @MaxLength(1000)
  reason!: string;

  /** Optional caller key. When absent, a canonical-request digest is used. */
  @IsOptional()
  @IsString()
  @Matches(/^[A-Za-z0-9._:-]{1,128}$/)
  idempotencyKey?: string;
}

export class AppendEvidenceDto {
  @IsString()
  @MinLength(1)
  @MaxLength(4000)
  content!: string;
}

export class OpsReasonDto {
  /**
   * Trimmed BEFORE validation, so a blank or whitespace-only reason is a 400
   * instead of being silently stored as an empty audit reason.
   */
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(3)
  @MaxLength(500)
  reason!: string;
}

export class DisputeLinkTenantDto {
  @IsString()
  @MinLength(1)
  @MaxLength(128)
  tenantId!: string;

  @IsString()
  @MinLength(3)
  @MaxLength(500)
  reason!: string;
}

export class DisputeResolveDto {
  @IsIn(['RESOLVED_BUYER', 'RESOLVED_MERCHANT'])
  decision!: 'RESOLVED_BUYER' | 'RESOLVED_MERCHANT';

  @IsString()
  @MinLength(3)
  @MaxLength(500)
  reason!: string;
}

export class CreateTicketDto {
  @IsString()
  @MinLength(2)
  @MaxLength(200)
  subject!: string;

  @IsString()
  @MinLength(3)
  @MaxLength(4000)
  body!: string;

  /** Optional caller key. When absent, a canonical-request digest is used. */
  @IsOptional()
  @IsString()
  @Matches(/^[A-Za-z0-9._:-]{1,128}$/)
  idempotencyKey?: string;
}

export class TicketReplyDto {
  @IsString()
  @MinLength(1)
  @MaxLength(4000)
  body!: string;
}

export class TicketAssignDto {
  @IsString()
  @MinLength(1)
  @MaxLength(128)
  assigneeId!: string;
}

export class PlatformUserStatusDto {
  @IsIn(['ACTIVE', 'SUSPENDED'])
  status!: 'ACTIVE' | 'SUSPENDED';

  @IsString()
  @MinLength(3)
  @MaxLength(500)
  reason!: string;
}

export class PlatformUserRoleDto {
  @IsIn(['PLATFORM_OWNER', 'PLATFORM_ADMIN', 'PLATFORM_SUPPORT', 'PLATFORM_VIEWER'])
  role!: 'PLATFORM_OWNER' | 'PLATFORM_ADMIN' | 'PLATFORM_SUPPORT' | 'PLATFORM_VIEWER';

  @IsString()
  @MinLength(3)
  @MaxLength(500)
  reason!: string;
}

export class PlatformSettingDto {
  @IsString()
  @MaxLength(4000)
  value!: string;

  @IsString()
  @MinLength(3)
  @MaxLength(500)
  reason!: string;
}

/* ------------------------- Outbox diagnostics ------------------------ */

export class OutboxListQueryDto {
  @IsOptional()
  @IsIn(OUTBOX_STATUSES)
  status?: (typeof OUTBOX_STATUSES)[number];
}

export class OutboxRelayDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(OUTBOX_RELAY_MAX_BATCH)
  limit?: number;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;
}
