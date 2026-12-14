import 'reflect-metadata';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  CanActivate,
  ExecutionContext,
  INestApplication,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import type { Pool } from 'pg';
import type { S3Client } from '@aws-sdk/client-s3';
import { AuthController } from '../auth/auth.controller';
import { AuthService } from '../auth/auth.service';
import { SessionGuard, SESSION_COOKIE, type AuthContext } from '../auth/session.guard';
import { PlatformAuthController } from '../platform/platform-auth.controller';
import { PlatformService } from '../platform/platform.service';
import { PlatformGuard, PLATFORM_SESSION_COOKIE } from '../platform/platform.guard';
import { PublicOrderController } from '../order/public-order.controller';
import { OrderService } from '../order/order.service';
import { AllExceptionsFilter } from './all-exceptions.filter';
import { RATE_LIMIT_RULE_KEY, type RateLimitRule } from './rate-limit/rate-limit-rule';
import { RateLimitGuard } from './rate-limit/rate-limit.guard';
import { RATE_LIMIT_STORE, type RateLimitStore } from './rate-limit/rate-limit-tokens';

const SESSION_AUTH: AuthContext = {
  userId: '01JSESSIONUSER00000000000001',
  tenantId: '01JSESSIONTENANT0000000000001',
  role: 'MERCHANT_OWNER',
  sessionId: '01JSESSION0000000000000000001',
};
const ORIGINAL_NODE_ENV = process.env.NODE_ENV;
const ORIGINAL_MOCK_FLAG = process.env.MOCK_PAYMENT_ENABLED;
const ORIGINAL_RATE_SECRET = process.env.RATE_LIMIT_KEY_SECRET;
const TEST_RATE_SECRET = 'vitest-only-rate-limit-hmac-key-32bytes';

type ReflectController = new (...args: never[]) => object;
type ReflectHandler = (...args: never[]) => unknown;

class StubSessionGuard implements CanActivate {
  canActivate(ctx: ExecutionContext): boolean {
    const req = ctx.switchToHttp().getRequest<{ auth?: AuthContext }>();
    req.auth = SESSION_AUTH;
    return true;
  }
}

class StubPlatformGuard implements CanActivate {
  canActivate(ctx: ExecutionContext): boolean {
    const req = ctx
      .switchToHttp()
      .getRequest<{ platform?: unknown; cookies?: Record<string, string> }>();
    req.cookies = req.cookies ?? {};
    req.platform = { userId: 'platform-1', role: 'ADMIN', email: 'admin@example.com' };
    return true;
  }
}

function restoreEnv(): void {
  if (ORIGINAL_NODE_ENV === undefined) delete process.env.NODE_ENV;
  else process.env.NODE_ENV = ORIGINAL_NODE_ENV;
  if (ORIGINAL_MOCK_FLAG === undefined) delete process.env.MOCK_PAYMENT_ENABLED;
  else process.env.MOCK_PAYMENT_ENABLED = ORIGINAL_MOCK_FLAG;
  if (ORIGINAL_RATE_SECRET === undefined) delete process.env.RATE_LIMIT_KEY_SECRET;
  else process.env.RATE_LIMIT_KEY_SECRET = ORIGINAL_RATE_SECRET;
}

