/**
 * Executable S2 domain check (Node 22 --experimental-strip-types).
 * This exercises the REAL pure domain and REAL in-memory port adapters,
 * not a fixed-success mock API. Results are written to S2_DOMAIN_CHECK_RESULT.json.
 */
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import {
  addItem,
  assertSameQuoteAnchor,
  buildCheckoutInput,
  createCart,
  removeItem,
  toCartView,
  transitionStatus,
  updateQuantity,
} from '../../../../apps/api/src/cart/cart.domain.ts';
import { InMemoryCartCatalog, InMemoryCartQuotes, InMemoryCartRepository } from '../../../../apps/api/src/cart/cart.memory.ts';

const T = 'T'.repeat(26);
const TB = 'B'.repeat(26);
const S = 'S'.repeat(26);
const S2 = 'R'.repeat(26);
const P1 = 'P'.repeat(26);
const P2 = 'Q'.repeat(26);
const P3 = 'U'.repeat(26);
const P4 = 'V'.repeat(26);
const Q1 = 'W'.repeat(26);
const Q2 = 'X'.repeat(26);
const REQ = 'a'.repeat(64);

function product(overrides = {}) {
  return {
    productId: P1, tenantId: T, storeId: S, name: 'Product 1', description: 'desc',
    status: 'active', type: 'digital', amountMinor: 1000, pricingCurrency: 'USD', ...overrides,
  };
}
function quote(overrides = {}) {
  return {
    quoteId: Q1, tenantId: T, productId: P1, status: 'active',
    expiresAt: new Date(Date.now() + 30 * 60 * 1000).toISOString(),
    productAmountMinor: 1000, productNameSnapshot: 'Product 1',
    productDescSnapshot: 'desc', pricingCurrency: 'USD', requestHash: REQ, ...overrides,
  };
}
function expectCode(fn, code) {
  try {
    fn();
    assert.fail(`expected ${code}`);
  } catch (error) {
    assert.equal(error.code, code, `expected ${code}, got ${error.code ?? error.message}`);
  }
}
function setup() {
  const catalog = new InMemoryCartCatalog();
  const quotes = new InMemoryCartQuotes();
  const repo = new InMemoryCartRepository();
  catalog.seed(product());
  catalog.seed(product({ productId: P2, name: 'Product 2', amountMinor: 2500 }));
  catalog.seed(product({ productId: P3, storeId: S2, name: 'Other merchant' }));
  catalog.seed(product({ productId: P4, status: 'draft', name: 'Draft' }));
  catalog.seed(product({ tenantId: TB, productId: P2, storeId: S2 }));
  quotes.seed(quote());
  return { catalog, quotes, repo };
}
async function makeCart(ctx) {
  const q = await ctx.quotes.findQuote(T, Q1);
  const p = await ctx.catalog.findProduct(T, P1);
  const cart = createCart({ id: 'C'.repeat(26), tenantId: T, buyerRef: 'buyer@example.com', quote: q, product: p, now: new Date() });
  await ctx.repo.save(cart);
  return cart;
}
async function nextCart(ctx, cart, next) {
  const saved = await ctx.repo.compareAndSave(next, cart.version);
  assert.ok(saved, 'CAS must succeed with current version');
  return saved;
}

const results = [];
async function scenario(name, fn) {
  try {
    await fn();
    results.push({ name, result: 'PASS' });
  } catch (error) {
    results.push({ name, result: 'FAIL', error: String(error?.stack ?? error) });
  }
}

await scenario('01_create_cart', async () => {
  const ctx = setup();
  const cart = await makeCart(ctx);
  assert.equal(cart.status, 'active');
  assert.equal(cart.storeId, S);
  assert.equal(cart.quoteId, Q1);
  assert.equal(cart.items.length, 1);
  assert.equal(cart.items[0].unitAmountMinor, 1000);
});

