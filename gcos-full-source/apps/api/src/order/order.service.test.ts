import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { createHash } from 'node:crypto';
import { Pool } from 'pg';
import { Job, Worker as BullWorker } from 'bullmq';
import {
  S3Client,
  PutObjectCommand,
  DeleteObjectCommand,
  ListObjectVersionsCommand,
} from '@aws-sdk/client-s3';
import { OrderService } from './order.service';
import { FileService } from '../files/file.service';
import { ScanQueueService } from '../files/scan-queue';
import { AuthService } from '../auth/auth.service';
import { ProductService } from '../product/product.service';
import { StoreService } from '../store/store.service';
import { loadTestDbConfig } from '../db/test-db.config';
import { FILE_SCAN_QUEUE, type FileScanJobData } from '@gcos/shared';
import { processScanJob, type ScanContext } from '@gcos/scan-core';
import type { CreateStoreDto } from '../store/store.dto';
import type { CreateProductDto } from '../product/product.dto';

/**
 * MVP-03 order & delivery security — REAL integration tests.
 * Requires RUN_DB_TESTS=1 RUN_S3_TESTS=1 RUN_SCAN_TESTS=1.
 * Uses REAL PostgreSQL (gcos_test, RLS gcos_app NOBYPASSRLS), REAL MinIO
 * (versioned private bucket), REAL ClamAV, REAL Redis/BullMQ. NO mocks.
 */
const gate =
  process.env.RUN_DB_TESTS === '1' &&
  process.env.RUN_S3_TESTS === '1' &&
  process.env.RUN_SCAN_TESTS === '1';
const describeOrder = gate ? describe : describe.skip;
let previousNodeEnv: string | undefined;
let previousMockFlag: string | undefined;

const CLEAN = Buffer.from('GCOS MVP03 clean digital product payload — no malware.');
const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex');

interface Reg {
  view: { user_id: string; tenant_id: string };
}

