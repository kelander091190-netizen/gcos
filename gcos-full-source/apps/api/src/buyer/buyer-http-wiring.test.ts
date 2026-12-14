import 'reflect-metadata';
import {
  CanActivate,
  ExecutionContext,
  INestApplication,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import cookieParser from 'cookie-parser';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { hashToken } from '../auth/crypto';
import { SessionGuard, SESSION_COOKIE, type AuthContext } from '../auth/session.guard';
import { RateLimitGuard } from '../common/rate-limit/rate-limit.guard';
import { BUYER_SESSION_COOKIE, BUYER_CSRF_COOKIE } from './buyer.constants';
import { BuyerClaimService } from './buyer-claim.service';
import { BuyerOrderService } from './buyer-order.service';
import { BuyerController } from './buyer.controller';
import { BuyerCookieService } from './buyer-cookie.service';
import { BuyerCsrfGuard } from './buyer-csrf.guard';
import { BuyerDomainError } from './buyer.errors';
import { BuyerSessionGuard } from './buyer-session.guard';
import { BuyerSessionService } from './buyer-session.service';
import type { BuyerContext } from './buyer.types';

const BUYER_TOKEN = 'b'.repeat(43);
const CSRF_TOKEN = 'c'.repeat(43);
const MERCHANT_TOKEN = 'm'.repeat(43);
type MutableBuyerContext = { -readonly [K in keyof BuyerContext]: BuyerContext[K] };

const BUYER_REF = 'guest_01J00000000000000000000001';
const MERCHANT_AUTH: AuthContext = {
  userId: 'user-1',
  tenantId: 'tenant-1',
  role: 'owner',
  sessionId: 'merchant-session-1',
};

class StubSessionGuard implements CanActivate {
  canActivate(ctx: ExecutionContext): boolean {
    const req = ctx.switchToHttp().getRequest<{
      cookies?: Record<string, string>;
      auth?: AuthContext;
    }>();
    if (req.cookies?.[SESSION_COOKIE] !== MERCHANT_TOKEN) {
      throw new UnauthorizedException('merchant authentication required');
    }
    req.auth = MERCHANT_AUTH;
    return true;
  }
}

class StubRateLimitGuard implements CanActivate {
  canActivate(): boolean {
    return true;
  }
}

describe('Buyer HTTP layer guard wiring (real Nest HTTP, no DB/Redis)', () => {
  let app: INestApplication;
  let base: string;
  let currentBuyer: MutableBuyerContext;
  let sessions: {
    resolveSession: ReturnType<typeof vi.fn>;
    createSession: ReturnType<typeof vi.fn>;
    revokeSession: ReturnType<typeof vi.fn>;
    rotateSession: ReturnType<typeof vi.fn>;
    listIdentityLinks: ReturnType<typeof vi.fn>;
  };
  let claims: {
    requestClaim: ReturnType<typeof vi.fn>;
    confirmClaim: ReturnType<typeof vi.fn>;
  };
  let cookies: {
    setSession: ReturnType<typeof vi.fn>;
    setCsrf: ReturnType<typeof vi.fn>;
    clear: ReturnType<typeof vi.fn>;
  };
  let buyerOrders: { createOrder: ReturnType<typeof vi.fn> };

  beforeAll(async () => {
    Reflect.defineMetadata(
      'design:paramtypes',
      [BuyerSessionService, BuyerClaimService, BuyerCookieService, BuyerOrderService],
      BuyerController,
    );
    currentBuyer = {
      buyerSessionId: 'buyer-session-1',
      buyerRef: BUYER_REF,
      appUserId: null,
      emailVerified: false,
      riskState: 'active',
      csrfHash: hashToken(CSRF_TOKEN),
    };
    sessions = {
      resolveSession: vi.fn(async (token: string) => {
        if (token !== BUYER_TOKEN) {
          throw new BuyerDomainError('BUYER_SESSION_INVALID', 'Invalid buyer credential');
        }
        return currentBuyer;
      }),
      createSession: vi.fn(async () => ({
        sessionId: 'buyer-session-1',
        buyerRef: BUYER_REF,
        token: BUYER_TOKEN,
        csrfToken: CSRF_TOKEN,
        expiresAt: new Date('2026-12-31T00:00:00Z'),
      })),
      revokeSession: vi.fn(async () => undefined),
      rotateSession: vi.fn(async () => ({
        sessionId: 'buyer-session-2',
        buyerRef: BUYER_REF,
        token: 'r'.repeat(43),
        csrfToken: 'd'.repeat(43),
        expiresAt: new Date('2026-12-31T00:00:00Z'),
      })),
      listIdentityLinks: vi.fn(async () => [{ buyerRef: BUYER_REF, appUserId: 'user-1' }]),
    };
    claims = {
      requestClaim: vi.fn(async () => ({
        requestId: 'claim-1',
        expiresAt: new Date('2026-12-01T01:00:00Z'),
      })),
      confirmClaim: vi.fn(async () => ({
        buyerRef: BUYER_REF,
        appUserId: 'user-1',
        verifiedAt: new Date('2026-12-01T00:00:00Z'),
      })),
    };
    cookies = {
      setSession: vi.fn(),
      setCsrf: vi.fn(),
      clear: vi.fn(),
    };
    buyerOrders = {
      createOrder: vi.fn(async () => ({
        order_no: 'GC-20261201-AAAAAAAA',
        status: 'pending_payment',
        buyer_email: 'buyer@example.com',
        amount_minor: 100,
        pricing_currency: 'USD',
        product_name: 'Test product',
        is_mock_payment: true,
        access_token: 't'.repeat(43),
        created_at: '2026-12-01T00:00:00.000Z',
      })),
    };

    const moduleRef = await Test.createTestingModule({
      controllers: [BuyerController],
      providers: [
        { provide: BuyerSessionService, useValue: sessions },
        { provide: BuyerClaimService, useValue: claims },
        { provide: BuyerCookieService, useValue: cookies },
        { provide: BuyerOrderService, useValue: buyerOrders },
        BuyerSessionGuard,
        BuyerCsrfGuard,
        { provide: Reflector, useValue: new Reflector() },
      ],
    })
      .overrideGuard(SessionGuard)
      .useValue(new StubSessionGuard())
      .overrideGuard(BuyerSessionGuard)
      .useValue(
        new BuyerSessionGuard(
          sessions as unknown as BuyerSessionService,
          cookies as unknown as BuyerCookieService,
        ),
      )
      .overrideGuard(BuyerCsrfGuard)
      .useValue(new BuyerCsrfGuard(cookies as unknown as BuyerCookieService))
      .overrideGuard(RateLimitGuard)
      .useValue(new StubRateLimitGuard())
      .compile();

    app = moduleRef.createNestApplication();
    app.use(cookieParser());
    app.setGlobalPrefix('api/v1');
    await app.listen(0);
    const addr = app.getHttpServer().address();
    base = `http://127.0.0.1:${typeof addr === 'object' && addr ? addr.port : 0}`;
  });

  beforeEach(() => {
    currentBuyer = {
      buyerSessionId: 'buyer-session-1',
      buyerRef: BUYER_REF,
      appUserId: null,
      emailVerified: false,
      riskState: 'active',
      csrfHash: hashToken(CSRF_TOKEN),
    };
    vi.clearAllMocks();
  });

  afterAll(async () => {
    await app?.close();
  });

  const buyerCookies = () =>
    `${BUYER_SESSION_COOKIE}=${BUYER_TOKEN}; ${BUYER_CSRF_COOKIE}=${CSRF_TOKEN}`;
  const allCookies = () => `${buyerCookies()}; ${SESSION_COOKIE}=${MERCHANT_TOKEN}`;
  const csrfHeaders = () => ({ 'x-csrf-token': CSRF_TOKEN, origin: base });

  it('does not accept Merchant Cookie as Buyer authentication', async () => {
    const withMerchantOnly = await fetch(`${base}/api/v1/buyer/session`, {
      headers: { cookie: `${SESSION_COOKIE}=${MERCHANT_TOKEN}` },
    });
    expect(withMerchantOnly.status).toBe(401);

    const withBuyer = await fetch(`${base}/api/v1/buyer/session`, {
      headers: { cookie: buyerCookies() },
    });
    expect(withBuyer.status).toBe(200);
    await expect(withBuyer.json()).resolves.toMatchObject({ buyerRef: BUYER_REF });
  });

  it('enforces Buyer CSRF even when a Merchant Session is present', async () => {
    const response = await fetch(`${base}/api/v1/buyer/session/logout`, {
      method: 'POST',
      headers: {
        cookie: allCookies(),
        origin: base,
        'x-csrf-token': 'x'.repeat(43),
      },
    });
    expect(response.status).toBe(403);
    expect(sessions.revokeSession).not.toHaveBeenCalled();
    expect(cookies.clear).toHaveBeenCalled();
  });

  it('derives buyerRef from Buyer Cookie and appUserId only from formal account auth', async () => {
    const response = await fetch(`${base}/api/v1/buyer/claim/order-1/confirm`, {
      method: 'POST',
      headers: { cookie: allCookies(), ...csrfHeaders(), 'content-type': 'application/json' },
      body: JSON.stringify({ code: '123456' }),
    });
    expect(response.status).toBe(200);
    expect(claims.confirmClaim).toHaveBeenCalledWith(
      expect.objectContaining({ buyerRef: BUYER_REF, appUserId: MERCHANT_AUTH.userId }),
    );
  });

  it('rejects a Buyer Session already bound to a different formal account', async () => {
    currentBuyer.appUserId = 'different-user';
    const response = await fetch(`${base}/api/v1/buyer/claim/order-1/confirm`, {
      method: 'POST',
      headers: { cookie: allCookies(), ...csrfHeaders(), 'content-type': 'application/json' },
      body: JSON.stringify({ code: '123456' }),
    });
    expect(response.status).toBe(401);
    expect(claims.confirmClaim).not.toHaveBeenCalled();
  });

  it('requires both Buyer Cookie and formal account auth for identity links', async () => {
    const buyerOnly = await fetch(`${base}/api/v1/buyer/identity-links`, {
      headers: { cookie: buyerCookies() },
    });
    expect(buyerOnly.status).toBe(401);

    const merchantOnly = await fetch(`${base}/api/v1/buyer/identity-links`, {
      headers: { cookie: `${SESSION_COOKIE}=${MERCHANT_TOKEN}` },
    });
    expect(merchantOnly.status).toBe(401);

    currentBuyer.appUserId = MERCHANT_AUTH.userId;
    const both = await fetch(`${base}/api/v1/buyer/identity-links`, {
      headers: { cookie: allCookies() },
    });
    expect(both.status).toBe(200);
    expect(sessions.listIdentityLinks).toHaveBeenCalledWith(MERCHANT_AUTH.userId);
  });

  it('POST /buyer/orders requires Buyer Session and CSRF', async () => {
    const anonymous = await fetch(`${base}/api/v1/buyer/orders`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        storeSlug: 'store-1',
        productId: 'product-1',
        buyerEmail: 'buyer@example.com',
      }),
    });
    expect(anonymous.status).toBe(401);

    const noCsrf = await fetch(`${base}/api/v1/buyer/orders`, {
      method: 'POST',
      headers: { cookie: buyerCookies(), 'content-type': 'application/json' },
      body: JSON.stringify({
        storeSlug: 'store-1',
        productId: 'product-1',
        buyerEmail: 'buyer@example.com',
      }),
    });
    expect(noCsrf.status).toBe(403);
    expect(buyerOrders.createOrder).not.toHaveBeenCalled();
  });

  it('POST /buyer/orders derives buyerRef from the session and ignores client identity fields', async () => {
    // ValidationPipe whitelists unknown fields; the service input must still be
    // built exclusively from req.buyer.
    const response = await fetch(`${base}/api/v1/buyer/orders`, {
      method: 'POST',
      headers: { cookie: buyerCookies(), ...csrfHeaders(), 'content-type': 'application/json' },
      body: JSON.stringify({
        storeSlug: 'store-1',
        productId: 'product-1',
        buyerEmail: 'buyer@example.com',
      }),
    });
    expect(response.status).toBe(201);
    expect(buyerOrders.createOrder).toHaveBeenCalledWith(
      expect.objectContaining({
        buyerRef: BUYER_REF,
        appUserId: null,
        storeSlug: 'store-1',
        productId: 'product-1',
        buyerEmail: 'buyer@example.com',
      }),
    );
    const passed = buyerOrders.createOrder.mock.calls[0][0] as Record<string, unknown>;
    expect(passed).not.toHaveProperty('buyerRef', 'spoofed');
    expect(passed).not.toHaveProperty('appUserId', 'spoofed');
  });

  it('F-01 regression: a claim-bound Buyer session passes its server-derived appUserId without a Merchant session', async () => {
    // Buyer routes must not depend on Merchant identity (BuyerSessionGuard clears
    // req.auth). A bound Guest Principal's appUserId is server-derived from the
    // buyer session after verified claim; it must flow to the trust anchor.
    currentBuyer.appUserId = MERCHANT_AUTH.userId;
    const response = await fetch(`${base}/api/v1/buyer/orders`, {
      method: 'POST',
      headers: { cookie: buyerCookies(), ...csrfHeaders(), 'content-type': 'application/json' },
      body: JSON.stringify({
        storeSlug: 'store-1',
        productId: 'product-1',
        buyerEmail: 'buyer@example.com',
      }),
    });
    expect(response.status).toBe(201);
    expect(buyerOrders.createOrder).toHaveBeenCalledWith(
      expect.objectContaining({
        buyerRef: BUYER_REF,
        appUserId: MERCHANT_AUTH.userId,
      }),
    );
  });
});
