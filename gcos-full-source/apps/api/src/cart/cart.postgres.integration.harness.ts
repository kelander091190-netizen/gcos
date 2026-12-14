import { createHash } from 'node:crypto';
import { Pool } from 'pg';
import { newUlid } from '@gcos/shared';
import { hashToken } from '../auth/crypto';
import { withTenant } from '../db/database.module';
import {
  APP_DB_USER,
  FROZEN_TEST_DB_NAME,
  loadTestDbConfig,
  type TestDbConfig,
} from '../db/test-db.config';
import { CartService } from './cart.service';
import { PostgresCartRepository, amountFromDb } from './cart.postgres';
import type { CartProductSnapshot, CartQuoteSnapshot } from './cart.domain';
import type { CartCatalogPort, CartQuotePort } from './cart.ports';

/**
 * Test-only harness for CART-T1..T12. No connection is opened at import time.
 * Every connection is derived from loadTestDbConfig(), which is fail-closed and
 * only accepts an explicit TEST_DATABASE_URL + APP_DB_PASSWORD.
 *
 * Fixtures are scoped by a fresh run_id/ULID on every test. Cleanup uses exact
 * ID sets and never TRUNCATE CASCADE. The frozen database identity
 * gcos_mvp05_s2_test is preserved; it is never renamed or rebuilt here.
 */

export interface HarnessPools {
  config: TestDbConfig;
  appPool: Pool;
  appPool2: Pool;
  adminPool: Pool;
}

export interface FixtureIds {
  runId: string;
  tenantA: string;
  tenantB: string;
  userA: string;
  userB: string;
  storeA: string;
  storeOther: string;
  storeB: string;
  productA: string;
  productOtherStore: string;
  productB: string;
  quoteA: string;
  quoteB: string;
  quoteConsumed: string;
  quoteExpired: string;
  quoteCancelled: string;
  tokenA: string;
  tokenB: string;
  cartA: string;
  cartItemA: string;
}

export function newFixtureIds(): FixtureIds {
  return {
    runId: newUlid(),
    tenantA: newUlid(),
    tenantB: newUlid(),
    userA: newUlid(),
    userB: newUlid(),
    storeA: newUlid(),
    storeOther: newUlid(),
    storeB: newUlid(),
    productA: newUlid(),
    productOtherStore: newUlid(),
    productB: newUlid(),
    quoteA: newUlid(),
    quoteB: newUlid(),
    quoteConsumed: newUlid(),
    quoteExpired: newUlid(),
    quoteCancelled: newUlid(),
    tokenA: newUlid(),
    tokenB: newUlid(),
    cartA: newUlid(),
    cartItemA: newUlid(),
  };
}

/** Crockford base32 ULID, identical to @gcos/shared ULID_RE. */
const FIXTURE_ULID_RE = /^[0-9A-HJKMNP-TV-Z]{26}$/;

/**
 * Fail closed before any fixture write or cleanup: every id must be a
 * well-formed 26-char ULID and all ids must be distinct. This prevents a
 * malformed or partially built id set from turning an exact-ID DELETE into a
 * broad cleanup, and guarantees cleanup can only target this run's ids.
 */
function assertFixtureIds(ids: FixtureIds): void {
  const values = Object.values(ids);
  for (const value of values) {
    if (typeof value !== 'string' || !FIXTURE_ULID_RE.test(value)) {
      throw new TypeError('cart harness: fixture id set contains a non-ULID value');
    }
  }
  if (new Set(values).size !== values.length) {
    throw new TypeError('cart harness: fixture ids must be distinct');
  }
}

export interface PublicStoreIndexTarget {
  slug: string;
  tenantId: string;
  storeId: string;
}

/**
 * Single authoritative source for the three public_store_index rows this run
 * may create. Slugs are derived from the validated run ULID exactly the same
 * way seedFixtures uses them. No prefix, LIKE, tenant-range or all-row match
 * is ever constructed here; cleanup and residual probing both consume these
 * exact (slug, tenant_id, store_id) triples.
 */
