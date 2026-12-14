import { describe, beforeEach, expect, it } from 'vitest';
import type { AuthContext } from '../auth/session.guard';
import type { CartProductSnapshot, CartQuoteSnapshot } from './cart.domain';
import { InMemoryCartCatalog, InMemoryCartQuotes, InMemoryCartRepository } from './cart.memory';
import { CartService } from './cart.service';
import type { AddCartItemDto, CreateCartDto } from './cart.dto';

const TENANT_A = 'T'.repeat(26);
const TENANT_B = 'B'.repeat(26);
const STORE_A = 'S'.repeat(26);
const STORE_B = 'R'.repeat(26);
const PRODUCT_1 = 'P'.repeat(26);
const PRODUCT_2 = 'Q'.repeat(26);
const PRODUCT_3 = 'U'.repeat(26);
const PRODUCT_4 = 'V'.repeat(26);
const QUOTE_1 = 'W'.repeat(26);
const QUOTE_2 = 'X'.repeat(26);
const REQUEST_HASH = 'a'.repeat(64);

function product(overrides: Partial<CartProductSnapshot> = {}): CartProductSnapshot {
  return {
    productId: PRODUCT_1,
    tenantId: TENANT_A,
    storeId: STORE_A,
    name: 'Product 1',
    description: 'desc',
    status: 'active',
    type: 'digital',
    amountMinor: 1000,
    pricingCurrency: 'USD',
    ...overrides,
  };
}

function quote(overrides: Partial<CartQuoteSnapshot> = {}): CartQuoteSnapshot {
  return {
    quoteId: QUOTE_1,
    tenantId: TENANT_A,
    productId: PRODUCT_1,
    status: 'active',
    expiresAt: new Date(Date.now() + 30 * 60 * 1000).toISOString(),
    productAmountMinor: 1000,
    productNameSnapshot: 'Product 1',
    productDescSnapshot: 'desc',
    pricingCurrency: 'USD',
    requestHash: REQUEST_HASH,
    ...overrides,
  };
}

const authA: AuthContext = {
  userId: 'J'.repeat(26),
  tenantId: TENANT_A,
  role: 'OWNER',
  sessionId: 'K'.repeat(26),
};
const authB: AuthContext = { ...authA, tenantId: TENANT_B };

function codeOf(error: unknown): string {
  const response = (error as { getResponse(): string }).getResponse();
  return (JSON.parse(response) as { error: { code: string } }).error.code;
}

function statusOf(error: unknown): number {
  return (error as { getStatus(): number }).getStatus();
}

