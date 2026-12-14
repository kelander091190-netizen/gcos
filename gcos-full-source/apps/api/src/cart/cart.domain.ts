/**
 * GCOS MVP-05 S2 — single-merchant cart domain (pure, dependency-free).
 *
 * TRUST MODEL
 *  - tenant_id, store_id, money, currency and product snapshots come ONLY from
 *    server-side ports (catalog / quote); client DTOs carry no trusted values.
 *  - A cart is single-merchant: every item must share the anchor store and the
 *    authenticated tenant. Cross-merchant mutation is rejected.
 *  - Quote is a 30-minute, single-product, immutable snapshot. It anchors the
 *    cart and must be active/unconsumed/unexpired at creation and at checkout
 *    input build time.
 *  - Optimistic concurrency: every mutation carries expectedVersion. A stale
 *    writer is rejected instead of silently overwriting a concurrent change.
 *
 * This file intentionally has NO imports so it can be executed directly by
 * the Node 22 type-stripping checker used in this authorization round.
 */

export type CartErrorCode =
  | 'CART_MERCHANT_MISMATCH'
  | 'CART_QUOTE_CONFLICT'
  | 'CART_VERSION_CONFLICT'
  | 'QUOTE_EXPIRED'
  | 'QUOTE_ALREADY_CONSUMED'
  | 'QUOTE_AMOUNT_MISMATCH'
  | 'PRICE_CHANGED'
  | 'NOT_FOUND'
  | 'VALIDATION_ERROR';

export type CartStatus = 'active' | 'checked_out' | 'cancelled';

export const CART_STATUSES: readonly CartStatus[] = ['active', 'checked_out', 'cancelled'];
export const CART_MIN_QUANTITY = 1;
export const CART_MAX_QUANTITY = 99;

/** Explicit state machine. Checkout hand-off is read-only in S2; only cancel is mutable. */
const TRANSITIONS: Record<CartStatus, readonly CartStatus[]> = {
  active: ['cancelled'],
  checked_out: [],
  cancelled: [],
};

const CURRENCY_RE = /^[A-Z]{3}$/;
const SAFE_MAX = Number.MAX_SAFE_INTEGER;

export interface CartProductSnapshot {
  productId: string;
  tenantId: string;
  storeId: string;
  name: string;
  description: string | null;
  status: string;
  type: string;
  amountMinor: number;
  pricingCurrency: string;
}

export interface CartQuoteSnapshot {
  quoteId: string;
  tenantId: string;
  productId: string;
  status: string;
  expiresAt: string;
  productAmountMinor: number;
  productNameSnapshot: string;
  productDescSnapshot: string | null;
  pricingCurrency: string;
  requestHash: string;
}

export interface CartItem {
  productId: string;
  tenantId: string;
  storeId: string;
  name: string;
  description: string | null;
  quantity: number;
  unitAmountMinor: number;
  pricingCurrency: string;
  addedAt: string;
  updatedAt: string;
  version: number;
}

export interface Cart {
  id: string;
  tenantId: string;
  storeId: string;
  buyerRef: string;
  quoteId: string;
  status: CartStatus;
  items: CartItem[];
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface CartView {
  cartId: string;
  tenantId: string;
  storeId: string;
  buyerRef: string;
  quoteId: string;
  status: CartStatus;
  items: CartItem[];
  subtotalMinor: number;
  pricingCurrency: string | null;
  checkoutReady: boolean;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface CheckoutInput {
  cartId: string;
  tenantId: string;
  storeId: string;
  buyerRef: string;
  quoteId: string;
  requestHash: string;
  items: Array<{
    productId: string;
    quantity: number;
    unitAmountMinor: number;
    pricingCurrency: string;
  }>;
  subtotalMinor: number;
  pricingCurrency: string;
  cartVersion: number;
  /** Explicitly NO orderId, NO amount from client, NO payment state. */
}

export class CartDomainError extends Error {
  code: CartErrorCode;

  constructor(code: CartErrorCode, message: string) {
    super(message);
    this.name = 'CartDomainError';
    this.code = code;
  }
}

function fail(code: CartErrorCode, message: string): never {
  throw new CartDomainError(code, message);
}

function assertSafePositiveInt(value: unknown, field: string): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < CART_MIN_QUANTITY) {
    fail('VALIDATION_ERROR', `${field} must be a safe positive integer`);
  }
  return value;
}