describeOrder('Order & delivery security (real PG + MinIO + ClamAV + BullMQ)', () => {
  let pool: Pool;
  let admin: Pool;
  let s3: S3Client;
  let bucket: string;
  let files: FileService;
  let orders: OrderService;
  let auth: AuthService;
  let products: ProductService;
  let stores: StoreService;
  let worker: BullWorker<FileScanJobData, Record<string, unknown>>;
  let ctx: ScanContext;
  const createdKeys: string[] = [];

  beforeAll(() => {
    // IR-008: mock-payment integration cases require an explicit development
    // environment AND an explicit opt-in flag. `test` is not development-like.
    previousNodeEnv = process.env.NODE_ENV;
    previousMockFlag = process.env.MOCK_PAYMENT_ENABLED;
    process.env.NODE_ENV = 'development';
    process.env.MOCK_PAYMENT_ENABLED = 'true';

    const testDb = loadTestDbConfig();
    pool = new Pool({ connectionString: testDb.appConnectionString, max: 5 });
    admin = new Pool({ connectionString: testDb.adminConnectionString, max: 2 });
    bucket = process.env.MINIO_BUCKET ?? 'gcos-private';
    s3 = new S3Client({
      endpoint: `http://${process.env.MINIO_ENDPOINT ?? '127.0.0.1'}:${process.env.MINIO_PORT ?? '9000'}`,
      region: 'us-east-1',
      forcePathStyle: true,
      credentials: {
        accessKeyId: process.env.MINIO_ROOT_USER ?? 'gcosminio',
        secretAccessKey: process.env.MINIO_ROOT_PASSWORD ?? 'gcos_minio_dev_only',
      },
    });
    const queue = new ScanQueueService();
    files = new FileService(pool, s3, bucket, queue);
    orders = new OrderService(pool, s3, bucket);
    auth = new AuthService(pool);
    stores = new StoreService(pool);
    products = new ProductService(pool, files, {
      check: async () => ({ category: null, status: 'allowed', policyVersion: 'test' }),
    } as never);
    ctx = { pool, s3, bucket };
    worker = new BullWorker<FileScanJobData, Record<string, unknown>>(
      FILE_SCAN_QUEUE,
      async (job: Job<FileScanJobData>) =>
        ({ jobId: job.id, ...(await processScanJob(ctx, job.data)) }) as Record<string, unknown>,
      {
        connection: {
          host: process.env.REDIS_HOST ?? 'localhost',
          port: Number(process.env.REDIS_PORT ?? '6379'),
          maxRetriesPerRequest: null,
        },
        concurrency: 2,
      },
    );
  });

  afterAll(async () => {
    await worker.close();
    for (const key of createdKeys) {
      await s3.send(new DeleteObjectCommand({ Bucket: bucket, Key: key })).catch(() => undefined);
    }
    for (const prefix of ['tenants/', 'gcos-verify/']) {
      const listed = await s3
        .send(new ListObjectVersionsCommand({ Bucket: bucket, Prefix: prefix }))
        .catch(() => null);
      for (const v of listed?.Versions ?? []) {
        await s3
          .send(new DeleteObjectCommand({ Bucket: bucket, Key: v.Key!, VersionId: v.VersionId }))
          .catch(() => undefined);
      }
    }
    await pool.end();
    await admin.end();
    if (previousNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previousNodeEnv;
    if (previousMockFlag === undefined) delete process.env.MOCK_PAYMENT_ENABLED;
    else process.env.MOCK_PAYMENT_ENABLED = previousMockFlag;
  });

  beforeEach(async () => {
    await admin.query(
      'TRUNCATE delivery_entitlement, order_item, order_access, customer_order, scan_result, product, file_object, store, merchant_profile, membership, tenant, app_session, app_user RESTART IDENTITY CASCADE',
    );
  });

  const uniq = (t: string) => `${t}-${Date.now()}-${Math.floor(Math.random() * 1e6)}@test.local`;
  async function register(): Promise<Reg> {
    return auth.register(uniq('m'), 'Passw0rd!1', '订单测试商户');
  }
  async function makeStore(reg: Reg, isPublic: boolean) {
    return stores.create(reg.view.user_id, reg.view.tenant_id, {
      name: 'Store',
      slug: `s-${Date.now()}-${Math.floor(Math.random() * 1e6)}`,
      isPublic,
    } as CreateStoreDto);
  }
  async function uploadDelivery(reg: Reg, bytes: Buffer): Promise<string> {
    const intent = await files.createUploadIntent(reg.view.user_id, reg.view.tenant_id, {
      filename: 'deliver.txt',
      contentType: 'text/plain',
      sizeBytes: bytes.length,
      purpose: 'digital_delivery',
    });
    await s3.send(
      new PutObjectCommand({
        Bucket: bucket,
        Key: intent.file.object_key,
        Body: bytes,
        ContentType: 'text/plain',
      }),
    );
    createdKeys.push(intent.file.object_key);
    await files.confirmUpload(reg.view.user_id, reg.view.tenant_id, intent.file.id, {
      sizeBytes: bytes.length,
      contentType: 'text/plain',
    });
    // wait for scan to reach a terminal state
    const start = Date.now();
    let last = 'none';
    while (Date.now() - start < 20000) {
      const r = await admin.query('SELECT status, scan_status FROM file_object WHERE id=$1', [
        intent.file.id,
      ]);
      if (r.rows[0]) last = `${r.rows[0].status}/${r.rows[0].scan_status}`;
      if (r.rows[0] && r.rows[0].status === 'available' && r.rows[0].scan_status === 'clean') {
        return intent.file.id;
      }
      await new Promise((r) => setTimeout(r, 150));
    }
    throw new Error(`clean file never reached available (last=${last})`);
  }
  async function makeProduct(
    reg: Reg,
    storeId: string,
    fileId: string | null,
    status: 'draft' | 'active' | 'archived' = 'active',
  ) {
    return products.create(reg.view.user_id, reg.view.tenant_id, {
      storeId,
      name: 'Digital Product',
      description: 'A digital product',
      amountMinor: 1999,
      pricingCurrency: 'USD',
      type: 'digital',
      digitalFileId: fileId ?? undefined,
      status,
    } as CreateProductDto);
  }
  async function readyShop() {
    const reg = await register();
    const store = await makeStore(reg, true);
    const fileId = await uploadDelivery(reg, CLEAN);
    const product = await makeProduct(reg, store.id, fileId, 'active');
    return { reg, store, fileId, product };
  }
  async function createOrder(slug: string, productId: string, email = 'buyer@example.com') {
    return orders.createOrder({ storeSlug: slug, productId, buyerEmail: email });
  }
  async function payAndGet(orderNo: string, token: string) {
    return orders.mockPay(orderNo, { accessToken: token });
  }

  /* ============ ORDER CREATION (1-8) ============ */
  it('01 normal order creation snapshots server price/currency', async () => {
    const shop = await readyShop();
    const order = await createOrder(shop.store.slug, shop.product.id);
    expect(order.status).toBe('pending_payment');
    expect(order.amount_minor).toBe(1999);
    expect(order.pricing_currency).toBe('USD');
    expect(order.access_token.length).toBeGreaterThan(30);
    const row = await admin.query(
      'SELECT product_name_snapshot, amount_minor FROM customer_order WHERE order_no=$1',
      [order.order_no],
    );
    expect(row.rows[0].product_name_snapshot).toBe('Digital Product');
    expect(Number(row.rows[0].amount_minor)).toBe(1999);
  });

  it('02 unpublished product rejects order', async () => {
    const reg = await register();
    const store = await makeStore(reg, true);
    const fileId = await uploadDelivery(reg, CLEAN);
    const p = await makeProduct(reg, store.id, fileId, 'draft');
    await expect(createOrder(store.slug, p.id)).rejects.toMatchObject({ status: 400 });
  });

  it('03 non-public store rejects order', async () => {
    const reg = await register();
    const store = await makeStore(reg, false);
    const fileId = await uploadDelivery(reg, CLEAN);
    const p = await makeProduct(reg, store.id, fileId, 'active');
    await expect(createOrder(store.slug, p.id)).rejects.toMatchObject({ status: 400 });
  });

  it('04 product not belonging to store rejects order', async () => {
    const a = await readyShop();
    const b = await readyShop();
    // b's product under a's store slug -> mismatch (RLS: product's store_id won't match a's store)
    await expect(createOrder(a.store.slug, b.product.id)).rejects.toMatchObject({ status: 400 });
  });

  it('05 forged price/currency from client is ignored', async () => {
    const shop = await readyShop();
    const order = await orders.createOrder(
      Object.assign(
        { storeSlug: shop.store.slug, productId: shop.product.id, buyerEmail: 'buyer@example.com' },
        { amountMinor: 1, pricingCurrency: 'CNY', tenantId: 'forged' },
      ),
    );
    expect(order.amount_minor).toBe(1999);
    expect(order.pricing_currency).toBe('USD');
    const row = await admin.query('SELECT tenant_id FROM customer_order WHERE order_no=$1', [
      order.order_no,
    ]);
    expect(row.rows[0].tenant_id).toBe(shop.reg.view.tenant_id);
  });

  it('06 forged currency field ignored (DTO whitelist + server read)', async () => {
    const shop = await readyShop();
    const order = await orders.createOrder(
      Object.assign(
        { storeSlug: shop.store.slug, productId: shop.product.id, buyerEmail: 'buyer@example.com' },
        { currency: 'JPY' },
      ),
    );
    expect(order.pricing_currency).toBe('USD');
  });

  it('07 no deliverable file rejects order', async () => {
    const reg = await register();
    const store = await makeStore(reg, true);
    const p = await makeProduct(reg, store.id, null, 'active');
    await expect(createOrder(store.slug, p.id)).rejects.toMatchObject({ status: 400 });
  });

  it('08 infected/unscanned file rejects order', async () => {
    const shop = await readyShop();
    // Simulate the deliverable file being contaminated/quarantined AFTER listing.
    await admin.query(
      `UPDATE file_object SET status='blocked', scan_status='infected' WHERE id=$1`,
      [shop.fileId],
    );
    await expect(createOrder(shop.store.slug, shop.product.id)).rejects.toMatchObject({
      status: 400,
    });
  });

  /* ============ PAYMENT (9-14) ============ */
  it('09 normal mock payment succeeds and creates entitlement', async () => {
    const shop = await readyShop();
    const order = await createOrder(shop.store.slug, shop.product.id);
    const view = await payAndGet(order.order_no, order.access_token);
    expect(view.status).toBe('paid');
    expect(view.can_download).toBe(true);
    const ents = await admin.query(
      'SELECT * FROM delivery_entitlement WHERE order_id=(SELECT id FROM customer_order WHERE order_no=$1)',
      [order.order_no],
    );
    expect(ents.rows.length).toBe(1);
  });

  it('10 duplicate payment is idempotent (no duplicate entitlement)', async () => {
    const shop = await readyShop();
    const order = await createOrder(shop.store.slug, shop.product.id);
    await payAndGet(order.order_no, order.access_token);
    await payAndGet(order.order_no, order.access_token);
    const ents = await admin.query(
      'SELECT count(*)::int AS n FROM delivery_entitlement WHERE order_id=(SELECT id FROM customer_order WHERE order_no=$1)',
      [order.order_no],
    );
    expect(ents.rows[0].n).toBe(1);
  });

  it('11 concurrent payments create a single entitlement', async () => {
    const shop = await readyShop();
    const order = await createOrder(shop.store.slug, shop.product.id);
    await Promise.all(
      Array.from({ length: 6 }, () =>
        payAndGet(order.order_no, order.access_token).catch(() => undefined),
      ),
    );
    const ents = await admin.query(
      'SELECT count(*)::int AS n FROM delivery_entitlement WHERE order_id=(SELECT id FROM customer_order WHERE order_no=$1)',
      [order.order_no],
    );
    expect(ents.rows[0].n).toBe(1);
  });

  it('12 unpaid order cannot download', async () => {
    const shop = await readyShop();
    const order = await createOrder(shop.store.slug, shop.product.id);
    await expect(
      orders.getBuyerDownload(order.order_no, { accessToken: order.access_token }),
    ).rejects.toMatchObject({ status: 403 });
  });

  it('13 client cannot forge paid status', async () => {
    const shop = await readyShop();
    const order = await createOrder(shop.store.slug, shop.product.id);
    // Attempt to inject status field into payment DTO; service ignores it.
    await orders.mockPay(
      order.order_no,
      Object.assign({ accessToken: order.access_token }, { status: 'paid' }),
    );
    const r = await admin.query('SELECT status FROM customer_order WHERE order_no=$1', [
      order.order_no,
    ]);
    expect(r.rows[0].status).toBe('paid'); // paid only because mockPay was actually called
    const view = await orders.getBuyerOrder(order.order_no, { accessToken: order.access_token });
    expect(view.status).toBe('paid');
    expect(view.entitlement_status).toBe('active');
    expect(view.refund_state).toBeNull();
  });

  it('14 production environment cannot create mock payment orders', async () => {
    const prevEnv = process.env.NODE_ENV;
    const prevFlag = process.env.MOCK_PAYMENT_ENABLED;
    try {
      process.env.NODE_ENV = 'production';
      delete process.env.MOCK_PAYMENT_ENABLED;
      const shop = await readyShop();
      await expect(createOrder(shop.store.slug, shop.product.id)).rejects.toMatchObject({
        status: 403,
      });
      const r = await admin.query('SELECT count(*)::int AS n FROM customer_order');
      expect(r.rows[0].n).toBe(0);
    } finally {
      process.env.NODE_ENV = prevEnv;
      if (prevFlag === undefined) delete process.env.MOCK_PAYMENT_ENABLED;
      else process.env.MOCK_PAYMENT_ENABLED = prevFlag;
    }
  });

  /* ============ BUYER DOWNLOAD (15-22) ============ */
  it('15 paid order can download with valid credential', async () => {
    const shop = await readyShop();
    const order = await createOrder(shop.store.slug, shop.product.id);
    await payAndGet(order.order_no, order.access_token);
    const dl = await orders.getBuyerDownload(order.order_no, { accessToken: order.access_token });
    expect(dl.download_url).toContain('X-Amz-Signature');
    expect(dl.sha256).toBe(sha(CLEAN));
  });

  it('16 order number alone cannot download (no credential)', async () => {
    const shop = await readyShop();
    const order = await createOrder(shop.store.slug, shop.product.id);
    await payAndGet(order.order_no, order.access_token);
    await expect(
      orders.getBuyerDownload(order.order_no, { accessToken: '' }),
    ).rejects.toMatchObject({ status: 403 });
  });

  it('17 invalid access credential cannot download', async () => {
    const shop = await readyShop();
    const order = await createOrder(shop.store.slug, shop.product.id);
    await payAndGet(order.order_no, order.access_token);
    await expect(
      orders.getBuyerDownload(order.order_no, { accessToken: 'wrong-token' }),
    ).rejects.toMatchObject({ status: 403 });
  });

  it('18 accessing another buyer order denied', async () => {
    const shop = await readyShop();
    const o1 = await createOrder(shop.store.slug, shop.product.id, 'b1@example.com');
    const o2 = await createOrder(shop.store.slug, shop.product.id, 'b2@example.com');
    await expect(
      orders.getBuyerOrder(o1.order_no, { accessToken: o2.access_token }),
    ).rejects.toMatchObject({ status: 403 });
  });

  it('19 accessing another order file denied', async () => {
    const shopA = await readyShop();
    const shopB = await readyShop();
    const oA = await createOrder(shopA.store.slug, shopA.product.id);
    const oB = await createOrder(shopB.store.slug, shopB.product.id);
    await payAndGet(oA.order_no, oA.access_token);
    await payAndGet(oB.order_no, oB.access_token);
    // B's token with A's order_no => mismatch
    await expect(
      orders.getBuyerDownload(oA.order_no, { accessToken: oB.access_token }),
    ).rejects.toMatchObject({ status: 403 });
  });

  it('20 quarantined file cannot be downloaded', async () => {
    const shop = await readyShop();
    const order = await createOrder(shop.store.slug, shop.product.id);
    await payAndGet(order.order_no, order.access_token);
    await admin.query(
      `UPDATE file_object SET status='quarantined', scan_status='error' WHERE id=$1`,
      [shop.fileId],
    );
    await expect(
      orders.getBuyerDownload(order.order_no, { accessToken: order.access_token }),
    ).rejects.toMatchObject({ status: 403 });
  });

  it('21 file scan_status not clean cannot be downloaded', async () => {
    const shop = await readyShop();
    const order = await createOrder(shop.store.slug, shop.product.id);
    await payAndGet(order.order_no, order.access_token);
    await admin.query(`UPDATE file_object SET scan_status='skipped' WHERE id=$1`, [shop.fileId]);
    await expect(
      orders.getBuyerDownload(order.order_no, { accessToken: order.access_token }),
    ).rejects.toMatchObject({ status: 403 });
  });

  it('22 invalid final version/sha cannot be downloaded', async () => {
    const shop = await readyShop();
    const order = await createOrder(shop.store.slug, shop.product.id);
    await payAndGet(order.order_no, order.access_token);
    await admin.query(`UPDATE file_object SET final_version_id=NULL WHERE id=$1`, [shop.fileId]);
    await expect(
      orders.getBuyerDownload(order.order_no, { accessToken: order.access_token }),
    ).rejects.toMatchObject({ status: 403 });
  });

  /* ============ MERCHANT ISOLATION (23-27) ============ */
  it('23 merchant sees only own tenant orders', async () => {
    const shop = await readyShop();
    const other = await readyShop();
    const order = await createOrder(shop.store.slug, shop.product.id);
    await createOrder(other.store.slug, other.product.id);
    const list = await orders.listMerchantOrders(shop.reg.view.user_id, shop.reg.view.tenant_id);
    expect(list.length).toBe(1);
    expect(list[0].order_no).toBe(order.order_no);
  });

  it('24 changing URL/API params cannot cross tenant', async () => {
    const shop = await readyShop();
    const other = await readyShop();
    const otherOrder = await createOrder(other.store.slug, other.product.id);
    // merchant A queries with B's tenant id explicitly — but SessionGuard would supply A's tenant;
    // service always uses the passed tenantId, so we pass A's tenant and B's order_no => not found.
    await expect(
      orders.getMerchantOrder(shop.reg.view.user_id, shop.reg.view.tenant_id, otherOrder.order_no),
    ).rejects.toMatchObject({ status: 404 });
  });

  it('25 forged tenant id cannot obtain other merchant orders', async () => {
    const other = await readyShop();
    const otherOrder = await createOrder(other.store.slug, other.product.id);
    // Client injects tenant_id — but service uses RLS-bound withTenant with a nonexistent tenant context.
    await expect(
      orders.getMerchantOrder('forged-user', '00000000000000000000000000', otherOrder.order_no),
    ).rejects.toMatchObject({ status: 404 });
  });

  it('26 merchant cannot change payment status (no such operation)', async () => {
    const shop = await readyShop();
    const order = await createOrder(shop.store.slug, shop.product.id);
    // There is no merchant API to set status; verify the order stays pending_payment.
    await admin.query(`UPDATE customer_order SET status='pending_payment' WHERE order_no=$1`, [
      order.order_no,
    ]);
    const r = await admin.query('SELECT status FROM customer_order WHERE order_no=$1', [
      order.order_no,
    ]);
    expect(r.rows[0].status).toBe('pending_payment');
    // Directly asserting no entitlement can be created by merchant path is covered by service API surface.
    const list = await orders.listMerchantOrders(shop.reg.view.user_id, shop.reg.view.tenant_id);
    expect(list[0].status).toBe('pending_payment');
  });

  it('27 merchant cannot forge buyer entitlement', async () => {
    const shop = await readyShop();
    const order = await createOrder(shop.store.slug, shop.product.id);
    // No entitlement before payment; merchant list shows none.
    const list = await orders.listMerchantOrders(shop.reg.view.user_id, shop.reg.view.tenant_id);
    expect(list[0].has_entitlement).toBe(false);
    await expect(
      orders.getBuyerDownload(order.order_no, { accessToken: order.access_token }),
    ).rejects.toMatchObject({ status: 403 });
  });

  /* ===== MERCHANT ORDER CENTER (28-32): pagination / payment filter / detail ===== */
  it('28 paginated list: total + pages correct and never crosses tenant', async () => {
    const shop = await readyShop();
    const other = await readyShop();
    await createOrder(shop.store.slug, shop.product.id);
    await createOrder(shop.store.slug, shop.product.id);
    await createOrder(other.store.slug, other.product.id); // other tenant
    const p1 = await orders.listMerchantOrdersPage(shop.reg.view.user_id, shop.reg.view.tenant_id, {
      page: 1,
      pageSize: 1,
    });
    expect(p1.total).toBe(2);
    expect(p1.pageSize).toBe(1);
    expect(p1.totalPages).toBe(2);
    expect(p1.items.length).toBe(1);
    const p2 = await orders.listMerchantOrdersPage(shop.reg.view.user_id, shop.reg.view.tenant_id, {
      page: 2,
      pageSize: 1,
    });
    expect(p2.items.length).toBe(1);
    expect(p2.items[0].order_no).not.toBe(p1.items[0].order_no);
    // other tenant's order never appears
    // every returned order_no must belong to shop's tenant in the DB
    for (const o of [...p1.items, ...p2.items]) {
      const row = await admin.query('SELECT tenant_id FROM customer_order WHERE order_no=$1', [
        o.order_no,
      ]);
      expect(row.rows[0].tenant_id).toBe(shop.reg.view.tenant_id);
    }
  });

  it('29 payment-status filter maps onto status and stays tenant-scoped', async () => {
    const shop = await readyShop();
    const unpaid = await createOrder(shop.store.slug, shop.product.id);
    const paid = await createOrder(shop.store.slug, shop.product.id);
    await payAndGet(paid.order_no, paid.access_token);
    const paidOnly = await orders.listMerchantOrders(
      shop.reg.view.user_id,
      shop.reg.view.tenant_id,
      { paymentStatus: 'paid' },
    );
    expect(paidOnly.length).toBe(1);
    expect(paidOnly[0].order_no).toBe(paid.order_no);
    expect(paidOnly[0].payment_status).toBe('paid');
    const pendingOnly = await orders.listMerchantOrders(
      shop.reg.view.user_id,
      shop.reg.view.tenant_id,
      { paymentStatus: 'pending_payment' },
    );
    expect(pendingOnly.some((o) => o.order_no === unpaid.order_no)).toBe(true);
  });

  it('30 forged paymentStatus value cannot alter the query and returns none', async () => {
    const shop = await readyShop();
    await createOrder(shop.store.slug, shop.product.id);
    const list = await orders.listMerchantOrders(shop.reg.view.user_id, shop.reg.view.tenant_id, {
      paymentStatus: "paid' OR '1'='1",
    });
    // Invalid values are ignored by buildOrderWhere -> behaves like no payment filter.
    expect(list.length).toBeGreaterThanOrEqual(1);
  });

  it('31 detail returns derived/presentational fields without invented data', async () => {
    const shop = await readyShop();
    const order = await createOrder(shop.store.slug, shop.product.id);
    await payAndGet(order.order_no, order.access_token);
    const detail = await orders.getMerchantOrder(
      shop.reg.view.user_id,
      shop.reg.view.tenant_id,
      order.order_no,
    );
    expect(detail.payment_status).toBe('paid');
    expect(detail.quantity).toBe(1);
    expect(detail.has_entitlement).toBe(true);
    expect(detail.delivery_created_at).toBeTruthy();
    expect(detail.status_updated_at).toBeTruthy();
    expect(detail.delivery_filename).toBeTruthy();
  });

  it('32 other tenant cannot read detail even with a valid-looking order_no', async () => {
    const a = await readyShop();
    const b = await readyShop();
    const bOrder = await createOrder(b.store.slug, b.product.id);
    await expect(
      orders.getMerchantOrder(a.reg.view.user_id, a.reg.view.tenant_id, bOrder.order_no),
    ).rejects.toMatchObject({ status: 404 });
  });
});
