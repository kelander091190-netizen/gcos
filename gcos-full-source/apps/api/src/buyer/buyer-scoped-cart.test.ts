import { HttpException, ValidationPipe } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Pool } from 'pg';
import { hashToken } from '../auth/crypto';
import type { AuthContext } from '../auth/session.guard';
import type { CartQuoteSnapshot, CartProductSnapshot } from '../cart/cart.domain';
import {
  InMemoryCartCatalog,
  InMemoryCartQuotes,
  InMemoryCartRepository,
} from '../cart/cart.memory';
import { CartService } from '../cart/cart.service';
import { BUYER_CSRF_COOKIE } from './buyer.constants';
import { BuyerCsrfGuard } from './buyer-csrf.guard';
import type { BuyerContext } from './buyer.types';
import { BuyerCookieService } from './buyer-cookie.service';
import { BuyerScopedCartController } from './buyer-scoped-cart.controller';
import { BuyerCartAddItemDto, BuyerCartUpdateQuantityDto } from './buyer-scoped-cart.dto';
import { BuyerScopedCartService } from './buyer-scoped-cart.service';

const TENANT = '01J00000000000000000000003';
const STORE = '01J00000000000000000000004';
const PRODUCT = '01J00000000000000000000005';
const QUOTE = '01J00000000000000000000006';
const SECOND_PRODUCT = '01J00000000000000000000008';
const SESSION = '01J00000000000000000000001';
const BUYER_EMAIL = 'buyer@example.com';
const REQUEST_HASH = 'a'.repeat(64);

const buyer: BuyerContext = {
  buyerSessionId: SESSION,
  buyerRef: 'guest_01J00000000000000000000002',
  appUserId: null,
  emailVerified: false,
  riskState: 'active',
  csrfHash: 'a'.repeat(64),
};

const auth: AuthContext = {
  userId: SESSION,
  tenantId: TENANT,
  role: 'buyer',
  sessionId: SESSION,
};

function product(overrides: Partial<CartProductSnapshot> = {}): CartProductSnapshot {
  return {
    productId: PRODUCT,
    tenantId: TENANT,
    storeId: STORE,
    name: '数字商品',
    description: 'desc',
    status: 'active',
    type: 'digital',
    amountMinor: 1000,
    pricingCurrency: 'USD',
    ...overrides,
  };
}

function quote(): CartQuoteSnapshot {
  return {
    quoteId: QUOTE,
    tenantId: TENANT,
    productId: PRODUCT,
    status: 'active',
    expiresAt: new Date(Date.now() + 30 * 60 * 1000).toISOString(),
    productAmountMinor: 1000,
    productNameSnapshot: '数字商品',
    productDescSnapshot: 'desc',
    pricingCurrency: 'USD',
    requestHash: REQUEST_HASH,
  };
}

interface PoolOptions {
  email?: string | null;
  cartBuyer?: string;
  cartTenant?: string;
  isPublic?: boolean;
}

function makePool(options: PoolOptions = {}): Pool {
  const cartRow = {
    id: '01J00000000000000000000007',
    tenant_id: options.cartTenant ?? TENANT,
    store_id: STORE,
    buyer_ref: options.cartBuyer ?? BUYER_EMAIL,
    status: 'active',
    quote_id: QUOTE,
  };
  const query = vi.fn(async (sql: string) => {
    if (/^(BEGIN|COMMIT|ROLLBACK)$/.test(sql.trim()) || sql.includes('set_config')) {
      return { rows: [], rowCount: 0 };
    }
    if (sql.includes('FROM public.buyer_cart_access')) {
      return { rows: [{ tenant_id: options.cartTenant ?? TENANT }], rowCount: 1 };
    }
    if (sql.includes('FROM public.cart')) return { rows: [cartRow], rowCount: 1 };
    if (sql.includes('FROM buyer_session')) {
      return { rows: [{ email: options.email === undefined ? BUYER_EMAIL : options.email }] };
    }
    if (sql.includes('FROM public_store_index')) {
      return options.isPublic === false
        ? { rows: [], rowCount: 0 }
        : { rows: [{ is_public: true, slug: 'my-store' }], rowCount: 1 };
    }
    if (sql.includes('FROM public.quote')) {
      return {
        rows: [
          {
            product_id: PRODUCT,
            product_amount_minor: '1000',
            buyer_platform_fee_minor: '50',
            buyer_payable_total_minor: '1050',
            merchant_commission_minor: '10',
            merchant_net_amount_minor: '990',
            pricing_currency: 'USD',
          },
        ],
        rowCount: 1,
      };
    }
    throw new Error(`unexpected SQL: ${sql}`);
  });
  const client = {
    query,
    release: vi.fn(),
  };
  return {
    query,
    connect: vi.fn(async () => client as never),
  } as unknown as Pool;
}

function statusOf(error: unknown): number {
  return (error as { getStatus(): number }).getStatus();
}