function assertMoney(value: unknown, field: string): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0 || value > SAFE_MAX) {
    fail('VALIDATION_ERROR', `${field} must be a safe non-negative integer`);
  }
  return value;
}

function assertCurrency(value: unknown, field: string): string {
  if (typeof value !== 'string' || !CURRENCY_RE.test(value)) {
    fail('VALIDATION_ERROR', `${field} must be 3 uppercase letters`);
  }
  return value;
}

function iso(now: Date): string {
  return now.toISOString();
}

/** Quote gates: missing / expired / consumed quotes can never anchor a new cart. */
export function assertQuoteUsable(quote: CartQuoteSnapshot, tenantId: string, now: Date): void {
  if (!quote || quote.tenantId !== tenantId) {
    fail('NOT_FOUND', 'Quote not found');
  }
  if (quote.status === 'consumed') {
    fail('QUOTE_ALREADY_CONSUMED', 'Consumed Quote cannot be used for a new cart transaction');
  }
  if (quote.status === 'expired' || quote.status === 'cancelled') {
    fail('QUOTE_EXPIRED', 'Quote is terminal');
  }
  if (quote.status !== 'active') {
    fail('QUOTE_EXPIRED', 'Quote is not active');
  }
  const expiresAt = Date.parse(quote.expiresAt);
  if (!Number.isFinite(expiresAt) || expiresAt <= now.getTime()) {
    fail('QUOTE_EXPIRED', 'Quote expired');
  }
  assertMoney(quote.productAmountMinor, 'quote.productAmountMinor');
  assertCurrency(quote.pricingCurrency, 'quote.pricingCurrency');
}

/** Product gates: tenant + store ownership and saleable status are server-owned. */
export function assertProductSaleable(
  product: CartProductSnapshot,
  tenantId: string,
  storeId: string | null,
): void {
  if (!product || product.tenantId !== tenantId) {
    fail('NOT_FOUND', 'Product not found');
  }
  if (storeId && product.storeId !== storeId) {
    fail('CART_MERCHANT_MISMATCH', 'Product belongs to a different merchant/store');
  }
  if (product.status !== 'active') {
    fail('VALIDATION_ERROR', 'CART_PRODUCT_NOT_SALEABLE');
  }
  assertMoney(product.amountMinor, 'product.amountMinor');
  assertCurrency(product.pricingCurrency, 'product.pricingCurrency');
}

export function assertCartVersion(cart: Cart, expectedVersion: number): void {
  assertSafePositiveInt(expectedVersion, 'expectedVersion');
  if (cart.version !== expectedVersion) {
    fail('CART_VERSION_CONFLICT', 'Cart was modified concurrently');
  }
}

export function assertCartMutable(cart: Cart): void {
  if (cart.status !== 'active') {
    fail('VALIDATION_ERROR', `Cart cannot be mutated in state ${cart.status}`);
  }
}

/**
 * Idempotent-create guard (founder-approved 2026-11-28, Q-03 = 15A §8 option A).
 * An existing active cart may be reused ONLY when it is anchored to the same
 * Quote. This prevents a new Quote's product/amount/expiry/status from being
 * composed into the old cart's view or checkoutReady flag. It does NOT touch
 * Quote Access credentials: token verification remains exclusively at the
 * final consumption gate (gcos_quote_order_finalize).
 */
export function assertSameQuoteAnchor(existing: Cart, quoteId: string): void {
  if (existing.quoteId !== quoteId) {
    fail(
      'CART_QUOTE_CONFLICT',
      'Active cart is anchored to a different Quote; create with the same Quote or cancel the cart',
    );
  }
}

