import { describe, expect, it, vi } from 'vitest';
import type { Request } from 'express';
import type { Pool } from 'pg';
import { MerchantController } from './merchant.controller';
import { MerchantService } from './merchant.service';

const TENANT = '01J0000000000000000000000T';
const USER = '01J0000000000000000000000V';

describe('GET /merchant/customers (pure, no DB)', () => {
  it('aggregates only the authenticated tenant orders under RLS context', async () => {
    const seen: Array<{ sql: string; params?: unknown[] }> = [];
    const client = {
      query: vi.fn(async (sql: string, params?: unknown[]) => {
        seen.push({ sql, params });
        if (sql.includes('FROM customer_order')) {
          return {
            rowCount: 2,
            rows: [
              {
                buyer_email: 'alice@example.com',
                pricing_currency: 'USD',
                order_count: '3',
                total_amount_minor: '4500',
                latest_order_at: new Date('2026-01-02T00:00:00.000Z'),
              },
              {
                buyer_email: 'bob@example.com',
                pricing_currency: 'CNY',
                order_count: '1',
                total_amount_minor: '9900',
                latest_order_at: new Date('2026-01-01T00:00:00.000Z'),
              },
            ],
          };
        }
        return { rowCount: 0, rows: [] };
      }),
      release: vi.fn(),
    };
    const pool = { connect: vi.fn().mockResolvedValue(client) } as unknown as Pool;
    const rows = await new MerchantService(pool).listCustomers(USER, TENANT);

    expect(rows).toEqual([
      {
        buyer_email: 'alice@example.com',
        order_count: 3,
        total_amount_minor: 4500,
        pricing_currency: 'USD',
        latest_order_at: '2026-01-02T00:00:00.000Z',
      },
      {
        buyer_email: 'bob@example.com',
        order_count: 1,
        total_amount_minor: 9900,
        pricing_currency: 'CNY',
        latest_order_at: '2026-01-01T00:00:00.000Z',
      },
    ]);

    const aggregate = seen.find((s) => s.sql.includes('FROM customer_order'))!;
    expect(aggregate.sql).toContain('WHERE tenant_id = $1');
    expect(aggregate.sql).toContain('GROUP BY lower(btrim(buyer_email)), pricing_currency');
    expect(aggregate.params).toEqual([TENANT]);
    expect(
      seen.some(
        (s) =>
          s.sql.includes('set_config') &&
          s.params?.[0] === 'app.tenant_id' &&
          s.params?.[1] === TENANT,
      ),
    ).toBe(true);
    expect(client.release).toHaveBeenCalled();
  });

  it('rejects a malformed tenant id before touching the pool', async () => {
    const pool = { connect: vi.fn() } as unknown as Pool;
    await expect(new MerchantService(pool).listCustomers(USER, 'forged-tenant')).rejects.toThrow(
      'DB_TENANT_CONTEXT_INVALID',
    );
    expect(pool.connect).not.toHaveBeenCalled();
  });

  it('controller derives tenant/user from the session, never from query or body', async () => {
    const listCustomers = vi.fn().mockResolvedValue([]);
    const controller = new MerchantController({ listCustomers } as unknown as MerchantService);
    const req = {
      auth: { userId: USER, tenantId: TENANT },
      query: { tenantId: '01J0000000000000000000000X' },
      requestId: 'req-merchant-customers',
    } as unknown as Request;

    const result = await controller.customers(req);

    expect(listCustomers).toHaveBeenCalledWith(USER, TENANT);
    expect(result.data).toEqual([]);
  });
});
