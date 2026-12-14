import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { newUlid } from '@gcos/shared';
import type { AuthContext } from '../auth/session.guard';
import { withTenant } from '../db/database.module';
import {
  ALLOWED_TEST_DB_NAMES, APP_DB_USER, FROZEN_TEST_DB_NAME, loadTestDbEnvFile,
} from '../db/test-db.config';
import { QuoteService } from '../quote/quote.service';
import {
  cleanupFixtures,
  createHarnessPools,
  detectFixtureResidual,
  makeCartService,
  newFixtureIds,
  plaintextToken,
  buyerRef,
  seedFixtures,
  type FixtureIds,
  type HarnessPools,
} from './cart.postgres.integration.harness';

/**
 * CART-T1..T12 — REAL PostgreSQL integration suite.
 *
 * HARNESS REPAIR COMPLETE (static only). This file is gated by RUN_DB_TESTS=1
 * and a fail-closed loadTestDbConfig(). It is NOT executed in the repair task.
 * When TEST_DB_ENV_FILE is set, credentials are loaded through the CRLF/LF-safe
 * parser that normalizes only line endings and never trims value characters.
 * Every test seeds its own run_id/ULID-scoped fixtures and cleans them up by
 * exact ID sets, including public_store_index. No TRUNCATE CASCADE, no
 * shared-table reset, no CartModule swap.
 *
 * CART-T8 and CART-T9 remain NOT APPLICABLE (DB) because frozen 0014 contains
 * no cart trigger. Never describe them as DB trigger PASS.
 */

const describeDb = process.env.RUN_DB_TESTS === '1' ? describe : describe.skip;

type PgFailure = { code?: unknown; constraint?: unknown };
type HttpFailure = { getStatus?: () => number; status?: number; message?: string };

function expectPgFailure(error: unknown, code: string, constraint?: string): void {
  const pg = (typeof error === 'object' && error !== null ? error : {}) as PgFailure;
  expect(pg.code).toBe(code);
  if (constraint !== undefined) expect(pg.constraint).toBe(constraint);
}

async function expectSqlRejection(
  work: Promise<unknown>,
  code: string,
  constraint?: string,
): Promise<void> {
  try {
    await work;
  } catch (error) {
    expectPgFailure(error, code, constraint);
    return;
  }
  throw new Error(`EXPECTED_SQL_REJECTION:${code}:${constraint ?? '-'}`);
}

async function expectHttpRejection(work: Promise<unknown>, statuses: number[]): Promise<void> {
  try {
    await work;
  } catch (error) {
    const candidate = (typeof error === 'object' && error !== null ? error : {}) as HttpFailure;
    const status =
      typeof candidate.getStatus === 'function' ? candidate.getStatus() : candidate.status;
    expect(statuses).toContain(status);
    expect(candidate.message ?? '').not.toContain('INTERNAL_ERROR');
    return;
  }
  throw new Error(`EXPECTED_HTTP_REJECTION:${statuses.join(',')}`);
}

type CountResult = { rows: Array<Record<string, unknown>> };

async function countRows(
  pool: { query: (sql: string, values?: unknown[]) => Promise<CountResult> },
  sql: string,
  values: unknown[],
): Promise<number> {
  const result = await pool.query(sql, values);
  return Number(result.rows[0].count);
}

function auth(ids: FixtureIds, tenantId = ids.tenantA): AuthContext {
  return {
    userId: ids.userA,
    tenantId,
    role: 'BUYER',
    sessionId: ids.runId,
  };
}