export function fixtureStoreIndexTargets(ids: FixtureIds): readonly PublicStoreIndexTarget[] {
  assertFixtureIds(ids);
  const suffix = ids.runId.slice(-12).toLowerCase();
  return [
    { slug: `store-${suffix}-a`, tenantId: ids.tenantA, storeId: ids.storeA },
    { slug: `store-${suffix}-o`, tenantId: ids.tenantA, storeId: ids.storeOther },
    { slug: `store-${suffix}-b`, tenantId: ids.tenantB, storeId: ids.storeB },
  ];
}

function fixtureStoreSlugs(ids: FixtureIds): { a: string; other: string; b: string } {
  const [a, other, b] = fixtureStoreIndexTargets(ids).map((target) => target.slug);
  return { a, other, b };
}

/** Flattened bind parameters for the exact-triple WHERE clause below. */
function publicStoreIndexParams(ids: FixtureIds): string[] {
  return fixtureStoreIndexTargets(ids).flatMap((target) => [
    target.slug,
    target.tenantId,
    target.storeId,
  ]);
}

/** Exact-triple predicate shared by residual detection and cleanup. */
const PUBLIC_STORE_INDEX_WHERE = `(
     slug = $8 AND tenant_id = $9 AND store_id = $10
  ) OR (
     slug = $11 AND tenant_id = $12 AND store_id = $13
  ) OR (
     slug = $14 AND tenant_id = $15 AND store_id = $16
  )`;

/** Same triple predicate renumbered for the standalone cleanup statement. */
const PUBLIC_STORE_INDEX_CLEANUP_WHERE = `(
     slug = $1 AND tenant_id = $2 AND store_id = $3
  ) OR (
     slug = $4 AND tenant_id = $5 AND store_id = $6
  ) OR (
     slug = $7 AND tenant_id = $8 AND store_id = $9
  )`;

export function buyerRef(ids: FixtureIds, label: string): string {
  return `buyer-${label}-${ids.runId.toLowerCase()}@example.com`;
}

export function plaintextToken(ids: FixtureIds, which: 'A' | 'B'): string {
  return `gcos-cart-${which}-${ids.runId}-credential-token`;
}

export function tokenHash(ids: FixtureIds, which: 'A' | 'B'): string {
  return hashToken(plaintextToken(ids, which));
}

function requestHash(runId: string, label: string): string {
  return createHash('sha256').update(`${runId}:${label}`).digest('hex');
}

function asString(value: unknown, field: string): string {
  if (typeof value !== 'string' || value.length === 0) {
    throw new TypeError(`cart harness: ${field} must be a non-empty string`);
  }
  return value;
}

function nullableString(value: unknown): string | null {
  return value === null || value === undefined ? null : asString(value, 'nullable string');
}

function iso(value: unknown, field: string): string {
  const date = value instanceof Date ? value : new Date(asString(value, field));
  if (Number.isNaN(date.getTime())) throw new RangeError(`cart harness: invalid ${field}`);
  return date.toISOString();
}

export function createHarnessPools(): HarnessPools {
  const config = loadTestDbConfig();
  return {
    config,
    appPool: new Pool({ connectionString: config.appConnectionString }),
    appPool2: new Pool({ connectionString: config.appConnectionString }),
    adminPool: new Pool({ connectionString: config.adminConnectionString }),
  };
}

/**
 * Approved-currency seeding is now part of the caller's transaction (the
 * supplied client is the same PoolClient that owns BEGIN/COMMIT). Previously
 * this wrote on the pool outside the fixture transaction, so its INSERT was
 * auto-committed and survived a later seed failure. Returns true only when
 * this run inserted the USD row, so cleanup stays run-scoped.
 */
