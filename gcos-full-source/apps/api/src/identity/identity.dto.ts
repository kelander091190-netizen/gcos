import { ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsBoolean,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  Max,
  Min,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';

/**
 * Merchant KYB self-service payload. Tenant, actor and review authority are
 * server-derived. No identity document bytes, document numbers, Provider data
 * or raw birth dates are accepted here.
 */
export class MerchantKybSubmitDto {
  @IsString()
  @MinLength(2)
  @MaxLength(160)
  @Matches(/\S/, { message: 'legalName must not be blank' })
  legalName!: string;

  @ApiPropertyOptional({ description: '企业注册号（业务标识，不是身份证件号）' })
  @IsOptional()
  @IsString()
  @MaxLength(64)
  registrationNumber?: string | null;

  @IsString()
  @Matches(/^[A-Z]{2}$/, { message: 'countryCode must be a two-letter uppercase code' })
  countryCode!: string;

  @IsString()
  @MinLength(2)
  @MaxLength(300)
  @Matches(/\S/, { message: 'registeredAddress must not be blank' })
  registeredAddress!: string;

  @ApiPropertyOptional({ description: '业务联系邮箱，非登录邮箱' })
  @IsOptional()
  @IsString()
  @MaxLength(254)
  @Matches(/^[^\s@]+@[^\s@]+\.[^\s@]+$/, { message: 'contactEmail must be a valid email' })
  contactEmail?: string | null;

  @ApiPropertyOptional({ description: '补充说明 / 补充材料说明' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string | null;

  @ApiPropertyOptional({ description: '标识本次提交为补充或重新提交' })
  @IsOptional()
  @IsBoolean()
  supplement?: boolean;

  @ApiPropertyOptional({ description: '主体类型；默认 ENTITY，不改变收款资格' })
  @IsOptional()
  @IsEnum(['ENTITY', 'SOLE_PROPRIETOR', 'INDIVIDUAL_CREATOR'])
  subjectType?: 'ENTITY' | 'SOLE_PROPRIETOR' | 'INDIVIDUAL_CREATOR';
}

/** Supplement/resubmit requires an explicit note as the review reason. */
export class MerchantKybSupplementDto extends MerchantKybSubmitDto {
  @IsString()
  @MinLength(2)
  @MaxLength(500)
  declare note: string;
}

export class PlatformIdentityDecisionDto {
  @IsEnum(['APPROVED', 'REJECTED', 'NEEDS_INFO', 'VERIFIED', 'WITHDRAWN'])
  outcome!: 'APPROVED' | 'REJECTED' | 'NEEDS_INFO' | 'VERIFIED' | 'WITHDRAWN';

  @ApiPropertyOptional({ description: '拒绝 / 补充资料原因；REJECTED 与 NEEDS_INFO 必填' })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  reasonCode?: string | null;

  @IsString()
  @MinLength(1)
  @MaxLength(200)
  confirmPassword!: string;
}

export class NaturalPersonInputDto {
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  @Matches(/\S/, { message: 'displayName must not be blank' })
  displayName!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @Matches(/^[A-Z]{2}$/, { message: 'nationality must be a two-letter uppercase code' })
  nationality?: string | null;

  /** Only a masked value such as `1990-**` is accepted, never a full birth date. */
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(7)
  @Matches(/^(\d{4}-\*\*|\*\*\*\*-\*\*)$/, {
    message: 'maskedBirthDate must be masked (YYYY-** or ****-**)',
  })
  maskedBirthDate?: string | null;

  @ApiPropertyOptional({ description: ' opaque external subject reference; no document number' })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  externalSubjectRef?: string | null;
}

export class PersonRelationshipInputDto {
  @IsString()
  @MinLength(26)
  @MaxLength(26)
  entityId!: string;

  @IsString()
  @MinLength(26)
  @MaxLength(26)
  personId!: string;

  @IsEnum([
    'UBO',
    'DIRECTOR',
    'LEGAL_REPRESENTATIVE',
    'AUTHORIZED_REPRESENTATIVE',
    'CONTROL_PERSON',
    'OTHER',
  ])
  role!:
    | 'UBO'
    | 'DIRECTOR'
    | 'LEGAL_REPRESENTATIVE'
    | 'AUTHORIZED_REPRESENTATIVE'
    | 'CONTROL_PERSON'
    | 'OTHER';

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(160)
  scope?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(10)
  validFrom?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(10)
  validTo?: string | null;
}

export class KycCaseInputDto {
  @IsString()
  @MinLength(26)
  @MaxLength(26)
  personId!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(200)
  reasonCode?: string | null;
}

/** Metadata-only subject profile. No document bytes, no Provider payload. */
export class MerchantSubjectProfileDto extends MerchantKybSubmitDto {
  @ApiPropertyOptional({ description: 'ENTITY / SOLE_PROPRIETOR / INDIVIDUAL_CREATOR' })
  @IsOptional()
  @IsEnum(['ENTITY', 'SOLE_PROPRIETOR', 'INDIVIDUAL_CREATOR'])
  declare subjectType?: 'ENTITY' | 'SOLE_PROPRIETOR' | 'INDIVIDUAL_CREATOR';
}

export class IdentityObjectRegisterDto {
  @IsString()
  @MinLength(26)
  @MaxLength(26)
  caseId!: string;

  @IsEnum(['KYB_VERIFICATION', 'KYC_VERIFICATION', 'RISK_REVIEW'])
  purpose!: 'KYB_VERIFICATION' | 'KYC_VERIFICATION' | 'RISK_REVIEW';

  @IsString()
  @Matches(/^[a-f0-9]{64}$/i, { message: 'sha256 must be a 64-char hex digest' })
  sha256!: string;

  @IsInt()
  @Min(1)
  @Max(10 * 1024 * 1024)
  sizeBytes!: number;

  @IsEnum(['application/json', 'application/pdf', 'image/png', 'image/jpeg'])
  contentType!: 'application/json' | 'application/pdf' | 'image/png' | 'image/jpeg';
}

export class IdentityObjectAccessDto {
  @IsString()
  @MinLength(26)
  @MaxLength(26)
  objectId!: string;

  @IsEnum(['KYB_VERIFICATION', 'KYC_VERIFICATION', 'RISK_REVIEW'])
  purpose!: 'KYB_VERIFICATION' | 'KYC_VERIFICATION' | 'RISK_REVIEW';

  @IsString()
  @MinLength(26)
  @MaxLength(26)
  caseId!: string;
}

export class IdentityAppealDto {
  @IsString()
  @MinLength(2)
  @MaxLength(200)
  reasonCode!: string;
}

export class KycSubmissionDto {
  @ApiPropertyOptional({ description: '补充说明（元数据，不是身份证件号）' })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  note?: string | null;
}
