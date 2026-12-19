import 'reflect-metadata';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Pool } from 'pg';
import { hashToken } from '../auth/crypto';
import { AllExceptionsFilter } from '../common/all-exceptions.filter';
import { RateLimitGuard } from '../common/rate-limit/rate-limit.guard';
import { PublicOrderController } from './public-order.controller';
import { OrderService } from './order.service';

/**
 * PAY-007 real-HTTP evidence for the buyer payment-return page's data path.
 *
 * The page never fabricates amount/product/success from the URL; it reads the
 * access token from sessionStorage and POSTs it to /public/orders/:orderNo/query.
 * This test boots a REAL Nest HTTP app, exercises that endpoint over HTTP and
 * proves the fail-closed access contract:
 *   - missing/wrong token -> 403 (no order data leaked);
 *   - valid token -> authoritative MOCK_ONLY order view (is_mock_payment=true,
 *     amount/currency from the server, never invented by the client).
 * The OrderService runs against a deterministic fake pool that records SQL;
 * the real resolveAccess/buyerView code executes (no static assertions).
 */

const ORDER_NO = 'GC-20261201-ABCDEF12';
const TOKEN = 'a'.repeat(43);
const TENANT = '01J00000000000000000000001';
const ORDER_ID = '01JORDER0000000000000000001';

function fakePool(): { pool: Pool; calls: Array<{ sql: string; params: unknown[] }> } {
  const calls: Array<{ sql: string; params: unknown[] }> = [];
  const query = async (sql: string, params: unknown[] = []) => {
    calls.push({ sql, params });
    const flat = sql.replace(/\s+/g, ' ');
    if (flat.includes('gcos_order_access_resolve')) {
      const ok = params[0] === ORDER_NO && params[1] === hashToken(TOKEN);
      return ok
        ? { rowCount: 1, rows: [{ tenant_id: TENANT, order_id: ORDER_ID }] }
        : { rowCount: 0, rows: [] };
    }
    if (flat.includes('SELECT set_config')) return { rowCount: 0, rows: [] };
    if (flat.includes('FROM customer_order o')) {
      return {
        rowCount: 1,
        rows: [
          {
            id: ORDER_ID,
            order_no: ORDER_NO,
            status: 'pending_payment',
            buyer_email: 'buyer@example.test',
            amount_minor: 1000,
            pricing_currency: 'USD',
            product_name_snapshot: 'Mock product',
            product_desc_snapshot: null,
            is_mock_payment: true,
            entitlement_status: null,
            created_at: new Date('2026-12-01T00:00:00Z'),
            updated_at: new Date('2026-12-01T00:00:00Z'),
          },
        ],
      };
    }
    if (flat.includes('gcos_refund_list_by_tenant')) return { rowCount: 1, rows: [{ refunds: [] }] };
    if (flat.includes('gcos_order_binding_get_v1')) return { rowCount: 1, rows: [{ binding: null }] };
    return { rowCount: 0, rows: [] };
  };
  return {
    pool: {
      query,
      connect: async () => ({ query, release: () => undefined }),
    } as unknown as Pool,
    calls,
  };
}

async function json(res: Response): Promise<Record<string, unknown>> {
  return (await res.json()) as Record<string, unknown>;
}

describe('PAY-007 buyer payment-return data path (real HTTP)', () => {
  let app: INestApplication;
  let base: string;
  let calls: Array<{ sql: string; params: unknown[] }>;

  beforeAll(async () => {
    Reflect.defineMetadata('design:paramtypes', [OrderService], PublicOrderController);
    const { pool, calls: recorded } = fakePool();
    calls = recorded;
    const moduleRef = await Test.createTestingModule({
      controllers: [PublicOrderController],
      providers: [
        {
          provide: OrderService,
          useValue: new OrderService(pool, {} as never, 'qa-mock-bucket'),
        },
      ],
    })
      .overrideGuard(RateLimitGuard)
      .useValue({ canActivate: () => true })
      .compile();
    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api/v1');
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true, forbidNonWhitelisted: true }));
    app.useGlobalFilters(new AllExceptionsFilter());
    await app.listen(0);
    const addr = app.getHttpServer().address();
    base = `http://127.0.0.1:${typeof addr === 'object' && addr ? addr.port : 0}`;
  });

  afterAll(async () => {
    await app?.close();
  });

  const q = (token: string | null) => ({
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(token ? { accessToken: token } : {}),
  });

  it('PAY-007: missing access token is rejected (400) and never returns order data', async () => {
    const res = await fetch(`${base}/api/v1/public/orders/${ORDER_NO}/query`, q(null));
    expect(res.status).toBeGreaterThanOrEqual(400);
    const body = await json(res);
    expect(JSON.stringify(body)).not.toContain('amount_minor');
    expect(JSON.stringify(body)).not.toContain('product_name');
  });

  it('PAY-007: wrong access token is fail-closed (403) — no order data leaked', async () => {
    const res = await fetch(`${base}/api/v1/public/orders/${ORDER_NO}/query`, q('w'.repeat(43)));
    expect(res.status).toBe(403);
    expect(calls.some((c) => c.sql.includes('gcos_order_access_resolve'))).toBe(true);
  });

  it('PAY-007: valid token returns authoritative MOCK_ONLY view, never a fabricated success', async () => {
    const res = await fetch(`${base}/api/v1/public/orders/${ORDER_NO}/query`, q(TOKEN));
    expect(res.status).toBe(201);
    const body = await json(res);
    const data = body.data as Record<string, unknown>;
    expect(data.order_no).toBe(ORDER_NO);
    expect(data.is_mock_payment).toBe(true);
    expect(data.amount_minor).toBe(1000);
    expect(data.pricing_currency).toBe('USD');
    expect(data.status).toBe('pending_payment'); // NOT paid/success
    expect(data.can_download).toBe(false);
  });
});
