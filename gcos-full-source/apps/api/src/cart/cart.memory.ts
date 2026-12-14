import type { Cart, CartProductSnapshot, CartQuoteSnapshot } from './cart.domain';
import type { CartCatalogPort, CartQuotePort, CartRepositoryPort } from './cart.ports';

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

/**
 * NON-PERSISTENT reference adapters. They implement the real port contracts and
 * real state transitions; they are NOT a fake success API and MUST be replaced
 * by RLS-scoped database adapters before production use.
 */
export class InMemoryCartCatalog implements CartCatalogPort {
  private readonly products = new Map<string, CartProductSnapshot>();

  seed(product: CartProductSnapshot): void {
    this.products.set(`${product.tenantId}:${product.productId}`, clone(product));
  }

  async findProduct(tenantId: string, productId: string): Promise<CartProductSnapshot | null> {
    const found = this.products.get(`${tenantId}:${productId}`);
    return found ? clone(found) : null;
  }
}

export class InMemoryCartQuotes implements CartQuotePort {
  private readonly quotes = new Map<string, CartQuoteSnapshot>();

  seed(quote: CartQuoteSnapshot): void {
    this.quotes.set(`${quote.tenantId}:${quote.quoteId}`, clone(quote));
  }

  async findQuote(tenantId: string, quoteId: string): Promise<CartQuoteSnapshot | null> {
    const found = this.quotes.get(`${tenantId}:${quoteId}`);
    return found ? clone(found) : null;
  }
}

export class InMemoryCartRepository implements CartRepositoryPort {
  private readonly carts = new Map<string, Cart>();

  async findActiveByBuyer(
    tenantId: string,
    storeId: string,
    buyerRef: string,
  ): Promise<Cart | null> {
    for (const cart of this.carts.values()) {
      if (
        cart.tenantId === tenantId &&
        cart.storeId === storeId &&
        cart.buyerRef === buyerRef &&
        cart.status === 'active'
      ) {
        return clone(cart);
      }
    }
    return null;
  }

  async findById(tenantId: string, cartId: string): Promise<Cart | null> {
    const found = this.carts.get(`${tenantId}:${cartId}`);
    return found ? clone(found) : null;
  }

  async save(cart: Cart): Promise<Cart> {
    const stored = clone(cart);
    this.carts.set(`${stored.tenantId}:${stored.id}`, stored);
    return clone(stored);
  }

  async compareAndSave(cart: Cart, expectedVersion: number): Promise<Cart | null> {
    const key = `${cart.tenantId}:${cart.id}`;
    const current = this.carts.get(key);
    if (!current || current.version !== expectedVersion) return null;
    const stored = clone(cart);
    this.carts.set(key, stored);
    return clone(stored);
  }
}
