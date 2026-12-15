import { HttpException, ValidationPipe } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Pool } from 'pg';
import { hashToken } from '../auth/crypto';
import type { CartService } from '../cart/cart.service';
import type { QuoteService } from '../quote/quote.service';
import { BUYER_CSRF_COOKIE } from './buyer.constants';
import { BuyerCartController } from './buyer-cart.controller';
import { BuyerCartOrchestrationService } from './buyer-cart-orchestration.service';
import { BuyerCartPrepareDto } from './buyer-cart.dto';
import { BuyerCookieService } from './buyer-cookie.service';
import { BuyerCsrfGuard } from './buyer-csrf.guard';
import type { BuyerContext } from './buyer.types';

// withTenant would normally open a PoolClient; the test supplies a fake client.
const { clientQuery } = vi.hoisted(() => ({ clientQuery: vi.fn() }));
vi.mock('../db/database.module', () => ({
  DATABASE_POOL: 'DATABASE_POOL',
  withTenant: async (_pool: unknown, _params: unknown, fn: (client: unknown) => Promise<unknown>) =>
    fn({ query: clientQuery }),
}));

const TENANT = '01J00000000000000000000003';
const STORE = '01J00000000000000000000004';
const PRODUCT = '01J00000000000000000000005';
const TOKEN = 'quote-token-1234567890123456789012';

const buyer: BuyerContext = {
  buyerSessionId: '01J00000000000000000000001',
  buyerRef: 'guest_01J00000000000000000000002',
  appUserId: null,
  emailVerified: false,
  riskState: 'active',
  csrfHash: 'a'.repeat(64),
};

function dto(overrides: Record<string, unknown> = {}): BuyerCartPrepareDto {
  return plainToInstance(BuyerCartPrepareDto, {
    storeSlug: 'my-store',
    productId: PRODUCT,
    buyerEmail: 'buyer@example.com',
    idempotencyKey: 'idem-12345678',
    regionCode: 'CN',
    ...overrides,
  });
}

function makeService() {
  const pool = { query: vi.fn() } as unknown as Pool;
  const quotes = {
    createQuote: vi.fn().mockResolvedValue({
      quoteId: '01J00000000000000000000006',
      status: 'active',
      expiresAt: '2026-12-31T00:00:00.000Z',
      accessToken: TOKEN,
      credentialDelivered: true,
      amounts: {
        productAmountMinor: '1000',
        buyerPlatformFeeMinor: '0',
        buyerPayableTotalMinor: '1000',
        merchantCommissionMinor: '0',
        merchantNetAmountMinor: '1000',
      },
      pricingCurrency: 'USD',
      requestId: 'req-1',
    }),
  } as unknown as QuoteService;
  const carts = {
    create: vi.fn().mockResolvedValue({
      cartId: '01J00000000000000000000007',
      quoteId: '01J00000000000000000000006',
      version: 1,
    }),
    checkoutInput: vi.fn().mockResolvedValue({
      cartId: '01J00000000000000000000007',
      tenantId: TENANT,
      storeId: STORE,
      buyerRef: 'buyer@example.com',
      quoteId: '01J00000000000000000000006',
      requestHash: 'f'.repeat(64),
      items: [],
      subtotalMinor: 1000,
      pricingCurrency: 'USD',
      cartVersion: 1,
    }),
  } as unknown as CartService;
  const service = new BuyerCartOrchestrationService(pool, quotes, carts);
  return { service, pool, quotes, carts };
}

function mockLookups(
  pool: Pool,
  options: { public?: boolean; active?: boolean; email?: string | null } = {},
) {
  const q = pool.query as unknown as ReturnType<typeof vi.fn>;
  q.mockReset();
  q.mockResolvedValueOnce({
    rows: [{ tenant_id: TENANT, store_id: STORE, is_public: options.public ?? true }],
    rowCount: 1,
  });
  q.mockResolvedValueOnce({ rows: [{ active: options.active ?? true }], rowCount: 1 });
  q.mockResolvedValueOnce({
    rows: [{ email: options.email === undefined ? 'buyer@example.com' : options.email }],
  });
}