async function ensureApprovedCurrency(
  client: { query: (sql: string, values?: unknown[]) => Promise<{ rowCount?: number | null }> },
  createdBy: string,
): Promise<boolean> {
  const found = await client.query('SELECT 1 FROM approved_currency WHERE code = $1', ['USD']);
  if ((found.rowCount ?? 0) > 0) return false;
  await client.query('INSERT INTO approved_currency (code, created_by) VALUES ($1, $2)', [
    'USD',
    createdBy,
  ]);
  return true;
}

async function insertQuote(
  client: { query: (sql: string, values?: unknown[]) => Promise<{ rowCount?: number | null }> },
  params: {
    id: string;
    tenantId: string;
    productId: string;
    status: string;
    idempotencyKey: string;
    requestHashValue: string;
  },
): Promise<void> {
  await client.query(
    `INSERT INTO quote (
        id, tenant_id, idempotency_key, request_hash, status,
        product_amount_minor, buyer_platform_fee_minor, buyer_payable_total_minor,
        merchant_commission_minor, merchant_net_amount_minor,
        pricing_currency, display_currency, transaction_currency, settlement_currency,
        product_id, product_name_snapshot, product_desc_snapshot,
        product_amount_snapshot, product_currency_snapshot,
        expires_at, created_at, updated_at
     ) VALUES (
        $1,$2,$3,$4,$5,
        1000,0,1000,0,1000,
        'USD','USD','USD','USD',
        $6,'Harness product','harness description',1000,'USD',
        now() + interval '30 minutes', now(), now()
     )`,
    [
      params.id,
      params.tenantId,
      params.idempotencyKey,
      params.requestHashValue,
      params.status,
      params.productId,
    ],
  );
}

/**
 * Creates one fully scoped fixture set in a SINGLE atomic transaction.
 *
 * Invariants (FIXTURE-REPAIR-002):
 *  - approved_currency is seeded inside this transaction, never auto-committed
 *    on the pool beforehand;
 *  - at most one ACTIVE store exists per tenant. store_tenant_active_uq is a
 *    partial unique index ON store(tenant_id) WHERE deleted_at IS NULL, so a
 *    second store for the same tenant is created with deleted_at set (archived).
 *    CART-T4 uses that archived store's product to exercise the composite FK
 *    without weakening any frozen constraint;
 *  - any failure rolls back the whole transaction and rethrows, so the caller
 *    receives a deterministic zero-residual state.
 *
 * Returns whether this run inserted the USD row (for run-scoped cleanup only).
 */
