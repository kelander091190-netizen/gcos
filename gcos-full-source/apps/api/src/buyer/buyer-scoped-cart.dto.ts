import { IsInt, Matches, Max, Min } from 'class-validator';
import type { CartView, CheckoutInput } from '../cart/cart.domain';
import type { BuyerCartAmounts } from './buyer-cart.dto';

/** ULID shape: ^[0-9A-HJKMNP-TV-Z]{26}$ (Crockford base32). */
export const ULID_RULE = Matches(/^[0-9A-HJKMNP-TV-Z]{26}$/, {
  message: 'must be a 26-char ULID',
});

/**
 * Buyer-scoped cart mutation bodies. Strict whitelist (global ValidationPipe
 * uses whitelist + forbidNonWhitelisted): tenant/store/amount/currency/order/
 * payment fields are rejected before the service is called. All trusted values
 * are resolved server-side from the cart anchor and the public store index.
 */
export class BuyerCartAddItemDto {
  @ULID_RULE
  productId!: string;

  @IsInt()
  @Min(1)
  @Max(99)
  quantity!: number;

  @IsInt()
  @Min(1)
  expectedVersion!: number;
}

export class BuyerCartUpdateQuantityDto {
  @IsInt()
  @Min(1)
  @Max(99)
  quantity!: number;

  @IsInt()
  @Min(1)
  expectedVersion!: number;
}

export class BuyerCartCancelDto {
  @IsInt()
  @Min(1)
  expectedVersion!: number;
}

/**
 * Read/mutation response. `cart` and `checkoutInput` come from the existing
 * CartService domain; `amounts` are the persisted Quote snapshot. Nothing is
 * recomputed in this module and nothing client-supplied is echoed as trusted.
 */
export interface BuyerScopedCartView {
  cart: CartView;
  /** null when the cart is not checkout-ready (e.g. cancelled/anchor removed). */
  checkoutInput: CheckoutInput | null;
  /** Persisted Quote fee snapshot; null when the Quote row is unavailable. */
  amounts: BuyerCartAmounts | null;
  /** Server-owned pricing currency from the Quote/cart, never from the client. */
  pricingCurrency: string | null;
  /** Server-resolved public store slug for the frozen checkout hand-off. */
  storeSlug: string | null;
  /** Product anchored by the persisted Quote, used only as a checkout link target. */
  anchorProductId: string | null;
  requestId: string;
}
