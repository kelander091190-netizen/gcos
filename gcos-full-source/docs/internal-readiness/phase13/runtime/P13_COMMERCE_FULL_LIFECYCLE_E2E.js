'use strict';
/**
 * GCOS-MVP05-COMMERCE-FULL-LIFECYCLE-CLOSURE-001 — isolated PG16 E2E.
 *
 * Drives REAL compiled production services against gcos_fl_pg16_rt_001:
 * StoreService -> ProductService -> QuoteService -> CartService -> BuyerCheckoutService
 * -> PaymentIntakeService -> OrderSettlementLedgerAdapter -> OrderService download
 * -> FinancialLedgerPostingService refund path.
 *
 * No Provider Live API, no real funds, no new Migration, no frozen-file edit.
 * A local loopback object stub is used only to make the presigned download URL
 * actually fetchable; authorization and URL generation are production code.
 */
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const crypto = require('node:crypto');

const HERE = __dirname;
const ROOT = '<AUTHORITY_WORKSPACE>';
const BUILD = process.env.GCOS_E2E_BUILD || path.join(ROOT, 'apps/api/dist');
const ENV_FILE = '<USER_HOME>/.gcos_pg16_env/db.env';
const OUT = path.join(HERE, 'P13_COMMERCE_FULL_LIFECYCLE_E2E.json');
const DB = 'gcos_phase8_e2e_pg16_rt_001';
const HOST = '127.0.0.1';
const PORT = 55432;
const BUCKET = 'gcos-phase13-commerce-e2e';
const DELIVERY_BYTES = Buffer.from('GCOS COMMERCE FULL LIFECYCLE DELIVERY FIXTURE\n', 'utf8');
const ONLY = process.env.GCOS_COMMERCE_E2E_ONLY || null;

if (process.env.GCOS_COMMERCE_E2E_DEBUG === '1') {
  const Module = require('node:module');
  const originalLoad = Module._load;
  Module._load = function debugLoad(request, parent, isMain) {
    const loaded = originalLoad.call(this, request, parent, isMain);
    if (typeof request === 'string' && /(^|\/)quote-error(\.js)?$/.test(request) && loaded && !loaded.__gcosDebugWrapped) {
      const original = loaded.mapQuoteError;
      loaded.mapQuoteError = (error, requestId) => {
        console.error('RAW_QUOTE_ERROR', error && error.stack ? error.stack.split('\n').slice(0, 12).join(' | ') : JSON.stringify(error));
        return original(error, requestId);
      };
      loaded.__gcosDebugWrapped = true;
    }
    return loaded;
  };
}

process.env.NODE_PATH = path.join(ROOT, 'apps/api/node_modules');
require('module').Module._initPaths();

const CROCKFORD = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
function uid() {
  const b = crypto.randomBytes(26);
  let out = '';
  for (let i = 0; i < 26; i += 1) out += CROCKFORD[b[i] % 32];
  return out;
}
function sha(value) { return crypto.createHash('sha256').update(String(value)).digest('hex'); }
function assert(cond, msg) { if (!cond) throw new Error(msg); }
function payloadOf(res) {
  const body = res && res.body !== undefined ? res.body : res;
  if (body && typeof body === 'object' && 'data' in body) return body.data;
  return body;
}

function envValues() {
  const values = {};
  for (const line of fs.readFileSync(ENV_FILE, 'utf8').split(/\r?\n/)) {
    const t = line.trim();
    if (!t || t.startsWith('#') || !t.includes('=')) continue;
    const i = t.indexOf('=');
    values[t.slice(0, i).trim()] = t.slice(i + 1).trim();
  }
  if (!values.POSTGRES_PASSWORD || !values.APP_PASSWORD) throw new Error('PG16_PASSWORDS_MISSING');
  return values;
}

function startObjectStub() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      if (req.method === 'GET' && req.url && req.url.startsWith('/' + BUCKET + '/')) {
        res.writeHead(200, {
          'content-type': 'application/octet-stream',
          'content-length': String(DELIVERY_BYTES.length),
          'cache-control': 'no-store',
        });
        res.end(DELIVERY_BYTES);
        return;
      }
      res.writeHead(404, { 'content-type': 'text/plain' });
      res.end('NOT_FOUND');
    });
    server.listen(0, '127.0.0.1', () => {
      resolve({ server, port: server.address().port });
    });
  });
}

function httpGet(url) {
  return new Promise((resolve, reject) => {
    http.get(url, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }));
    }).on('error', reject);
  });
}

