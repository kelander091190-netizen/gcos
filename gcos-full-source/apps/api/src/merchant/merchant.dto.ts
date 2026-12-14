import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsEmail, IsOptional, IsString, Matches, MaxLength, MinLength } from 'class-validator';

/**
 * Merchant profile update payload (MVP-04.2A-B4).
 *
 * Only the two authorized fields may be submitted. The global ValidationPipe
 * runs with `whitelist: true, forbidNonWhitelisted: true`, so any client attempt
 * to send tenant_id / merchant_profile_id / role / account email is rejected
 * with 400 before the service is reached. tenant_id is NEVER accepted here;
 * it is derived exclusively from the authenticated session in the service.
 */
export class UpdateProfileDto {
  @ApiPropertyOptional({ description: '商户对外展示名称', minLength: 1, maxLength: 120 })
  @IsOptional()
  @IsString()
  @MinLength(1, { message: 'displayName must not be empty' })
  @MaxLength(120, { message: 'displayName must be at most 120 characters' })
  @Matches(/\S/, { message: 'displayName must not be blank' })
  displayName?: string;

  @ApiPropertyOptional({ description: '商户业务联系邮箱（非登录邮箱）', nullable: true })
  @IsOptional()
  @IsEmail({}, { message: 'contactEmail must be a valid email address' })
  @MaxLength(254, { message: 'contactEmail must be at most 254 characters' })
  contactEmail?: string | null;
}

/** Public-safe merchant profile view returned by GET/PATCH /merchant/profile. */
export interface MerchantProfileView {
  tenant_id: string;
  display_name: string;
  contact_email: string | null;
  updated_at: string;
}

/**
 * Tenant-local customer projection aggregated from that tenant's own orders.
 * The tenant is always derived from the session; no client input is accepted.
 */
export interface MerchantCustomerView {
  buyer_email: string;
  order_count: number;
  total_amount_minor: number;
  pricing_currency: string;
  latest_order_at: string;
}