describe('security wiring regression (no DB, no Redis, no real payment)', () => {
  let app: INestApplication;
  let base: string;
  let orderQuery: ReturnType<typeof vi.fn>;
  const rateStore: RateLimitStore = {
    consume: async () => ({ allowed: true, remaining: 99, retryAfterMs: 0 }),
  };
  const auth = {
    register: vi.fn(async () => ({ view: { user_id: 'u1' }, token: 'merchant-token' })),
    login: vi.fn(async () => ({ view: { user_id: 'u1' }, token: 'merchant-token' })),
    logout: vi.fn(async () => undefined),
  };
  const platform = {
    login: vi.fn(async () => ({ view: { user_id: 'p1' }, token: 'platform-token' })),
    logout: vi.fn(async () => undefined),
  };

  beforeAll(async () => {
    process.env.NODE_ENV = 'development';
    process.env.MOCK_PAYMENT_ENABLED = 'true';
    process.env.RATE_LIMIT_KEY_SECRET = TEST_RATE_SECRET;

    Reflect.defineMetadata('design:paramtypes', [AuthService], AuthController);
    Reflect.defineMetadata('design:paramtypes', [PlatformService], PlatformAuthController);
    Reflect.defineMetadata('design:paramtypes', [OrderService], PublicOrderController);

    orderQuery = vi.fn(async () => {
      throw new Error('DATABASE_MUST_NOT_BE_TOUCHED');
    });
    const orderService = new OrderService(
      { query: orderQuery } as unknown as Pool,
      {} as S3Client,
      'offline-test-bucket',
    );

    const moduleRef = await Test.createTestingModule({
      controllers: [AuthController, PlatformAuthController, PublicOrderController],
      providers: [
        { provide: AuthService, useValue: auth },
        { provide: PlatformService, useValue: platform },
        { provide: OrderService, useValue: orderService },
        { provide: RATE_LIMIT_STORE, useValue: rateStore },
        { provide: Reflector, useValue: new Reflector() },
        RateLimitGuard,
      ],
    })
      .overrideGuard(SessionGuard)
      .useValue(new StubSessionGuard())
      .overrideGuard(PlatformGuard)
      .useValue(new StubPlatformGuard())
      .overrideGuard(RateLimitGuard)
      .useValue(new RateLimitGuard(new Reflector(), rateStore))
      .compile();

    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api/v1');
    app.use(
      (
        req: { requestId?: string },
        res: { setHeader: (n: string, v: string) => void },
        next: () => void,
      ) => {
        req.requestId = 'security-wiring-test';
        res.setHeader('x-request-id', 'security-wiring-test');
        next();
      },
    );
    app.useGlobalFilters(new AllExceptionsFilter());
    await app.listen(0);
    const addr = app.getHttpServer().address();
    base = `http://127.0.0.1:${typeof addr === 'object' && addr ? addr.port : 0}`;
  });

  afterEach(() => {
    restoreEnv();
    process.env.NODE_ENV = 'development';
    process.env.MOCK_PAYMENT_ENABLED = 'true';
    process.env.RATE_LIMIT_KEY_SECRET = TEST_RATE_SECRET;
    orderQuery?.mockClear();
  });

  afterAll(async () => {
    await app?.close();
    restoreEnv();
  });

  it('keeps rate-limit metadata on all five original plus two buyer-read routes', () => {
    const reflector = new Reflector();
    const cases: Array<[ReflectController, ReflectHandler, string]> = [
      [AuthController, AuthController.prototype.register, 'auth-register'],
      [AuthController, AuthController.prototype.login, 'auth-login'],
      [PlatformAuthController, PlatformAuthController.prototype.login, 'platform-login'],
      [PublicOrderController, PublicOrderController.prototype.create, 'public-order-create'],
      [PublicOrderController, PublicOrderController.prototype.pay, 'public-order-pay'],
      [PublicOrderController, PublicOrderController.prototype.query, 'public-order-query'],
      [
        PublicOrderController,
        PublicOrderController.prototype.downloadUrl,
        'public-order-download-url',
      ],
    ];
    for (const [controller, handler, name] of cases) {
      const rule = reflector.getAllAndOverride<RateLimitRule>(RATE_LIMIT_RULE_KEY, [
        handler,
        controller,
      ]);
      expect(rule, name).toBeDefined();
      expect(rule?.name).toBe(name);
      expect(rule?.failClosed).toBe(true);
    }
    const createRule = reflector.getAllAndOverride<RateLimitRule>(RATE_LIMIT_RULE_KEY, [
      PublicOrderController.prototype.create,
      PublicOrderController,
    ]);
    expect(createRule?.dimensions).toContain('principal');
  });

  it('sets HttpOnly+SameSite and Secure only outside explicit development (login)', async () => {
    process.env.NODE_ENV = 'production';
    const prod = await fetch(`${base}/api/v1/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'u@example.com', password: 'pw' }),
    });
    expect(prod.status).toBe(201);
    const prodCookie = prod.headers.get('set-cookie') ?? '';
    expect(prodCookie).toContain(`${SESSION_COOKIE}=`);
    expect(prodCookie).toContain('HttpOnly');
    expect(prodCookie).toContain('SameSite=Lax');
    expect(prodCookie).toContain('Secure');

    process.env.NODE_ENV = 'development';
    const dev = await fetch(`${base}/api/v1/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'u@example.com', password: 'pw' }),
    });
    expect(dev.status).toBe(201);
    expect(dev.headers.get('set-cookie') ?? '').not.toContain('Secure');
  });

  it('sets platform session cookie with the same security policy', async () => {
    process.env.NODE_ENV = 'production';
    const res = await fetch(`${base}/api/v1/platform/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'admin@example.com', password: 'pw' }),
    });
    expect(res.status).toBe(201);
    const cookie = res.headers.get('set-cookie') ?? '';
    expect(cookie).toContain(`${PLATFORM_SESSION_COOKIE}=`);
    expect(cookie).toContain('HttpOnly');
    expect(cookie).toContain('SameSite=Lax');
    expect(cookie).toContain('Secure');
  });

  it('clears merchant/platform cookies with identical security attributes on logout', async () => {
    process.env.NODE_ENV = 'production';
    const merchant = await fetch(`${base}/api/v1/auth/logout`, { method: 'POST' });
    expect(merchant.status).toBe(201);
    const merchantCookie = merchant.headers.get('set-cookie') ?? '';
    expect(merchantCookie).toContain(`${SESSION_COOKIE}=;`);
    expect(merchantCookie).toContain('HttpOnly');
    expect(merchantCookie).toContain('SameSite=Lax');
    expect(merchantCookie).toContain('Secure');

    const platformRes = await fetch(`${base}/api/v1/platform/auth/logout`, { method: 'POST' });
    expect(platformRes.status).toBe(201);
    const platformCookie = platformRes.headers.get('set-cookie') ?? '';
    expect(platformCookie).toContain(`${PLATFORM_SESSION_COOKIE}=;`);
    expect(platformCookie).toContain('HttpOnly');
    expect(platformCookie).toContain('SameSite=Lax');
    expect(platformCookie).toContain('Secure');
  });

  it('rejects mock payment at the HTTP route in production before any DB query', async () => {
    process.env.NODE_ENV = 'production';
    delete process.env.MOCK_PAYMENT_ENABLED;
    const res = await fetch(`${base}/api/v1/public/orders/GC-20261201-ABCDEF12/pay`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ accessToken: 'not-a-real-token' }),
    });
    expect(res.status).toBe(403);
    expect(orderQuery).not.toHaveBeenCalled();
  });
});

describe('session guard cookie cleanup', () => {
  function contextWithCookie(
    cookieName: string,
    clearCookie: ReturnType<typeof vi.fn>,
  ): ExecutionContext {
    return {
      switchToHttp: () => ({
        getRequest: () => ({ cookies: { [cookieName]: 'stale-token' }, requestId: 'guard-test' }),
        getResponse: () => ({ clearCookie }),
      }),
      getHandler: () => ({ name: 'handler' }),
      getClass: () => ({ name: 'Controller' }),
      getType: () => 'http',
      getArgs: () => [],
      getArgByIndex: () => undefined,
      switchToRpc: () => ({}) as never,
      switchToWs: () => ({}) as never,
    } as unknown as ExecutionContext;
  }

  it('clears the merchant cookie when the session row is gone', async () => {
    const clearCookie = vi.fn();
    const pool = {
      query: vi.fn(async () => ({ rowCount: 0, rows: [] })),
    } as unknown as Pool;
    const guard = new SessionGuard(pool);
    await expect(
      guard.canActivate(contextWithCookie(SESSION_COOKIE, clearCookie)),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    expect(clearCookie).toHaveBeenCalledWith(SESSION_COOKIE, {
      httpOnly: true,
      secure: expect.any(Boolean),
      sameSite: 'lax',
      path: '/',
    });
  });

  it('clears the merchant cookie when the session is revoked', async () => {
    const clearCookie = vi.fn();
    const pool = {
      query: vi.fn(async () => ({
        rowCount: 1,
        rows: [
          {
            id: 's1',
            user_id: 'u1',
            tenant_id: 't1',
            expires_at: new Date(Date.now() + 60000).toISOString(),
            revoked_at: new Date().toISOString(),
          },
        ],
      })),
    } as unknown as Pool;
    const guard = new SessionGuard(pool);
    await expect(
      guard.canActivate(contextWithCookie(SESSION_COOKIE, clearCookie)),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    expect(clearCookie).toHaveBeenCalledTimes(1);
  });

  it('clears the platform cookie when the session is invalid or expired', async () => {
    const clearCookie = vi.fn();
    const pool = {
      query: vi.fn(async () => ({ rowCount: 0, rows: [] })),
    } as unknown as Pool;
    const guard = new PlatformGuard(pool, new Reflector());
    await expect(
      guard.canActivate(contextWithCookie(PLATFORM_SESSION_COOKIE, clearCookie)),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    expect(clearCookie).toHaveBeenCalledWith(PLATFORM_SESSION_COOKIE, {
      httpOnly: true,
      secure: expect.any(Boolean),
      sameSite: 'lax',
      path: '/',
    });
  });
});

describe('production order creation gate', () => {
  afterEach(() => restoreEnv());

  it('does not create a mock-payment order or touch the database in production', async () => {
    process.env.NODE_ENV = 'production';
    delete process.env.MOCK_PAYMENT_ENABLED;
    const query = vi.fn(async () => {
      throw new Error('DATABASE_MUST_NOT_BE_TOUCHED');
    });
    const service = new OrderService(
      { query } as unknown as Pool,
      {} as S3Client,
      'offline-test-bucket',
    );
    await expect(
      service.createOrder({
        storeSlug: 's',
        productId: 'p',
        buyerEmail: 'buyer@example.com',
      } as Parameters<OrderService['createOrder']>[0]),
    ).rejects.toMatchObject({ status: 403 });
    expect(query).not.toHaveBeenCalled();
  });
});
