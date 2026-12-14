import { HttpException, Inject, Injectable } from '@nestjs/common';
import { isQuoteUlid } from '@gcos/shared';
import type { Pool } from 'pg';
import { normalizeEmail } from '../auth/crypto';
import type { AuthContext } from '../auth/session.guard';
import type { CartView } from '../cart/cart.domain';
import { CartService } from '../cart/cart.service';
import { apiError } from '../common/api-error';
import { DATABASE_POOL, withTenant } from '../db/database.module';
import type { BuyerCartAmounts } from './buyer-cart.dto';
import { BuyerDomainError } from './buyer.errors';
import type {
  BuyerCartAddItemDto,
  BuyerCartCancelDto,
  BuyerCartUpdateQuantityDto,
  BuyerScopedCartView,
} from './buyer-scoped-cart.dto';
import type { BuyerContext } from './buyer.types';

interface CartAnchorRow {
  id: string;
  tenant_id: string;
  store_id: string;
  buyer_ref: string;
  status: string;
  quote_id: string;
  slug: string;
}

interface QuoteAmountRow {
  product_id: string;
  product_amount_minor: string;
  buyer_platform_fee_minor: string;
  buyer_payable_total_minor: string;
  merchant_commission_minor: string;
  merchant_net_amount_minor: string;
  pricing_currency: string;
}

/**
 * Buyer-scoped Cart operations. Every trusted value (tenant, store, buyer
 * email, quote amounts) is resolved from server-side rows. The client sends
 * only productId/quantity/expectedVersion; money is never recomputed here —
 * CartService and the persisted Quote snapshot remain the only sources.
 */
@Injectable()
export class BuyerScopedCartService {
  constructor(
    @Inject(DATABASE_POOL) private readonly pool: Pool,
    private readonly carts: CartService,
  ) {}

  async get(cartId: string, buyer: BuyerContext, requestId: string): Promise<BuyerScopedCartView> {
    const anchor = await this.authorize(cartId, buyer, requestId);
    const auth = this.authContext(anchor, buyer);
    const cart = await this.carts.get(cartId, auth, requestId);
    return this.view(cart, anchor, buyer, requestId);
  }

  async add(
    cartId: string,
    dto: BuyerCartAddItemDto,
    buyer: BuyerContext,
    requestId: string,
  ): Promise<BuyerScopedCartView> {
    const anchor = await this.authorize(cartId, buyer, requestId);
    const auth = this.authContext(anchor, buyer);
    // Delivery entitlement is UNIQUE(order_id) and fulfillment reads rows[0].
    // Until that frozen semantic is changed per order_item, a buyer cart may
    // hold exactly one distinct product line. Quantity changes stay allowed.
    const current = await this.carts.get(cartId, auth, requestId);
    if (
      current.items.length > 0 &&
      !current.items.some((item) => item.productId === dto.productId)
    ) {
      throw new BuyerDomainError(
        'VALIDATION_ERROR',
        'CART_SINGLE_LINE_ONLY: one digital product per checkout',
      );
    }
    const cart = await this.carts.add(cartId, dto, auth, requestId);
    return this.view(cart, anchor, buyer, requestId);
  }

  async setQuantity(
    cartId: string,
    productId: string,
    dto: BuyerCartUpdateQuantityDto,
    buyer: BuyerContext,
    requestId: string,
  ): Promise<BuyerScopedCartView> {
    const anchor = await this.authorize(cartId, buyer, requestId);
    this.assertUlid(productId, 'productId');
    const cart = await this.carts.setQuantity(
      cartId,
      productId,
      dto,
      this.authContext(anchor, buyer),
      requestId,
    );
    return this.view(cart, anchor, buyer, requestId);
  }

  async remove(
    cartId: string,
    productId: string,
    expectedVersion: number,
    buyer: BuyerContext,
    requestId: string,
  ): Promise<BuyerScopedCartView> {
    const anchor = await this.authorize(cartId, buyer, requestId);
    this.assertUlid(productId, 'productId');
    const cart = await this.carts.remove(
      cartId,
      productId,
      expectedVersion,
      this.authContext(anchor, buyer),
      requestId,
    );
    return this.view(cart, anchor, buyer, requestId);
  }

  async cancel(
    cartId: string,
    dto: BuyerCartCancelDto,
    buyer: BuyerContext,
    requestId: string,
  ): Promise<BuyerScopedCartView> {
    const anchor = await this.authorize(cartId, buyer, requestId);
    const cart = await this.carts.cancel(cartId, dto, this.authContext(anchor, buyer), requestId);
    return this.view(cart, anchor, buyer, requestId);
  }

