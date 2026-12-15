// DIAGNOSTIC_ONLY (DEF-003): only changes = import paths adjusted for __tests__ location + console.log of non-200 response body. No assertion/behavior change. Delete after diagnosis; not PASS evidence.
import 'reflect-metadata';
import { createHash, randomBytes } from 'node:crypto';
import cookieParser from 'cookie-parser';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../../app.module';
import { hashToken } from '../../auth/crypto';
import { DATABASE_POOL } from '../../db/database.module';
import { loadIsolatedTestDatabaseConfig } from '../../db/database.config';
import { RateLimitGuard } from '../../common/rate-limit/rate-limit.guard';
import { AllExceptionsFilter } from '../../common/all-exceptions.filter';
import { computeCheckoutFingerprint } from '../../order/checkout-fingerprint';
import { canonicalJson } from '../../quote/quote-request-hash-v2';
import { buildQuoteSnapshotV2 } from '../../quote/quote-snapshot-v2';
import { BUYER_CHECKOUT_ENDPOINT_VERSION, BuyerCheckoutService } from '../buyer-checkout.service';
import { BUYER_CSRF_COOKIE, BUYER_SESSION_COOKIE } from '../buyer.constants';
import { BuyerCookieService } from '../buyer-cookie.service';
import { BuyerCsrfGuard } from '../buyer-csrf.guard';
import { GuestOrderTrustAnchorService } from '../guest-order-trust-anchor.service';
import { BuyerSessionGuard } from '../buyer-session.guard';
import { BuyerSessionService } from '../buyer-session.service';
import { BuyerController } from '../buyer.controller';

// The fixture's true schema dependency is 0016 (buyer_session / buyer_claim_rate /
// buyer_audit_log). The shared 36-table baseline b never received 0016, so running
// this suite there fails at the first INSERT with "relation buyer_session does not
// exist". It therefore runs against the dedicated clone named in
// BUYER_CHECKOUT_RT_TEST_DB_NAME (s2_test + 0016), and the second flag states that
// dependency explicitly instead of hiding it behind a generic runtime switch.
const run =
  process.env.GCOS_RT_INTEGRATION === '1' && process.env.GCOS_BUYER_SESSION_SCHEMA === '1';

interface Fixture {
  readonly label: string;
  readonly tenantId: string;
  readonly storeId: string;
  readonly productId: string;
  readonly quoteId: string;
  readonly cartId: string;
  readonly cartItemId: string;
  readonly buyerRef: string;
  readonly email: string;
  readonly sessionToken: string;
  readonly csrfToken: string;
  readonly quoteToken: string;
  readonly requestHash: string;
}

interface CheckoutResponse {
  readonly orderNo?: string;
  readonly orderId?: string;
  readonly accessTokenReturned?: boolean;
  readonly idempotent?: boolean;
  readonly code?: string;
  readonly error?: { readonly code?: string };
}

function uid(): string {
  return randomBytes(16).toString('hex').toUpperCase().slice(0, 26);
}

function token(): string {
  return randomBytes(32).toString('base64url');
}

