import { IsEmail, IsString, MinLength, MaxLength, IsIn } from 'class-validator';

export class PlatformLoginDto {
  @IsEmail({}, { message: 'email must be a valid email address' })
  @MaxLength(254)
  email!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(128)
  password!: string;
}

export class MerchantStatusDto {
  @IsIn(['active', 'suspended'])
  status!: 'active' | 'suspended';

  @IsString()
  @MinLength(3, { message: 'a reason of at least 3 characters is required' })
  @MaxLength(500)
  reason!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(128)
  confirmPassword!: string;
}