function makeItem(product: CartProductSnapshot, now: Date, version = 1): CartItem {
  return {
    productId: product.productId,
    tenantId: product.tenantId,
    storeId: product.storeId,
    name: product.name,
    description: product.description,
    quantity: CART_MIN_QUANTITY,
    unitAmountMinor: product.amountMinor,
    pricingCurrency: product.pricingCurrency,
    addedAt: iso(now),
    updatedAt: iso(now),
    version,
  };
}

function assertQuoteAnchor(product: CartProductSnapshot, quote: CartQuoteSnapshot): void {
  if (product.productId !== quote.productId) {
    fail('VALIDATION_ERROR', 'CART_QUOTE_PRODUCT_MISMATCH');
  }
  if (product.amountMinor !== quote.productAmountMinor) {
    fail('QUOTE_AMOUNT_MISMATCH', 'Product amount differs from trusted Quote snapshot');
  }
  if (product.pricingCurrency !== quote.pricingCurrency) {
    fail('QUOTE_AMOUNT_MISMATCH', 'Product currency differs from trusted Quote snapshot');
  }
}

export interface CreateCartInput {
  id: string;
  tenantId: string;
  buyerRef: string;
  quote: CartQuoteSnapshot;
  product: CartProductSnapshot;
  now: Date;
}

/** Create a cart anchored by a valid Quote and its trusted product snapshot. */
export function createCart(input: CreateCartInput): Cart {
  assertQuoteUsable(input.quote, input.tenantId, input.now);
  assertProductSaleable(input.product, input.tenantId, null);
  assertQuoteAnchor(input.product, input.quote);
  const timestamp = iso(input.now);
  return {
    id: input.id,
    tenantId: input.tenantId,
    storeId: input.product.storeId,
    buyerRef: input.buyerRef,
    quoteId: input.quote.quoteId,
    status: 'active',
    items: [makeItem(input.product, input.now)],
    version: 1,
    createdAt: timestamp,
    updatedAt: timestamp,
  };
}

/** Add an item. Anonymous trusted amount fields cannot reach this function. */
export function addItem(
  cart: Cart,
  product: CartProductSnapshot,
  expectedVersion: number,
  now: Date,
  quote?: CartQuoteSnapshot,
): Cart {
  assertCartMutable(cart);
  assertCartVersion(cart, expectedVersion);
  assertProductSaleable(product, cart.tenantId, cart.storeId);
  if (quote && product.productId === quote.productId) assertQuoteAnchor(product, quote);

  const first = cart.items[0];
  if (first && product.pricingCurrency !== first.pricingCurrency) {
    fail('VALIDATION_ERROR', 'CART_CURRENCY_MISMATCH');
  }

  const items = cart.items.map((item) => ({ ...item }));
  const existing = items.find((item) => item.productId === product.productId);
  if (existing) {
    const quantity = existing.quantity + 1;
    if (quantity > CART_MAX_QUANTITY) {
      fail('VALIDATION_ERROR', 'CART_QUANTITY_LIMIT');
    }
    existing.quantity = quantity;
    existing.version += 1;
    existing.updatedAt = iso(now);
  } else {
    items.push(makeItem(product, now));
  }
  return { ...cart, items, version: cart.version + 1, updatedAt: iso(now) };
}

export function updateQuantity(
  cart: Cart,
  productId: string,
  quantity: number,
  expectedVersion: number,
  now: Date,
): Cart {
  assertCartMutable(cart);
  assertCartVersion(cart, expectedVersion);
  const nextQuantity = assertSafePositiveInt(quantity, 'quantity');
  if (nextQuantity > CART_MAX_QUANTITY) {
    fail('VALIDATION_ERROR', 'CART_QUANTITY_LIMIT');
  }
  let found = false;
  const items = cart.items.map((item) => {
    if (item.productId !== productId) return { ...item };
    found = true;
    return {
      ...item,
      quantity: nextQuantity,
      version: item.version + 1,
      updatedAt: iso(now),
    };
  });
  if (!found) fail('NOT_FOUND', 'Cart item not found');
  return { ...cart, items, version: cart.version + 1, updatedAt: iso(now) };
}

