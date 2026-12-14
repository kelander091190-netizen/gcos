import { IsEmail, IsInt, Max, MaxLength, Min, Matches } from 'class-validator';
import type { CartItem, CartStatus, CartView, CheckoutInput } from './cart.domain';

/** ULID shape: ^[0-9A-HJKMNP-TV-Z]{26}$ (Crockford base32). */
const ULID_RULE = Matches(/^[0-9A-HJKMNP-TV-Z]{26}$/, { message: 'must be a 26-char ULID' });

/**
 * S2 trust boundary: NO client field may carry tenant_id, store_id, amount,
 * currency, product snapshot, quote snapshot, order id or payment state.
 * Global ValidationPipe uses whitelist + forbidNonWhitelisted, so injected
 * trusted fields are rejected with 400 before the service is called.
 */
export class CreateCartDto {
  @IsEmail()
  @MaxLength(254)
  buyerEmail!: string;

  @ULID_RULE
  quoteId!: string;
}

export class AddCartItemDto {
  @ULID_RULE
  productId!: string;

  @IsInt()
  @Min(1)
  @Max(99)
  quantity!: number;

  /** Optimistic concurrency token from the current cart view. */
  @IsInt()
  @Min(1)
  expectedVersion!: number;
}

export class UpdateCartItemDto {
  @IsInt()
  @Min(1)
  @Max(99)
  quantity!: number;

  @IsInt()
  @Min(1)
  expectedVersion!: number;
}

export class CancelCartDto {
  @IsInt()
  @Min(1)
  expectedVersion!: number;
}

export type { CartItem, CartStatus, CartView, CheckoutInput };
