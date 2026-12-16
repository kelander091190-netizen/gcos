import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Pool } from 'pg';
import { hashToken } from '../auth/crypto';
import { OrderService } from './order.service';

const TENANT = '01J00000000000000000000003';
const ORDER_ID = '01J00000000000000000000007';
const ORDER_NO = 'GC-20261206-ABC12345';
const TOKEN = 'a'.repeat(43);

// withTenant normally opens an RLS-scoped client; the test supplies a fake one.
const { clientQuery } = vi.hoisted(() => ({ clientQuery: vi.fn() }));
vi.mock('../db/database.module', () => ({
  DATABASE_POOL: 'DATABASE_POOL',
  withTenant: async (_pool: unknown, _params: unknown, fn: (client: unknown) => Promise<unknown>) =>
    fn({ query: clientQuery }),
}));

function statusOf(error: unknown): number {
  return (error as { getStatus(): number }).getStatus();
}

function codeOf(error: unknown): string {
  return (JSON.parse((error as { message: string }).message) as { error: { code: string } }).error
    .code;
}

function makeOrder(status: string) {
  let current = status;
  let updates = 0;
  const pool = {
    query: vi.fn(async (sql: string, params: unknown[]) => {
      if (sql.includes('public.gcos_order_access_resolve(')) {
        return params[1] === hashToken(TOKEN)
          ? { rows: [{ tenant_id: TENANT, order_id: ORDER_ID }], rowCount: 1 }
          : { rows: [], rowCount: 0 };
      }
      throw new Error(`unexpected pool SQL: ${sql}`);
    }),
  } as unknown as Pool;

  clientQuery.mockReset();
  clientQuery.mockImplementation(async (sql: string) => {
    if (sql.includes('FOR UPDATE')) {
      return { rows: [{ status: current }], rowCount: 1 };
    }
    if (sql.includes("SET status='cancelled'")) {
      updates += 1;
      if (current !== 'pending_payment') return { rows: [], rowCount: 0 };
      current = 'cancelled';
      return { rows: [{ id: ORDER_ID }], rowCount: 1 };
    }
    if (sql.includes('SELECT o.*')) {
      return {
        rows: [
          {
            order_no: ORDER_NO,
            status: current,
            buyer_email: 'buyer@example.com',
            amount_minor: 1000,
            pricing_currency: 'USD',
            product_name_snapshot: '数字商品',
            product_desc_snapshot: null,
            is_mock_payment: true,
            paid_at: null,
            created_at: new Date().toISOString(),
          },
        ],
        rowCount: 1,
      };
    }
    if (sql.includes('gcos_refund_list_by_tenant')) {
      return { rows: [{ refunds: [] }], rowCount: 1 };
    }
    if (sql.includes('gcos_order_binding_get_v1')) {
      return { rows: [{ binding: null }], rowCount: 1 };
    }
    throw new Error(`unexpected client SQL: ${sql}`);
  });

  return { orders: new OrderService(pool, {} as never, 'test-bucket'), updates: () => updates };
}

describe('POST /public/orders/:orderNo/cancel (unit)', () => {
  beforeEach(() => vi.clearAllMocks());

  it('requires a valid access credential', async () => {
    const { orders } = makeOrder('pending_payment');
    const error = await orders
      .cancelBuyerOrder(ORDER_NO, { accessToken: 'wrong' })
      .catch((e: unknown) => e);
    expect(statusOf(error)).toBe(403);
    expect(codeOf(error)).toBe('ORDER_INVALID_ACCESS');
  });

  it('cancels only a pending_payment order and is idempotent on replay', async () => {
    const { orders, updates } = makeOrder('pending_payment');
    const first = await orders.cancelBuyerOrder(ORDER_NO, { accessToken: TOKEN });
    expect(first.status).toBe('cancelled');
    expect(updates()).toBe(1);
    const replay = await orders.cancelBuyerOrder(ORDER_NO, { accessToken: TOKEN });
    expect(replay.status).toBe('cancelled');
    expect(updates()).toBe(1);
  });

  it('refuses to cancel a paid or already fulfilled order', async () => {
    const { orders, updates } = makeOrder('paid');
    const error = await orders
      .cancelBuyerOrder(ORDER_NO, { accessToken: TOKEN })
      .catch((e: unknown) => e);
    expect(statusOf(error)).toBe(400);
    expect(codeOf(error)).toBe('ORDER_STATE_CONFLICT');
    expect(updates()).toBe(0);
  });
});