describeDb('CART-T1..T12 PostgreSQL integration (RUN_DB_TESTS=1 only)', () => {
  let pools: HarnessPools;
  let ids: FixtureIds;
  let currencyInserted = false;

  beforeAll(() => {
    // CLEANUP-REPAIR-003: if an env-file path is supplied, normalize CRLF/LF
    // only. The loader never prints or logs a credential and never trims the
    // password value. Directly supplied process.env remains valid too.
    const envFile = process.env.TEST_DB_ENV_FILE;
    if (envFile !== undefined && envFile.length > 0) {
      loadTestDbEnvFile(envFile);
    }
    pools = createHarnessPools();
    // P26-H: preserve frozen identity intent while accepting the explicit
    // isolated-test allowlist. Never silently skip or broaden to arbitrary DBs.
    expect(ALLOWED_TEST_DB_NAMES.has(pools.config.database)).toBe(true);
    expect(FROZEN_TEST_DB_NAME).toBe('gcos_mvp05_s2_test');
  });

  beforeEach(async () => {
    ids = newFixtureIds();
    currencyInserted = false;
    try {
      currencyInserted = await seedFixtures(pools.adminPool, ids);
    } catch (error) {
      // FIXTURE-REPAIR-002: on any seed failure, capture a read-only residual
      // snapshot for this run's exact ids before propagating. Atomic rollback
      // inside seedFixtures should leave every count at zero.
      const residual = await detectFixtureResidual(pools.adminPool, ids);
      const nonzero = Object.entries(residual).filter(([, count]) => count !== 0);
      // eslint-disable-next-line no-console
      console.error(
        `FIXTURE_SEED_FAILURE residual run_id=${ids.runId} ` +
          `${JSON.stringify(residual)} nonzero=${JSON.stringify(nonzero)}`,
      );
      throw error;
    }
  });

  afterEach(async () => {
    await cleanupFixtures(pools.adminPool, ids, currencyInserted);
    // CLEANUP-REPAIR-003: cleanup is not trusted by assertion. Probe this
    // run's exact ids (including public_store_index) and fail closed if any
    // expected residue remains after cleanup.
    const residual = await detectFixtureResidual(pools.adminPool, ids);
    const nonzero = Object.entries(residual).filter(([, count]) => count !== 0);
    expect(nonzero).toEqual([]);
  });

  afterAll(async () => {
    await Promise.all([pools.appPool.end(), pools.appPool2.end(), pools.adminPool.end()]);
  });

  it('CART-T1 creates a cart through CartService and verifies cross-tenant reads return null', async () => {
    const { service, repository } = makeCartService(pools.appPool);
    const view = await service.create(
      { buyerEmail: buyerRef(ids, 't1'), quoteId: ids.quoteA },
      auth(ids),
      `CART-T1-${ids.runId}`,
    );

    expect(view.tenantId).toBe(ids.tenantA);
    expect(view.quoteId).toBe(ids.quoteA);
    expect(await repository.findById(ids.tenantA, view.cartId)).not.toBeNull();
    expect(await repository.findById(ids.tenantB, view.cartId)).toBeNull();
  });

  it('CART-T2 two independent clients: exactly one active cart for tenant/store/buyer', async () => {
    const first = makeCartService(pools.appPool);
    const second = makeCartService(pools.appPool2);
    const buyer = buyerRef(ids, 't2');
    const dto = { buyerEmail: buyer, quoteId: ids.quoteA };
    const results = await Promise.allSettled([
      first.service.create(dto, auth(ids), `CART-T2-A-${ids.runId}`),
      second.service.create(dto, auth(ids), `CART-T2-B-${ids.runId}`),
    ]);

    const fulfilled = results.filter((r) => r.status === 'fulfilled');
    const rejected = results.filter((r) => r.status === 'rejected') as PromiseRejectedResult[];

    // CONTRACT-RECONCILIATION (2026-12-10): the invariant under test is
    // "exactly one active cart per tenant+store+buyer" (frozen 0014 partial
    // unique index cart_active_buyer_uq). Two legal outcomes satisfy it:
    //   (a) loser loses the INSERT race -> 23505 on cart_active_buyer_uq;
    //   (b) loser observed the winner's COMMITTED row first -> Q-03 reuse path
    //       returns the SAME cart (idempotent create), so both settle fulfilled.
    // The previous assertion forced outcome (a) only, which is an
    // implementation detail, not the invariant. The DB row count below remains
    // the authoritative check and is not weakened.
    expect(fulfilled.length).toBeGreaterThanOrEqual(1);
    if (rejected.length > 0) {
      expect(rejected).toHaveLength(1);
      expectPgFailure(rejected[0].reason, '23505', 'cart_active_buyer_uq');
    }
    const fulfilledIds = fulfilled.map(
      (r) => (r as PromiseFulfilledResult<{ cartId: string }>).value.cartId,
    );
    expect(new Set(fulfilledIds).size).toBe(1);

    const activeCount = await countRows(
      pools.adminPool,
      `SELECT count(*)::int AS count FROM cart
        WHERE tenant_id::text = $1 AND store_id::text = $2 AND buyer_ref = $3 AND status = 'active'`,
      [ids.tenantA, ids.storeA, buyer],
    );
    expect(activeCount).toBe(1);
  });

  it('CART-T3 two independent clients with same expectedVersion: one wins, one returns null', async () => {
    const read = makeCartService(pools.appPool).repository;
    const current = await read.findById(ids.tenantA, ids.cartA);
    expect(current).not.toBeNull();
    const expectedVersion = current!.version;
    const next = { ...current!, version: expectedVersion + 1 };

    const first = makeCartService(pools.appPool).repository;
    const second = makeCartService(pools.appPool2).repository;
    const results = await Promise.all([
      first.compareAndSave(next, expectedVersion),
      second.compareAndSave(next, expectedVersion),
    ]);
    expect(results.filter((result) => result !== null)).toHaveLength(1);

    const after = await read.findById(ids.tenantA, ids.cartA);
    expect(after?.version).toBe(expectedVersion + 1);
  });

  it('CART-T4 cross-store product is rejected by cart_item_cart_store_tenant_fk; frozen active-store uniqueness intact', async () => {
    // FIXTURE-REPAIR-002: store_tenant_active_uq is a PARTIAL unique index
    // ON store(tenant_id) WHERE deleted_at IS NULL. The second store of
    // tenantA is therefore created ARCHIVED (deleted_at set), which is legal
    // without weakening the frozen constraint. Assert exactly one active
    // store remains for tenantA before exercising the composite FK.
    const activeStores = await countRows(
      pools.adminPool,
      'SELECT count(*)::int AS count FROM store WHERE tenant_id::text = $1 AND deleted_at IS NULL',
      [ids.tenantA],
    );
    expect(activeStores).toBe(1);

    const archived = await pools.adminPool.query(
      'SELECT deleted_at FROM store WHERE id::text = $1 AND tenant_id::text = $2',
      [ids.storeOther, ids.tenantA],
    );
    expect(archived.rows[0]).toBeDefined();
    expect(archived.rows[0].deleted_at).not.toBeNull();

    // cartA is anchored to storeA, so a cart_item referencing the archived
    // storeOther violates cart_item_cart_store_tenant_fk (cart_id,store_id,
    // tenant_id) -> cart(id,store_id,tenant_id). No frozen constraint changed.
    await expectSqlRejection(
      withTenant(pools.appPool, { tenantId: ids.tenantA }, async (client) => {
        await client.query(
          `INSERT INTO cart_item
             (id, tenant_id, cart_id, product_id, store_id, quantity,
              unit_amount_minor, pricing_currency, name_snapshot)
           VALUES ($1,$2,$3,$4,$5,1,1000,'USD','archived-store-product')`,
          [newUlid(), ids.tenantA, ids.cartA, ids.productOtherStore, ids.storeOther],
        );
      }),
      '23503',
      'cart_item_cart_store_tenant_fk',
    );
  });

  it('CART-T5 an out-of-range unit_amount_minor is rejected by CHECK', async () => {
    await expectSqlRejection(
      withTenant(pools.appPool, { tenantId: ids.tenantA }, async (client) => {
        await client.query(
          `INSERT INTO cart_item
             (id, tenant_id, cart_id, product_id, store_id, quantity,
              unit_amount_minor, pricing_currency, name_snapshot)
           VALUES ($1,$2,$3,$4,$5,1,$6,'USD','oversized')`,
          [newUlid(), ids.tenantA, ids.cartA, ids.productA, ids.storeA, '9007199254740992'],
        );
      }),
      '23514',
      'cart_item_unit_amount_minor_check',
    );
  });

  it('CART-T6 consumed/expired/cancelled quotes cannot anchor a new cart', async () => {
    const { service } = makeCartService(pools.appPool);
    const cases: Array<[string, string]> = [
      [ids.quoteConsumed, 'consumed'],
      [ids.quoteExpired, 'expired'],
      [ids.quoteCancelled, 'cancelled'],
    ];
    for (const [quoteId, label] of cases) {
      await expectHttpRejection(
        service.create(
          { buyerEmail: buyerRef(ids, `t6-${label}`), quoteId },
          auth(ids),
          `CART-T6-${label}-${ids.runId}`,
        ),
        [404, 422],
      );
    }
    const created = await countRows(
      pools.adminPool,
      `SELECT count(*)::int AS count FROM cart
        WHERE tenant_id::text = $1 AND buyer_ref LIKE $2`,
      [ids.tenantA, `buyer-t6-%`],
    );
    expect(created).toBe(0);
  });

  it('CART-T7 revoked credential is not checked at cart create, only at finalize', async () => {
    const { service } = makeCartService(pools.appPool);
    const view = await service.create(
      { buyerEmail: buyerRef(ids, 't7'), quoteId: ids.quoteA },
      auth(ids),
      `CART-T7-CREATE-${ids.runId}`,
    );
    expect(view.quoteId).toBe(ids.quoteA);

    const quoteService = new QuoteService(pools.appPool, {
      check: async () => ({ category: null, status: 'allowed', policyVersion: 'test' }),
    } as never);
    await quoteService.revokeAccess(
      ids.quoteA,
      { accessToken: plaintextToken(ids, 'A') },
      auth(ids),
      `CART-T7-REVOKE-${ids.runId}`,
    );

    const before = await countRows(
      pools.adminPool,
      'SELECT count(*)::int AS count FROM customer_order WHERE tenant_id::text = $1',
      [ids.tenantA],
    );
    await expectHttpRejection(
      quoteService.consumeQuote(
        ids.quoteA,
        {
          buyerEmail: buyerRef(ids, 't7-finalize'),
          requestId: `CART-T7-FINALIZE-${ids.runId}`,
          accessToken: plaintextToken(ids, 'A'),
        },
        auth(ids),
        `CART-T7-FINALIZE-${ids.runId}`,
      ),
      [400, 404],
    );
    const after = await countRows(
      pools.adminPool,
      'SELECT count(*)::int AS count FROM customer_order WHERE tenant_id::text = $1',
      [ids.tenantA],
    );
    expect(after).toBe(before);
  });

  it.skip('CART-T8 NOT APPLICABLE (DB): frozen 0014 has no cancelled->active guard trigger; no DB write is performed', () => {
    // Intentionally empty. Do not enable until a trigger is separately authorized.
  });

  it.skip('CART-T9 NOT APPLICABLE (DB): frozen 0014 has no updated_at trigger; no DB write is performed', () => {
    // Intentionally empty. Application now() behavior is covered by unit tests.
  });

  it('CART-T10 checkout-input is a real read-only service hand-off producing no order rows', async () => {
    const { service } = makeCartService(pools.appPool);
    const before = await countRows(
      pools.adminPool,
      'SELECT count(*)::int AS count FROM customer_order WHERE tenant_id::text = $1',
      [ids.tenantA],
    );
    const input = await service.checkoutInput(ids.cartA, auth(ids), `CART-T10-${ids.runId}`);

    expect(input.cartId).toBe(ids.cartA);
    expect(input.items.length).toBeGreaterThan(0);
    expect(input.subtotalMinor).toBe(1000);
    const keys = Object.keys(input);
    expect(keys).not.toContain('orderId');
    expect(keys).not.toContain('paymentStatus');
    expect(keys).not.toContain('amountFromClient');

    const after = await countRows(
      pools.adminPool,
      'SELECT count(*)::int AS count FROM customer_order WHERE tenant_id::text = $1',
      [ids.tenantA],
    );
    expect(after).toBe(before);
  });

  it('CART-T11 gcos_app has no BYPASSRLS and cross-tenant cart/cart_item UPDATE+DELETE affect 0 rows', async () => {
    const role = await pools.adminPool.query(
      'SELECT rolsuper, rolbypassrls FROM pg_roles WHERE rolname = $1',
      [APP_DB_USER],
    );
    expect(role.rows[0]).toBeDefined();
    expect(role.rows[0].rolsuper).toBe(false);
    expect(role.rows[0].rolbypassrls).toBe(false);

    await withTenant(pools.appPool, { tenantId: ids.tenantB }, async (client) => {
      const cartUpdate = await client.query(
        "UPDATE cart SET status = 'cancelled' WHERE id::text = $1 AND tenant_id::text = $2",
        [ids.cartA, ids.tenantA],
      );
      expect(cartUpdate.rowCount).toBe(0);
      const cartDelete = await client.query(
        'DELETE FROM cart WHERE id::text = $1 AND tenant_id::text = $2',
        [ids.cartA, ids.tenantA],
      );
      expect(cartDelete.rowCount).toBe(0);
      const itemUpdate = await client.query(
        'UPDATE cart_item SET quantity = 99 WHERE id::text = $1 AND tenant_id::text = $2',
        [ids.cartItemA, ids.tenantA],
      );
      expect(itemUpdate.rowCount).toBe(0);
      const itemDelete = await client.query(
        'DELETE FROM cart_item WHERE id::text = $1 AND tenant_id::text = $2',
        [ids.cartItemA, ids.tenantA],
      );
      expect(itemDelete.rowCount).toBe(0);
    });

    const state = await pools.adminPool.query(
      'SELECT status FROM cart WHERE id = $1 AND tenant_id = $2',
      [ids.cartA, ids.tenantA],
    );
    expect(state.rows[0].status).toBe('active');
  });

  it('CART-T12 BIGINT beyond MAX_SAFE_INTEGER fails closed at DB CHECK and leaves data unchanged', async () => {
    await expectSqlRejection(
      withTenant(pools.appPool, { tenantId: ids.tenantA }, async (client) => {
        await client.query(
          `UPDATE cart_item SET unit_amount_minor = $1
            WHERE id::text = $2 AND tenant_id::text = $3`,
          ['9007199254740992', ids.cartItemA, ids.tenantA],
        );
      }),
      '23514',
      'cart_item_unit_amount_minor_check',
    );
    const after = await pools.adminPool.query(
      'SELECT unit_amount_minor::text AS amount FROM cart_item WHERE id = $1 AND tenant_id = $2',
      [ids.cartItemA, ids.tenantA],
    );
    expect(after.rows[0].amount).toBe('1000');
  });
});