export async function seedFixtures(admin: Pool, ids: FixtureIds): Promise<boolean> {
  assertFixtureIds(ids);
  const client = await admin.connect();
  let currencyInserted = false;
  try {
    await client.query('BEGIN');
    currencyInserted = await ensureApprovedCurrency(client, ids.userA);
    await client.query(
      `INSERT INTO app_user (id, email, password_hash) VALUES ($1,$2,$3), ($4,$5,$3)`,
      [
        ids.userA,
        buyerRef(ids, 'owner-a'),
        'harness-only-not-a-real-password-hash',
        ids.userB,
        buyerRef(ids, 'owner-b'),
      ],
    );
    await client.query(
      `INSERT INTO tenant (id, owner_user_id, name) VALUES ($1,$2,$3), ($4,$5,$6)`,
      [
        ids.tenantA,
        ids.userA,
        `tenant-a-${ids.runId}`,
        ids.tenantB,
        ids.userB,
        `tenant-b-${ids.runId}`,
      ],
    );
    const slugs = fixtureStoreSlugs(ids);
    // storeA = the single ACTIVE store of tenantA; storeOther = ARCHIVED store
    // of tenantA (deleted_at set) used by CART-T4; storeB = ACTIVE store of
    // tenantB. No tenant has two active stores.
    await client.query(
      `INSERT INTO store (id, tenant_id, name, slug, deleted_at)
       VALUES ($1,$2,$3,$4,NULL),
              ($5,$6,$7,$8,now()),
              ($9,$10,$11,$12,NULL)`,
      [
        ids.storeA,
        ids.tenantA,
        'store-a',
        slugs.a,
        ids.storeOther,
        ids.tenantA,
        'store-other',
        slugs.other,
        ids.storeB,
        ids.tenantB,
        'store-b',
        slugs.b,
      ],
    );
    await client.query(
      `INSERT INTO product (id, tenant_id, store_id, name, amount_minor, pricing_currency, type, status)
       VALUES ($1,$2,$3,$4,1000,'USD','digital','active'),
              ($5,$6,$7,$8,1000,'USD','digital','active'),
              ($9,$10,$11,$12,1000,'USD','digital','active')`,
      [
        ids.productA,
        ids.tenantA,
        ids.storeA,
        'product-a',
        ids.productOtherStore,
        ids.tenantA,
        ids.storeOther,
        'product-other-store',
        ids.productB,
        ids.tenantB,
        ids.storeB,
        'product-b',
      ],
    );

    const quotes = [
      { id: ids.quoteA, status: 'active', label: 'a' },
      { id: ids.quoteB, status: 'active', label: 'b' },
      { id: ids.quoteConsumed, status: 'consumed', label: 'consumed' },
      { id: ids.quoteExpired, status: 'expired', label: 'expired' },
      { id: ids.quoteCancelled, status: 'cancelled', label: 'cancelled' },
    ];
    for (const quote of quotes) {
      await insertQuote(client, {
        id: quote.id,
        tenantId: ids.tenantA,
        productId: ids.productA,
        status: quote.status,
        idempotencyKey: `idem-${ids.runId}-${quote.label}`,
        requestHashValue: requestHash(ids.runId, quote.label),
      });
    }

    await client.query(
      `INSERT INTO quote_access
         (token_hash, quote_id, tenant_id, credential_expires_at)
       VALUES ($1,$2,$3, now() + interval '30 minutes'),
              ($4,$5,$3, now() + interval '30 minutes')`,
      [tokenHash(ids, 'A'), ids.quoteA, ids.tenantA, tokenHash(ids, 'B'), ids.quoteB],
    );

    await client.query(
      `INSERT INTO cart
         (id, tenant_id, store_id, buyer_ref, quote_id, status, version)
       VALUES ($1,$2,$3,$4,$5,'active',1)`,
      [ids.cartA, ids.tenantA, ids.storeA, buyerRef(ids, 'seed'), ids.quoteA],
    );
    await client.query(
      `INSERT INTO cart_item
         (id, tenant_id, cart_id, product_id, store_id, quantity,
          unit_amount_minor, pricing_currency, name_snapshot)
       VALUES ($1,$2,$3,$4,$5,1,1000,'USD','product-a')`,
      [ids.cartItemA, ids.tenantA, ids.cartA, ids.productA, ids.storeA],
    );
    await client.query('COMMIT');
    return currencyInserted;
  } catch (error) {
    // Deterministic rollback path: the single transaction is always unwound.
    try {
      await client.query('ROLLBACK');
    } catch {
      // Preserve the original seeding error if the connection is already lost.
    }
    throw error;
  } finally {
    client.release();
  }
}

/**
 * Read-only residual probe for a single fixture set. Used for post-failure
 * investigation evidence; it never writes and is scoped to this run's exact
 * ids (or the run's created_by marker for the shared currency row).
 */