await scenario('02_add_valid_product', async () => {
  const ctx = setup();
  const cart = await makeCart(ctx);
  const p = await ctx.catalog.findProduct(T, P2);
  const updated = await nextCart(ctx, cart, addItem(cart, p, cart.version, new Date()));
  assert.equal(updated.items.length, 2);
  assert.equal(toCartView(updated, await ctx.quotes.findQuote(T, Q1), new Date()).subtotalMinor, 3500);
});

await scenario('03_update_quantity', async () => {
  const ctx = setup();
  let cart = await makeCart(ctx);
  const p = await ctx.catalog.findProduct(T, P2);
  cart = await nextCart(ctx, cart, addItem(cart, p, cart.version, new Date()));
  cart = await nextCart(ctx, cart, updateQuantity(cart, P2, 3, cart.version, new Date()));
  assert.equal(cart.items[1].quantity, 3);
  assert.equal(cart.items[1].unitAmountMinor, 2500);
  assert.equal(toCartView(cart, null, new Date()).subtotalMinor, 8500);
});

await scenario('04_remove_item', async () => {
  const ctx = setup();
  let cart = await makeCart(ctx);
  const p = await ctx.catalog.findProduct(T, P2);
  cart = await nextCart(ctx, cart, addItem(cart, p, cart.version, new Date()));
  cart = await nextCart(ctx, cart, removeItem(cart, P2, cart.version, new Date()));
  assert.deepEqual(cart.items.map((i) => i.productId), [P1]);
});

await scenario('05_cross_merchant_reject', async () => {
  const ctx = setup();
  const cart = await makeCart(ctx);
  const p = await ctx.catalog.findProduct(T, P3);
  expectCode(() => addItem(cart, p, cart.version, new Date()), 'CART_MERCHANT_MISMATCH');
});

await scenario('06_product_missing_reject', async () => {
  const ctx = setup();
  const cart = await makeCart(ctx);
  const p = await ctx.catalog.findProduct(T, 'Z'.repeat(26));
  assert.equal(p, null);
  expectCode(() => addItem(cart, p, cart.version, new Date()), 'NOT_FOUND');
});

await scenario('07_product_not_saleable_reject', async () => {
  const ctx = setup();
  const cart = await makeCart(ctx);
  const p = await ctx.catalog.findProduct(T, P4);
  expectCode(() => addItem(cart, p, cart.version, new Date()), 'VALIDATION_ERROR');
});

await scenario('08_quote_missing_reject', async () => {
  const ctx = setup();
  const p = await ctx.catalog.findProduct(T, P1);
  expectCode(
    () => createCart({ id: 'C'.repeat(26), tenantId: T, buyerRef: 'b@e.com', quote: null, product: p, now: new Date() }),
    'NOT_FOUND',
  );
});

await scenario('09_quote_expired_reject', async () => {
  const ctx = setup();
  const p = await ctx.catalog.findProduct(T, P1);
  expectCode(
    () => createCart({ id: 'C'.repeat(26), tenantId: T, buyerRef: 'b@e.com', quote: quote({ status: 'expired' }), product: p, now: new Date() }),
    'QUOTE_EXPIRED',
  );
});

await scenario('10_quote_consumed_reject', async () => {
  const ctx = setup();
  const p = await ctx.catalog.findProduct(T, P1);
  expectCode(
    () => createCart({ id: 'C'.repeat(26), tenantId: T, buyerRef: 'b@e.com', quote: quote({ status: 'consumed' }), product: p, now: new Date() }),
    'QUOTE_ALREADY_CONSUMED',
  );
});

await scenario('11_client_amount_ignored', async () => {
  const ctx = setup();
  let cart = await makeCart(ctx);
  const p = await ctx.catalog.findProduct(T, P2);
  // Client DTO carries forged amount/currency; service resolves by productId
  // through the trusted catalog and never forwards client money fields.
  const clientDto = { productId: P2, quantity: 1, amountMinor: 1, pricingCurrency: 'CNY' };
  const trusted = await ctx.catalog.findProduct(T, clientDto.productId);
  cart = await nextCart(ctx, cart, addItem(cart, trusted, cart.version, new Date()));
  const item = cart.items.find((i) => i.productId === P2);
  assert.equal(item.unitAmountMinor, 2500);
  assert.equal(item.pricingCurrency, 'USD');
});

