import { Inject, Injectable } from '@nestjs/common';
import { Pool, PoolClient } from 'pg';
import { amountToString, newUlid, toBigIntAmount } from '@gcos/shared';
import { DATABASE_POOL, withTenant } from '../db/database.module';
import type {
  Cart,
  CartItem,
  CartProductSnapshot,
  CartQuoteSnapshot,
  CartStatus,
} from './cart.domain';
import type { CartCatalogPort, CartQuotePort, CartRepositoryPort } from './cart.ports';

/**
 * Production PostgreSQL adapters for the three Cart ports.
 *
 * Every adapter reuses DATABASE_POOL + withTenant so each statement runs inside
 * a transaction with app.tenant_id bound via SET LOCAL, and every query carries
 * an explicit tenant predicate in addition to RLS.
 *
 * NO SQL IS EXECUTED AT IMPORT TIME. Schema objects come from the frozen
 * 0014/0014a/0015 migrations; this file never creates or alters schema.
 */

type DbRow = Record<string, unknown>;

const MAX_SAFE = BigInt(Number.MAX_SAFE_INTEGER);
const CART_COLUMNS =
  'id, tenant_id, store_id, buyer_ref, quote_id, status, version, created_at, updated_at';
const ITEM_COLUMNS =
  'id, tenant_id, cart_id, product_id, store_id, quantity, unit_amount_minor, ' +
  'pricing_currency, name_snapshot, description_snapshot, version, created_at, updated_at';

function asRow(value: unknown): DbRow {
  if (typeof value !== 'object' || value === null) {
    throw new TypeError('cart repository: invalid database row');
  }
  return value as DbRow;
}

function asString(value: unknown, field: string): string {
  if (typeof value !== 'string' || value.length === 0) {
    throw new TypeError(`cart repository: ${field} must be a non-empty string`);
  }
  return value;
}

function asNullableString(value: unknown, field: string): string | null {
  if (value === null || value === undefined) return null;
  return asString(value, field);
}

/** BIGINT(text|number|bigint) -> safe number. Out-of-range fails closed. */
export function amountFromDb(value: unknown, field: string): number {
  if (typeof value !== 'bigint' && typeof value !== 'number' && typeof value !== 'string') {
    throw new TypeError(`cart repository: ${field} has unsupported DB type`);
  }
  const parsed = toBigIntAmount(value);
  if (parsed < 0n || parsed > MAX_SAFE) {
    throw new RangeError(`cart repository: ${field} exceeds MAX_SAFE_INTEGER; refusing truncation`);
  }
  return Number(parsed);
}

/** trusted domain number -> BIGINT decimal string for parameter binding. */
export function amountToDb(value: number, field: string): string {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new RangeError(`cart repository: ${field} must be a safe non-negative integer`);
  }
  return amountToString(toBigIntAmount(value));
}

function safeIntegerFromDb(value: unknown, field: string, min: number, max?: number): number {
  let parsed: number;
  if (typeof value === 'number') parsed = value;
  else if (typeof value === 'string' && /^\d+$/.test(value)) parsed = Number(value);
  else throw new RangeError(`cart repository: ${field} must be an integer`);
  if (!Number.isSafeInteger(parsed) || parsed < min || (max !== undefined && parsed > max)) {
    throw new RangeError(`cart repository: ${field} out of allowed range`);
  }
  return parsed;
}

function isoFromDb(value: unknown, field: string): string {
  const date = value instanceof Date ? value : new Date(asString(value, field));
  if (Number.isNaN(date.getTime()))
    throw new RangeError(`cart repository: ${field} is not a timestamp`);
  return date.toISOString();
}

function statusFromDb(value: unknown): CartStatus {
  const status = asString(value, 'status');
  if (status !== 'active' && status !== 'checked_out' && status !== 'cancelled') {
    throw new RangeError(`cart repository: unknown cart status ${status}`);
  }
  return status;
}