export async function detectFixtureResidual(
  admin: Pool,
  ids: FixtureIds,
): Promise<Record<string, number>> {
  assertFixtureIds(ids);
  const result = await admin.query(
    `SELECT
       (SELECT count(*) FROM app_user WHERE id::text = ANY($1::text[]))::int AS app_user,
       (SELECT count(*) FROM tenant WHERE id::text = ANY($2::text[]))::int AS tenant,
       (SELECT count(*) FROM store WHERE id::text = ANY($3::text[]))::int AS store,
       (SELECT count(*) FROM product WHERE id::text = ANY($4::text[]))::int AS product,
       (SELECT count(*) FROM quote WHERE id::text = ANY($5::text[]))::int AS quote,
       (SELECT count(*) FROM cart WHERE id::text = ANY($6::text[]))::int AS cart,
       (SELECT count(*) FROM cart_item WHERE tenant_id::text = ANY($2::text[]))::int AS cart_item,
       (SELECT count(*) FROM approved_currency
          WHERE code = 'USD' AND created_by = $7)::int AS currency_by_this_run,
       (SELECT count(*) FROM public_store_index WHERE ${PUBLIC_STORE_INDEX_WHERE})::int
         AS public_store_index_by_this_run`,
    [
      [ids.userA, ids.userB],
      [ids.tenantA, ids.tenantB],
      [ids.storeA, ids.storeOther, ids.storeB],
      [ids.productA, ids.productOtherStore, ids.productB],
      [ids.quoteA, ids.quoteB, ids.quoteConsumed, ids.quoteExpired, ids.quoteCancelled],
      [ids.cartA],
      ids.userA,
      ...publicStoreIndexParams(ids),
    ],
  );
  const row = result.rows[0] as Record<string, string | number>;
  const counts: Record<string, number> = {};
  for (const [key, value] of Object.entries(row)) counts[key] = Number(value);
  return counts;
}

/**
 * Exact-ID cleanup. SET LOCAL session_replication_role=replica is transaction
 * scoped and only used to remove immutable quote/fee fixtures; it is not used
 * by any test assertion. No TRUNCATE and no global table reset.
 *
 * CLEANUP-REPAIR-003: trg_store_public_index is AFTER INSERT OR UPDATE only,
 * and session_replication_role=replica suppresses it during cleanup. Store
 * deletion therefore cannot remove public_store_index rows. We explicitly
 * delete this run's exact (slug, tenant_id, store_id) triples BEFORE the store
 * rows, in the same transaction. Re-running cleanup only matches those same
 * three triples (zero rows on the second pass) and can never match another
 * run's slug or a broad tenant/LIKE range.
 */
export async function cleanupFixtures(
  admin: Pool,
  ids: FixtureIds,
  currencyInserted: boolean,
): Promise<void> {
  assertFixtureIds(ids);
  const client = await admin.connect();
  try {
    await client.query('BEGIN');
    await client.query("SET LOCAL session_replication_role = 'replica'");
    const tenants = [ids.tenantA, ids.tenantB];
    const quotes = [
      ids.quoteA,
      ids.quoteB,
      ids.quoteConsumed,
      ids.quoteExpired,
      ids.quoteCancelled,
    ];
    await client.query('DELETE FROM quote_access WHERE token_hash IN ($1,$2)', [
      tokenHash(ids, 'A'),
      tokenHash(ids, 'B'),
    ]);
    await client.query('DELETE FROM fee_line WHERE tenant_id::text = ANY($1::text[])', [tenants]);
    await client.query('DELETE FROM quote_order_binding WHERE tenant_id::text = ANY($1::text[])', [
      tenants,
    ]);
    await client.query('DELETE FROM quote WHERE id::text = ANY($1::text[])', [quotes]);
    await client.query('DELETE FROM customer_order WHERE tenant_id::text = ANY($1::text[])', [
      tenants,
    ]);
    await client.query('DELETE FROM cart_item WHERE tenant_id::text = ANY($1::text[])', [tenants]);
    await client.query('DELETE FROM cart WHERE tenant_id::text = ANY($1::text[])', [tenants]);
    await client.query('DELETE FROM product WHERE tenant_id::text = ANY($1::text[])', [tenants]);
    // Exact-triple public index cleanup must precede store deletion. The
    // store trigger is AFTER INSERT OR UPDATE (never DELETE) and is suppressed
    // by session_replication_role=replica, so it cannot clean this table.
    await client.query(
      `DELETE FROM public_store_index WHERE ${PUBLIC_STORE_INDEX_CLEANUP_WHERE}`,
      publicStoreIndexParams(ids),
    );
    await client.query('DELETE FROM store WHERE tenant_id::text = ANY($1::text[])', [tenants]);
    await client.query('DELETE FROM tenant WHERE id::text = ANY($1::text[])', [tenants]);
    await client.query('DELETE FROM app_user WHERE id::text = ANY($1::text[])', [
      [ids.userA, ids.userB],
    ]);
    if (currencyInserted) {
      // Run-scoped currency cleanup: only remove a row created by THIS run.
      await client.query("DELETE FROM approved_currency WHERE code = 'USD' AND created_by = $1", [
        ids.userA,
      ]);
    }
    await client.query('COMMIT');
  } catch (error) {
    try {
      await client.query('ROLLBACK');
    } catch {
      // Preserve the original cleanup error.
    }
    throw error;
  } finally {
    client.release();
  }
}

