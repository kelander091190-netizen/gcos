import { describe, expect, it } from 'vitest';
import type { Pool, PoolClient } from 'pg';
import { OrderService } from './order.service';

/**
 * ORD-004 / STORE-002 runnable evidence.
 *
 * These are NOT static assertions: the real OrderService methods run against
 * a deterministic fake pg Pool that records every SQL text and parameter. The
 * assertions prove tenant scoping, the merchant work-queue filters, the public
 * store fail-closed gate and the slug -> tenant -> store resolution chain.
 */
const TENANT = '01J00000000000000000000001';
const USER = '01J00000000000000000000002';
const STORE = '01JSTORE0000000000000000001';

interface Call {
  sql: string;
  params: unknown[];
}

function fakePool(overrides: {
  storeIndex?: Record<string, unknown> | null;
  active?: boolean;
  storeRow?: Record<string, unknown> | null;
  orderRows?: Record<string, unknown>[];
} = {}): { pool: Pool; calls: Call[] } {
  const calls: Call[] = [];
  const storeRow = (): Record<string, unknown> | null =>
    overrides.storeRow === undefined
      ? { name: 'Mock Demo Store', description: 'demo', logo_url: null }
      : overrides.storeRow;

  // Single query implementation shared by pool.query and client.query. The
  // client path handles RLS set_config, the paginated count/list and the store
  // read; the pool path handles the non-RLS public_store_index lookup.
  const query = async (sql: string, params: unknown[] = []) => {
    calls.push({ sql, params });
    if (sql.includes('SELECT set_config($1, $2, true)')) return { rows: [], rowCount: 0 };
    if (sql.includes('BEGIN') || sql.includes('COMMIT') || sql.includes('ROLLBACK')) {
      return { rows: [], rowCount: 0 };
    }
    if (sql.includes('public_store_index')) {
      const row = overrides.storeIndex === undefined
        ? { tenant_id: TENANT, store_id: STORE, is_public: true }
        : overrides.storeIndex;
      return { rows: row ? [row] : [], rowCount: row ? 1 : 0 };
    }
    if (sql.includes('gcos_tenant_is_active')) {
      return { rows: [{ active: overrides.active ?? true }], rowCount: 1 };
    }
    if (sql.includes('count(*)')) return { rows: [{ total: 1 }], rowCount: 1 };
    if (sql.includes('FROM customer_order o')) {
      const rows = overrides.orderRows ?? [
        {
          id: '01JORDER0000000000000000001',
          order_no: 'GC-20261201-ABCDEF12',
          status: 'paid',
          buyer_email: 'buyer@example.test',
          amount_minor: 1000,
          pricing_currency: 'USD',
          product_name_snapshot: 'Mock product',
          product_desc_snapshot: null,
          is_mock_payment: true,
          created_at: new Date('2026-12-01T00:00:00.000Z'),
          updated_at: new Date('2026-12-01T00:00:00.000Z'),
          paid_at: new Date('2026-12-01T00:00:00.000Z'),
          entitlement_status: null,
          entitlement_created_at: null,
        },
      ];
      return { rows, rowCount: rows.length };
    }
    if (sql.includes('SELECT name, description, logo_url FROM store')) {
      const row = storeRow();
      return { rows: row ? [row] : [], rowCount: row ? 1 : 0 };
    }
    return { rows: [], rowCount: 0 };
  };

  const pool = {
    query,
    async connect() {
      return { query, release: async () => {} } as unknown as PoolClient;
    },
  } as unknown as Pool;
  return { pool, calls };
}

function service(pool: Pool): OrderService {
  return new OrderService(pool, {} as never, 'mock-bucket');
}

describe('ORD-004 merchant work queue (runnable service evidence)', () => {
  it('scopes the queue to the session tenant and forwards filters + pagination', async () => {
    const { pool, calls } = fakePool();
    const page = await service(pool).listMerchantOrdersPage(USER, TENANT, {
      orderNo: 'GC-20261201-ABCDEF12',
      status: 'paid',
      paymentStatus: 'paid',
      from: '2026-12-01T00:00:00.000Z',
      to: '2026-12-31T00:00:00.000Z',
      page: 2,
      pageSize: 20,
    });
    expect(page.total).toBe(1);
    expect(page.items).toHaveLength(1);
    expect(page.items[0]).toMatchObject({ order_no: 'GC-20261201-ABCDEF12', payment_status: 'paid' });
    const countCall = calls.find((c) => c.sql.includes('count(*)'));
    expect(countCall?.params).toEqual([
      TENANT,
      'GC-20261201-ABCDEF12',
      'paid',
      'paid',
      '2026-12-01T00:00:00.000Z',
      '2026-12-31T00:00:00.000Z',
    ]);
    const listCall = calls.find((c) => c.sql.includes('ORDER BY o.created_at DESC'));
    expect(listCall?.sql).toContain('o.tenant_id=$1');
    expect(listCall?.params.slice(-2)).toEqual([20, 20]);
  });
});

describe('STORE-002 public store slug (runnable service evidence)', () => {
  it('resolves slug -> tenant -> public store with tenant context bound', async () => {
    const { pool, calls } = fakePool();
    const view = await service(pool).getPublicStore('gcos-demo-store');
    expect(view).toMatchObject({ slug: 'gcos-demo-store', name: 'Mock Demo Store' });
    expect(calls.some((c) => c.sql.includes('public_store_index'))).toBe(true);
    expect(calls.some((c) => c.sql.includes('gcos_tenant_is_active'))).toBe(true);
    expect(calls.some((c) => c.sql.includes('SELECT set_config($1, $2, true)') && c.params[1] === TENANT)).toBe(true);
  });

  it('fails closed for a non-public or unknown slug', async () => {
    const missing = fakePool({ storeIndex: null });
    await expect(service(missing.pool).getPublicStore('unknown')).rejects.toMatchObject({
      message: expect.stringContaining('ORDER_STORE_NOT_PUBLIC'),
    });
    const inactive = fakePool({ active: false });
    await expect(service(inactive.pool).getPublicStore('suspended')).rejects.toBeDefined();
  });
});