export function mapCartItemRow(value: unknown): CartItem {
  const row = asRow(value);
  return {
    productId: asString(row.product_id, 'product_id'),
    tenantId: asString(row.tenant_id, 'tenant_id'),
    storeId: asString(row.store_id, 'store_id'),
    name: asString(row.name_snapshot, 'name_snapshot'),
    description: asNullableString(row.description_snapshot, 'description_snapshot'),
    quantity: safeIntegerFromDb(row.quantity, 'quantity', 1, 99),
    unitAmountMinor: amountFromDb(row.unit_amount_minor, 'unit_amount_minor'),
    pricingCurrency: asString(row.pricing_currency, 'pricing_currency'),
    addedAt: isoFromDb(row.created_at, 'created_at'),
    updatedAt: isoFromDb(row.updated_at, 'updated_at'),
    version: safeIntegerFromDb(row.version, 'version', 1),
  };
}

export function mapCartRow(value: unknown, items: CartItem[]): Cart {
  const row = asRow(value);
  return {
    id: asString(row.id, 'id'),
    tenantId: asString(row.tenant_id, 'tenant_id'),
    storeId: asString(row.store_id, 'store_id'),
    buyerRef: asString(row.buyer_ref, 'buyer_ref'),
    quoteId: asString(row.quote_id, 'quote_id'),
    status: statusFromDb(row.status),
    items: items.map((item) => ({ ...item })),
    version: safeIntegerFromDb(row.version, 'version', 1),
    createdAt: isoFromDb(row.created_at, 'created_at'),
    updatedAt: isoFromDb(row.updated_at, 'updated_at'),
  };
}

function itemParams(cart: Cart, item: CartItem, itemId: string): unknown[] {
  // Defence in depth: an item can never cross the cart's tenant/store anchor.
  if (item.tenantId !== cart.tenantId || item.storeId !== cart.storeId) {
    throw new RangeError('cart repository: item violates tenant/store anchor');
  }
  return [
    itemId,
    cart.tenantId,
    cart.id,
    item.productId,
    cart.storeId,
    item.quantity,
    amountToDb(item.unitAmountMinor, 'unit_amount_minor'),
    item.pricingCurrency,
    item.name,
    item.description,
    item.version,
    item.addedAt,
    item.updatedAt,
  ];
}

const INSERT_ITEM_SQL = `INSERT INTO public.cart_item
  (id, tenant_id, cart_id, product_id, store_id, quantity, unit_amount_minor,
   pricing_currency, name_snapshot, description_snapshot, version, created_at, updated_at)
  VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`;

const UPSERT_ITEM_SQL = `INSERT INTO public.cart_item
  (id, tenant_id, cart_id, product_id, store_id, quantity, unit_amount_minor,
   pricing_currency, name_snapshot, description_snapshot, version, created_at, updated_at)
  VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
  ON CONFLICT (cart_id, product_id, tenant_id) DO UPDATE SET
    store_id = EXCLUDED.store_id,
    quantity = EXCLUDED.quantity,
    unit_amount_minor = EXCLUDED.unit_amount_minor,
    pricing_currency = EXCLUDED.pricing_currency,
    name_snapshot = EXCLUDED.name_snapshot,
    description_snapshot = EXCLUDED.description_snapshot,
    version = EXCLUDED.version,
    updated_at = EXCLUDED.updated_at`;

async function loadItems(
  client: PoolClient,
  tenantId: string,
  cartId: string,
): Promise<CartItem[]> {
  const items = await client.query(
    `SELECT ${ITEM_COLUMNS} FROM public.cart_item
       WHERE cart_id = $1 AND tenant_id = $2 ORDER BY created_at, id`,
    [cartId, tenantId],
  );
  return items.rows.map(mapCartItemRow);
}

