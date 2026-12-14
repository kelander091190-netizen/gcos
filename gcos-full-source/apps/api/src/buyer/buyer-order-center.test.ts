import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import type { Pool } from 'pg';
import { BuyerOrderCenterController } from './buyer-order-center.controller';
import { BuyerOrderCenterService } from './buyer-order-center.service';
import { GuestOrderTrustAnchorService } from './guest-order-trust-anchor.service';
import type { BuyerContext } from './buyer.types';

const buyer: BuyerContext = {
  buyerSessionId: '01J00000000000000000000001',
  buyerRef: 'guest_01J00000000000000000000002',
  appUserId: null,
  emailVerified: false,
  riskState: 'active',
  csrfHash: 'a'.repeat(64),
};

function makeService(email: string | null, items: unknown[] = []) {
  const query = vi.fn(async (sql: string, _params?: unknown[]) => {
    if (sql.includes('FROM buyer_session')) {
      return { rows: email === null ? [] : [{ email }], rowCount: email === null ? 0 : 1 };
    }
    if (sql.includes('gcos_buyer_order_list')) {
      return { rows: [{ list: items }], rowCount: 1 };
    }
    throw new Error(`unexpected SQL: ${sql}`);
  });
  const pool = { query } as unknown as Pool;
  const anchors = new GuestOrderTrustAnchorService(pool);
  return { service: new BuyerOrderCenterService(pool, anchors), query, anchors };
}

describe('GET /buyer/orders', () => {
  it('derives the email digest from the active session and calls the trust-anchor function', async () => {
    const item = {
      order_no: 'GC-20261206-ABC12345',
      status: 'paid',
      buyer_email: 'buyer@example.com',
      amount_minor: 1000,
      pricing_currency: 'USD',
      product_name: '数字商品',
      is_mock_payment: true,
      paid_at: null,
      created_at: new Date().toISOString(),
    };
    const { service, query, anchors } = makeService(' Buyer@Example.com ', [item]);
    const view = await service.list(buyer, 'req-1');
    expect(view.items).toEqual([item]);
    const call = query.mock.calls[1] as [string, unknown[] | undefined];
    expect(call[0]).toContain('public.gcos_buyer_order_list');
    expect(call[1]).toEqual([buyer.buyerRef, anchors.emailDigest('buyer@example.com')]);
  });

  it('fails closed when the buyer session has no trusted email', async () => {
    const { service } = makeService(null);
    await expect(service.list(buyer, 'req-1')).rejects.toMatchObject({
      code: 'BUYER_SESSION_INVALID',
    });
  });

  it('requires the buyer session guard at the controller', async () => {
    const controller = new BuyerOrderCenterController({ list: vi.fn() } as never);
    await expect(
      controller.list({ requestId: 'req-1', buyer: undefined } as never),
    ).rejects.toMatchObject({
      status: 401,
    });
  });
});

describe('0029 buyer order list migration', () => {
  const sql = readFileSync(
    resolve(__dirname, '../../../../infrastructure/db/0029_buyer_order_list.sql'),
    'utf8',
  );

  it('grants only EXECUTE on the definer function and filters by anchor principal', () => {
    expect(sql).toContain('gcos_buyer_order_list');
    expect(sql).toContain("a.anchor_state = 'ACTIVE'");
    expect(sql).toContain('a.email_digest = p_email_digest::CHAR(64)');
    expect(sql).toContain(
      'GRANT EXECUTE ON FUNCTION public.gcos_buyer_order_list(TEXT, TEXT) TO gcos_app',
    );
    expect(sql).not.toMatch(
      /GRANT\s+(SELECT|ALL)[^;]*ON\s+(TABLE\s+)?public\.(guest_order_trust_anchor|customer_order)/i,
    );
    expect(sql).not.toContain('SECURITY INVOKER');
  });
});