  /**
   * Resolve the cart anchor server-side and prove that it belongs to the
   * current buyer session's email and to a public store. Cross-tenant and
   * cross-buyer reads produce the same 404 (anti-enumeration).
   */
  private async authorize(
    cartId: string,
    buyer: BuyerContext,
    requestId: string,
  ): Promise<CartAnchorRow> {
    this.assertUlid(cartId, 'cartId');
    // P17-C: resolve the FORCE RLS tenant from a server-written anchor only.
    // The buyer session id is never accepted from the request body.
    const anchor = await this.pool.query<{ tenant_id: string }>(
      `SELECT tenant_id FROM public.buyer_cart_access
        WHERE cart_id = $1 AND buyer_session_id = $2`,
      [cartId, buyer.buyerSessionId],
    );
    const tenantId = anchor.rows[0]?.tenant_id;
    if (!tenantId) this.notFound(requestId);
    const found = await withTenant(this.pool, { tenantId }, async (client) =>
      client.query<CartAnchorRow>(
        `SELECT id, tenant_id, store_id, buyer_ref, status, quote_id
           FROM public.cart WHERE id = $1`,
        [cartId],
      ),
    );
    const row = found.rows[0];
    if (!row) this.notFound(requestId);

    const session = await this.pool.query<{ email: string | null }>(
      `SELECT email FROM buyer_session
        WHERE id = $1 AND revoked_at IS NULL AND expires_at > now() AND risk_state = 'active'`,
      [buyer.buyerSessionId],
    );
    const email = session.rows[0]?.email ?? null;
    if (!email || normalizeEmail(email) !== row.buyer_ref) this.notFound(requestId);

    const store = await this.pool.query<{ is_public: boolean; slug: string }>(
      `SELECT is_public, slug FROM public_store_index
        WHERE tenant_id = $1 AND store_id = $2 AND is_public = true`,
      [row.tenant_id, row.store_id],
    );
    if ((store.rowCount ?? 0) === 0) {
      throw new BuyerDomainError('ORDER_STORE_NOT_PUBLIC', 'Store is not public');
    }
    // Slug is server-resolved for the frozen checkout hand-off; never a client input.
    return { ...row, slug: store.rows[0]!.slug };
  }

  private assertUlid(value: string, field: string): void {
    if (!isQuoteUlid(value)) {
      throw new BuyerDomainError('VALIDATION_ERROR', `${field} must be a 26-char ULID`);
    }
  }

  private notFound(requestId: string): never {
    throw new HttpException(
      JSON.stringify(apiError('NOT_FOUND', 'Cart not found', requestId)),
      404,
    );
  }

  private authContext(row: CartAnchorRow, buyer: BuyerContext): AuthContext {
    if (!isQuoteUlid(row.tenant_id)) {
      throw new BuyerDomainError('VALIDATION_ERROR', 'Invalid tenant context');
    }
    // Merchant auth is never consulted; tenant comes only from the cart row.
    return {
      userId: buyer.buyerSessionId,
      tenantId: row.tenant_id,
      role: 'buyer',
      sessionId: buyer.buyerSessionId,
    };
  }

  private async view(
    cart: CartView,
    anchor: CartAnchorRow,
    buyer: BuyerContext,
    requestId: string,
  ): Promise<BuyerScopedCartView> {
    const auth = this.authContext(anchor, buyer);
    const money = await this.readQuoteMoney(auth.tenantId, anchor.quote_id);
    // CheckoutInput is built by the existing CartService domain, never here.
    // A non-checkout-ready cart (cancelled, anchor removed) is still readable.
    const checkoutInput = cart.checkoutReady
      ? await this.carts.checkoutInput(cart.cartId, auth, requestId)
      : null;
    return {
      cart,
      checkoutInput,
      amounts: money.amounts,
      pricingCurrency: money.pricingCurrency ?? cart.pricingCurrency,
      storeSlug: anchor.slug,
      anchorProductId: money.anchorProductId,
      requestId,
    };
  }

  /** Read-only Quote snapshot; no amount calculation or snapshot rewriting. */
  private async readQuoteMoney(
    tenantId: string,
    quoteId: string,
  ): Promise<{
    amounts: BuyerCartAmounts | null;
    pricingCurrency: string | null;
    anchorProductId: string | null;
  }> {
    const res = await this.pool.query<QuoteAmountRow>(
      `SELECT product_id, product_amount_minor, buyer_platform_fee_minor,
              buyer_payable_total_minor, merchant_commission_minor,
              merchant_net_amount_minor, pricing_currency
         FROM public.quote WHERE tenant_id = $1 AND id = $2`,
      [tenantId, quoteId],
    );
    const row = res.rows[0];
    if (!row) return { amounts: null, pricingCurrency: null, anchorProductId: null };
    return {
      anchorProductId: row.product_id,
      amounts: {
        productAmountMinor: row.product_amount_minor,
        buyerPlatformFeeMinor: row.buyer_platform_fee_minor,
        buyerPayableTotalMinor: row.buyer_payable_total_minor,
        merchantCommissionMinor: row.merchant_commission_minor,
        merchantNetAmountMinor: row.merchant_net_amount_minor,
      },
      pricingCurrency: row.pricing_currency,
    };
  }
}
