import { IsIn, IsOptional, IsString, Matches, MaxLength } from 'class-validator';

/** PAY-014: metadata only. No secret field exists in any DTO. */
export class RotateProviderKeyDto {
  @IsString()
  @Matches(/^[A-Za-z0-9_-]{1,64}$/)
  providerId!: string;

  @IsIn(['START_ROTATION', 'VERIFY_ROTATION', 'ABORT_ROTATION'])
  action!: 'START_ROTATION' | 'VERIFY_ROTATION' | 'ABORT_ROTATION';

  @IsOptional()
  @IsString()
  @Matches(/^[A-Za-z0-9_-]{4,64}$/)
  keyId?: string;

  @IsOptional()
  @IsString()
  @Matches(/^[0-9a-f]{64}$/)
  fingerprint?: string;
}

export class SeedProviderKeyDto {
  @IsString()
  @Matches(/^[A-Za-z0-9_-]{1,64}$/)
  providerId!: string;

  @IsString()
  @Matches(/^[A-Za-z0-9_-]{4,64}$/)
  keyId!: string;

  @IsString()
  @Matches(/^[0-9a-f]{64}$/)
  @MaxLength(64)
  fingerprint!: string;
}
