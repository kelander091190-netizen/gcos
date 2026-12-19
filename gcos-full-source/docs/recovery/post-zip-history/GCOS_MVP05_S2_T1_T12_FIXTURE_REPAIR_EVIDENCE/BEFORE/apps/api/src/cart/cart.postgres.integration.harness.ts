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

async function ensureApprovedCurrency(admin: Pool, createdBy: string): Promise<boolean> {
  const found = await admin.query('SELECT 1 FROM approved_currency WHERE code = $1', ['USD']);
  if ((found.rowCount ?? 0) > 0) return false;
  await admin.query('INSERT INTO approved_currency (code, created_by) VALUES ($1, $2)', [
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

/** Creates one fully scoped fixture set. Returns whether USD row was inserted by us. */
export async function seedFixtures(admin: Pool, ids: FixtureIds): Promise<boolean> {
  const currencyInserted = await ensureApprovedCurrency(admin, ids.userA);
  const client = await admin.connect();
  try {
    await client.query('BEGIN');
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
      [ids.tenantA, ids.userA, `tenant-a-${ids.runId}`, ids.tenantB, ids.userB, `tenant-b-${ids.runId}`],
    );
    const suffix = ids.runId.slice(-12).toLowerCase();
    await client.query(
      `INSERT INTO store (id, tenant_id, name, slug)
       VALUES ($1,$2,$3,$4), ($5,$6,$7,$8), ($9,$10,$11,$12)`,
      [
        ids.storeA,
        ids.tenantA,
        'store-a',
        `store-${suffix}-a`,
        ids.storeOther,
        ids.tenantA,
        'store-other',
        `store-${suffix}-o`,
        ids.storeB,
        ids.tenantB,
        'store-b',
        `store-${suffix}-b`,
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
      [
        tokenHash(ids, 'A'),
        ids.quoteA,
        ids.tenantA,
        tokenHash(ids, 'B'),
        ids.quoteB,
      ],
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
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

/**
 * Exact-ID cleanup. SET LOCAL session_replication_role=replica is transaction
 * scoped and only used to remove immutable quote/fee fixtures; it is not used
 * by any test assertion. No TRUNCATE and no global table reset.
 */
export async function cleanupFixtures(
  admin: Pool,
  ids: FixtureIds,
  currencyInserted: boolean,
): Promise<void> {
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
    await client.query(
      'DELETE FROM quote_order_binding WHERE tenant_id::text = ANY($1::text[])',
      [tenants],
    );
    await client.query('DELETE FROM quote WHERE id::text = ANY($1::text[])', [quotes]);
    await client.query('DELETE FROM customer_order WHERE tenant_id::text = ANY($1::text[])', [
      tenants,
    ]);
    await client.query('DELETE FROM cart_item WHERE tenant_id::text = ANY($1::text[])', [tenants]);
    await client.query('DELETE FROM cart WHERE tenant_id::text = ANY($1::text[])', [tenants]);
    await client.query('DELETE FROM product WHERE tenant_id::text = ANY($1::text[])', [tenants]);
    await client.query('DELETE FROM store WHERE tenant_id::text = ANY($1::text[])', [tenants]);
    await client.query('DELETE FROM tenant WHERE id::text = ANY($1::text[])', [tenants]);
    await client.query('DELETE FROM app_user WHERE id::text = ANY($1::text[])', [
      [ids.userA, ids.userB],
    ]);
    if (currencyInserted) {
      await client.query("DELETE FROM approved_currency WHERE code = 'USD'");
    }
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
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
