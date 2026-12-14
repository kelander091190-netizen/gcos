import type { Cart, CartProductSnapshot, CartQuoteSnapshot } from './cart.domain';

/** Injection tokens. Production adapters replace these ports without touching domain logic. */
export const CART_CATALOG = Symbol('CART_CATALOG');
export const CART_QUOTES = Symbol('CART_QUOTES');
export const CART_REPOSITORY = Symbol('CART_REPOSITORY');

export interface CartCatalogPort {
  findProduct(tenantId: string, productId: string): Promise<CartProductSnapshot | null>;
}

export interface CartQuotePort {
  findQuote(tenantId: string, quoteId: string): Promise<CartQuoteSnapshot | null>;
}

export interface CartRepositoryPort {
  findActiveByBuyer(tenantId: string, storeId: string, buyerRef: string): Promise<Cart | null>;
  findById(tenantId: string, cartId: string): Promise<Cart | null>;
  save(cart: Cart): Promise<Cart>;
  /** Atomic compare-and-set; 0 rows means a concurrent mutation won. */
  compareAndSave(cart: Cart, expectedVersion: number): Promise<Cart | null>;
}
