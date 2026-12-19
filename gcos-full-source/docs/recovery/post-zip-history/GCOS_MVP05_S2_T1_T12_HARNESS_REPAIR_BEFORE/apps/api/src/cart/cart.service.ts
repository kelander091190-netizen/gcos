import { HttpException, Inject, Injectable } from '@nestjs/common';
import { isQuoteUlid, newUlid } from '@gcos/shared';
import { apiError, type ApiErrorCode } from '../common/api-error';
import type { AuthContext } from '../auth/session.guard';
import {
  CartDomainError,
  addItem,
  assertSameQuoteAnchor,
  buildCheckoutInput,
  createCart,
  removeItem,
  toCartView,
  transitionStatus,
  updateQuantity,
  type Cart,
  type CartQuoteSnapshot,
  type CartView,
  type CheckoutInput,
} from './cart.domain';
import {
  CART_CATALOG,
  CART_QUOTES,
  CART_REPOSITORY,
  type CartCatalogPort,
  type CartQuotePort,
  type CartRepositoryPort,
} from './cart.ports';
import type {
  AddCartItemDto,
  CancelCartDto,
  CreateCartDto,
  UpdateCartItemDto,
} from './cart.dto';

/**
 * API-local HTTP status mapping. Existing codes keep their frozen statuses;
 * CART_QUOTE_CONFLICT is the only addition (founder-approved 2026-11-28).
 */
function httpStatusFor(code: ApiErrorCode): number {
  switch (code) {
    case 'NOT_FOUND':
      return 404;
    case 'CART_MERCHANT_MISMATCH':
    case 'CART_QUOTE_CONFLICT':
    case 'CART_VERSION_CONFLICT':
    case 'PRICE_CHANGED':
      return 409;
    case 'QUOTE_EXPIRED':
    case 'QUOTE_ALREADY_CONSUMED':
    case 'QUOTE_AMOUNT_MISMATCH':
      return 422;
    default:
      return 400;
  }
}

/**
 * S2 cart application service.
 *
 * Tenant is taken ONLY from SessionGuard AuthContext. Product and Quote data
 * come ONLY from server-side ports. No client field can carry money, currency,
 * tenant, store, order id or payment state.
 */
@Injectable()
export class CartService {
  constructor(
    @Inject(CART_CATALOG) private readonly catalog: CartCatalogPort,
    @Inject(CART_QUOTES) private readonly quotes: CartQuotePort,
    @Inject(CART_REPOSITORY) private readonly repository: CartRepositoryPort,
  ) {}

  private domainException(error: CartDomainError, requestId: string): HttpException {
    const code = error.code as ApiErrorCode;
    return new HttpException(
      JSON.stringify(apiError(code, error.message, requestId)),
      httpStatusFor(code),
    );
  }

  private async run<T>(work: () => Promise<T>, requestId: string): Promise<T> {
    try {
      return await work();
    } catch (error) {
      if (error instanceof CartDomainError) throw this.domainException(error, requestId);
      throw error;
    }
  }

  private async loadCart(tenantId: string, cartId: string, requestId: string): Promise<Cart> {
    const cart = await this.repository.findById(tenantId, cartId);
    if (!cart) {
      throw new HttpException(
        JSON.stringify(apiError('NOT_FOUND', 'Cart not found', requestId)),
        404,
      );
    }
    return cart;
  }

  private fail(code: ApiErrorCode, message: string, requestId: string): never {
    throw new HttpException(
      JSON.stringify(apiError(code, message, requestId)),
      httpStatusFor(code),
    );
  }

  async create(dto: CreateCartDto, auth: AuthContext, requestId: string): Promise<CartView> {
    return this.run(async () => {
      if (!isQuoteUlid(auth.tenantId)) this.fail('VALIDATION_ERROR', 'Invalid tenant context', requestId);
      const buyerRef = dto.buyerEmail.trim().toLowerCase();
      const quote = await this.quotes.findQuote(auth.tenantId, dto.quoteId);
      if (!quote) this.fail('NOT_FOUND', 'Quote not found', requestId);
      const product = await this.catalog.findProduct(auth.tenantId, quote.productId);
      if (!product) this.fail('NOT_FOUND', 'Product not found', requestId);

      const existing = await this.repository.findActiveByBuyer(
        auth.tenantId,
        product.storeId,
        buyerRef,
      );
      // Q-03 (founder-approved 2026-11-28): an active cart may only be reused
      // for the SAME Quote. A different Quote must never be composed into the
      // old cart's view/checkoutReady, and must never silently replace it.
      if (existing) {
        assertSameQuoteAnchor(existing, dto.quoteId);
        return toCartView(existing, quote, new Date());
      }

      const cart = createCart({
        id: newUlid(),
        tenantId: auth.tenantId,
        buyerRef,
        quote,
        product,
        now: new Date(),
      });
      const saved = await this.repository.save(cart);
      return toCartView(saved, quote, new Date());
    }, requestId);
  }

