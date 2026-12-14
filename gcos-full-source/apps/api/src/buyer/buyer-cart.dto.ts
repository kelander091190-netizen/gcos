import { IsEmail, IsString, Matches, MaxLength, MinLength } from 'class-validator';
import type { CheckoutInput } from '../cart/cart.domain';

const ULID_RULE = Matches(/^[0-9A-HJKMNP-TV-Z]{26}$/, { message: 'must be a 26-char ULID' });
const SLUG_RULE = Matches(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, {
  message: 'slug must be lowercase ASCII letters/digits with single hyphens',
});

/**
 * POST /buyer/carts/prepare — buyer-scoped Quote + Cart preparation.
 *
 * TRUST MODEL: tenant_id, store_id, amounts, currency and product snapshots
 * are intentionally ABSENT. The global ValidationPipe uses whitelist +
 * forbidNonWhitelisted, so any injected trusted field is rejected with 400
 * before this service is called. Tenant/store are resolved server-side from
 * public_store_index using the validated storeSlug.
 */
export class BuyerCartPrepareDto {
  @IsString()
  @MinLength(3)
  @MaxLength(40)
  @SLUG_RULE
  storeSlug!: string;

  @ULID_RULE
  productId!: string;

  @IsEmail()
  @MaxLength(254)
  buyerEmail!: string;

  @IsString()
  @MinLength(8)
  @MaxLength(128)
  @Matches(/^[A-Za-z0-9._:-]+$/, { message: 'idempotencyKey is invalid' })
  idempotencyKey!: string;

  /** Two-letter uppercase region, matching the frozen buyer checkout DTO. */
  @Matches(/^[A-Z]{2}$/, { message: 'regionCode must be a 2-letter uppercase region' })
  regionCode!: string;
}

export interface BuyerCartAmounts {
  productAmountMinor: string;
  buyerPlatformFeeMinor: string;
  buyerPayableTotalMinor: string;
  merchantCommissionMinor: string;
  merchantNetAmountMinor: string;
}

/**
 * One-time response: accessToken is the Quote credential and is returned
 * exactly ONCE, only in this response body. It is never logged, never placed
 * in a URL and never persisted by this endpoint.
 */
export interface BuyerCartPrepareView {
  cartId: string;
  quoteId: string;
  cartVersion: number;
  accessToken: string;
  credentialDelivered: true;
  termsVersion: string;
  regionCode: string;
  checkoutInput: CheckoutInput;
  amounts: BuyerCartAmounts;
  pricingCurrency: string;
  expiresAt: string;
  requestId: string;
}
