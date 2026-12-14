import { IsEmail, IsInt, IsOptional, IsString, Matches, MaxLength, Min } from 'class-validator';

/** Client-supplied buyerRef is intentionally absent: identity is server-derived. */
export class CreateBuyerSessionDto {
  @IsOptional()
  @IsEmail()
  @MaxLength(320)
  email?: string;
}

export class ClaimRequestDto {
  @IsEmail()
  @MaxLength(320)
  email!: string;

  @IsString()
  @MaxLength(128)
  orderNo!: string;
}

export class ClaimConfirmDto {
  @Matches(/^[0-9]{6}$/, { message: 'must be a 6-digit verification code' })
  code!: string;
}

/** buyerRef and appUserId are intentionally absent: identity is server-derived. */
export class CreateBuyerOrderDto {
  @IsString()
  @MaxLength(200)
  storeSlug!: string;

  @IsString()
  @MaxLength(26)
  productId!: string;

  @IsEmail()
  @MaxLength(320)
  buyerEmail!: string;
}

/**
 * D-7 buyer checkout. Monetary, tenant, status and payment fields are
 * deliberately absent: all trusted values are derived from the persisted
 * Cart, Quote and Buyer Session. The Quote credential travels in the HTTP
 * Authorization header, never in this body.
 */
export class BuyerCheckoutDto {
  @Matches(/^[0-9A-HJKMNP-TV-Z]{26}$/, { message: 'cartId must be a 26-char ULID' })
  cartId!: string;

  @Matches(/^[0-9A-HJKMNP-TV-Z]{26}$/, { message: 'quoteId must be a 26-char ULID' })
  quoteId!: string;

  @IsInt()
  @Min(1)
  cartVersion!: number;

  @IsString()
  @MaxLength(128)
  termsVersion!: string;

  @Matches(/^[A-Z]{2}$/, { message: 'regionCode must be a 2-letter uppercase region' })
  regionCode!: string;
}
