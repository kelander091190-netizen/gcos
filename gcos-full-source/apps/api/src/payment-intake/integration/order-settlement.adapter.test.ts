import { describe, expect, it } from 'vitest';
import type { Pool, PoolClient } from 'pg';
import { OrderSettlementAdapter } from './order-settlement.adapter';

const TENANT = '01J0000000000000000000000A';
const INTENT = '01J0000000000000000000000P';
const ORDER = '01J00000000000000000000001';
const ORDER_NO = 'GC-20261202-ABC12345';
const ITEM = '01J00000000000000000000002';
const FILE = '01J00000000000000000000003';

type Result = { rows: unknown[]; rowCount?: number | null };

class FakeClient {
  readonly calls: Array<{ sql: string; params?: readonly unknown[] }> = [];
  constructor(private readonly handler: (sql: string, params?: readonly unknown[]) => Result) {}
  async query(sql: string, params?: unknown[]): Promise<Result> {
    this.calls.push({ sql, params });
    return this.handler(sql, params);
  }
  release(): void {}
}

class FakePool {
  readonly client = new FakeClient((sql, params) => this.handler(sql, params));
  constructor(private readonly handler: (sql: string, params?: readonly unknown[]) => Result) {}
  async connect(): Promise<PoolClient> {
    return this.client as unknown as PoolClient;
  }
}

function baseHandler(status: string, updateRowCount = 1) {
  return (sql: string): Result => {
    if (sql.includes('FROM public.checkout_attempt')) {
      return { rows: [{ order_id: ORDER, order_no: ORDER_NO }], rowCount: 1 };
    }
    if (sql.includes('FROM public.customer_order') && sql.includes('FOR UPDATE')) {
      return { rows: [{ status }], rowCount: 1 };
    }
    if (sql.includes('FROM public.customer_order')) {
      return { rows: [{ status }], rowCount: 1 };
    }
    if (sql.includes('UPDATE public.customer_order')) {
      return { rows: [], rowCount: updateRowCount };
    }
    if (sql.includes('FROM public.order_item')) {
      return {
        rows: [{ id: ITEM, digital_file_id: FILE, buyer_email: 'buyer@example.com' }],
        rowCount: 1,
      };
    }
    if (sql.includes('INSERT INTO public.delivery_entitlement')) return { rows: [], rowCount: 1 };
    if (sql.includes('UPDATE public.order_fulfillment_bridge')) return { rows: [], rowCount: 1 };
    return { rows: [], rowCount: 0 };
  };
}

const input = {
  tenantId: TENANT,
  paymentIntentId: INTENT,
  orderReference: ORDER_NO,
  externalEventId: 'evt-1',
};

describe('OrderSettlementAdapter', () => {
  it('moves a pending order to paid and creates entitlement once', async () => {
    const pool = new FakePool(baseHandler('pending_payment'));
    const outcome = await new OrderSettlementAdapter(pool as unknown as Pool).markPaidOnce(input);

    expect(outcome).toBe('FULFILLED');
    const sql = pool.client.calls.map((c) => c.sql);
    expect(sql.some((s) => s.includes("SET status = 'paid'"))).toBe(true);
    expect(sql.some((s) => s.includes('INSERT INTO public.delivery_entitlement'))).toBe(true);
    expect(sql.some((s) => s.includes("SET status = 'fulfilled'"))).toBe(true);
  });

  it('is idempotent on an already paid order', async () => {
    const pool = new FakePool(baseHandler('paid'));
    const outcome = await new OrderSettlementAdapter(pool as unknown as Pool).markPaidOnce(input);

    expect(outcome).toBe('ALREADY_FULFILLED');
    const sql = pool.client.calls.map((c) => c.sql);
    expect(sql.some((s) => s.includes('UPDATE public.customer_order'))).toBe(false);
    expect(sql.some((s) => s.includes('INSERT INTO public.delivery_entitlement'))).toBe(true);
  });

  it('rejects a cancelled order and never creates entitlement', async () => {
    const pool = new FakePool(baseHandler('cancelled'));
    const outcome = await new OrderSettlementAdapter(pool as unknown as Pool).markPaidOnce(input);

    expect(outcome).toBe('REJECTED');
    const sql = pool.client.calls.map((c) => c.sql);
    expect(sql.some((s) => s.includes('INSERT INTO public.delivery_entitlement'))).toBe(false);
    expect(sql.some((s) => s.includes('UPDATE public.customer_order'))).toBe(false);
  });

  it('fails closed when checkout binding does not match tenant/order reference', async () => {
    const pool = new FakePool((sql) => {
      if (sql.includes('FROM public.checkout_attempt')) return { rows: [], rowCount: 0 };
      return { rows: [], rowCount: 0 };
    });
    const outcome = await new OrderSettlementAdapter(pool as unknown as Pool).markPaidOnce(input);

    expect(outcome).toBe('REJECTED');
    const sql = pool.client.calls.map((c) => c.sql);
    expect(sql.some((s) => s.includes('FROM public.customer_order'))).toBe(false);
  });

  it('reconciles a lost CAS as ALREADY_FULFILLED without a second paid transition', async () => {
    const base = baseHandler('pending_payment', 0);
    const pool = new FakePool((sql) => {
      if (sql.includes('FROM public.customer_order') && !sql.includes('FOR UPDATE')) {
        return { rows: [{ status: 'paid' }], rowCount: 1 };
      }
      return base(sql);
    });
    const outcome = await new OrderSettlementAdapter(pool as unknown as Pool).markPaidOnce(input);

    expect(outcome).toBe('ALREADY_FULFILLED');
    const sql = pool.client.calls.map((c) => c.sql);
    expect(sql.filter((s) => s.includes('UPDATE public.customer_order'))).toHaveLength(1);
  });
});