async function loadCart(
  client: PoolClient,
  tenantId: string,
  cartId: string,
): Promise<Cart | null> {
  const head = await client.query(
    `SELECT ${CART_COLUMNS} FROM public.cart WHERE id = $1 AND tenant_id = $2`,
    [cartId, tenantId],
  );
  if (head.rowCount === 0 || head.rows.length === 0) return null;
  return mapCartRow(head.rows[0], await loadItems(client, tenantId, cartId));
}

function assertRowTenant(row: DbRow, tenantId: string, field: string): void {
  if (asString(row.tenant_id, 'tenant_id') !== tenantId) {
    throw new RangeError(`cart repository: ${field} tenant mismatch`);
  }
}

function mapProductRow(value: unknown, tenantId: string): CartProductSnapshot {
  const row = asRow(value);
  assertRowTenant(row, tenantId, 'product');
  return {
    productId: asString(row.id, 'id'),
    tenantId: asString(row.tenant_id, 'tenant_id'),
    storeId: asString(row.store_id, 'store_id'),
    name: asString(row.name, 'name'),
    description: asNullableString(row.description, 'description'),
    status: asString(row.status, 'status'),
    type: asString(row.type, 'type'),
    amountMinor: amountFromDb(row.amount_minor, 'amount_minor'),
    pricingCurrency: asString(row.pricing_currency, 'pricing_currency'),
  };
}

function mapQuoteRow(value: unknown, tenantId: string): CartQuoteSnapshot {
  const row = asRow(value);
  assertRowTenant(row, tenantId, 'quote');
  return {
    quoteId: asString(row.id, 'id'),
    tenantId: asString(row.tenant_id, 'tenant_id'),
    productId: asString(row.product_id, 'product_id'),
    status: asString(row.status, 'status'),
    expiresAt: isoFromDb(row.expires_at, 'expires_at'),
    productAmountMinor: amountFromDb(row.product_amount_minor, 'product_amount_minor'),
    productNameSnapshot: asString(row.product_name_snapshot, 'product_name_snapshot'),
    productDescSnapshot: asNullableString(row.product_desc_snapshot, 'product_desc_snapshot'),
    pricingCurrency: asString(row.pricing_currency, 'pricing_currency'),
    requestHash: asString(row.request_hash, 'request_hash'),
  };
}

@Injectable()
export class PostgresCartCatalog implements CartCatalogPort {
  constructor(@Inject(DATABASE_POOL) private readonly pool: Pool) {}

  async findProduct(tenantId: string, productId: string): Promise<CartProductSnapshot | null> {
    return withTenant(this.pool, { tenantId }, async (client) => {
      const result = await client.query(
        `SELECT id, tenant_id, store_id, name, description, status, type,
                amount_minor, pricing_currency
           FROM public.product
          WHERE id = $1 AND tenant_id = $2`,
        [productId, tenantId],
      );
      if (result.rows.length === 0) return null;
      return mapProductRow(result.rows[0], tenantId);
    });
  }
}

@Injectable()
export class PostgresCartQuotes implements CartQuotePort {
  constructor(@Inject(DATABASE_POOL) private readonly pool: Pool) {}

  async findQuote(tenantId: string, quoteId: string): Promise<CartQuoteSnapshot | null> {
    return withTenant(this.pool, { tenantId }, async (client) => {
      const result = await client.query(
        `SELECT id, tenant_id, product_id, status, expires_at, product_amount_minor,
                product_name_snapshot, product_desc_snapshot, pricing_currency, request_hash
           FROM public.quote
          WHERE id = $1 AND tenant_id = $2`,
        [quoteId, tenantId],
      );
      if (result.rows.length === 0) return null;
      return mapQuoteRow(result.rows[0], tenantId);
    });
  }
}

@Injectable()
export class PostgresCartRepository implements CartRepositoryPort {
  constructor(@Inject(DATABASE_POOL) private readonly pool: Pool) {}

  async findById(tenantId: string, cartId: string): Promise<Cart | null> {
    return withTenant(this.pool, { tenantId }, (client) => loadCart(client, tenantId, cartId));
  }

