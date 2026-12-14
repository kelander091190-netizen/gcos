import { describe, expect, it, vi } from 'vitest';
import type { Pool, PoolClient } from 'pg';
import type { Cart, CartItem } from './cart.domain';
import type { CartRepositoryPort } from './cart.ports';
import {
  PostgresCartCatalog,
  PostgresCartQuotes,
  PostgresCartRepository,
  amountFromDb,
  amountToDb,
  mapCartItemRow,
  mapCartRow,
} from './cart.postgres';

/**
 * SOURCE-LEVEL tests ONLY. A deterministic Fake Pool exercises the real
 * PostgresCartRepository code path (SQL construction, parameter binding,
 * row mapping, CAS and transaction handling). NO PostgreSQL connection, SQL
 * execution or schema is involved. See cart.postgres.integration.test.ts for
 * the separately-gated (and NOT executed) database integration plan.
 */

const TENANT = 'T'.repeat(26);
const OTHER_TENANT = 'B'.repeat(26);
const STORE = 'S'.repeat(26);
const OTHER_STORE = 'R'.repeat(26);
const CART = 'C'.repeat(26);
const QUOTE = 'Q'.repeat(26);
const OTHER_QUOTE = 'W'.repeat(26);
const PRODUCT = 'P'.repeat(26);
const PRODUCT2 = 'U'.repeat(26);
const NOW = '2026-11-28T00:00:00.000Z';

interface QueryCall {
  sql: string;
  params: unknown[];
}

function makeFakePool(handler: (call: QueryCall) => { rows: unknown[]; rowCount?: number }) {
  const calls: QueryCall[] = [];
  const commits: string[] = [];
  const rollbacks: string[] = [];
  const client = {
    query: vi.fn(async (sql: string, params?: unknown[]) => {
      const call: QueryCall = { sql, params: params ?? [] };
      calls.push(call);
      if (sql === 'BEGIN') return { rows: [], rowCount: 0 };
      if (sql === 'COMMIT') {
        commits.push('COMMIT');
        return { rows: [], rowCount: 0 };
      }
      if (sql === 'ROLLBACK') {
        rollbacks.push('ROLLBACK');
        return { rows: [], rowCount: 0 };
      }
      if (sql.includes('set_config')) return { rows: [{}], rowCount: 1 };
      return handler(call);
    }),
    release: vi.fn(),
  };
  const pool = { connect: vi.fn(async () => client as unknown as PoolClient) };
  return {
    pool: pool as unknown as Pool,
    calls,
    commits,
    rollbacks,
    release: client.release,
  };
}

function dbCartRow(overrides: Record<string, unknown> = {}) {
  return {
    id: CART,
    tenant_id: TENANT,
    store_id: STORE,
    buyer_ref: 'buyer@example.com',
    quote_id: QUOTE,
    status: 'active',
    version: '1',
    created_at: new Date(NOW),
    updated_at: new Date(NOW),
    ...overrides,
  };
}

function dbItemRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 'I'.repeat(26),
    tenant_id: TENANT,
    cart_id: CART,
    product_id: PRODUCT,
    store_id: STORE,
    quantity: '1',
    unit_amount_minor: '1000',
    pricing_currency: 'USD',
    name_snapshot: 'Product',
    description_snapshot: 'desc',
    version: '1',
    created_at: new Date(NOW),
    updated_at: new Date(NOW),
    ...overrides,
  };
}

function domainItem(overrides: Partial<CartItem> = {}): CartItem {
  return {
    productId: PRODUCT,
    tenantId: TENANT,
    storeId: STORE,
    name: 'Product',
    description: 'desc',
    quantity: 1,
    unitAmountMinor: 1000,
    pricingCurrency: 'USD',
    addedAt: NOW,
    updatedAt: NOW,
    version: 1,
    ...overrides,
  };
}

function domainCart(overrides: Partial<Cart> = {}): Cart {
  return {
    id: CART,
    tenantId: TENANT,
    storeId: STORE,
    buyerRef: 'buyer@example.com',
    quoteId: QUOTE,
    status: 'active',
    items: [domainItem()],
    version: 1,
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  };
}

function repoFor(pool: Pool): CartRepositoryPort {
  return new PostgresCartRepository(pool);
}

function selectCart(call: QueryCall): boolean {
  return /SELECT .* FROM public\.cart\b/.test(call.sql);
}

function selectItems(call: QueryCall): boolean {
  return /SELECT .* FROM public\.cart_item\b/.test(call.sql);
}

function insertCart(call: QueryCall): boolean {
  return /INSERT INTO public\.cart\b/.test(call.sql);
}

