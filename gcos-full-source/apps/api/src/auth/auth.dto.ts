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

/**
 * AUTH-006: change the login email of the authenticated account.
 * The current password is mandatory — an unauthenticated, unverified email
 * change is never accepted. tenant_id / user_id are derived from the session.
 */
export class ChangeEmailDto {
  @IsEmail({}, { message: 'newEmail must be a valid email address' })
  @MaxLength(254)
  newEmail!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(128)
  currentPassword!: string;
}

/**
 * AUTH-006: voluntarily change the account password while authenticated.
 * Distinct from the token-based reset flow (AUTH-005): this requires the
 * current password and revokes every existing session atomically.
 */
export class ChangePasswordDto {
  @IsString()
  @MinLength(1)
  @MaxLength(128)
  currentPassword!: string;

  @IsString()
  @MinLength(8, { message: 'newPassword must be at least 8 characters' })
  @MaxLength(128)
  newPassword!: string;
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