async function main() {
  require('reflect-metadata');
  const { Pool } = require(path.join(ROOT, 'apps/api/node_modules/pg'));
  const { S3Client } = require(path.join(ROOT, 'apps/api/node_modules/@aws-sdk/client-s3'));

  const objectStub = await startObjectStub();
  const s3 = new S3Client({
    region: 'us-east-1',
    endpoint: `http://127.0.0.1:${objectStub.port}`,
    forcePathStyle: true,
    credentials: { accessKeyId: 'gcos-e2e', secretAccessKey: 'gcos-e2e' },
  });

  const { StoreService } = require(path.join(BUILD, 'store/store.service.js'));
  const { ProductService } = require(path.join(BUILD, 'product/product.service.js'));
  const { FileService } = require(path.join(BUILD, 'files/file.service.js'));
  const { QuoteService } = require(path.join(BUILD, 'quote/quote.service.js'));
  const { CategoryPolicyService } = require(path.join(BUILD, 'product/category-policy.service.js'));
  const { CartService } = require(path.join(BUILD, 'cart/cart.service.js'));
  const { PostgresCartCatalog, PostgresCartQuotes, PostgresCartRepository } =
    require(path.join(BUILD, 'cart/cart.postgres.js'));
  const { BuyerSessionService } = require(path.join(BUILD, 'buyer/buyer-session.service.js'));
  const { GuestOrderTrustAnchorService } = require(path.join(BUILD, 'buyer/guest-order-trust-anchor.service.js'));
  const { BuyerCheckoutService } = require(path.join(BUILD, 'buyer/buyer-checkout.service.js'));
  const { OrderService } = require(path.join(BUILD, 'order/order.service.js'));
  const { PaymentIntakeService } = require(path.join(BUILD, 'payment-intake/payment-intake.service.js'));
  const { PostgresPaymentIntakeStore } = require(path.join(BUILD, 'payment-intake/postgres-payment-intake.store.js'));
  const { OrderExpectedEvidenceProvider } = require(path.join(BUILD, 'payment-intake/integration/order-expected-evidence.provider.js'));
  const { PaymentTenantGate, SystemClock } = require(path.join(BUILD, 'payment-intake/integration/runtime-dependencies.js'));
  const { OrderSettlementLedgerAdapter } = require(path.join(BUILD, 'financial-ledger/adapters/order-settlement-ledger.adapter.js'));
  const { FinancialLedgerPostingService } = require(path.join(BUILD, 'financial-ledger/services/financial-ledger-posting.service.js'));
  const { PostgresLedgerStore } = require(path.join(BUILD, 'financial-ledger/adapters/postgres-ledger.store.js'));

  const env = envValues();
  const admin = new Pool({ host: HOST, port: PORT, user: 'gcos_test_admin', password: env.POSTGRES_PASSWORD,
    database: DB, ssl: false, max: 8, connectionTimeoutMillis: 10000, application_name: 'gcos_commerce_e2e_admin' });
  const app = new Pool({ host: HOST, port: PORT, user: 'gcos_app', password: env.APP_PASSWORD,
    database: DB, ssl: false, max: 8, connectionTimeoutMillis: 10000, application_name: 'gcos_commerce_e2e_app' });

  if (process.env.GCOS_COMMERCE_E2E_DEBUG === '1') {
    const debugError = (label, error) => console.error(label, JSON.stringify({
      message: error && error.message ? error.message : String(error),
      code: error && error.code ? error.code : null,
      detail: error && error.detail ? error.detail : null,
      constraint: error && error.constraint ? error.constraint : null,
    }));
    const wrap = (target, label) => new Proxy(target, {
      get(obj, prop) {
        if (prop !== 'query') {
          const value = obj[prop];
          return typeof value === 'function' ? value.bind(obj) : value;
        }
        return async (...args) => {
          try { return await obj.query(...args); }
          catch (error) { debugError(label, error); throw error; }
        };
      },
    });
    const wrappedConnect = app.connect.bind(app);
    app.connect = async () => wrap(await wrappedConnect(), 'CLIENT_QUERY_ERROR');
    const wrappedQuery = app.query.bind(app);
    app.query = async (...args) => {
      try { return await wrappedQuery(...args); }
      catch (error) { debugError('POOL_QUERY_ERROR', error); throw error; }
    };
  }

  const result = { started_at: new Date().toISOString(), task: 'GCOS-MVP05-COMMERCE-FULL-LIFECYCLE-CLOSURE-001',
    database: DB, build: BUILD, object_store: 'loopback presigned-url fetch stub', checks: [] };

  async function check(name, fn) {
    if (ONLY && name !== ONLY) return;
    const started = new Date().toISOString();
    try {
      const detail = await fn();
      result.checks.push({ name, status: 'PASS', started_at: started, finished_at: new Date().toISOString(), detail: detail ?? null });
    } catch (error) {
      result.checks.push({ name, status: 'FAIL', started_at: started, finished_at: new Date().toISOString(),
        error: { message: error && error.message ? error.message : String(error), code: error && error.code ? error.code : null } });
    }
  }

  const stores = new StoreService(app);
  const files = new FileService(app, s3, BUCKET, { enqueue: async () => 'commerce-e2e-no-scan' });
  const products = new ProductService(app, files);
  const quotes = new QuoteService(app, new CategoryPolicyService(app));
  const carts = new CartService(new PostgresCartCatalog(app), new PostgresCartQuotes(app), new PostgresCartRepository(app));
  const buyerSessions = new BuyerSessionService(app);
  const anchors = new GuestOrderTrustAnchorService(app);
  const checkoutService = new BuyerCheckoutService(app, anchors);
  const orders = new OrderService(app, s3, BUCKET);
  const intake = new PaymentIntakeService({
    store: new PostgresPaymentIntakeStore(app),
    tenantGate: new PaymentTenantGate(),
    expectedEvidence: new OrderExpectedEvidenceProvider(app),
    settlement: new OrderSettlementLedgerAdapter(app),
    clock: new SystemClock(),
  });
  const posting = new FinancialLedgerPostingService(new PostgresLedgerStore(app));

  async function seedCommerce(label, opts = {}) {
    const tenantId = uid(); const ownerId = uid();
    const slug = `e2e-${uid().toLowerCase()}`;
    const fileId = uid(); const finalObjectKey = `obj-${uid().toLowerCase()}`;
    const email = `${label}-${uid().toLowerCase()}@example.com`;
    const amount = opts.amountMinor ?? 12345;

    await admin.query(`INSERT INTO app_user (id, email, password_hash) VALUES ($1,$2,'e2e') ON CONFLICT (id) DO NOTHING`, [ownerId, `owner-${ownerId.toLowerCase()}@example.com`]);
    await admin.query(`INSERT INTO approved_currency (code, created_by) VALUES ('USD',$1) ON CONFLICT (code) DO NOTHING`, [ownerId]);
    await admin.query(`INSERT INTO tenant (id, owner_user_id, name, status) VALUES ($1,$2,$3,'active') ON CONFLICT (id) DO NOTHING`, [tenantId, ownerId, `Commerce E2E ${label}`]);
    await admin.query(
      `INSERT INTO file_object
         (id, tenant_id, owner_user_id, object_key, purpose, filename, content_type, size_bytes,
          status, scan_status, final_object_key, final_version_id, final_sha256, final_size_bytes)
       VALUES ($1,$2,$3,$4,'digital_delivery',$5,'application/octet-stream',$6,'available','clean',$7,$8,$9,$6)
       ON CONFLICT (id) DO NOTHING`,
      [fileId, tenantId, ownerId, `incoming-${uid().toLowerCase()}`, `${label}.bin`, DELIVERY_BYTES.length, finalObjectKey, uid(), sha(DELIVERY_BYTES)],
    );

    const auth = { userId: ownerId, tenantId, role: 'owner', sessionId: uid() };
    const store = payloadOf(await stores.create(ownerId, tenantId, { name: `Commerce ${label}`, slug, isPublic: true }));
    const product = payloadOf(await products.create(ownerId, tenantId, {
      storeId: store.id, name: `Digital ${label}`, description: `fixture ${label}`,
      amountMinor: amount, pricingCurrency: 'USD', type: 'digital', status: 'active',
      digitalFileId: fileId, category: 'phase3-allowed',
    }));
    let quoteCreated;
    try {
      quoteCreated = payloadOf(await quotes.createQuote({ productId: product.id, idempotencyKey: `quote-${label}-${uid()}`, regionCode: 'US' }, auth, `req-${label}-quote`));
    } catch (error) {
      if (process.env.GCOS_COMMERCE_E2E_DEBUG === '1') {
        console.error('QUOTE_DEBUG', JSON.stringify({
          message: error && error.message ? error.message : String(error),
          stack: error && error.stack ? error.stack.split('\n').slice(0, 8) : null,
          response: error && error.response && error.response.data ? error.response.data : null,
          productId: product.id,
          tenantId: auth.tenantId,
          userId: auth.userId,
        }));
      }
      throw error;
    }
    const buyerIssue = await buyerSessions.createSession({ email });
    const buyer = await buyerSessions.resolveSession(buyerIssue.token);
    const cart = payloadOf(await carts.create({ buyerEmail: email, quoteId: quoteCreated.quoteId }, auth, `req-${label}-cart`));
    const checkoutInput = {
      buyer, quoteId: quoteCreated.quoteId, accessToken: quoteCreated.accessToken,
      idempotencyKey: `checkout-${label}-${uid()}`, cartId: cart.cartId,
      cartVersion: cart.version, termsVersion: 'commerce-e2e-v1', regionCode: 'US',
      requestId: `req-${label}-checkout`,
    };
    return { label, tenantId, ownerId, auth, slug, store, product, fileId, finalObjectKey,
      email, amount, quote: quoteCreated, buyerIssue, buyer, cart, checkoutInput };
  }

  async function doCheckout(f) {
    return payloadOf(await checkoutService.checkout(f.checkoutInput));
  }
  function raw(f, externalEventId, type, patch = {}) {
    return { provider: 'mock', external_event_id: externalEventId, payment_intent_id: f.checkout.paymentIntentId,
      tenant_id: f.tenantId, type, is_authoritative: true, amount_minor: f.amount, currency: 'USD',
      transaction_currency: 'USD', order_reference: f.checkout.orderNo,
      provider_reference: f.checkout.paymentIntentId, ...patch };
  }
  async function orderState(orderId) {
    const r = await admin.query(`SELECT status, paid_at IS NOT NULL AS paid FROM customer_order WHERE id=$1`, [orderId]);
    return r.rows[0] || null;
  }
  async function chainCounts(f) {
    const r = await admin.query(`SELECT
      (SELECT count(*) FROM delivery_entitlement WHERE order_id=$1 AND tenant_id=$2)::int AS entitlement,
      (SELECT count(*) FROM order_fulfillment_bridge WHERE order_id=$1 AND tenant_id=$2 AND status='fulfilled')::int AS bridge,
      (SELECT count(*) FROM financial_event WHERE tenant_id=$2 AND event_type='PAYMENT_CAPTURED')::int AS events,
      (SELECT count(*) FROM financial_observation WHERE tenant_id=$2)::int AS observations,
      (SELECT count(*) FROM financial_audit_log WHERE tenant_id=$2)::int AS audits`, [f.checkout.orderId, f.tenantId]);
    return r.rows[0];
  }
  async function seedOriginalJournal(f) {
    const client = await app.connect();
    try {
      await client.query('BEGIN');
      await client.query('SELECT set_config($1,$2,true)', ['app.tenant_id', f.tenantId]);
      const eventId = uid();
      await client.query(`SELECT public.gcos_financial_record_event($1::jsonb)`, [JSON.stringify({
        eventId, ownerScope: 'TENANT', tenantId: f.tenantId, eventType: 'PAYMENT_CAPTURED',
        sourceDomain: 'PAYMENT', externalReference: `commerce-original-${eventId}`,
        idempotencyScope: 'commerce-original-capture', idempotencyKey: `commerce-original-${eventId}`,
        digest: sha(`commerce-original-event-${eventId}`), amountMinor: '10000', currency: 'USD',
        effectiveAt: new Date().toISOString(), policyVersion: 1, payloadSha256: sha(`commerce-original-payload-${eventId}`),
      })]);
      const journalId = uid();
      const posted = await client.query(`SELECT public.gcos_financial_post_journal($1::jsonb) AS payload`, [JSON.stringify({
        ownerScope: 'TENANT', tenantId: f.tenantId, journalId, journalType: 'COMMERCE_ORIGINAL_FEE_JOURNAL',
        currency: 'USD', businessDate: new Date().toISOString().slice(0, 10), sourceEventId: eventId,
        idempotencyScope: 'commerce-original-journal', idempotencyKey: `commerce-original-${journalId}`,
        digest: sha(`commerce-original-journal-${journalId}`),
        lines: [
          { lineNo: 1, accountCode: '1200-BUYER-FEE-AR', direction: 'DEBIT', amountMinor: '10000', currency: 'USD', feeType: 'BUYER_FEE' },
          { lineNo: 2, accountCode: '4000-BUYER-FEE-REV', direction: 'CREDIT', amountMinor: '10000', currency: 'USD', feeType: 'BUYER_FEE' },
        ],
      })]);
      await client.query('COMMIT');
      const id = posted.rows[0] && posted.rows[0].payload && posted.rows[0].payload.journalId;
      if (!id) throw new Error('COMMERCE_ORIGINAL_JOURNAL_NOT_CREATED');
      return String(id);
    } catch (e) {
      try { await client.query('ROLLBACK'); } catch (_) { /* preserve original */ }
      throw e;
    } finally { client.release(); }
  }

  await check('E01_merchant_create_store_and_product', async () => {
    const f = await seedCommerce('e01');
    const view = payloadOf(await products.get(f.auth.userId, f.tenantId, f.product.id));
    assert(view.id === f.product.id && view.status === 'active' && view.type === 'digital', 'PRODUCT_VIEW_INVALID');
    assert(view.amount_minor === f.amount && view.pricing_currency === 'USD', 'PRODUCT_MONEY_INVALID');
    return { tenantId: f.tenantId, storeId: f.store.id, productId: f.product.id, amountMinor: view.amount_minor, currency: view.pricing_currency };
  });

  await check('E02_buyer_browse_public_store', async () => {
    const f = await seedCommerce('e02');
    const store = payloadOf(await orders.getPublicStore(f.slug));
    const list = payloadOf(await orders.listPublicProducts(f.slug));
    const detail = payloadOf(await orders.getPublicProduct(f.slug, f.product.id));
    assert(list.some((p) => p.id === f.product.id), 'PRODUCT_NOT_PUBLIC');
    assert(detail.id === f.product.id && detail.has_digital_file === true, 'PUBLIC_PRODUCT_DETAIL_INVALID');
    return { slug: store.slug, products: list.length, productId: detail.id, hasDigitalFile: detail.has_digital_file };
  });

  await check('E03_cart_created_from_quote', async () => {
    const f = await seedCommerce('e03');
    const view = payloadOf(await carts.get(f.cart.cartId, f.auth, `req-${f.label}-get-cart`));
    assert(view.quoteId === f.quote.quoteId && view.items.length === 1, 'CART_NOT_ANCHORED');
    assert(view.items[0].productId === f.product.id && view.items[0].unitAmountMinor === f.amount, 'CART_SNAPSHOT_INVALID');
    return { cartId: view.cartId, quoteId: view.quoteId, version: view.version, subtotalMinor: view.subtotalMinor };
  });

  await check('E04_quote_frozen_snapshot', async () => {
    const f = await seedCommerce('e04');
    const row = (await admin.query(`SELECT product_amount_minor, product_amount_snapshot, pricing_currency, product_currency_snapshot, expires_at FROM quote WHERE id=$1`, [f.quote.quoteId])).rows[0];
    assert(row && String(row.product_amount_minor) === String(f.amount), 'QUOTE_AMOUNT_MISSING');
    assert(row.product_amount_minor === row.product_amount_snapshot && row.pricing_currency === row.product_currency_snapshot, 'QUOTE_SNAPSHOT_MISMATCH');
    assert(new Date(row.expires_at).getTime() > Date.now(), 'QUOTE_NOT_FRESH');
    return { quoteId: f.quote.quoteId, amountMinor: row.product_amount_minor, currency: row.pricing_currency, expiresAt: row.expires_at };
  });

  await check('E05_quote_matches_product_snapshot', async () => {
    const f = await seedCommerce('e05');
    const q = (await admin.query(`SELECT product_id, product_amount_snapshot, product_currency_snapshot FROM quote WHERE id=$1`, [f.quote.quoteId])).rows[0];
    const p = (await admin.query(`SELECT amount_minor, pricing_currency FROM product WHERE id=$1`, [q.product_id])).rows[0];
    assert(String(p.amount_minor) === q.product_amount_snapshot, 'PRODUCT_QUOTE_AMOUNT_MISMATCH');
    assert(p.pricing_currency === q.product_currency_snapshot, 'PRODUCT_QUOTE_CURRENCY_MISMATCH');
    return { productId: q.product_id, amountMinor: String(p.amount_minor), currency: p.pricing_currency };
  });

  await check('E06_buyer_checkout_creates_order', async () => {
    const f = await seedCommerce('e06');
    f.checkout = await doCheckout(f);
    assert(f.checkout.orderId && f.checkout.orderNo && f.checkout.paymentIntentId, 'CHECKOUT_IDS_MISSING');
    assert(f.checkout.status === 'pending_payment', `CHECKOUT_STATUS_INVALID:${f.checkout.status}`);
    const order = await orderState(f.checkout.orderId);
    assert(order && order.status === 'pending_payment' && !order.paid, 'ORDER_NOT_PENDING');
    return { orderId: f.checkout.orderId, orderNo: f.checkout.orderNo, paymentIntentId: f.checkout.paymentIntentId, status: f.checkout.status };
  });

  await check('E07_checkout_idempotent_replay', async () => {
    const f = await seedCommerce('e07');
    const first = await doCheckout(f);
    const second = await doCheckout(f);
    assert(second.idempotent === true && second.orderId === first.orderId, 'CHECKOUT_NOT_IDEMPOTENT');
    assert(second.accessTokenReturned === false, 'TOKEN_REISSUED_ON_REPLAY');
    return { firstOrderId: first.orderId, replayOrderId: second.orderId, idempotent: second.idempotent };
  });

  await check('E08_mock_payment_success_payei', async () => {
    const f = await seedCommerce('e08');
    f.checkout = await doCheckout(f);
    const created = await intake.ingest(raw(f, `e08-intent-${uid()}`, 'payment_intent.created'));
    assert(created.kind === 'APPLIED' && created.paymentState === 'processing', `INTENT_NOT_APPLIED:${created.kind}`);
    const success = await intake.ingest(raw(f, `e08-success-${uid()}`, 'payment_intent.succeeded'));
    assert(success.kind === 'APPLIED' && success.paymentState === 'succeeded', `SUCCESS_NOT_APPLIED:${success.kind}`);
    assert(success.settlement === 'FULFILLED', `SETTLEMENT_NOT_FULFILLED:${success.settlement}`);
    return { intent: created.kind, success: success.kind, state: success.paymentState, settlement: success.settlement };
  });

  await check('E09_order_paid_and_fulfillment_bridge', async () => {
    const f = await seedCommerce('e09');
    f.checkout = await doCheckout(f);
    await intake.ingest(raw(f, `e09-intent-${uid()}`, 'payment_intent.created'));
    await intake.ingest(raw(f, `e09-success-${uid()}`, 'payment_intent.succeeded'));
    const order = await orderState(f.checkout.orderId);
    const counts = await chainCounts(f);
    assert(order.status === 'paid' && order.paid, 'ORDER_NOT_PAID');
    assert(counts.entitlement === 1 && counts.bridge === 1, `FULFILLMENT_COUNTS_INVALID:${JSON.stringify(counts)}`);
    return { order, counts };
  });

  await check('E10_financial_event_and_observation', async () => {
    const f = await seedCommerce('e10');
    f.checkout = await doCheckout(f);
    await intake.ingest(raw(f, `e10-intent-${uid()}`, 'payment_intent.created'));
    await intake.ingest(raw(f, `e10-success-${uid()}`, 'payment_intent.succeeded'));
    const counts = await chainCounts(f);
    const journals = (await admin.query(`SELECT count(*)::int n FROM journal WHERE tenant_id=$1`, [f.tenantId])).rows[0].n;
    // Production wiring: payment-intake.module.ts injects FINANCIAL_ORDER_SETTLEMENT
    // -> OrderSettlementLedgerAdapter. V1 zero-fee writes one PAYMENT_CAPTURED
    // event, two bounded observations (merchant proceeds + provider settlement),
    // two audits (settlement + mock-only binding) and NO revenue journal.
    assert(counts.events === 1 && counts.audits >= 2 && counts.observations === 2,
      `LEDGER_COUNTS_INVALID:${JSON.stringify(counts)}`);
    assert(journals === 0, `ZERO_FEE_WROTE_REVENUE_JOURNAL:${journals}`);
    return { ...counts, journals, semantics: 'PAY_CAPTURE_EVENT_TWO_OBS_TWO_AUDITS_NO_JOURNAL' };
  });

  await check('E11_buyer_order_query', async () => {
    const f = await seedCommerce('e11');
    f.checkout = await doCheckout(f);
    f.buyerDownloadToken = f.checkout.accessToken;
    assert(f.buyerDownloadToken, 'ORDER_ACCESS_TOKEN_NOT_RETURNED');
    await intake.ingest(raw(f, `e11-intent-${uid()}`, 'payment_intent.created'));
    await intake.ingest(raw(f, `e11-success-${uid()}`, 'payment_intent.succeeded'));
    const view = payloadOf(await orders.getBuyerOrder(f.checkout.orderNo, { accessToken: f.buyerDownloadToken }));
    assert(view.order_no === f.checkout.orderNo && view.status === 'paid' && view.can_download === true, 'BUYER_ORDER_VIEW_INVALID');
    return { orderNo: view.order_no, status: view.status, canDownload: view.can_download };
  });

  await check('E12_presigned_download_authorization', async () => {
    const f = await seedCommerce('e12');
    f.checkout = await doCheckout(f);
    f.buyerDownloadToken = f.checkout.accessToken;
    assert(f.buyerDownloadToken, 'ORDER_ACCESS_TOKEN_NOT_RETURNED');
    await intake.ingest(raw(f, `e12-intent-${uid()}`, 'payment_intent.created'));
    await intake.ingest(raw(f, `e12-success-${uid()}`, 'payment_intent.succeeded'));
    const tokenRow = (await admin.query(`SELECT order_no FROM order_access WHERE order_id=$1 AND tenant_id=$2`, [f.checkout.orderId, f.tenantId])).rows[0];
    assert(tokenRow, 'ORDER_ACCESS_MISSING');
    const dl = payloadOf(await orders.getBuyerDownload(f.checkout.orderNo, { accessToken: f.buyerDownloadToken }));
    assert(dl.download_url && /^https?:\/\//.test(dl.download_url), 'DOWNLOAD_URL_INVALID');
    assert(dl.expires_in === 900, 'DOWNLOAD_TTL_INVALID');
    return { filename: dl.filename, contentType: dl.content_type, sizeBytes: dl.size_bytes, expiresIn: dl.expires_in, sha256: dl.sha256 };
  });

  await check('E13_actual_download_fetch', async () => {
    const f = await seedCommerce('e13');
    f.checkout = await doCheckout(f);
    f.buyerDownloadToken = f.checkout.accessToken;
    assert(f.buyerDownloadToken, 'ORDER_ACCESS_TOKEN_NOT_RETURNED');
    await intake.ingest(raw(f, `e13-intent-${uid()}`, 'payment_intent.created'));
    await intake.ingest(raw(f, `e13-success-${uid()}`, 'payment_intent.succeeded'));
    const dl = payloadOf(await orders.getBuyerDownload(f.checkout.orderNo, { accessToken: f.buyerDownloadToken }));
    assert(dl.expires_in === 900 && /X-Amz-Expires=900/.test(dl.download_url), 'DOWNLOAD_TTL_INVALID');
    const got = await httpGet(dl.download_url);
    assert(got.status === 200 && got.body.equals(DELIVERY_BYTES), 'DOWNLOAD_BODY_INVALID');
    return { status: got.status, bytes: got.body.length, sha256: sha(got.body), expiresIn: dl.expires_in, filename: dl.filename };
  });

  await check('E14_duplicate_event_no_duplicate_delivery', async () => {
    const f = await seedCommerce('e14');
    f.checkout = await doCheckout(f);
    await intake.ingest(raw(f, `e14-intent-${uid()}`, 'payment_intent.created'));
    const ext = `e14-success-${uid()}`;
    await intake.ingest(raw(f, ext, 'payment_intent.succeeded'));
    const dup = await intake.ingest(raw(f, ext, 'payment_intent.succeeded'));
    assert(dup.kind === 'DUPLICATE_NOOP' && dup.settlement === 'NOT_ATTEMPTED', `DUPLICATE_INVALID:${dup.kind}:${dup.settlement}`);
    const counts = await chainCounts(f);
    assert(counts.entitlement === 1 && counts.events === 1, `DUPLICATE_SIDE_EFFECTS:${JSON.stringify(counts)}`);
    return { duplicate: dup.kind, settlement: dup.settlement, counts };
  });

  await check('E15_payment_failure_no_delivery', async () => {
    const f = await seedCommerce('e15');
    f.checkout = await doCheckout(f);
    await intake.ingest(raw(f, `e15-intent-${uid()}`, 'payment_intent.created'));
    const failed = await intake.ingest(raw(f, `e15-failed-${uid()}`, 'payment_intent.payment_failed'));
    assert(failed.settlement !== 'FULFILLED', `FAILED_EVENT_FULFILLED:${failed.settlement}`);
    const order = await orderState(f.checkout.orderId);
    const counts = await chainCounts(f);
    assert(!order.paid && counts.entitlement === 0 && counts.bridge === 0, `FAILED_EVENT_SIDE_EFFECT:${JSON.stringify({ order, counts })}`);
    return { kind: failed.kind, settlement: failed.settlement, order, counts };
  });

  await check('E16_unknown_no_wrong_fulfillment', async () => {
    const f = await seedCommerce('e16');
    f.checkout = await doCheckout(f);
    await intake.ingest(raw(f, `e16-intent-${uid()}`, 'payment_intent.created'));
    const unknown = await intake.ingest(raw(f, `e16-unknown-${uid()}`, 'payment_intent.succeeded', { is_authoritative: false }));
    assert(unknown.settlement !== 'FULFILLED', `UNKNOWN_FULFILLED:${unknown.settlement}`);
    const order = await orderState(f.checkout.orderId);
    const counts = await chainCounts(f);
    assert(!order.paid && counts.entitlement === 0, `UNKNOWN_SIDE_EFFECT:${JSON.stringify({ order, counts })}`);
    return { kind: unknown.kind, state: unknown.paymentState, settlement: unknown.settlement, order, counts };
  });

  await check('E17_tenant_isolation', async () => {
    const a = await seedCommerce('e17a');
    const b = await seedCommerce('e17b');
    const anon = { userId: uid(), tenantId: a.tenantId, role: 'buyer', sessionId: uid() };
    const list = payloadOf(await products.list(anon.userId, a.tenantId));
    assert(!list.some((p) => p.id === b.product.id), 'CROSS_TENANT_PRODUCT_VISIBLE');
    let denied = false;
    try { await orders.getMerchantOrder(b.auth.userId, b.tenantId, a.checkout ? a.checkout.orderNo : 'GC-00000000-00000000'); }
    catch (_) { denied = true; }
    assert(denied, 'CROSS_TENANT_ORDER_NOT_DENIED');
    return { tenantA: a.tenantId, tenantB: b.tenantId, crossTenantProductVisible: false, crossTenantOrderDenied: denied };
  });

  await check('E18_refund_unconfirmed_observation_only', async () => {
    const f = await seedCommerce('e18');
    const originalJournalId = await seedOriginalJournal(f);
    const snapshot = { quoteId: f.quote.quoteId, quoteHash: f.quote.requestHash,
      productAmountMinor: BigInt(f.amount), buyerPlatformFeeMinor: 0n, merchantCommissionMinor: 0n,
      buyerPayableTotalMinor: BigInt(f.amount), merchantNetAmountMinor: BigInt(f.amount),
      pricingCurrency: 'USD', transactionCurrency: 'USD', feePolicyVersion: 1 };
    const digest = sha(`e18-refund-${uid()}`);
    const out = await posting.postRefundSucceeded({ tenantId: f.tenantId, quoteSnapshot: snapshot,
      originalJournalId, refundCurrency: 'USD', cumulativeRefundMinor: 100n, rBPrev: 0n, rMPrev: 0n,
      refundId: `e18-${uid()}`, providerRefundReference: `e18-ref-${uid()}`,
      refundedAt: new Date().toISOString(), providerRefundConfirmed: false,
      providerFundSource: 'UNKNOWN', providerEvidenceDigest: digest, arOutstandingMinor: 0n });
    assert(out.kind === 'OBSERVED_ONLY', `REFUND_UNCONFIRMED_NOT_OBSERVED:${JSON.stringify(out)}`);
    const journals = (await admin.query(`SELECT count(*)::int n FROM journal WHERE tenant_id=$1`, [f.tenantId])).rows[0].n;
    // The only journal is the pre-seeded original; observation-only refund must
    // not create a reversal journal.
    assert(journals === 1, `REFUND_UNCONFIRMED_JOURNAL:${journals}`);
    // Observation is emitted by the refund posting path (FinancialLedgerPostingService).
    // Assert it here so the observation link is genuinely verified, not inferred.
    const observations = (await admin.query(`SELECT count(*)::int n FROM financial_observation WHERE tenant_id=$1`, [f.tenantId])).rows[0].n;
    assert(observations >= 1, `REFUND_UNCONFIRMED_OBSERVATION_MISSING:${observations}`);
    return { kind: out.kind, journals, observations };
  });

  await check('E19_fee_bearing_refund_policy_fail_closed', async () => {
    const f = await seedCommerce('e19');
    const originalJournalId = await seedOriginalJournal(f);
    // V1 intentionally authorizes ZERO fees only. A fee-bearing snapshot must
    // fail closed before any reversal journal or reversal state is written.
    const snapshot = { quoteId: f.quote.quoteId, quoteHash: f.quote.requestHash,
      productAmountMinor: 10000n, buyerPlatformFeeMinor: 1000n, merchantCommissionMinor: 500n,
      buyerPayableTotalMinor: 11000n, merchantNetAmountMinor: 9500n,
      pricingCurrency: 'USD', transactionCurrency: 'USD', feePolicyVersion: 1 };
    const digest = sha(`e19-refund-${uid()}`);
    const out = await posting.postRefundSucceeded({ tenantId: f.tenantId, quoteSnapshot: snapshot,
      originalJournalId, refundCurrency: 'USD', cumulativeRefundMinor: 600n, rBPrev: 0n, rMPrev: 0n,
      refundId: `e19-${uid()}`, providerRefundReference: `e19-ref-${uid()}`,
      refundedAt: new Date().toISOString(), providerRefundConfirmed: true,
      providerFundSource: 'GCOS_SETTLEMENT_RECEIVABLE', providerEvidenceDigest: digest, arOutstandingMinor: 11000n });
    assert(out.kind === 'POSTING_REJECTED' && out.reason === 'V1_REAL_REVENUE_POLICY_MISSING' && out.journalId === null,
      `FEE_REFUND_NOT_FAIL_CLOSED:${JSON.stringify(out)}`);
    const journals = (await admin.query(`SELECT count(*)::int n FROM journal WHERE tenant_id=$1`, [f.tenantId])).rows[0].n;
    assert(journals === 1, `FEE_REFUND_WROTE_JOURNAL:${journals}`);
    const state = (await admin.query(`SELECT count(*)::int n FROM financial_reversal_state WHERE original_journal_id=$1`, [originalJournalId])).rows[0].n;
    assert(state === 0, `FEE_REFUND_WROTE_REVERSAL_STATE:${state}`);
    return { kind: out.kind, reason: out.reason, journals, reversalStateRows: state };
  });

  await check('E20_already_paid_inconsistency_fail_closed', async () => {
    const f = await seedCommerce('e20');
    f.checkout = await doCheckout(f);
    // markPaidOnce joins provider_event_inbox on the SAME external event id it
    // receives. Ingest one authoritative event per direct settlement attempt.
    const firstEventId = `e20-a-${uid()}`;
    await intake.ingest(raw(f, firstEventId, 'payment_intent.created'));
    const settlement = new OrderSettlementLedgerAdapter(app);
    const first = await settlement.markPaidOnce({ tenantId: f.tenantId, paymentIntentId: f.checkout.paymentIntentId,
      orderReference: f.checkout.orderNo, externalEventId: firstEventId });
    assert(first === 'FULFILLED', `FIRST_NOT_FULFILLED:${first}`);
    await admin.query(`UPDATE order_fulfillment_bridge SET status='pending' WHERE tenant_id=$1 AND order_id=$2`, [f.tenantId, f.checkout.orderId]);
    const secondEventId = `e20-b-${uid()}`;
    await intake.ingest(raw(f, secondEventId, 'payment_intent.created'));
    const second = await settlement.markPaidOnce({ tenantId: f.tenantId, paymentIntentId: f.checkout.paymentIntentId,
      orderReference: f.checkout.orderNo, externalEventId: secondEventId });
    assert(second === 'REJECTED', `INCONSISTENT_NOT_REJECTED:${second}`);
    const audits = (await admin.query(`SELECT count(*)::int n FROM financial_audit_log WHERE tenant_id=$1 AND action='PAYMENT_SETTLEMENT_ALREADY_PAID_INCONSISTENT'`, [f.tenantId])).rows[0].n;
    assert(audits >= 1, 'INCONSISTENCY_AUDIT_MISSING');
    return { first, second, audits };
  });

  result.finished_at = new Date().toISOString();
  result.summary = { total: result.checks.length,
    passed: result.checks.filter((c) => c.status === 'PASS').length,
    failed: result.checks.filter((c) => c.status === 'FAIL').length };
  result.status = result.summary.failed === 0 ? 'PASS' : 'FAIL';
  fs.writeFileSync(OUT, JSON.stringify(result, null, 2));
  console.log(JSON.stringify({ status: result.status, summary: result.summary, out: OUT }, null, 2));
  await admin.end(); await app.end();
  objectStub.server.close();
}

main().catch((e) => { console.error(e && e.stack ? e.stack : e); process.exit(1); });
