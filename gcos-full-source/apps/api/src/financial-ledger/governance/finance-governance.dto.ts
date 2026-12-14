import { IsEnum, IsString, Matches, MaxLength, MinLength } from 'class-validator';

export class CreateApprovalDto {
  @IsString()
  @Matches(/^[0-9A-HJKMNP-TV-Z]{26}$/)
  applicationId!: string;

  @IsString()
  @Matches(/^\d{4}-(0[1-9]|1[0-2])$/)
  period!: string;
}

export class DecideApprovalDto {
  @IsEnum(['APPROVE', 'REJECT'])
  action!: 'APPROVE' | 'REJECT';

  @IsString()
  @MinLength(3)
  @MaxLength(256)
  reason!: string;
}

export class LockPeriodDto {
  @IsEnum(['LOCKED', 'CLOSED'])
  target!: 'LOCKED' | 'CLOSED';
}
