import { Inject, Injectable } from '@nestjs/common';
import type { Pool } from 'pg';
import { normalizeEmail } from '../auth/crypto';
import type { AuthContext } from '../auth/session.guard';
import { CartService } from '../cart/cart.service';
import { DATABASE_POOL, withTenant } from '../db/database.module';
import { QuoteService } from '../quote/quote.service';
import { BuyerDomainError } from './buyer.errors';
import type { BuyerCartPrepareDto, BuyerCartPrepareView } from './buyer-cart.dto';
import type { BuyerContext } from './buyer.types';

/**
 * Server-owned terms identifier echoed back to the client so the frozen
 * BuyerCheckoutService can bind the same value into its request fingerprint.
 * It is NOT a client input and carries no legal meaning by itself.
 */
export const BUYER_CART_TERMS_VERSION = 'gcos-buyer-terms-v1';

export interface BuyerCartPrepareInput {
  readonly buyer: BuyerContext;
  readonly dto: BuyerCartPrepareDto;
}

interface PublicStoreRow {
  tenant_id: string;
  store_id: string;
  is_public: boolean;
}

/**
 * Buyer-scoped preparation for the frozen POST /buyer/checkout chain.
 * It composes existing trusted services (QuoteService, CartService) without
 * changing their semantics: no order, no payment intent and no money movement
 * is created here. Every tenant/store/product value is server-derived.
 */
@Injectable()
export class BuyerCartOrchestrationService {
  constructor(
    @Inject(DATABASE_POOL) private readonly pool: Pool,
    private readonly quotes: QuoteService,
    private readonly carts: CartService,
  ) {}

  async prepare(input: BuyerCartPrepareInput, requestId: string): Promise<BuyerCartPrepareView> {
    const dto = input.dto;
    const store = await this.resolvePublicStore(dto.storeSlug);
    const tenantId = store.tenant_id;
    const storeId = store.store_id;
    const email = normalizeEmail(dto.buyerEmail);

    // The frozen checkout consumes the email stored on the buyer session.
    // Reject a mismatch here so the browser never receives a Quote it cannot use.
    await this.assertSessionEmail(input.buyer.buyerSessionId, email);
    await this.assertProductPublished(tenantId, storeId, dto.productId);

    // Server-derived principal: buyer session id is a ULID and is never taken
    // from the request body. Merchant identity is deliberately not involved.
    const auth: AuthContext = {
      userId: input.buyer.buyerSessionId,
      tenantId,
      role: 'buyer',
      sessionId: input.buyer.buyerSessionId,
    };

    const quote = await this.quotes.createQuote(
      {
        productId: dto.productId,
        idempotencyKey: dto.idempotencyKey,
        regionCode: dto.regionCode,
      },
      auth,
      requestId,
    );

    // A Quote credential is non-recoverable. Same-key replay must not be
    // disguised as a fresh preparation; the browser must re-confirm with a
    // new idempotency key instead.
    if (!('accessToken' in quote) || quote.credentialDelivered !== true) {
      throw new BuyerDomainError(
        'CHECKOUT_IDEMPOTENCY_CONFLICT',
        'Quote credential was already delivered; please re-confirm the order',
      );
    }

    const cart = await this.carts.create(
      { buyerEmail: email, quoteId: quote.quoteId },
      auth,
      requestId,
    );
    // P17-C: cart is FORCE RLS tenant-scoped, but a guest Buyer Session has no
    // tenant. Persist a narrow server-side anchor so later reads can resolve
    // the tenant from (cart_id, buyer_session_id) and then use withTenant().
    await this.pool.query(
      `INSERT INTO public.buyer_cart_access
         (cart_id, tenant_id, buyer_session_id)
       VALUES ($1, $2, $3)
       ON CONFLICT (cart_id) DO UPDATE
         SET tenant_id = EXCLUDED.tenant_id,
             buyer_session_id = EXCLUDED.buyer_session_id`,
      [cart.cartId, tenantId, input.buyer.buyerSessionId],
    );
    const checkoutInput = await this.carts.checkoutInput(cart.cartId, auth, requestId);

    if (
      checkoutInput.tenantId !== tenantId ||
      checkoutInput.storeId !== storeId ||
      checkoutInput.quoteId !== quote.quoteId
    ) {
      throw new BuyerDomainError(
        'CART_MERCHANT_MISMATCH',
        'Cart context does not match the resolved public store',
      );
    }

    return {
      cartId: cart.cartId,
      quoteId: quote.quoteId,
      cartVersion: checkoutInput.cartVersion,
      // Plaintext Quote credential: returned only here, never logged or echoed
      // into a URL, query string or downstream service.
      accessToken: quote.accessToken,
      credentialDelivered: true,
      termsVersion: BUYER_CART_TERMS_VERSION,
      regionCode: dto.regionCode,
      checkoutInput,
      amounts: quote.amounts,
      pricingCurrency: quote.pricingCurrency,
      expiresAt: quote.expiresAt,
      requestId,
    };
  }

  private async resolvePublicStore(slug: string): Promise<PublicStoreRow> {
    const lookup = await this.pool.query<PublicStoreRow>(
      `SELECT tenant_id, store_id, is_public FROM public_store_index WHERE slug = $1`,
      [slug],
    );
    const row = lookup.rows[0];
    if (!row || !row.is_public) {
      throw new BuyerDomainError('ORDER_STORE_NOT_PUBLIC', 'Store is not public');
    }
    const active = await this.pool.query<{ active: boolean }>(
      `SELECT gcos_tenant_is_active($1) AS active`,
      [row.tenant_id],
    );
    if (!active.rows[0]?.active) {
      throw new BuyerDomainError('MERCHANT_SUSPENDED', 'Store is not accepting orders');
    }
    return row;
  }

  private async assertSessionEmail(sessionId: string, expectedEmail: string): Promise<void> {
    const res = await this.pool.query<{ email: string | null }>(
      `SELECT email FROM buyer_session
        WHERE id = $1 AND revoked_at IS NULL AND expires_at > now() AND risk_state = 'active'`,
      [sessionId],
    );
    const email = res.rows[0]?.email ?? null;
    if (!email || normalizeEmail(email) !== expectedEmail) {
      throw new BuyerDomainError(
        'CHECKOUT_ATTEMPT_INVALID',
        'Buyer session has no matching trusted email',
      );
    }
  }

  private async assertProductPublished(
    tenantId: string,
    storeId: string,
    productId: string,
  ): Promise<void> {
    await withTenant(this.pool, { tenantId }, async (client) => {
      const res = await client.query(
        `SELECT id FROM product
          WHERE id = $1 AND tenant_id = $2 AND store_id = $3
            AND status = 'active' AND type = 'digital' AND archived_at IS NULL`,
        [productId, tenantId, storeId],
      );
      if ((res.rowCount ?? 0) === 0) {
        throw new BuyerDomainError('ORDER_PRODUCT_NOT_PUBLISHED', 'Product is not available');
      }
    });
  }
}