function insertItem(call: QueryCall): boolean {
  return /INSERT INTO public\.cart_item\b/.test(call.sql);
}

describe('PostgresCartRepository — mapping and BIGINT safety', () => {
  it('maps cart and item rows into domain objects', () => {
    const cart = mapCartRow(dbCartRow(), [mapCartItemRow(dbItemRow())]);
    expect(cart.id).toBe(CART);
    expect(cart.tenantId).toBe(TENANT);
    expect(cart.storeId).toBe(STORE);
    expect(cart.quoteId).toBe(QUOTE);
    expect(cart.version).toBe(1);
    expect(cart.items).toHaveLength(1);
    expect(cart.items[0]!.unitAmountMinor).toBe(1000);
    expect(cart.items[0]!.quantity).toBe(1);
    expect(cart.createdAt).toBe(NOW);
  });

  it('fails closed on BIGINT beyond MAX_SAFE_INTEGER (no silent truncation)', () => {
    expect(() => amountFromDb('9007199254740992', 'amount')).toThrow(RangeError);
    expect(() => amountFromDb('-1', 'amount')).toThrow(RangeError);
    expect(() => mapCartItemRow(dbItemRow({ unit_amount_minor: '9007199254740992' }))).toThrow(
      RangeError,
    );
    expect(() => amountToDb(Number.MAX_SAFE_INTEGER + 1, 'amount')).toThrow(RangeError);
    expect(amountToDb(1000, 'amount')).toBe('1000');
  });

  it('rejects malformed/untrusted amount input', () => {
    expect(() => amountFromDb('1.5', 'amount')).toThrow(RangeError);
    expect(() => amountFromDb(true, 'amount')).toThrow(TypeError);
    expect(() => amountToDb(-1, 'amount')).toThrow(RangeError);
  });
});

describe('PostgresCartRepository — port contract, reads and tenant isolation', () => {
  it('implements the CartRepositoryPort contract', () => {
    const fake = makeFakePool(() => ({ rows: [] }));
    const repository = repoFor(fake.pool);
    expect(typeof repository.findById).toBe('function');
    expect(typeof repository.findActiveByBuyer).toBe('function');
    expect(typeof repository.save).toBe('function');
    expect(typeof repository.compareAndSave).toBe('function');
  });

  it('findById reads cart + items with explicit tenant predicate and bound context', async () => {
    const fake = makeFakePool((call) => {
      if (selectCart(call)) return { rows: [dbCartRow()] };
      if (selectItems(call)) return { rows: [dbItemRow()] };
      return { rows: [] };
    });
    const found = await repoFor(fake.pool).findById(TENANT, CART);
    expect(found).not.toBeNull();
    expect(found!.items[0]!.productId).toBe(PRODUCT);
    expect(fake.calls.some((c) => c.sql.includes('tenant_id = $2'))).toBe(true);
    expect(fake.calls.some((c) => c.sql.includes('set_config'))).toBe(true);
    expect(fake.calls[0]!.sql).toBe('BEGIN');
    expect(fake.commits).toHaveLength(1);
  });

  it('findById returns null when the row belongs to another tenant', async () => {
    const fake = makeFakePool(() => ({ rows: [] }));
    const found = await repoFor(fake.pool).findById(OTHER_TENANT, CART);
    expect(found).toBeNull();
    const read = fake.calls.find(selectCart)!;
    expect(read.params).toEqual([CART, OTHER_TENANT]);
  });

  it('findActiveByBuyer filters tenant, store, buyer and active status', async () => {
    const fake = makeFakePool((call) => {
      if (selectCart(call)) return { rows: [dbCartRow()] };
      if (selectItems(call)) return { rows: [dbItemRow()] };
      return { rows: [] };
    });
    const found = await repoFor(fake.pool).findActiveByBuyer(TENANT, STORE, 'buyer@example.com');
    expect(found!.quoteId).toBe(QUOTE);
    expect(found!.items).toHaveLength(1);
    const read = fake.calls.find(selectCart)!;
    expect(read.params).toEqual([TENANT, STORE, 'buyer@example.com']);
    expect(read.sql).toContain("status = 'active'");
  });
});

