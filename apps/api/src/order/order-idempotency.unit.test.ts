import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { Pool } from 'pg';
import { OrderService } from './order.service';

/**
 * GAP-LEGACY-01 unit coverage for the OPTIONAL idempotency key on the legacy
 * POST /public/orders path. Uses a fake withTenant client (no real PG/MinIO),
 * matching the pattern in order-cancel.unit.test.ts. It asserts that:
 *  - a fresh key creates exactly one order and returns the token once;
 *  - a repeated key replays that order with no second INSERT and no reissued
 *    plaintext token;
 *  - a concurrent INSERT conflict is reconciled by replay, not duplication;
 *  - malformed keys are rejected server-side (x-request-id is never a key);
 *  - the no-key path stays byte-for-byte legacy (no extra SELECT / no key param).
 */

const TENANT = '01J' + '0'.repeat(22) + '3';
const STORE_ID = '01J' + '0'.repeat(22) + '4';
const PRODUCT_ID = '01J' + '0'.repeat(22) + '5';
const FILE_ID = '01J' + '0'.repeat(22) + '6';
const REPLAY_ROW = {
  order_no: 'GC-20261213-ABC12345',
  status: 'pending_payment',
  buyer_email: 'buyer@example.com',
  amount_minor: '1250',
  pricing_currency: 'USD',
  product_name_snapshot: 'digital goods',
  is_mock_payment: true,
  created_at: new Date('2026-12-13T00:00:00.000Z'),
};

const { clientQuery } = vi.hoisted(() => ({ clientQuery: vi.fn() }));
vi.mock('../db/database.module', () => ({
  DATABASE_POOL: 'DATABASE_POOL',
  withTenant: async (_pool: unknown, _params: unknown, fn: (client: unknown) => Promise<unknown>) =>
    fn({ query: clientQuery }),
}));

interface SetupOptions {
  /** Static rows, or a function keyed by the replay-select call index. */
  replayRows?: unknown[] | ((callIndex: number) => unknown[]);
  orderInsertRowCount?: number;
}

function setup(opts: SetupOptions = {}) {
  const state = { orderInserts: 0, replaySelects: 0, insertParams: [] as unknown[][] };
  const pool = {
    query: vi.fn(async (sql: string) => {
      if (sql.includes('FROM public_store_index')) {
        return {
          rows: [{ tenant_id: TENANT, store_id: STORE_ID, is_public: true }],
          rowCount: 1,
        };
      }
      if (sql.includes('gcos_tenant_is_active')) return { rows: [{ active: true }], rowCount: 1 };
      throw new Error(`unexpected pool SQL: ${sql}`);
    }),
  } as unknown as Pool;

  clientQuery.mockReset();
  clientQuery.mockImplementation(async (sql: string, params?: unknown[]) => {
    if (sql.includes('FROM store WHERE')) return { rows: [{ id: STORE_ID }], rowCount: 1 };
    if (sql.includes('FROM product')) {
      return {
        rows: [
          {
            id: PRODUCT_ID,
            name: 'digital goods',
            description: null,
            amount_minor: '1250',
            pricing_currency: 'USD',
            digital_file_id: FILE_ID,
            cover_file_id: null,
          },
        ],
        rowCount: 1,
      };
    }
    if (sql.includes('FROM file_object')) return { rows: [{ id: FILE_ID }], rowCount: 1 };
    if (sql.includes('SELECT') && sql.includes('idempotency_key=$4')) {
      const callIndex = state.replaySelects;
      state.replaySelects += 1;
      const rows =
        typeof opts.replayRows === 'function' ? opts.replayRows(callIndex) : (opts.replayRows ?? []);
      return { rows, rowCount: rows.length };
    }
    if (sql.includes('INSERT INTO customer_order')) {
      state.orderInserts += 1;
      state.insertParams.push(params ?? []);
      const rc = opts.orderInsertRowCount ?? 1;
      return { rows: rc ? [{ id: 'order' }] : [], rowCount: rc };
    }
    if (sql.includes('INSERT INTO order_item')) return { rows: [], rowCount: 1 };
    if (sql.includes('INSERT INTO order_access')) return { rows: [], rowCount: 1 };
    throw new Error(`unexpected client SQL: ${sql}`);
  });

  return { orders: new OrderService(pool, {} as never, 'test-bucket'), state };
}

