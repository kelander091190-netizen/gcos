import 'reflect-metadata';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  CanActivate,
  ExecutionContext,
  INestApplication,
  UnauthorizedException,
} from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { AllExceptionsFilter } from '../common/all-exceptions.filter';
import { SessionGuard, type AuthContext } from '../auth/session.guard';
import { MerchantRoleGuard } from '../auth/merchant-role.guard';
import { DATABASE_POOL } from '../db/database.module';
import { OrderController } from './order.controller';
import { OrderService } from './order.service';

/**
 * MERCHANT-ORDER-CENTER-001: API-layer tests with NO database.
 *
 * The real SessionGuard (which queries PostgreSQL) is replaced by a stub that
 * injects a controllable AuthContext. This isolates the CONTROLLER contract:
 *  - tenant/user come ONLY from the server session (req.auth), never from
 *    client query params — the core multi-tenant isolation guarantee.
 *  - pagination + payment-status filters are forwarded to the service.
 *  - unauthenticated requests are rejected (401) before any service call.
 * Service/RLS-level isolation remains covered by order.service.test.ts (DB-gated).
 */

const SESSION_AUTH: AuthContext = {
  userId: '01JSESSIONUSER00000000000001',
  tenantId: '01JSESSIONTENANT0000000000001',
  role: 'MERCHANT_OWNER',
  sessionId: '01JSESSION0000000000000000001',
};

let stubAuth: AuthContext | null = SESSION_AUTH;

class StubSessionGuard implements CanActivate {
  canActivate(ctx: ExecutionContext): boolean {
    const req = ctx.switchToHttp().getRequest<{ auth?: AuthContext }>();
    if (!stubAuth) throw new UnauthorizedException('Authentication required');
    req.auth = stubAuth;
    return true;
  }
}

function requestIdMiddleware(
  req: { header: (n: string) => string | undefined; requestId?: string },
  res: { setHeader: (n: string, v: string) => void },
  next: () => void,
) {
  req.requestId = 'test-request-id';
  res.setHeader('x-request-id', 'test-request-id');
  next();
}

describe('商户订单中心 controller（无 DB：会话派生租户 + 分页 + 支付状态）', () => {
  let app: INestApplication;
  let base: string;
  const listMerchantOrders = vi.fn();
  const listMerchantOrdersPage = vi.fn();
  const getMerchantOrder = vi.fn();

  beforeAll(async () => {
    // esbuild (vitest) does not emit design:paramtypes; restore them for DI.
    Reflect.defineMetadata('design:paramtypes', [OrderService], OrderController);
    const moduleRef = await Test.createTestingModule({
      controllers: [OrderController],
      providers: [
        {
          provide: OrderService,
          useValue: { listMerchantOrders, listMerchantOrdersPage, getMerchantOrder },
        },
        // MerchantRoleGuard reads membership from this token; the controller
        // contract test overrides the guard itself and never uses the pool.
        { provide: DATABASE_POOL, useValue: {} },
      ],
    })
      .overrideGuard(SessionGuard)
      .useValue(new StubSessionGuard())
      .overrideGuard(MerchantRoleGuard)
      .useValue({ canActivate: () => true })
      .compile();

    app = moduleRef.createNestApplication();
    // Mirror production: global prefix 'api/v1' (set in main.ts via config).
    app.setGlobalPrefix('api/v1');
    app.use(requestIdMiddleware);
    app.useGlobalFilters(new AllExceptionsFilter());
    await app.listen(0);
    const addr = app.getHttpServer().address();
    base = `http://127.0.0.1:${typeof addr === 'object' && addr ? addr.port : 0}`;
  });

  beforeEach(() => {
    stubAuth = SESSION_AUTH;
    listMerchantOrders.mockReset();
    listMerchantOrdersPage.mockReset();
    getMerchantOrder.mockReset();
  });

  afterAll(async () => {
    await app?.close();
  });

  it('分页列表：租户来自会话，忽略客户端伪造的 tenantId/tenant_id；筛选与分页原样透传', async () => {
    listMerchantOrdersPage.mockResolvedValueOnce({
      items: [],
      total: 0,
      page: 2,
      pageSize: 20,
      totalPages: 0,
    });
    const res = await fetch(
      `${base}/api/v1/orders/page?orderNo=GC-X&status=paid&paymentStatus=paid` +
        `&from=2026-11-01T00:00:00.000Z&to=2026-11-30T00:00:00.000Z&page=2&pageSize=20` +
        `&tenantId=FORGED&tenant_id=FORGED`,
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as { ok: boolean; data: { page: number } };
    expect(body.ok).toBe(true);
    expect(body.data.page).toBe(2);

    expect(listMerchantOrdersPage).toHaveBeenCalledTimes(1);
    const [userId, tenantId, opts] = listMerchantOrdersPage.mock.calls[0];
    expect(userId).toBe(SESSION_AUTH.userId);
    expect(tenantId).toBe(SESSION_AUTH.tenantId);
    expect(tenantId).not.toBe('FORGED');
    expect(opts).toMatchObject({
      orderNo: 'GC-X',
      status: 'paid',
      paymentStatus: 'paid',
      from: '2026-11-01T00:00:00.000Z',
      to: '2026-11-30T00:00:00.000Z',
      page: 2,
      pageSize: 20,
    });
    expect('tenantId' in opts).toBe(false);
    expect('tenant_id' in opts).toBe(false);
  });

  it('分页列表：未登录返回 401，且不调用任何 service 方法', async () => {
    stubAuth = null;
    const res = await fetch(`${base}/api/v1/orders/page?page=1`);
    expect(res.status).toBe(401);
    expect(listMerchantOrdersPage).not.toHaveBeenCalled();
    expect(listMerchantOrders).not.toHaveBeenCalled();
  });

  it('详情：租户来自会话，订单号来自路径，不信任客户端 tenantId', async () => {
    getMerchantOrder.mockResolvedValueOnce({ order_no: 'GC-1', status: 'paid' });
    const res = await fetch(`${base}/api/v1/orders/GC-1?tenantId=FORGED`);
    expect(res.status).toBe(200);
    const [userId, tenantId, orderNo] = getMerchantOrder.mock.calls[0];
    expect(userId).toBe(SESSION_AUTH.userId);
    expect(tenantId).toBe(SESSION_AUTH.tenantId);
    expect(orderNo).toBe('GC-1');
  });

  it('旧列表接口：paymentStatus 与会话租户一并透传，无伪造租户参数', async () => {
    listMerchantOrders.mockResolvedValueOnce([]);
    const res = await fetch(`${base}/api/v1/orders?paymentStatus=payment_failed&tenant_id=FORGED`);
    expect(res.status).toBe(200);
    const [userId, tenantId, opts] = listMerchantOrders.mock.calls[0];
    expect(userId).toBe(SESSION_AUTH.userId);
    expect(tenantId).toBe(SESSION_AUTH.tenantId);
    expect(opts.paymentStatus).toBe('payment_failed');
    expect('tenant_id' in opts).toBe(false);
  });
});