  async findActiveByBuyer(
    tenantId: string,
    storeId: string,
    buyerRef: string,
  ): Promise<Cart | null> {
    return withTenant(this.pool, { tenantId }, async (client) => {
      const head = await client.query(
        `SELECT ${CART_COLUMNS} FROM public.cart
          WHERE tenant_id = $1 AND store_id = $2 AND buyer_ref = $3 AND status = 'active'
          ORDER BY created_at DESC LIMIT 1`,
        [tenantId, storeId, buyerRef],
      );
      if (head.rowCount === 0 || head.rows.length === 0) return null;
      const cartId = asString(asRow(head.rows[0]).id, 'id');
      return mapCartRow(head.rows[0], await loadItems(client, tenantId, cartId));
    });
  }

  async save(cart: Cart): Promise<Cart> {
    return withTenant(this.pool, { tenantId: cart.tenantId }, async (client) => {
      if (!Number.isSafeInteger(cart.version) || cart.version < 1) {
        throw new RangeError('cart repository: invalid cart version');
      }
      // Validate and bind every item BEFORE the first write so a bad amount or
      // an anchor violation can never leave a partially written cart header.
      const preparedItems = cart.items.map((item) => itemParams(cart, item, newUlid()));
      await client.query(
        `INSERT INTO public.cart
          (id, tenant_id, store_id, buyer_ref, quote_id, status, version, created_at, updated_at)
          VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
        [
          cart.id,
          cart.tenantId,
          cart.storeId,
          cart.buyerRef,
          cart.quoteId,
          cart.status,
          String(cart.version),
          cart.createdAt,
          cart.updatedAt,
        ],
      );
      for (const params of preparedItems) {
        await client.query(INSERT_ITEM_SQL, params);
      }
      return cart;
    });
  }

  async compareAndSave(cart: Cart, expectedVersion: number): Promise<Cart | null> {
    if (!Number.isSafeInteger(expectedVersion) || expectedVersion < 1) {
      throw new RangeError('cart repository: invalid expectedVersion');
    }
    if (cart.version !== expectedVersion + 1) {
      throw new RangeError('cart repository: cart version must equal expectedVersion + 1');
    }
    const preparedItems = cart.items.map((item) => itemParams(cart, item, newUlid()));
    return withTenant(this.pool, { tenantId: cart.tenantId }, async (client) => {
      const locked = await client.query(
        `SELECT id, version FROM public.cart
          WHERE id = $1 AND tenant_id = $2 AND version = $3 FOR UPDATE`,
        [cart.id, cart.tenantId, String(expectedVersion)],
      );
      if (locked.rowCount === 0 || locked.rows.length === 0) return null;

      // DEFECT-FIX (2026-12-10): the UPDATE previously referenced $1..$4 while
      // binding 5 parameters, so every optimistic write failed with
      // "bind message supplies 5 parameters, but prepared statement requires 4".
      // The WHERE clause must compare against the EXPECTED version ($5), and the
      // SET clause writes the NEXT version ($4).
      const updated = await client.query(
        `UPDATE public.cart SET status = $3, version = $4, updated_at = now()
          WHERE id = $1 AND tenant_id = $2 AND version = $5
          RETURNING updated_at`,
        [cart.id, cart.tenantId, cart.status, String(cart.version), String(expectedVersion)],
      );
      if (updated.rowCount === 0 || updated.rows.length === 0) return null;
      const newUpdatedAt = isoFromDb(asRow(updated.rows[0]).updated_at, 'updated_at');

      for (const params of preparedItems) {
        await client.query(UPSERT_ITEM_SQL, params);
      }
      const productIds = cart.items.map((item) => item.productId);
      await client.query(
        `DELETE FROM public.cart_item
          WHERE cart_id = $1 AND tenant_id = $2 AND product_id <> ALL($3::text[])`,
        [cart.id, cart.tenantId, productIds],
      );
      return { ...cart, updatedAt: newUpdatedAt };
    });
  }
}
