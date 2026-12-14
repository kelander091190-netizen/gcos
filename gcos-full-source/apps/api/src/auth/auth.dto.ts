import { IsEmail, IsString, MinLength, MaxLength } from 'class-validator';

export class RegisterDto {
  @IsEmail({}, { message: 'email must be a valid email address' })
  @MaxLength(254)
  email!: string;

  @IsString()
  @MinLength(8, { message: 'password must be at least 8 characters' })
  @MaxLength(128)
  password!: string;

  @IsString()
  @MinLength(1, { message: 'merchantName is required' })
  @MaxLength(120)
  merchantName!: string;
}

export class LoginDto {
  @IsEmail({}, { message: 'email must be a valid email address' })
  @MaxLength(254)
  email!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(128)
  password!: string;
}

/** Public-safe current identity (no token hash, no password). */
export interface CurrentUserView {
  user_id: string;
  email: string;
  tenant_id: string;
  tenant_name: string;
  role: string;
  merchant_name: string;
}

export interface AuthResultView {
  user_id: string;
  email: string;
  tenant_id: string;
  tenant_name: string;
  role: string;
  merchant_name: string;
}