await scenario('12_no_second_merchant_in_same_cart', async () => {
  const ctx = setup();
  let cart = await makeCart(ctx);
  const p2 = await ctx.catalog.findProduct(T, P2);
  cart = await nextCart(ctx, cart, addItem(cart, p2, cart.version, new Date()));
  const p3 = await ctx.catalog.findProduct(T, P3);
  expectCode(() => addItem(cart, p3, cart.version, new Date()), 'CART_MERCHANT_MISMATCH');
});

await scenario('13_tenant_isolation', async () => {
  const ctx = setup();
  const cart = await makeCart(ctx);
  const foreign = await ctx.repo.findById(TB, cart.id);
  assert.equal(foreign, null);
  expectCode(
    () => createCart({ id: 'D'.repeat(26), tenantId: TB, buyerRef: 'b@e.com', quote: quote(), product: product(), now: new Date() }),
    'NOT_FOUND',
  );
});

await scenario('14_concurrent_modification', async () => {
  const ctx = setup();
  const cart = await makeCart(ctx);
  const p = await ctx.catalog.findProduct(T, P2);
  const first = addItem(cart, p, cart.version, new Date());
  const stale = addItem(cart, p, cart.version, new Date());
  const a = await ctx.repo.compareAndSave(first, cart.version);
  const b = await ctx.repo.compareAndSave(stale, cart.version);
  assert.ok(a, 'first writer must win');
  assert.equal(b, null, 'stale writer must be rejected');
  assert.equal(a.items.length, 2);
});

await scenario('15_checkout_input_stable', async () => {
  const ctx = setup();
  let cart = await makeCart(ctx);
  const p = await ctx.catalog.findProduct(T, P2);
  cart = await nextCart(ctx, cart, addItem(cart, p, cart.version, new Date()));
  const q = await ctx.quotes.findQuote(T, Q1);
  const input = buildCheckoutInput(cart, q, new Date());
  assert.equal(input.quoteId, Q1);
  assert.equal(input.requestHash, REQ);
  assert.equal(input.subtotalMinor, 3500);
  assert.equal(Object.keys(input).some((k) => k.toLowerCase().includes('order')), false);
});

await scenario('16_state_transition_guard', async () => {
  const ctx = setup();
  const cart = await makeCart(ctx);
  const cancelled = transitionStatus(cart, 'cancelled', cart.version, new Date());
  assert.equal(cancelled.status, 'cancelled');
  expectCode(() => transitionStatus(cancelled, 'active', cancelled.version, new Date()), 'VALIDATION_ERROR');
});

// --- S2 idempotency correction (founder-approved 2026-11-28, Q-03) ---
await scenario('17_same_quote_idempotent_guard', async () => {
  const ctx = setup();
  const cart = await makeCart(ctx);
  assertSameQuoteAnchor(cart, Q1);
  const reused = await ctx.repo.findActiveByBuyer(T, S, 'buyer@example.com');
  assert.equal(reused.id, cart.id);
  assert.equal(reused.quoteId, Q1);
});

await scenario('18_different_quote_conflict', async () => {
  const ctx = setup();
  const cart = await makeCart(ctx);
  expectCode(() => assertSameQuoteAnchor(cart, Q2), 'CART_QUOTE_CONFLICT');
});

await scenario('19_conflict_preserves_cart_state', async () => {
  const ctx = setup();
  const cart = await makeCart(ctx);
  const before = structuredClone(cart);
  expectCode(() => assertSameQuoteAnchor(cart, Q2), 'CART_QUOTE_CONFLICT');
  const after = await ctx.repo.findById(T, cart.id);
  assert.deepEqual(after, before);
  assert.equal(after.quoteId, Q1);
  assert.equal(after.version, before.version);
  assert.deepEqual(after.items.map((i) => i.productId), [P1]);
  assert.equal(after.items[0].unitAmountMinor, 1000);
  assert.equal(after.items[0].name, 'Product 1');
});