async function seeded() {
  const catalog = new InMemoryCartCatalog();
  const quotes = new InMemoryCartQuotes();
  const repository = new InMemoryCartRepository();
  const carts = new CartService(catalog, quotes, repository);
  catalog.seed(product());
  catalog.seed(product({ productId: SECOND_PRODUCT, name: '第二件商品', amountMinor: 2000 }));
  quotes.seed(quote());
  const created = await carts.create({ buyerEmail: BUYER_EMAIL, quoteId: QUOTE }, auth, 'req-1');
  return { carts, created };
}

describe('buyer-scoped cart service security', () => {
  it('rejects a cart owned by another buyer email (404, no CartService call)', async () => {
    const { carts, created } = await seeded();
    const spy = vi.spyOn(carts, 'get');
    const service = new BuyerScopedCartService(makePool({ cartBuyer: 'other@example.com' }), carts);
    const error = await service.get(created.cartId, buyer, 'req-1').catch((e: unknown) => e);
    expect(statusOf(error)).toBe(404);
    expect(spy).not.toHaveBeenCalled();
  });

  it('rejects a cart whose store is not in the resolved public store (cross-tenant)', async () => {
    const { carts, created } = await seeded();
    const service = new BuyerScopedCartService(
      makePool({ isPublic: false, cartTenant: '01J00000000000000000000009' }),
      carts,
    );
    const error = await service.get(created.cartId, buyer, 'req-1').catch((e: unknown) => e);
    expect(error).toMatchObject({ code: 'ORDER_STORE_NOT_PUBLIC' });
  });

  it('derives tenant from the cart row and exposes only server-owned amounts', async () => {
    const { carts, created } = await seeded();
    const service = new BuyerScopedCartService(makePool(), carts);
    const view = await service.get(created.cartId, buyer, 'req-1');
    expect(view.checkoutInput).toMatchObject({ tenantId: TENANT, cartId: created.cartId });
    expect(view.amounts).toMatchObject({
      productAmountMinor: '1000',
      buyerPlatformFeeMinor: '50',
      buyerPayableTotalMinor: '1050',
    });
    expect(view.pricingCurrency).toBe('USD');
    expect(view.storeSlug).toBe('my-store');
    expect(view.anchorProductId).toBe(PRODUCT);
  });

  it('rejects a stale expectedVersion (optimistic lock) without mutating the cart', async () => {
    const { carts, created } = await seeded();
    const service = new BuyerScopedCartService(makePool(), carts);
    const error = await service
      .setQuantity(created.cartId, PRODUCT, { quantity: 2, expectedVersion: 999 }, buyer, 'req-1')
      .catch((e: unknown) => e);
    expect(statusOf(error)).toBe(409);
    const after = await service.get(created.cartId, buyer, 'req-1');
    expect(after.cart.items[0]!.quantity).toBe(1);
  });

  it('rejects mutations on a cancelled cart (terminal state)', async () => {
    const { carts, created } = await seeded();
    const service = new BuyerScopedCartService(makePool(), carts);
    const cancelled = await service.cancel(created.cartId, { expectedVersion: 1 }, buyer, 'req-1');
    expect(cancelled.cart.status).toBe('cancelled');
    expect(cancelled.checkoutInput).toBeNull();

    const secondCancel = await service
      .cancel(created.cartId, { expectedVersion: cancelled.cart.version }, buyer, 'req-1')
      .catch((e: unknown) => e);
    expect(statusOf(secondCancel)).toBe(400);
    const mutation = await service
      .setQuantity(
        created.cartId,
        PRODUCT,
        { quantity: 2, expectedVersion: cancelled.cart.version },
        buyer,
        'req-1',
      )
      .catch((e: unknown) => e);
    expect(statusOf(mutation)).toBe(400);
  });

  it('rejects a second distinct product line (entitlement is per-order UNIQUE)', async () => {
    const { carts, created } = await seeded();
    const service = new BuyerScopedCartService(makePool(), carts);
    const rejected = await service
      .add(
        created.cartId,
        { productId: SECOND_PRODUCT, quantity: 1, expectedVersion: 1 },
        buyer,
        'req-1',
      )
      .catch((e: unknown) => e);
    expect(rejected).toMatchObject({ code: 'VALIDATION_ERROR' });
    expect(String((rejected as Error).message)).toContain('CART_SINGLE_LINE_ONLY');
    const after = await service.get(created.cartId, buyer, 'req-1');
    expect(after.cart.items).toHaveLength(1);
    expect(after.cart.items[0]!.productId).toBe(PRODUCT);

    const sameProduct = await service.add(
      created.cartId,
      { productId: PRODUCT, quantity: 1, expectedVersion: 1 },
      buyer,
      'req-1',
    );
    expect(sameProduct.cart.items[0]!.quantity).toBe(2);
  });

  it('rejects an unknown second product before the catalog lookup', async () => {
    const { carts, created } = await seeded();
    const service = new BuyerScopedCartService(makePool({ cartBuyer: BUYER_EMAIL }), carts);
    const error = await service
      .add(
        created.cartId,
        {
          productId: '01J00000000000000000000009',
          quantity: 1,
          expectedVersion: 1,
        },
        buyer,
        'req-1',
      )
      .catch((e: unknown) => e);
    // The single-line guard fires before the catalog lookup.
    expect(error).toMatchObject({ code: 'VALIDATION_ERROR' });
  });
});