class DbCartCatalog implements CartCatalogPort {
  constructor(private readonly pool: Pool) {}

  async findProduct(tenantId: string, productId: string): Promise<CartProductSnapshot | null> {
    return withTenant(this.pool, { tenantId }, async (client) => {
      const result = await client.query(
        `SELECT id, tenant_id, store_id, name, description, status, type,
                amount_minor, pricing_currency
           FROM product WHERE id = $1 AND tenant_id = $2`,
        [productId, tenantId],
      );
      if ((result.rowCount ?? 0) === 0) return null;
      const row = result.rows[0] as Record<string, unknown>;
      return {
        productId: asString(row.id, 'id'),
        tenantId: asString(row.tenant_id, 'tenant_id'),
        storeId: asString(row.store_id, 'store_id'),
        name: asString(row.name, 'name'),
        description: nullableString(row.description),
        status: asString(row.status, 'status'),
        type: asString(row.type, 'type'),
        amountMinor: amountFromDb(row.amount_minor, 'amount_minor'),
        pricingCurrency: asString(row.pricing_currency, 'pricing_currency'),
      };
    });
  }
}

class DbCartQuotes implements CartQuotePort {
  constructor(private readonly pool: Pool) {}

  async findQuote(tenantId: string, quoteId: string): Promise<CartQuoteSnapshot | null> {
    return withTenant(this.pool, { tenantId }, async (client) => {
      const result = await client.query(
        `SELECT id, tenant_id, product_id, status, expires_at, product_amount_minor,
                product_name_snapshot, product_desc_snapshot, pricing_currency, request_hash
           FROM quote WHERE id = $1 AND tenant_id = $2`,
        [quoteId, tenantId],
      );
      if ((result.rowCount ?? 0) === 0) return null;
      const row = result.rows[0] as Record<string, unknown>;
      return {
        quoteId: asString(row.id, 'id'),
        tenantId: asString(row.tenant_id, 'tenant_id'),
        productId: asString(row.product_id, 'product_id'),
        status: asString(row.status, 'status'),
        expiresAt: iso(row.expires_at, 'expires_at'),
        productAmountMinor: amountFromDb(row.product_amount_minor, 'product_amount_minor'),
        productNameSnapshot: asString(row.product_name_snapshot, 'product_name_snapshot'),
        productDescSnapshot: nullableString(row.product_desc_snapshot),
        pricingCurrency: asString(row.pricing_currency, 'pricing_currency'),
        requestHash: asString(row.request_hash, 'request_hash'),
      };
    });
  }
}

export function makeCartService(pool: Pool): {
  service: CartService;
  repository: PostgresCartRepository;
} {
  const repository = new PostgresCartRepository(pool);
  return {
    service: new CartService(new DbCartCatalog(pool), new DbCartQuotes(pool), repository),
    repository,
  };
}

export const HARNESS_DB_NAME = FROZEN_TEST_DB_NAME;
export const HARNESS_APP_USER = APP_DB_USER;