describe.skipIf(!run)('D-7 Buyer Checkout runtime integration', () => {
  let app: INestApplication;
  let appPool: Pool;
  let adminPool: Pool;
  let baseUrl: string;
  const productId = uid();
  const fileId = uid();
  const storeId = uid();
  const tenantId = uid();
  const ownerId = uid();
  const fixtures: Fixture[] = [];

  beforeAll(async () => {
    const cfg = loadIsolatedTestDatabaseConfig(process.env);
    appPool = new Pool({ connectionString: cfg.appConnectionString });
    adminPool = new Pool({ connectionString: cfg.adminConnectionString });

    await adminPool.query(
      `INSERT INTO app_user (id, email, password_hash)
       VALUES ($1,$2,'runtime-test') ON CONFLICT (id) DO NOTHING`,
      [ownerId, `owner-${ownerId.toLowerCase()}@example.com`],
    );
    await adminPool.query(
      `INSERT INTO approved_currency (code, created_by)
       VALUES ('USD',$1) ON CONFLICT (code) DO NOTHING`,
      [ownerId],
    );
    await adminPool.query(
      `INSERT INTO tenant (id, owner_user_id, name, status)
       VALUES ($1,$2,$3,'active') ON CONFLICT (id) DO NOTHING`,
      [tenantId, ownerId, `RT tenant ${tenantId}`],
    );
    await adminPool.query(
      `INSERT INTO store (id, tenant_id, name, slug, is_public)
       VALUES ($1,$2,$3,$4,TRUE) ON CONFLICT (id) DO NOTHING`,
      [storeId, tenantId, `RT store ${storeId}`, `rt-${storeId.toLowerCase()}`],
    );
    await adminPool.query(
      `INSERT INTO file_object
         (id, tenant_id, owner_user_id, object_key, purpose, filename,
          content_type, size_bytes, status, scan_status,
          final_object_key, final_version_id, final_sha256, final_size_bytes)
       VALUES ($1,$2,$3,$4,'digital_delivery',$5,'application/octet-stream',128,
               'available','clean',$6,$7,repeat('a',64),128)
       ON CONFLICT (id) DO NOTHING`,
      [fileId, tenantId, ownerId, `rt/${fileId}`, 'rt.bin', `rt/${fileId}`, fileId],
    );
    await adminPool.query(
      `INSERT INTO product
         (id, tenant_id, store_id, name, amount_minor, pricing_currency,
          type, status, digital_file_id)
       VALUES ($1,$2,$3,$4,12345,'USD','digital','active',$5)
       ON CONFLICT (id) DO NOTHING`,
      [productId, tenantId, storeId, `RT digital ${productId}`, fileId],
    );

    const cookies = new BuyerCookieService();
    const sessionGuard = new BuyerSessionGuard(new BuyerSessionService(appPool), cookies);
    const csrfGuard = new BuyerCsrfGuard(cookies);
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(DATABASE_POOL)
      .useValue(appPool)
      .overrideGuard(BuyerSessionGuard)
      .useValue(sessionGuard)
      .overrideGuard(BuyerCsrfGuard)
      .useValue(csrfGuard)
      .overrideGuard(RateLimitGuard)
      .useValue({ canActivate: () => true })
      .compile();
    const controller = moduleRef.get(BuyerController, { strict: false });
    // Vitest transforms TS with esbuild and does not emit Nest constructor
    // metadata. Construct the D-7 service explicitly with the same real
    // dependencies used by production Nest DI; this is a harness-only fix.
    const anchors = new GuestOrderTrustAnchorService(appPool);
    const checkoutService = new BuyerCheckoutService(appPool, anchors);
    (controller as unknown as { checkout: BuyerCheckoutService }).checkout = checkoutService;
    app = moduleRef.createNestApplication();
    app.use(cookieParser());
    app.setGlobalPrefix('api/v1');
    app.useGlobalFilters(new AllExceptionsFilter());
    app.useGlobalPipes(
      new ValidationPipe({ whitelist: true, transform: true, forbidNonWhitelisted: true }),
    );
    await app.listen(0, '127.0.0.1');
    const address = app.getHttpServer().address();
    if (!address || typeof address === 'string') throw new Error('APP_ADDRESS_UNAVAILABLE');
    baseUrl = `http://127.0.0.1:${address.port}/api/v1`;
  });

  afterAll(async () => {
    if (app) await app.close();
    if (adminPool) await adminPool.end();
  });

  async function seed(label: string): Promise<Fixture> {
    const quoteId = uid();
    const cartId = uid();
    const cartItemId = uid();
    const buyerRef = `guest_${uid()}`;
    const email = `buyer-${label}-${uid().toLowerCase()}@example.com`;
    const sessionToken = token();
    const csrfToken = token();
    const quoteToken = token();
    const requestHash = hashToken(`quote-${label}-${quoteId}`).slice(0, 64);
    const f: Fixture = {
      label,
      tenantId,
      storeId,
      productId,
      quoteId,
      cartId,
      cartItemId,
      buyerRef,
      email,
      sessionToken,
      csrfToken,
      quoteToken,
      requestHash,
    };

    await adminPool.query(
      `INSERT INTO buyer_session
         (id, token_hash, csrf_hash, buyer_ref, email, risk_state, expires_at)
       VALUES ($1,$2,$3,$4,$5,'active',now() + interval '30 days')`,
      [uid(), hashToken(sessionToken), hashToken(csrfToken), buyerRef, email],
    );
    await adminPool.query(
      `INSERT INTO quote
         (id, tenant_id, idempotency_key, request_hash, status,
          product_amount_minor, buyer_payable_total_minor, merchant_net_amount_minor,
          pricing_currency, display_currency, transaction_currency, settlement_currency,
          product_id, product_name_snapshot, product_amount_snapshot,
          product_currency_snapshot, expires_at)
       VALUES ($1,$2,$3,$4,'active',12345,12345,12345,
               'USD','USD','USD','USD',$5,$6,12345,'USD',now() + interval '30 minutes')`,
      [quoteId, tenantId, `idem-${label}-${quoteId}`, requestHash, productId, `RT ${productId}`],
    );
    await adminPool.query(
      `INSERT INTO quote_access
         (token_hash, quote_id, tenant_id, credential_expires_at)
       VALUES ($1,$2,$3,now() + interval '30 days')`,
      [hashToken(quoteToken), quoteId, tenantId],
    );
    await adminPool.query(
      `INSERT INTO cart (id, tenant_id, store_id, buyer_ref, quote_id, status, version)
       VALUES ($1,$2,$3,$4,$5,'active',1)`,
      [cartId, tenantId, storeId, email, quoteId],
    );
    await adminPool.query(
      `INSERT INTO cart_item
         (id, tenant_id, cart_id, product_id, store_id, quantity,
          unit_amount_minor, pricing_currency, name_snapshot)
       VALUES ($1,$2,$3,$4,$5,1,12345,'USD',$6)`,
      [cartItemId, tenantId, cartId, productId, storeId, `RT ${productId}`],
    );
    fixtures.push(f);
    return f;
  }

  async function postCheckout(
    f: Fixture,
    idempotencyKey: string,
    overrides: Record<string, unknown> = {},
  ): Promise<{ status: number; body: CheckoutResponse }> {
    const body = {
      cartId: f.cartId,
      quoteId: f.quoteId,
      cartVersion: 1,
      termsVersion: '2026-12-01',
      regionCode: 'US',
      ...overrides,
    };
    const response = await fetch(`${baseUrl}/buyer/checkout`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        host: new URL(baseUrl).host,
        origin: baseUrl.replace('/api/v1', ''),
        cookie: `${BUYER_SESSION_COOKIE}=${f.sessionToken}; ${BUYER_CSRF_COOKIE}=${f.csrfToken}`,
        'x-csrf-token': f.csrfToken,
        'idempotency-key': idempotencyKey,
        authorization: `Bearer ${f.quoteToken}`,
      },
      body: JSON.stringify(body),
    });
    const _diagText = await response.text();
    if (response.status !== 200) {
      console.log('DIAGNOSTIC_RESPONSE_STATUS=' + response.status);
      console.log('DIAGNOSTIC_RESPONSE_BODY=' + _diagText);
    }
    const _diagRaw = JSON.parse(_diagText) as { data?: CheckoutResponse } & CheckoutResponse;
    // POST /buyer/checkout returns the unified {ok:true,data,request_id} envelope.
    return { status: response.status, body: _diagRaw.data ?? _diagRaw };
  }

  async function expectedFingerprint(f: Fixture): Promise<string> {
    const product = await adminPool.query<{
      store_id: string;
      name: string;
      description: string | null;
      amount_minor: string;
      pricing_currency: string;
    }>(
      `SELECT store_id, name, description, amount_minor, pricing_currency
         FROM product WHERE id = $1 AND tenant_id = $2`,
      [f.productId, f.tenantId],
    );
    const row = product.rows[0];
    if (!row) throw new Error('RT_PRODUCT_FIXTURE_MISSING');
    const optionSnapshotHash = createHash('sha256')
      .update(
        canonicalJson({
          cartItemId: f.cartItemId,
          productId: f.productId,
          quantity: 1,
          unitAmountMinor: row.amount_minor,
          pricingCurrency: row.pricing_currency,
          name: row.name,
          description: row.description,
        }),
        'utf8',
      )
      .digest('hex');
    const snapshot = buildQuoteSnapshotV2({
      tenantId: f.tenantId,
      storeId: row.store_id,
      cartId: f.cartId,
      cartVersion: 1,
      buyerRef: f.buyerRef,
      pricingCurrency: row.pricing_currency,
      regionCode: 'US',
      lines: [
        {
          cartItemId: f.cartItemId,
          productId: f.productId,
          productVersionId: f.productId,
          quantity: 1,
          optionSnapshotHash,
          unitAmountMinor: row.amount_minor,
          pricingCurrency: row.pricing_currency,
          regionCode: 'US',
        },
      ],
      feePolicyVersion: 'NONE',
      taxPolicyVersion: 'NONE',
      feeLinesHash: '0'.repeat(64),
      termsVersion: '2026-12-01',
    });
    return computeCheckoutFingerprint({
      cartId: f.cartId,
      quoteId: f.quoteId,
      cartVersion: 1,
      requestHashV2: snapshot.requestHash,
      termsVersion: '2026-12-01',
      regionCode: 'US',
      endpointVersion: BUYER_CHECKOUT_ENDPOINT_VERSION,
    });
  }

  it('creates one anchored order and replays it without reissuing credentials', async () => {
    const f = await seed('first');
    const first = await postCheckout(f, 'rt:first:key');
    expect(first.status).toBe(200);
    expect(first.body.accessTokenReturned).toBe(true);
    expect(first.body.idempotent).toBe(false);
    expect(first.body.orderNo).toMatch(/^GC-\d{8}-[A-Z0-9]{8}$/);

    const replay = await postCheckout(f, 'rt:first:key');
    expect(replay.status).toBe(200);
    expect(replay.body.orderId).toBe(first.body.orderId);
    expect(replay.body.accessTokenReturned).toBe(false);
    expect(replay.body.idempotent).toBe(true);

    const altKey = await postCheckout(f, 'rt:alt:key');
    expect(altKey.status).toBe(200);
    expect(altKey.body.orderId).toBe(first.body.orderId);
    expect(altKey.body.accessTokenReturned).toBe(false);

    const anchor = await adminPool.query(
      `SELECT order_id, source_channel, quote_id, anchor_state
         FROM guest_order_trust_anchor WHERE order_no = $1`,
      [first.body.orderNo],
    );
    expect(anchor.rows).toHaveLength(1);
    expect(anchor.rows[0].source_channel).toBe('QUOTE_CHECKOUT');
    expect(anchor.rows[0].quote_id).toBe(f.quoteId);
    expect(anchor.rows[0].anchor_state).toBe('ACTIVE');

    const counts = await adminPool.query(
      `SELECT
         (SELECT count(*) FROM customer_order WHERE id = $1) AS orders,
         (SELECT count(*) FROM order_item WHERE order_id = $1) AS items,
         (SELECT count(*) FROM order_access WHERE order_id = $1) AS access,
         (SELECT count(*) FROM order_fulfillment_bridge WHERE order_id = $1) AS bridges,
         (SELECT count(*) FROM checkout_attempt WHERE order_id = $1 AND status = 'succeeded') AS attempts`,
      [first.body.orderId],
    );
    expect(counts.rows[0]).toEqual({
      orders: '1',
      items: '1',
      access: '1',
      bridges: '1',
      attempts: '1',
    });
  });

  it('rejects a changed cartVersion under the same idempotency key', async () => {
    const f = await seed('version');
    const conflict = await postCheckout(f, 'rt:version:key', { cartVersion: 2 });
    expect(conflict.status).toBe(409);
    expect(conflict.body.error?.code ?? conflict.body.code).toBe('CART_VERSION_CONFLICT');
  });

  it('fails closed for a pending attempt and keeps it UNKNOWN/pending', async () => {
    const f = await seed('pending');
    const fingerprint = await expectedFingerprint(f);
    await adminPool.query(
      `INSERT INTO checkout_attempt
         (id, tenant_id, buyer_ref, idempotency_key, fingerprint, quote_id,
          cart_id, cart_version, status, expires_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,1,'pending',NULL)`,
      [uid(), tenantId, f.buyerRef, 'rt:pending:key', fingerprint, f.quoteId, f.cartId],
    );

    const result = await postCheckout(f, 'rt:pending:key');
    expect(result.status).toBe(409);
    expect(result.body.error?.code ?? result.body.code).toBe('CHECKOUT_PENDING_RECOVERY_REQUIRED');

    const pending = await adminPool.query(
      `SELECT status FROM checkout_attempt
        WHERE tenant_id = $1 AND buyer_ref = $2 AND idempotency_key = $3`,
      [tenantId, f.buyerRef, 'rt:pending:key'],
    );
    expect(pending.rows[0]?.status).toBe('pending');
    const orders = await adminPool.query(
      `SELECT count(*)::int AS n FROM customer_order WHERE product_id = $1 AND buyer_email = $2`,
      [productId, f.email],
    );
    expect(orders.rows[0]?.n).toBe(0);
  });

  it('serializes concurrent distinct keys for the same Quote into one order', async () => {
    const f = await seed('concurrent');
    const results = await Promise.all([
      postCheckout(f, 'rt:concurrent:a'),
      postCheckout(f, 'rt:concurrent:b'),
    ]);
    expect(results.every((r) => r.status === 200)).toBe(true);
    const orderIds = new Set(results.map((r) => r.body.orderId));
    expect(orderIds.size).toBe(1);
    expect(results.filter((r) => r.body.accessTokenReturned).length).toBe(1);

    const orders = await adminPool.query(
      `SELECT count(*)::int AS n FROM customer_order
        WHERE tenant_id = $1 AND buyer_email = $2`,
      [tenantId, f.email],
    );
    expect(orders.rows[0]?.n).toBe(1);
  });
});