describe('POST /buyer/carts/prepare security', () => {
  beforeEach(() => {
    clientQuery.mockReset();
    clientQuery.mockResolvedValue({ rowCount: 1, rows: [{ id: PRODUCT }] });
  });

  it('rejects injected tenantId / amount fields at the DTO gate (400)', async () => {
    const pipe = new ValidationPipe({
      whitelist: true,
      transform: true,
      forbidNonWhitelisted: true,
    });
    await expect(
      pipe.transform(dto({ tenantId: TENANT, amountMinor: 1, storeId: STORE }), {
        type: 'body',
        metatype: BuyerCartPrepareDto,
      }),
    ).rejects.toBeDefined();
    await expect(
      pipe.transform(dto(), { type: 'body', metatype: BuyerCartPrepareDto }),
    ).resolves.toMatchObject({ storeSlug: 'my-store', regionCode: 'CN' });
  });

  it('requires a buyer session (401) even when the body is otherwise valid', async () => {
    const controller = new BuyerCartController({ prepare: vi.fn() } as never);
    const req = { requestId: 'req-1', buyer: undefined } as never;
    await expect(controller.prepare(req, dto())).rejects.toMatchObject({ status: 401 });
  });

  it('rejects a wrong CSRF token (403)', () => {
    const token = 'b'.repeat(43);
    const guard = new BuyerCsrfGuard({ clear: vi.fn() } as unknown as BuyerCookieService);
    const req = {
      headers: {
        host: 'localhost:3000',
        origin: 'http://localhost:3000',
        'x-csrf-token': 'c'.repeat(43),
      },
      cookies: { [BUYER_CSRF_COOKIE]: token },
      buyer: { ...buyer, csrfHash: hashToken(token) },
      requestId: 'req-1',
    };
    const context = {
      switchToHttp: () => ({ getRequest: () => req, getResponse: () => ({}) }),
    } as never;
    expect(() => guard.canActivate(context)).toThrow(HttpException);
    try {
      guard.canActivate(context);
    } catch (error) {
      expect((error as HttpException).getStatus()).toBe(403);
    }
  });

  it('rejects a product that does not belong to the resolved store', async () => {
    const { service, pool } = makeService();
    mockLookups(pool);
    clientQuery.mockResolvedValueOnce({ rowCount: 0, rows: [] });
    await expect(service.prepare({ buyer, dto: dto() }, 'req-1')).rejects.toMatchObject({
      code: 'ORDER_PRODUCT_NOT_PUBLISHED',
    });
  });

  it('returns the Quote credential exactly once and never on same-key replay', async () => {
    const { service, pool, quotes } = makeService();
    mockLookups(pool);

    const first = await service.prepare({ buyer, dto: dto() }, 'req-1');
    expect(first.accessToken).toBe(TOKEN);
    expect(first.termsVersion).toBeTruthy();
    expect(quotes.createQuote).toHaveBeenCalledWith(
      expect.objectContaining({
        productId: PRODUCT,
        idempotencyKey: 'idem-12345678',
        regionCode: 'CN',
      }),
      expect.objectContaining({ tenantId: TENANT }),
      'req-1',
    );
    expect(JSON.stringify(first).split(TOKEN)).toHaveLength(2);

    mockLookups(pool);
    (quotes.createQuote as unknown as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      quoteId: '01J00000000000000000000006',
      credentialDelivered: false,
      message: 'credential already delivered',
    });
    await expect(service.prepare({ buyer, dto: dto() }, 'req-1')).rejects.toMatchObject({
      code: 'CHECKOUT_IDEMPOTENCY_CONFLICT',
    });
  });

  it('controller wraps a successful prepare in the unified OkResponse envelope', async () => {
    // Task #72 contract fix: the web transport reads ApiResult {ok,data,request_id};
    // a bare object made CheckoutForm read prepared.error of undefined and never
    // issued POST /buyer/checkout. The envelope must carry data + server request_id.
    const view = {
      cartId: '01J00000000000000000000007',
      quoteId: '01J00000000000000000000006',
      cartVersion: 1,
      accessToken: TOKEN,
      credentialDelivered: true,
      termsVersion: 'gcos-buyer-terms-v1',
      regionCode: 'CN',
      checkoutInput: { cartId: '01J00000000000000000000007' },
      amounts: { productAmountMinor: '1000' },
      pricingCurrency: 'USD',
      expiresAt: '2026-12-31T00:00:00.000Z',
      requestId: 'req-envelope',
    };
    const controller = new BuyerCartController({
      prepare: vi.fn().mockResolvedValue(view),
    } as never);
    const req = { requestId: 'req-envelope', buyer } as never;
    const out = await controller.prepare(req, dto());
    expect(out).toEqual({ ok: true, data: view, request_id: 'req-envelope' });
  });
});