export function removeItem(
  cart: Cart,
  productId: string,
  expectedVersion: number,
  now: Date,
): Cart {
  assertCartMutable(cart);
  assertCartVersion(cart, expectedVersion);
  const items = cart.items.filter((item) => item.productId === productId);
  if (items.length === 0) fail('NOT_FOUND', 'Cart item not found');
  return {
    ...cart,
    items: cart.items.filter((item) => item.productId !== productId),
    version: cart.version + 1,
    updatedAt: iso(now),
  };
}

/** Explicit transition guard. Only active -> cancelled is available in S2. */
export function transitionStatus(
  cart: Cart,
  target: CartStatus,
  expectedVersion: number,
  now: Date,
): Cart {
  assertCartVersion(cart, expectedVersion);
  if (!TRANSITIONS[cart.status].includes(target)) {
    fail('VALIDATION_ERROR', `CART_STATE_TRANSITION_DENIED:${cart.status}->${target}`);
  }
  return { ...cart, status: target, version: cart.version + 1, updatedAt: iso(now) };
}

export function subtotalOf(cart: Cart): number {
  let total = 0;
  for (const item of cart.items) {
    total += item.unitAmountMinor * item.quantity;
    if (!Number.isSafeInteger(total) || total > SAFE_MAX) {
      fail('VALIDATION_ERROR', 'CART_AMOUNT_OVERFLOW');
    }
  }
  return total;
}

export function currencyOf(cart: Cart): string | null {
  return cart.items.length === 0 ? null : cart.items[0]!.pricingCurrency;
}

export function isCheckoutReady(cart: Cart, quote: CartQuoteSnapshot | null, now: Date): boolean {
  if (!quote || cart.status !== 'active') return false;
  try {
    assertQuoteUsable(quote, cart.tenantId, now);
  } catch {
    return false;
  }
  const anchor = cart.items.find((item) => item.productId === quote.productId);
  if (!anchor) return false;
  return (
    anchor.unitAmountMinor === quote.productAmountMinor &&
    anchor.pricingCurrency === quote.pricingCurrency
  );
}

export function toCartView(cart: Cart, quote: CartQuoteSnapshot | null, now: Date): CartView {
  return {
    cartId: cart.id,
    tenantId: cart.tenantId,
    storeId: cart.storeId,
    buyerRef: cart.buyerRef,
    quoteId: cart.quoteId,
    status: cart.status,
    items: cart.items.map((item) => ({ ...item })),
    subtotalMinor: subtotalOf(cart),
    pricingCurrency: currencyOf(cart),
    checkoutReady: isCheckoutReady(cart, quote, now),
    version: cart.version,
    createdAt: cart.createdAt,
    updatedAt: cart.updatedAt,
  };
}

/** Stable, read-only Checkout input. It never creates an order or starts payment. */
export function buildCheckoutInput(
  cart: Cart,
  quote: CartQuoteSnapshot | null,
  now: Date,
): CheckoutInput {
  if (!quote || quote.quoteId !== cart.quoteId) {
    fail('NOT_FOUND', 'Quote not found for cart');
  }
  if (!isCheckoutReady(cart, quote, now)) {
    fail('VALIDATION_ERROR', 'CART_NOT_CHECKOUT_READY');
  }
  const currency = currencyOf(cart);
  if (!currency) fail('VALIDATION_ERROR', 'CART_EMPTY');
  return {
    cartId: cart.id,
    tenantId: cart.tenantId,
    storeId: cart.storeId,
    buyerRef: cart.buyerRef,
    quoteId: quote.quoteId,
    requestHash: quote.requestHash,
    items: cart.items.map((item) => ({
      productId: item.productId,
      quantity: item.quantity,
      unitAmountMinor: item.unitAmountMinor,
      pricingCurrency: item.pricingCurrency,
    })),
    subtotalMinor: subtotalOf(cart),
    pricingCurrency: currency,
    cartVersion: cart.version,
  };
}