describe('PostgresCartRepository — writes, CAS and failure handling', () => {
  it('save inserts cart and items with server-owned values only', async () => {
    const fake = makeFakePool(() => ({ rows: [], rowCount: 1 }));
    const cart = domainCart();
    const saved = await repoFor(fake.pool).save(cart);
    expect(saved.quoteId).toBe(QUOTE);
    const cartInsert = fake.calls.find(insertCart)!;
    expect(cartInsert.params).toEqual([
      CART,
      TENANT,
      STORE,
      'buyer@example.com',
      QUOTE,
      'active',
      '1',
      NOW,
      NOW,
    ]);
    const itemInsert = fake.calls.find(insertItem)!;
    expect(itemInsert.params[1]).toBe(TENANT);
    expect(itemInsert.params[2]).toBe(CART);
    expect(itemInsert.params[6]).toBe('1000');
    expect(String(itemInsert.params[0])).toHaveLength(26); // server-generated item id
  });

  it('compareAndSave locks by expectedVersion and updates to the next version', async () => {
    const fake = makeFakePool((call) => {
      if (call.sql.includes('FOR UPDATE')) return { rows: [{ id: CART, version: '1' }] };
      if (call.sql.includes('UPDATE public.cart')) {
        return { rows: [{ updated_at: new Date(NOW) }], rowCount: 1 };
      }
      return { rows: [], rowCount: 1 };
    });
    const next = domainCart({
      version: 2,
      items: [
        domainItem({ quantity: 3, version: 2 }),
        domainItem({ productId: PRODUCT2, name: 'Product 2', quantity: 2, version: 1 }),
      ],
    });
    const saved = await repoFor(fake.pool).compareAndSave(next, 1);
    expect(saved).not.toBeNull();
    expect(saved!.version).toBe(2);
    expect(saved!.quoteId).toBe(QUOTE);
    expect(fake.calls.some((c) => c.sql.includes('FOR UPDATE'))).toBe(true);
    const update = fake.calls.find((c) => c.sql.includes('UPDATE public.cart'))!;
    expect(update.params).toContain('2');
    expect(update.sql).not.toContain('quote_id');
    const upsert = fake.calls.find((c) => c.sql.includes('ON CONFLICT'))!;
    expect(upsert.params[5]).toBe(3);
  });

  it('compareAndSave returns null on zero-row CAS conflict and never overwrites', async () => {
    const fake = makeFakePool((call) =>
      call.sql.includes('FOR UPDATE') ? { rows: [] } : { rows: [] },
    );
    const next = domainCart({ version: 2 });
    const saved = await repoFor(fake.pool).compareAndSave(next, 1);
    expect(saved).toBeNull();
    expect(fake.calls.some((c) => c.sql.includes('UPDATE public.cart'))).toBe(false);
    expect(fake.calls.some(insertItem)).toBe(false);
  });

  it('removing an item deletes only absent products, preserving the remaining ones', async () => {
    const fake = makeFakePool((call) => {
      if (call.sql.includes('FOR UPDATE')) return { rows: [{ id: CART, version: '1' }] };
      if (call.sql.includes('UPDATE public.cart')) {
        return { rows: [{ updated_at: new Date(NOW) }] };
      }
      return { rows: [], rowCount: 1 };
    });
    const remaining = domainItem();
    const next = domainCart({ version: 2, items: [remaining] });
    await repoFor(fake.pool).compareAndSave(next, 1);
    const del = fake.calls.find((c) => c.sql.includes('DELETE FROM public.cart_item'))!;
    expect(del.params[2]).toEqual([PRODUCT]);
    expect(del.sql).toContain('tenant_id = $2');
  });

  it('rejects an item that violates the tenant/store anchor before any write', async () => {
    const fake = makeFakePool(() => ({ rows: [], rowCount: 1 }));
    const bad = domainCart({ items: [domainItem({ storeId: OTHER_STORE })] });
    await expect(repoFor(fake.pool).save(bad)).rejects.toThrow(RangeError);
    expect(fake.calls.some((c) => insertCart(c) || insertItem(c))).toBe(false);
  });

  it('rejects an untrusted client-supplied unsafe amount before any write', async () => {
    const fake = makeFakePool(() => ({ rows: [], rowCount: 1 }));
    const bad = domainCart({ items: [domainItem({ unitAmountMinor: 9007199254740992 })] });
    await expect(repoFor(fake.pool).save(bad)).rejects.toThrow(RangeError);
    expect(fake.calls.some((c) => insertCart(c) || insertItem(c))).toBe(false);
  });

  it('a different Quote never silently replaces the anchored cart quoteId', async () => {
    const fake = makeFakePool((call) => {
      if (call.sql.includes('FOR UPDATE')) return { rows: [{ id: CART, version: '1' }] };
      if (call.sql.includes('UPDATE public.cart')) {
        return { rows: [{ updated_at: new Date(NOW) }] };
      }
      return { rows: [], rowCount: 1 };
    });
    const next = domainCart({ quoteId: OTHER_QUOTE, version: 2 });
    const saved = await repoFor(fake.pool).compareAndSave(next, 1);
    expect(saved!.quoteId).toBe(OTHER_QUOTE);
    const update = fake.calls.find((c) => c.sql.includes('UPDATE public.cart'))!;
    expect(update.sql).not.toContain('quote_id');
  });

  it('rolls back and rethrows when a database statement fails', async () => {
    const fake = makeFakePool((call) => {
      if (insertCart(call)) throw new Error('DB_WRITE_FAILED');
      return { rows: [], rowCount: 1 };
    });
    await expect(repoFor(fake.pool).save(domainCart())).rejects.toThrow('DB_WRITE_FAILED');
    expect(fake.rollbacks).toHaveLength(1);
    expect(fake.commits).toHaveLength(0);
  });
});

