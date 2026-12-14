import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsOptional, IsString, Matches, MaxLength, MinLength } from 'class-validator';

const LEGAL_ENTITY_TYPES = [
  'MAINLAND_CHINA_NATURAL_PERSON',
  'MAINLAND_CHINA_INDIVIDUAL_BUSINESS',
  'MAINLAND_CHINA_COMPANY',
  'HONG_KONG_OR_OTHER_COMPANY',
  'OTHER_PROVIDER_APPROVED_LOCAL_ENTITY',
] as const;

export class UpsertProviderAccountDto {
  @ApiProperty({ enum: ['airwallex'] })
  @IsIn(['airwallex'])
  providerId!: 'airwallex';

  @ApiProperty()
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  providerAccountId!: string;

  @ApiProperty()
  @IsString()
  @MinLength(1)
  @MaxLength(26)
  gcosMerchantId!: string;

  @ApiProperty({ enum: LEGAL_ENTITY_TYPES })
  @IsIn(LEGAL_ENTITY_TYPES)
  legalEntityType!: string;

  @ApiProperty({ description: 'ISO 3166-1 alpha-2 country code' })
  @IsString()
  @Matches(/^[A-Z]{2}$/)
  countryCode!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(80)
  onboardingStatus?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(80)
  verificationStatus?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(80)
  paymentActivationStatus?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(80)
  payoutEligibilityStatus?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(160)
  restrictedCapability?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(80)
  providerStatusSource?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(500)
  statusReason?: string | null;
}

export class ActivateProviderBindingDto {
  @ApiProperty({ enum: ['airwallex'] })
  @IsIn(['airwallex'])
  providerId!: 'airwallex';

  @ApiProperty()
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  providerAccountId!: string;

  @ApiProperty({ enum: ['SANDBOX'] })
  @IsIn(['SANDBOX'])
  environment!: 'SANDBOX';

  @ApiProperty({ description: 'Canonical SHA-256 digest of the approval evidence' })
  @IsString()
  @Matches(/^[0-9a-f]{64}$/)
  evidenceSha256!: string;
}
