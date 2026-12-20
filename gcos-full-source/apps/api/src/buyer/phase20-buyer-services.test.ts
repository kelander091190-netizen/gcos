import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createHash } from 'node:crypto';
import { normalizeEmail } from '../auth/crypto';
import { TENANT_ASSERTION_SECRET_ENV } from '../db/tenant-assertion';
import { BuyerDomainError } from './buyer.errors';
import { BuyerOrderResolverService } from './buyer-order-resolver.service';
import { BuyerFulfillmentService } from './buyer-fulfillment.service';
import { BuyerCartRecoveryService } from './buyer-cart-recovery.service';
import { GuestOrderTrustAnchorService } from './guest-order-trust-anchor.service';
import type { BuyerContext } from './buyer.types';

const BUYER_REF = 'guest_01J00000000000000000000001';
const SESSION_ID = '01J00000000000000000000011';
const TENANT_ID = '01J00000000000000000000000';
const ORDER_ID = '01J00000000000000000000022';
const ORDER_NO = 'GC-20261208-AB12CD34';

// These mock tests queue one fake result per withTenant() SQL call. Unset the
// R1.3.2 assertion secret so withTenant does not append an extra set_config;
// assertion issuance is covered by dedicated R1.3.2 integration tests.
beforeEach(() => vi.stubEnv(TENANT_ASSERTION_SECRET_ENV, ''));
afterEach(() => vi.unstubAllEnvs());

const buyer: BuyerContext = {
  buyerSessionId: SESSION_ID,
  buyerRef: BUYER_REF,
  appUserId: null,
  emailVerified: true,
  riskState: 'active',
  csrfHash: 'a'.repeat(64),
};

function anchorsFor(pool: unknown): GuestOrderTrustAnchorService {
  return new GuestOrderTrustAnchorService(pool as never);
}

function sessionQueryResult(email: string | null) {
  return { rows: email ? [{ email }] : [], rowCount: email ? 1 : 0 };
}

function anchorResult(email: string) {
  return {
    rows: [
      {
        anchor_id: '01J00000000000000000000033',
        order_id: ORDER_ID,
        tenant_id: TENANT_ID,
        email_digest: createHash('sha256').update(normalizeEmail(email)).digest('hex'),
        anchor_state: 'ACTIVE',
      },
    ],
    rowCount: 1,
  };
}

/** Minimal pg Pool fake: pool.query for direct reads, connect() for RLS transactions. */
function fakePool(values: unknown[]) {
  const queue = [...values];
  const query = vi.fn(async (_sql?: string, _params?: unknown[]) => {
    const next = queue.shift();
    if (next instanceof Error) throw next;
    return next as never;
  });
  const client = {
    query: vi.fn(async (_sql?: string, _params?: unknown[]) => {
      const next = queue.shift();
      if (next instanceof Error) throw next;
      return next as never;
    }),
    release: vi.fn(),
  };
  const pool = { query, connect: vi.fn(async () => client) };
  return { pool, client };
}

describe('Phase 24 B-02 — display order number resolver', () => {
  it('resolves through the trust anchor and reads the order under tenant RLS', async () => {
    const { pool, client } = fakePool([
      sessionQueryResult('Buyer@Example.test'),
      anchorResult('Buyer@Example.test'),
      { rows: [], rowCount: 0 }, // BEGIN
      { rows: [], rowCount: 0 }, // set_config
      {
        rows: [
          {
            id: ORDER_ID,
            tenant_id: TENANT_ID,
            order_no: ORDER_NO,
            status: 'paid',
            amount_minor: '1234',
            pricing_currency: 'CNY',
            is_mock_payment: true,
          },
        ],
        rowCount: 1,
      },
      { rows: [], rowCount: 0 }, // COMMIT
    ]);
    const service = new BuyerOrderResolverService(pool as never, anchorsFor(pool));
    const resolved = await service.resolveOwnedOrder(buyer, ORDER_NO);

    expect(resolved).toEqual({
      orderId: ORDER_ID,
      tenantId: TENANT_ID,
      orderNo: ORDER_NO,
      status: 'paid',
      amountMinor: 1234,
      pricingCurrency: 'CNY',
      isMockPayment: true,
    });
    expect(pool.query.mock.calls[1][0]).toContain('gcos_guest_order_trust_anchor_lookup');
    expect(
      client.query.mock.calls.some((call: unknown[]) => String(call[0]).includes('customer_order')),
    ).toBe(true);
    expect(client.release).toHaveBeenCalledOnce();
  });

  it('rejects malformed order numbers before any query', async () => {
    const { pool } = fakePool([]);
    const service = new BuyerOrderResolverService(pool as never, anchorsFor(pool));
    await expect(service.resolveOwnedOrder(buyer, 'bad-id')).rejects.toBeInstanceOf(
      BuyerDomainError,
    );
    expect(pool.query).not.toHaveBeenCalled();
  });

  it('fails closed when the session has no trusted email', async () => {
    const { pool } = fakePool([sessionQueryResult(null)]);
    const service = new BuyerOrderResolverService(pool as never, anchorsFor(pool));
    await expect(service.resolveOwnedOrder(buyer, ORDER_NO)).rejects.toMatchObject({
      code: 'BUYER_SESSION_INVALID',
    });
    expect(pool.query).toHaveBeenCalledTimes(1);
  });
});