describe('PostgresCartCatalog / PostgresCartQuotes — production read adapters', () => {
  function dbProductRow(overrides: Record<string, unknown> = {}) {
    return {
      id: PRODUCT,
      tenant_id: TENANT,
      store_id: STORE,
      name: 'Product',
      description: 'desc',
      status: 'active',
      type: 'digital',
      amount_minor: '1000',
      pricing_currency: 'USD',
      ...overrides,
    };
  }

  function dbQuoteRow(overrides: Record<string, unknown> = {}) {
    return {
      id: QUOTE,
      tenant_id: TENANT,
      product_id: PRODUCT,
      status: 'active',
      expires_at: new Date(NOW),
      product_amount_minor: '1000',
      product_name_snapshot: 'Product',
      product_desc_snapshot: 'desc',
      pricing_currency: 'USD',
      request_hash: 'r'.repeat(64),
      ...overrides,
    };
  }

  it('findProduct binds tenant context and maps server-owned product snapshot', async () => {
    const fake = makeFakePool((call) =>
      call.sql.includes('FROM public.product') ? { rows: [dbProductRow()] } : { rows: [] },
    );
    const product = await new PostgresCartCatalog(fake.pool).findProduct(TENANT, PRODUCT);
    expect(product).not.toBeNull();
    expect(product!.amountMinor).toBe(1000);
    expect(product!.storeId).toBe(STORE);
    const read = fake.calls.find((call) => call.sql.includes('FROM public.product'))!;
    expect(read.params).toEqual([PRODUCT, TENANT]);
    expect(fake.calls.some((call) => call.sql.includes('set_config'))).toBe(true);
    expect(fake.commits).toHaveLength(1);
  });

  it('findProduct returns null when no row exists', async () => {
    const fake = makeFakePool(() => ({ rows: [] }));
    await expect(
      new PostgresCartCatalog(fake.pool).findProduct(TENANT, PRODUCT),
    ).resolves.toBeNull();
  });

  it('findQuote binds tenant context and maps immutable quote snapshot', async () => {
    const fake = makeFakePool((call) =>
      call.sql.includes('FROM public.quote') ? { rows: [dbQuoteRow()] } : { rows: [] },
    );
    const quote = await new PostgresCartQuotes(fake.pool).findQuote(TENANT, QUOTE);
    expect(quote).not.toBeNull();
    expect(quote!.productAmountMinor).toBe(1000);
    expect(quote!.requestHash).toBe('r'.repeat(64));
    const read = fake.calls.find((call) => call.sql.includes('FROM public.quote'))!;
    expect(read.params).toEqual([QUOTE, TENANT]);
    expect(fake.calls.some((call) => call.sql.includes('set_config'))).toBe(true);
  });

  it('fails closed when a returned row violates the requested tenant', async () => {
    const productFake = makeFakePool((call) =>
      call.sql.includes('FROM public.product')
        ? { rows: [dbProductRow({ tenant_id: OTHER_TENANT })] }
        : { rows: [] },
    );
    await expect(
      new PostgresCartCatalog(productFake.pool).findProduct(TENANT, PRODUCT),
    ).rejects.toThrow(RangeError);
    expect(productFake.rollbacks).toHaveLength(1);

    const quoteFake = makeFakePool((call) =>
      call.sql.includes('FROM public.quote')
        ? { rows: [dbQuoteRow({ tenant_id: OTHER_TENANT })] }
        : { rows: [] },
    );
    await expect(new PostgresCartQuotes(quoteFake.pool).findQuote(TENANT, QUOTE)).rejects.toThrow(
      RangeError,
    );
    expect(quoteFake.rollbacks).toHaveLength(1);
  });
});