describe('buyer-scoped cart DTO / controller gates', () => {
  const pipe = new ValidationPipe({
    whitelist: true,
    transform: true,
    forbidNonWhitelisted: true,
  });

  beforeEach(() => vi.restoreAllMocks());

  it('rejects injected trusted fields and non-integer/out-of-range quantities', async () => {
    const base = { productId: PRODUCT, quantity: 2, expectedVersion: 1 };
    await expect(
      pipe.transform(
        plainToInstance(BuyerCartAddItemDto, {
          ...base,
          tenantId: TENANT,
          amountMinor: 1,
          storeId: STORE,
          orderId: 'o',
          paymentIntentId: 'p',
        }),
        { type: 'body', metatype: BuyerCartAddItemDto },
      ),
    ).rejects.toBeDefined();
    for (const quantity of [0, 100, 1.5, -1, '2']) {
      await expect(
        pipe.transform(plainToInstance(BuyerCartUpdateQuantityDto, { ...base, quantity }), {
          type: 'body',
          metatype: BuyerCartUpdateQuantityDto,
        }),
      ).rejects.toBeDefined();
    }
    await expect(
      pipe.transform(plainToInstance(BuyerCartAddItemDto, base), {
        type: 'body',
        metatype: BuyerCartAddItemDto,
      }),
    ).resolves.toMatchObject({ productId: PRODUCT, quantity: 2 });
  });

  it('requires a buyer session on every route', async () => {
    const service = {
      get: vi.fn(),
      add: vi.fn(),
      setQuantity: vi.fn(),
      remove: vi.fn(),
      cancel: vi.fn(),
    };
    const recovery = { recover: vi.fn(), claim: vi.fn() };
    const controller = new BuyerScopedCartController(service as never, recovery as never);
    const req = { requestId: 'req-1', buyer: undefined } as never;
    const dto = { productId: PRODUCT, quantity: 1, expectedVersion: 1 };
    await expect(controller.get('c', req)).rejects.toMatchObject({ status: 401 });
    await expect(controller.add('c', dto as never, req)).rejects.toMatchObject({ status: 401 });
    await expect(controller.setQuantity('c', 'p', dto as never, req)).rejects.toMatchObject({
      status: 401,
    });
    await expect(controller.remove('c', 'p', '1', req)).rejects.toMatchObject({ status: 401 });
    await expect(controller.cancel('c', { expectedVersion: 1 }, req)).rejects.toMatchObject({
      status: 401,
    });
    expect(service.get).not.toHaveBeenCalled();
  });

  it('rejects a missing/invalid expectedVersion on DELETE', async () => {
    const controller = new BuyerScopedCartController(
      { remove: vi.fn() } as never,
      { recover: vi.fn(), claim: vi.fn() } as never,
    );
    const req = { requestId: 'req-1', buyer } as never;
    await expect(controller.remove('c', 'p', undefined, req)).rejects.toBeInstanceOf(HttpException);
    await expect(controller.remove('c', 'p', '0', req)).rejects.toMatchObject({ status: 400 });
    await expect(controller.remove('c', 'p', 'not-a-number', req)).rejects.toMatchObject({
      status: 400,
    });
  });

  it('passes only the DTO and buyer identity to the service on POST items', async () => {
    const add = vi.fn().mockResolvedValue({ cart: {}, requestId: 'req-1' });
    const controller = new BuyerScopedCartController(
      { add } as never,
      { recover: vi.fn(), claim: vi.fn() } as never,
    );
    const dto = plainToInstance(BuyerCartAddItemDto, {
      productId: PRODUCT,
      quantity: 2,
      expectedVersion: 3,
    });
    const result = await controller.add('cart-1', dto, { requestId: 'req-1', buyer } as never);
    expect(add).toHaveBeenCalledWith('cart-1', dto, buyer, 'req-1');
    expect(result).toMatchObject({ ok: true });
  });

  it('enforces the double-submit CSRF guard on mutations', () => {
    const token = 'b'.repeat(43);
    const guard = new BuyerCsrfGuard({ clear: vi.fn() } as unknown as BuyerCookieService);
    const makeContext = (header: string) => {
      const req = {
        headers: {
          host: 'localhost:3000',
          origin: 'http://localhost:3000',
          'x-csrf-token': header,
        },
        cookies: { [BUYER_CSRF_COOKIE]: token },
        buyer: { ...buyer, csrfHash: hashToken(token) },
        requestId: 'req-1',
      };
      return { switchToHttp: () => ({ getRequest: () => req, getResponse: () => ({}) }) } as never;
    };
    expect(() => guard.canActivate(makeContext('c'.repeat(43)))).toThrow(HttpException);
    expect(() => guard.canActivate(makeContext(token))).not.toThrow();
  });
});
