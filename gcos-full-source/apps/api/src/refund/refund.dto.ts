import {
  Equals,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import { IsSupportedCurrency } from '../common/validators/is-supported-currency.validator';

export class MoneyDto {
  @IsInt()
  @Min(1)
  amount_minor!: number;

  @IsString()
  @IsSupportedCurrency({ message: 'currency must be a supported ISO-4217 currency code' })
  currency!: string;
}

/** PAY-008 frozen request shape: { reason, amount: Money }. */
export class RefundRequestDto {
  @IsString()
  @MaxLength(256)
  reason!: string;

  @ValidateNested()
  @Type(() => MoneyDto)
  amount!: MoneyDto;
}

export class PlatformRefundReviewDto {
  @IsString()
  @MinLength(1)
  @MaxLength(128)
  confirmPassword!: string;
}

export class PlatformRefundDecisionDto {
  @IsEnum(['APPROVED', 'REJECTED'])
  decision!: 'APPROVED' | 'REJECTED';

  @IsString()
  @MaxLength(128)
  reasonCode!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(128)
  confirmPassword!: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  expectedGeneration?: number;
}

export class PlatformRefundSubmitDto {
  @Equals('MOCK')
  channel!: 'MOCK';

  @IsEnum(['SUCCESS', 'FAIL', 'UNKNOWN', 'DUPLICATE', 'CONFLICT'])
  scenario!: 'SUCCESS' | 'FAIL' | 'UNKNOWN' | 'DUPLICATE' | 'CONFLICT';

  @IsString()
  @MinLength(1)
  @MaxLength(128)
  confirmPassword!: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  expectedGeneration?: number;
}

export class PlatformUnknownResolutionDto {
  @IsEnum(['PROCESSING', 'SUCCEEDED', 'FAILED'])
  resolution!: 'PROCESSING' | 'SUCCEEDED' | 'FAILED';

  @Matches(/^[a-f0-9]{64}$/, { message: 'evidenceSha256 must be 64 lowercase hex chars' })
  evidenceSha256!: string;

  @IsString()
  @MaxLength(128)
  reasonCode!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(128)
  confirmPassword!: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  expectedGeneration?: number;
}