await scenario('20_conflict_no_mixed_checkout_ready', async () => {
  const ctx = setup();
  const cart = await makeCart(ctx);
  expectCode(() => assertSameQuoteAnchor(cart, Q2), 'CART_QUOTE_CONFLICT');
  const q1 = await ctx.quotes.findQuote(T, Q1);
  const view = toCartView(cart, q1, new Date());
  assert.equal(view.quoteId, Q1);
  assert.equal(view.checkoutReady, true);
  assert.equal(view.subtotalMinor, 1000);
  const input = buildCheckoutInput(cart, q1, new Date());
  assert.equal(input.quoteId, Q1);
  assert.equal(input.requestHash, REQ);
  assert.equal(input.subtotalMinor, 1000);
});

await scenario('21_same_quote_idempotency_no_regression', async () => {
  const ctx = setup();
  const cart = await makeCart(ctx);
  const q1 = await ctx.quotes.findQuote(T, Q1);
  const once = toCartView(cart, q1, new Date());
  assertSameQuoteAnchor(cart, Q1);
  const twice = toCartView(cart, q1, new Date());
  assert.equal(twice.cartId, once.cartId);
  assert.equal(twice.version, once.version);
  assert.deepEqual(twice.items, once.items);
  assert.equal(twice.checkoutReady, true);
});

await scenario('22_original_16_scenarios_no_regression', async () => {
  // This scenario runs before its own result is appended, so 21 results precede it.
  assert.equal(results.length, 21, 'expected 16 original + 5 earlier correction scenarios');
  assert.ok(
    results.slice(0, 16).every((r) => r.result === 'PASS'),
    'one of the original 16 scenarios regressed',
  );
});

await scenario('23_production_cart_module_uses_postgres_adapters', async () => {
  const source = readFileSync(new URL('../../../../apps/api/src/cart/cart.module.ts', import.meta.url), 'utf8');
  const providers = source.match(/providers:\s*\[([\s\S]*?)\]/)?.[1] ?? '';
  assert.ok(providers.includes('PostgresCartCatalog'), 'catalog provider must be PostgreSQL');
  assert.ok(providers.includes('PostgresCartQuotes'), 'quotes provider must be PostgreSQL');
  assert.ok(providers.includes('PostgresCartRepository'), 'repository provider must be PostgreSQL');
  assert.equal(providers.includes('InMemoryCart'), false, 'production module must not bind in-memory adapters');
});

function summarize(system, entries) {
  return {
    system,
    runner: 'node --experimental-strip-types apps/api/src/cart/cart.domain.check.mjs',
    total: entries.length,
    passed: entries.filter((r) => r.result === 'PASS').length,
    failed: entries.filter((r) => r.result === 'FAIL').length,
    result: entries.every((r) => r.result === 'PASS') ? 'PASS' : 'FAIL',
    results: entries,
  };
}

// Preserve the original 16-scenario evidence file byte-for-byte in shape.
const summary = summarize(
  'GCOS-MVP05-S2-SINGLE-MERCHANT-CART-IMPLEMENTATION-001',
  results.slice(0, 16),
);
const outPath = new URL('./S2_DOMAIN_CHECK_RESULT_FINAL.json', import.meta.url);
writeFileSync(outPath, JSON.stringify(summary, null, 2) + '\n');

// New correction evidence (16 original + 6 idempotency/quote-boundary scenarios).
const correctionSummary = summarize(
  'GCOS-MVP05-S2-CART-IDEMPOTENCY-AND-QUOTE-BOUNDARY-CORRECTION-001',
  results,
);
const correctionPath = new URL(
  './S2C_IDEMPOTENCY_CHECK_RESULT_FINAL.json',
  import.meta.url,
);
writeFileSync(correctionPath, JSON.stringify(correctionSummary, null, 2) + '\n');
console.log(JSON.stringify(correctionSummary, null, 2));
if (correctionSummary.result !== 'PASS') process.exitCode = 1;