describe('MVP-05 S2 single-merchant cart', () => {
  let catalog: InMemoryCartCatalog;
  let quotes: InMemoryCartQuotes;
  let repository: InMemoryCartRepository;
  let service: CartService;

  beforeEach(() => {
    catalog = new InMemoryCartCatalog();
    quotes = new InMemoryCartQuotes();
    repository = new InMemoryCartRepository();
    service = new CartService(catalog, quotes, repository);
    catalog.seed(product());
    catalog.seed(product({ productId: PRODUCT_2, name: 'Product 2', amountMinor: 2500 }));
    catalog.seed(product({ productId: PRODUCT_3, storeId: STORE_B, name: 'Other merchant' }));
    catalog.seed(product({ productId: PRODUCT_4, status: 'draft', name: 'Draft product' }));
    catalog.seed(product({ tenantId: TENANT_B, productId: PRODUCT_2, storeId: STORE_B }));
    quotes.seed(quote());
    quotes.seed(quote({ quoteId: QUOTE_2, productId: PRODUCT_2, productAmountMinor: 2500 }));
  });

  const createDto: CreateCartDto = { buyerEmail: 'Buyer@Example.com', quoteId: QUOTE_1 };

  it('1. creates a cart for a buyer with a valid Quote', async () => {
    const view = await service.create(createDto, authA, 'req-1');
    expect(view.status).toBe('active');
    expect(view.tenantId).toBe(TENANT_A);
    expect(view.storeId).toBe(STORE_A);
    expect(view.buyerRef).toBe('buyer@example.com');
    expect(view.quoteId).toBe(QUOTE_1);
    expect(view.checkoutReady).toBe(true);
    expect(view.subtotalMinor).toBe(1000);
  });

  it('2. adds a valid same-merchant product', async () => {
    const cart = await service.create(createDto, authA, 'req-2');
    const view = await service.add(
      viewId(cart),
      { productId: PRODUCT_2, quantity: 1, expectedVersion: cart.version },
      authA,
      'req-2',
    );
    expect(view.items).toHaveLength(2);
    expect(view.subtotalMinor).toBe(3500);
  });

  it('3. updates quantity without changing trusted unit amount', async () => {
    const cart = await service.create(createDto, authA, 'req-3');
    const added = await service.add(
      viewId(cart),
      { productId: PRODUCT_2, quantity: 1, expectedVersion: cart.version },
      authA,
      'req-3',
    );
    const updated = await service.setQuantity(
      viewId(added),
      PRODUCT_2,
      { quantity: 3, expectedVersion: added.version },
      authA,
      'req-3',
    );
    expect(updated.items[1]!.quantity).toBe(3);
    expect(updated.items[1]!.unitAmountMinor).toBe(2500);
    expect(updated.subtotalMinor).toBe(8500);
  });

  it('4. removes an item', async () => {
    const cart = await service.create(createDto, authA, 'req-4');
    const added = await service.add(
      viewId(cart),
      { productId: PRODUCT_2, quantity: 1, expectedVersion: cart.version },
      authA,
      'req-4',
    );
    const removed = await service.remove(viewId(added), PRODUCT_2, added.version, authA, 'req-4');
    expect(removed.items.map((item) => item.productId)).toEqual([PRODUCT_1]);
    expect(removed.subtotalMinor).toBe(1000);
  });

  it('5. rejects a cross-merchant product', async () => {
    const cart = await service.create(createDto, authA, 'req-5');
    await expect(
      service.add(
        viewId(cart),
        { productId: PRODUCT_3, quantity: 1, expectedVersion: cart.version },
        authA,
        'req-5',
      ),
    ).rejects.toSatisfy((error: unknown) => codeOf(error) === 'CART_MERCHANT_MISMATCH');
  });

  it('6. rejects a missing product', async () => {
    const cart = await service.create(createDto, authA, 'req-6');
    await expect(
      service.add(
        viewId(cart),
        { productId: 'Z'.repeat(26), quantity: 1, expectedVersion: cart.version },
        authA,
        'req-6',
      ),
    ).rejects.toSatisfy((error: unknown) => codeOf(error) === 'NOT_FOUND');
  });

  it('7. rejects a non-saleable product', async () => {
    const cart = await service.create(createDto, authA, 'req-7');
    await expect(
      service.add(
        viewId(cart),
        { productId: PRODUCT_4, quantity: 1, expectedVersion: cart.version },
        authA,
        'req-7',
      ),
    ).rejects.toSatisfy((error: unknown) => codeOf(error) === 'VALIDATION_ERROR');
  });

  it('8. rejects a missing Quote at cart creation', async () => {
    await expect(
      service.create({ buyerEmail: 'buyer@example.com', quoteId: 'Z'.repeat(26) }, authA, 'req-8'),
    ).rejects.toSatisfy((error: unknown) => codeOf(error) === 'NOT_FOUND');
  });

  it('9. rejects an expired Quote', async () => {
    quotes.seed(quote({ quoteId: 'A'.repeat(26), status: 'expired' }));
    await expect(
      service.create({ buyerEmail: 'buyer@example.com', quoteId: 'A'.repeat(26) }, authA, 'req-9'),
    ).rejects.toSatisfy((error: unknown) => codeOf(error) === 'QUOTE_EXPIRED');
  });

  it('10. rejects a consumed Quote as new transaction input', async () => {
    quotes.seed(quote({ quoteId: 'C'.repeat(26), status: 'consumed' }));
    await expect(
      service.create({ buyerEmail: 'buyer@example.com', quoteId: 'C'.repeat(26) }, authA, 'req-10'),
    ).rejects.toSatisfy((error: unknown) => codeOf(error) === 'QUOTE_ALREADY_CONSUMED');
  });

  it('11. ignores a client-forged amount', async () => {
    const cart = await service.create(createDto, authA, 'req-11');
    const forged = {
      productId: PRODUCT_2,
      quantity: 1,
      expectedVersion: cart.version,
      amountMinor: 1,
      pricingCurrency: 'CNY',
    } as AddCartItemDto;
    const view = await service.add(viewId(cart), forged, authA, 'req-11');
    const item = view.items.find((entry) => entry.productId === PRODUCT_2)!;
    expect(item.unitAmountMinor).toBe(2500);
    expect(item.pricingCurrency).toBe('USD');
  });

  it('12. cannot mix a second merchant product into the same cart', async () => {
    const cart = await service.create(createDto, authA, 'req-12');
    const added = await service.add(
      viewId(cart),
      { productId: PRODUCT_2, quantity: 1, expectedVersion: cart.version },
      authA,
      'req-12',
    );
    await expect(
      service.add(
        viewId(added),
        { productId: PRODUCT_3, quantity: 1, expectedVersion: added.version },
        authA,
        'req-12',
      ),
    ).rejects.toSatisfy((error: unknown) => codeOf(error) === 'CART_MERCHANT_MISMATCH');
  });

  it('13. enforces tenant isolation', async () => {
    const cart = await service.create(createDto, authA, 'req-13');
    await expect(service.get(viewId(cart), authB, 'req-13')).rejects.toSatisfy(
      (error: unknown) => codeOf(error) === 'NOT_FOUND',
    );
  });

  it('14. does not lose data on concurrent modification', async () => {
    const cart = await service.create(createDto, authA, 'req-14');
    const dto: AddCartItemDto = {
      productId: PRODUCT_2,
      quantity: 1,
      expectedVersion: cart.version,
    };
    const results = await Promise.allSettled([
      service.add(viewId(cart), dto, authA, 'req-14'),
      service.add(viewId(cart), dto, authA, 'req-14'),
    ]);
    const fulfilled = results.filter((result) => result.status === 'fulfilled');
    const rejected = results.filter((result) => result.status === 'rejected');
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    if (rejected[0]?.status === 'rejected') {
      expect(codeOf(rejected[0].reason)).toBe('CART_VERSION_CONFLICT');
    }
    const finalView = await service.get(viewId(cart), authA, 'req-14');
    expect(finalView.items).toHaveLength(2);
    expect(finalView.subtotalMinor).toBe(3500);
  });

  it('15. builds stable checkout input without creating an order', async () => {
    const cart = await service.create(createDto, authA, 'req-15');
    // addItem intentionally adds exactly one unit; quantity is a separate
    // setQuantity operation. Set it to 2 before asserting the 6000 subtotal.
    const added = await service.add(
      viewId(cart),
      { productId: PRODUCT_2, quantity: 1, expectedVersion: cart.version },
      authA,
      'req-15',
    );
    const updated = await service.setQuantity(
      viewId(added),
      PRODUCT_2,
      { quantity: 2, expectedVersion: added.version },
      authA,
      'req-15',
    );
    const input = await service.checkoutInput(viewId(updated), authA, 'req-15');
    expect(input.cartId).toBe(updated.cartId);
    expect(input.quoteId).toBe(QUOTE_1);
    expect(input.requestHash).toBe(REQUEST_HASH);
    expect(input.subtotalMinor).toBe(6000);
    expect(input.items[1]!.quantity).toBe(2);
    expect(Object.keys(input).some((key) => key.includes('order'))).toBe(false);
  });

  // --- S2 idempotency correction (founder-approved 2026-11-28, Q-03) ---

  it('16. same buyer/store/Quote repeat create returns the same active cart', async () => {
    const first = await service.create(createDto, authA, 'req-16');
    const second = await service.create(
      { buyerEmail: 'BUYER@EXAMPLE.COM', quoteId: QUOTE_1 },
      authA,
      'req-16',
    );
    expect(second.cartId).toBe(first.cartId);
    expect(second.version).toBe(first.version);
    expect(second.quoteId).toBe(QUOTE_1);
    expect(second.items).toEqual(first.items);
    expect(second.subtotalMinor).toBe(first.subtotalMinor);
  });

  it('17. different Quote at create returns HTTP 409 CART_QUOTE_CONFLICT', async () => {
    await service.create(createDto, authA, 'req-17');
    let failure: unknown;
    try {
      await service.create({ buyerEmail: 'buyer@example.com', quoteId: QUOTE_2 }, authA, 'req-17');
    } catch (error) {
      failure = error;
    }
    expect(failure).toBeDefined();
    expect(codeOf(failure)).toBe('CART_QUOTE_CONFLICT');
    expect(statusOf(failure)).toBe(409);
  });

  it('18. Quote conflict does not change the original cart quoteId', async () => {
    const original = await service.create(createDto, authA, 'req-18');
    await expect(
      service.create({ buyerEmail: 'buyer@example.com', quoteId: QUOTE_2 }, authA, 'req-18'),
    ).rejects.toSatisfy((error: unknown) => codeOf(error) === 'CART_QUOTE_CONFLICT');
    const after = await service.get(viewId(original), authA, 'req-18');
    expect(after.quoteId).toBe(QUOTE_1);
    expect(after.version).toBe(original.version);
  });

  it('19. Quote conflict does not change original amounts or product snapshots', async () => {
    let original = await service.create(createDto, authA, 'req-19');
    original = await service.add(
      viewId(original),
      { productId: PRODUCT_2, quantity: 1, expectedVersion: original.version },
      authA,
      'req-19',
    );
    await expect(
      service.create({ buyerEmail: 'buyer@example.com', quoteId: QUOTE_2 }, authA, 'req-19'),
    ).rejects.toSatisfy((error: unknown) => codeOf(error) === 'CART_QUOTE_CONFLICT');
    const after = await service.get(viewId(original), authA, 'req-19');
    expect(after.items.map((item) => item.productId)).toEqual([PRODUCT_1, PRODUCT_2]);
    expect(after.items[0]!.unitAmountMinor).toBe(1000);
    expect(after.items[1]!.unitAmountMinor).toBe(2500);
    expect(after.items[0]!.name).toBe('Product 1');
    expect(after.items[1]!.name).toBe('Product 2');
    expect(after.subtotalMinor).toBe(3500);
    expect(after.version).toBe(original.version);
  });

  it('20. Quote conflict cannot mix new Quote state into old cart checkoutReady', async () => {
    const original = await service.create(createDto, authA, 'req-20');
    await expect(
      service.create({ buyerEmail: 'buyer@example.com', quoteId: QUOTE_2 }, authA, 'req-20'),
    ).rejects.toSatisfy((error: unknown) => codeOf(error) === 'CART_QUOTE_CONFLICT');
    const after = await service.get(viewId(original), authA, 'req-20');
    expect(after.quoteId).toBe(QUOTE_1);
    expect(after.checkoutReady).toBe(true);
    expect(after.subtotalMinor).toBe(1000);
    const input = await service.checkoutInput(viewId(original), authA, 'req-20');
    expect(input.quoteId).toBe(QUOTE_1);
    expect(input.requestHash).toBe(REQUEST_HASH);
    expect(input.subtotalMinor).toBe(1000);
  });

  it('21. same-Quote idempotency still works after a rejected conflicting create', async () => {
    const original = await service.create(createDto, authA, 'req-21');
    await expect(
      service.create({ buyerEmail: 'buyer@example.com', quoteId: QUOTE_2 }, authA, 'req-21'),
    ).rejects.toSatisfy((error: unknown) => codeOf(error) === 'CART_QUOTE_CONFLICT');
    const replay = await service.create(createDto, authA, 'req-21');
    expect(replay.cartId).toBe(original.cartId);
    expect(replay.quoteId).toBe(QUOTE_1);
    expect(replay.checkoutReady).toBe(true);
  });
});

function viewId(view: { cartId: string }): string {
  return view.cartId;
}