  async get(cartId: string, auth: AuthContext, requestId: string): Promise<CartView> {
    return this.run(async () => {
      const cart = await this.loadCart(auth.tenantId, cartId, requestId);
      const quote = await this.quotes.findQuote(auth.tenantId, cart.quoteId);
      return toCartView(cart, quote, new Date());
    }, requestId);
  }

  async add(
    cartId: string,
    dto: AddCartItemDto,
    auth: AuthContext,
    requestId: string,
  ): Promise<CartView> {
    return this.run(async () => {
      const cart = await this.loadCart(auth.tenantId, cartId, requestId);
      const quote = await this.quotes.findQuote(auth.tenantId, cart.quoteId);
      if (!quote) this.fail('NOT_FOUND', 'Quote not found', requestId);
      const product = await this.catalog.findProduct(auth.tenantId, dto.productId);
      if (!product) this.fail('NOT_FOUND', 'Product not found', requestId);

      const next = addItem(cart, product, dto.expectedVersion, new Date(), quote);
      const saved = await this.repository.compareAndSave(next, dto.expectedVersion);
      if (!saved) this.fail('CART_VERSION_CONFLICT', 'Cart was modified concurrently', requestId);
      return toCartView(saved, quote, new Date());
    }, requestId);
  }

  async setQuantity(
    cartId: string,
    productId: string,
    dto: UpdateCartItemDto,
    auth: AuthContext,
    requestId: string,
  ): Promise<CartView> {
    return this.run(async () => {
      const cart = await this.loadCart(auth.tenantId, cartId, requestId);
      const quote = await this.quotes.findQuote(auth.tenantId, cart.quoteId);
      const next = updateQuantity(
        cart,
        productId,
        dto.quantity,
        dto.expectedVersion,
        new Date(),
      );
      const saved = await this.repository.compareAndSave(next, dto.expectedVersion);
      if (!saved) this.fail('CART_VERSION_CONFLICT', 'Cart was modified concurrently', requestId);
      return toCartView(saved, quote, new Date());
    }, requestId);
  }

  async remove(
    cartId: string,
    productId: string,
    expectedVersion: number,
    auth: AuthContext,
    requestId: string,
  ): Promise<CartView> {
    return this.run(async () => {
      const cart = await this.loadCart(auth.tenantId, cartId, requestId);
      const quote = await this.quotes.findQuote(auth.tenantId, cart.quoteId);
      const next = removeItem(cart, productId, expectedVersion, new Date());
      const saved = await this.repository.compareAndSave(next, expectedVersion);
      if (!saved) this.fail('CART_VERSION_CONFLICT', 'Cart was modified concurrently', requestId);
      return toCartView(saved, quote, new Date());
    }, requestId);
  }

  async cancel(
    cartId: string,
    dto: CancelCartDto,
    auth: AuthContext,
    requestId: string,
  ): Promise<CartView> {
    return this.run(async () => {
      const cart = await this.loadCart(auth.tenantId, cartId, requestId);
      const quote = await this.quotes.findQuote(auth.tenantId, cart.quoteId);
      const next = transitionStatus(cart, 'cancelled', dto.expectedVersion, new Date());
      const saved = await this.repository.compareAndSave(next, dto.expectedVersion);
      if (!saved) this.fail('CART_VERSION_CONFLICT', 'Cart was modified concurrently', requestId);
      return toCartView(saved, quote, new Date());
    }, requestId);
  }

  /** Read-only hand-off for a future Checkout service. Creates NO order. */
  async checkoutInput(
    cartId: string,
    auth: AuthContext,
    requestId: string,
  ): Promise<CheckoutInput> {
    return this.run(async () => {
      const cart = await this.loadCart(auth.tenantId, cartId, requestId);
      const quote: CartQuoteSnapshot | null = await this.quotes.findQuote(
        auth.tenantId,
        cart.quoteId,
      );
      return buildCheckoutInput(cart, quote, new Date());
    }, requestId);
  }
}