function dto(idempotencyKey?: string) {
  return {
    storeSlug: 'my-shop',
    productId: PRODUCT_ID,
    buyerEmail: 'Buyer@Example.com',
    ...(idempotencyKey !== undefined ? { idempotencyKey } : {}),
  };
}

describe('POST /public/orders idempotency (unit, GAP-LEGACY-01)', () => {
  let prevNodeEnv: string | undefined;
  let prevMockFlag: string | undefined;
  beforeAll(() => {
    prevNodeEnv = process.env.NODE_ENV;
    prevMockFlag = process.env.MOCK_PAYMENT_ENABLED;
    process.env.NODE_ENV = 'development';
    process.env.MOCK_PAYMENT_ENABLED = 'true';
  });
  afterAll(() => {
    if (prevNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = prevNodeEnv;
    if (prevMockFlag === undefined) delete process.env.MOCK_PAYMENT_ENABLED;
    else process.env.MOCK_PAYMENT_ENABLED = prevMockFlag;
  });

  it('creates exactly one order for a fresh validated key and returns the token once', async () => {
    const { orders, state } = setup();
    const view = await orders.createOrder(dto('idem-20261213-0001'));

    expect(state.orderInserts).toBe(1);
    expect(state.insertParams[0]).toHaveLength(12);
    expect(state.insertParams[0][11]).toBe('idem-20261213-0001');
    expect(view.order_no).toMatch(/^GC-\d{8}-[A-Z0-9]{8}$/);
    expect(view.access_token.length).toBeGreaterThan(30);
    expect(view.idempotent).toBe(false);
    expect(view.access_token_returned).toBe(true);
  });

  it('replays the same order for a repeated key without a second INSERT or token', async () => {
    const { orders, state } = setup({ replayRows: [REPLAY_ROW] });
    const view = await orders.createOrder(dto('idem-20261213-0001'));

    expect(state.replaySelects).toBe(1);
    expect(state.orderInserts).toBe(0);
    expect(view.order_no).toBe(REPLAY_ROW.order_no);
    expect(view.amount_minor).toBe(1250);
    expect(view.idempotent).toBe(true);
    expect(view.access_token_returned).toBe(false);
    expect(view.access_token).toBe('');
  });

  it('reconciles a concurrent INSERT conflict by replay instead of duplicating', async () => {
    // First (pre-insert) replay check finds nothing; the INSERT loses the race
    // (rowCount 0); the follow-up replay finds the winner's committed row.
    const { orders, state } = setup({
      orderInsertRowCount: 0,
      replayRows: (callIndex) => (callIndex === 0 ? [] : [REPLAY_ROW]),
    });
    const view = await orders.createOrder(dto('idem-20261213-0002'));

    expect(state.orderInserts).toBe(1);
    expect(state.replaySelects).toBe(2);
    expect(view.order_no).toBe(REPLAY_ROW.order_no);
    expect(view.idempotent).toBe(true);
    expect(view.access_token).toBe('');
  });

  it('rejects malformed keys server-side (never trusts x-request-id as a key)', async () => {
    const short = setup();
    await expect(short.orders.createOrder(dto('short'))).rejects.toMatchObject({ status: 400 });
    expect(short.state.orderInserts).toBe(0);

    const spaced = setup();
    await expect(
      spaced.orders.createOrder(dto('idem key with spaces')),
    ).rejects.toMatchObject({ status: 400 });
    expect(spaced.state.orderInserts).toBe(0);
  });

  it('keeps the legacy no-key path unchanged (no replay SELECT, no key param)', async () => {
    const { orders, state } = setup();
    const view = await orders.createOrder(dto());

    expect(state.replaySelects).toBe(0);
    expect(state.orderInserts).toBe(1);
    expect(state.insertParams[0]).toHaveLength(11);
    expect(view.access_token.length).toBeGreaterThan(30);
    expect(view.access_token_returned).toBe(true);
  });
});