describe('Phase 24 B-03 — authoritative fulfillment view', () => {
  it('returns server-side entitlement, bridge and refund facts', async () => {
    const { pool } = fakePool([
      sessionQueryResult('buyer@example.test'),
      anchorResult('buyer@example.test'),
      { rows: [], rowCount: 0 }, // BEGIN
      { rows: [], rowCount: 0 }, // set_config
      { rows: [{ status: 'paid', is_mock_payment: true }], rowCount: 1 },
      {
        rows: [
          {
            id: '01J00000000000000000000044',
            file_id: '01J00000000000000000000055',
            status: 'ACTIVE',
            created_at: '2026-12-09T00:00:00.000Z',
          },
        ],
        rowCount: 1,
      },
      { rows: [{ status: 'DELIVERED' }], rowCount: 1 },
      {
        rows: [
          {
            list: [
              {
                orderId: ORDER_ID,
                status: 'REQUESTED',
                createdAt: '2026-12-09T00:00:00.000Z',
              },
            ],
          },
        ],
        rowCount: 1,
      },
      { rows: [], rowCount: 0 }, // COMMIT
    ]);
    const service = new BuyerFulfillmentService(pool as never, anchorsFor(pool));
    await expect(service.get(buyer, ORDER_NO)).resolves.toEqual({
      orderNo: ORDER_NO,
      orderStatus: 'paid',
      paymentFactMode: 'MOCK_ONLY',
      entitlements: [
        {
          id: '01J00000000000000000000044',
          fileId: '01J00000000000000000000055',
          status: 'ACTIVE',
          createdAt: '2026-12-09T00:00:00.000Z',
        },
      ],
      serviceFulfillment: [],
      serviceFulfillmentStatus: 'BLOCKED_MIGRATION_0043',
      fulfillmentBridgeStatus: 'DELIVERED',
      latestRefundStatus: 'REQUESTED',
    });
    expect(pool.query.mock.calls[1][0]).toContain('gcos_guest_order_trust_anchor_lookup');
  });

  it('does not expose a view when the trust anchor cannot resolve the order', async () => {
    const { pool } = fakePool([
      sessionQueryResult('buyer@example.test'),
      { rows: [], rowCount: 0 },
    ]);
    const service = new BuyerFulfillmentService(pool as never, anchorsFor(pool));
    await expect(service.get(buyer, ORDER_NO)).rejects.toMatchObject({
      code: 'BUYER_ORDER_NOT_FOUND',
      status: 404,
    });
  });
});

describe('Phase 20 B-05 — cart recovery boundary', () => {
  it('does not trust a client buyerId and returns no candidates without anchors', async () => {
    const { pool } = fakePool([]);
    pool.query.mockResolvedValue({ rows: [], rowCount: 0 } as never);
    const carts = { get: vi.fn() };
    const service = new BuyerCartRecoveryService(pool as never, carts as never);
    const view = await service.recover(buyer);
    expect(view.conflictStrategy).toBe('EXPLICIT_SELECTION_ONLY');
    expect(view.candidates).toEqual([]);
    expect(carts.get).not.toHaveBeenCalled();
    for (const call of pool.query.mock.calls) {
      expect(JSON.stringify(call[1] ?? [])).not.toContain('buyerId');
    }
  });

  it('rejects malformed cart ids before any claim write', async () => {
    const { pool } = fakePool([]);
    const carts = { get: vi.fn() };
    const service = new BuyerCartRecoveryService(pool as never, carts as never);
    await expect(service.claim('not-a-ulid', buyer, 'req-1')).rejects.toMatchObject({
      code: 'VALIDATION_ERROR',
    });
    expect(pool.query).not.toHaveBeenCalled();
    expect(carts.get).not.toHaveBeenCalled();
  });
});
