import {
  Inject, Injectable, BadRequestException, NotFoundException, ForbiddenException,
} from '@nestjs/common';
import { Pool, PoolClient } from 'pg';
import { S3Client, GetObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { randomBytes } from 'node:crypto';
import { DATABASE_POOL, withTenant } from '../db/database.module';
import { S3_CLIENT, S3_BUCKET } from '../files/minio.module';
import { newUlid } from '@gcos/shared';
import { apiError } from '../common/api-error';
import { generateSessionToken, hashToken, normalizeEmail } from '../auth/crypto';
import {
  CreateOrderDto, MockPayDto, BuyerOrderQueryDto,
  PublicProductView, PublicStoreView, CreatedOrderView,
  MerchantOrderView, MerchantOrderPage, BuyerOrderView, BuyerDownloadView,
} from './order.dto';

const PRESIGN_TTL = 15 * 60;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const ORDER_NO_RE = /^GC-\d{8}-[A-Z0-9]{8}$/;
const CURRENCY_RE = /^[A-Z]{3}$/;
const DEFAULT_PAGE_SIZE = 20;
const MAX_PAGE_SIZE = 100;
/** Authoritative customer_order.status CHECK set (0006_orders_delivery.sql). */
const ORDER_STATUS_SET = new Set(['pending_payment', 'paid', 'payment_failed', 'cancelled']);

/** Presentation-only derivation. The data model has a SINGLE order state
 *  column (customer_order.status); there is no independent payment status.
 *  This function is the single choke point so a future real payment status
 *  can be introduced without touching call sites. It never invents data. */
function derivePaymentStatus(status: string): string {
  return status;
}

/** Clamp a raw query value into a safe 1-based page index. */
function normalizePage(raw: string | undefined): number {
  const n = Number.parseInt(raw ?? '1', 10);
  return Number.isFinite(n) && n >= 1 ? n : 1;
}

/** Clamp a raw query value into 1..MAX_PAGE_SIZE. */
function normalizePageSize(raw: string | undefined): number {
  const n = Number.parseInt(raw ?? String(DEFAULT_PAGE_SIZE), 10);
  if (!Number.isFinite(n) || n < 1) return DEFAULT_PAGE_SIZE;
  return Math.min(n, MAX_PAGE_SIZE);
}

/** Mock payment is available ONLY in non-production environments, and can be
 *  explicitly disabled. It is NEVER a real payment entry point. */
function mockPaymentAllowed(): boolean {
  const env = (process.env.NODE_ENV ?? 'development').toLowerCase();
  if (env === 'production') return false;
  return (process.env.MOCK_PAYMENT_ENABLED ?? 'true').toLowerCase() !== 'false';
}

function newOrderNo(): string {
  const d = new Date();
  const day = `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, '0')}${String(d.getUTCDate()).padStart(2, '0')}`;
  const suffix = randomBytes(6).toString('hex').toUpperCase().slice(0, 8);
  return `GC-${day}-${suffix}`;
}

function iso(v: unknown): string | null {
  return v == null ? null : new Date(v as Date).toISOString();
}

/**
 * Order & delivery service (MVP-03).
 *
 * Trust model:
 *  - Merchants: SessionGuard derives tenant from the server session; every read
 *    runs under withTenant (RLS FORCE).
 *  - Buyers: UNauthenticated. They present (order_no, access_token). The token
 *    is hashed and resolved via the non-RLS `order_access` index to obtain the
 *    tenant_id + order_id; ALL subsequent business reads run under withTenant
 *    (RLS FORCE). The plaintext token is never persisted or logged.
 */
@Injectable()
export class OrderService {
  constructor(
    @Inject(DATABASE_POOL) private readonly pool: Pool,
    @Inject(S3_CLIENT) private readonly s3: S3Client,
    @Inject(S3_BUCKET) private readonly bucket: string,
  ) {}

  /* ===================== PUBLIC STOREFRONT ===================== */

  async getPublicStore(slug: string): Promise<PublicStoreView> {
    // First resolve tenant from the non-RLS index using the admin pool path.
    // public_store_index has no RLS, so a plain query is safe (public metadata only).
    const lookup = await this.pool.query(
      `SELECT tenant_id, store_id, is_public FROM public_store_index WHERE slug=$1`, [slug],
    );
    if ((lookup.rowCount ?? 0) === 0 || !lookup.rows[0].is_public) {
      throw new NotFoundException(
        JSON.stringify(apiError('ORDER_STORE_NOT_PUBLIC', 'Store is not public', 'store')),
      );
    }
    // MVP-04.1: a suspended/closed merchant's storefront is not publicly visible.
    const active = await this.pool.query(
      `SELECT gcos_tenant_is_active($1) AS active`, [lookup.rows[0].tenant_id],
    );
    if (!active.rows[0]?.active) {
      throw new NotFoundException(
        JSON.stringify(apiError('ORDER_STORE_NOT_PUBLIC', 'Store is not available', 'store')),
      );
    }
    const tenantId = lookup.rows[0].tenant_id as string;
    const storeId = lookup.rows[0].store_id as string;
    return withTenant(this.pool, { tenantId }, async (client) => {
      const s = await client.query(
        `SELECT name, description, logo_url FROM store
          WHERE id=$1 AND tenant_id=$2 AND is_public=TRUE AND deleted_at IS NULL`,
        [storeId, tenantId],
      );
      if ((s.rowCount ?? 0) === 0) {
        throw new NotFoundException(
          JSON.stringify(apiError('ORDER_STORE_NOT_PUBLIC', 'Store is not public', 'store')),
        );
      }
      return {
        slug,
        name: s.rows[0].name as string,
        description: (s.rows[0].description as string | null) ?? null,
        logo_ref: (s.rows[0].logo_url as string | null) ?? null,
      };
    });
  }

  async listPublicProducts(slug: string): Promise<PublicProductView[]> {
    const lookup = await this.pool.query(
      `SELECT tenant_id, store_id, is_public FROM public_store_index WHERE slug=$1`, [slug],
    );
    if ((lookup.rowCount ?? 0) === 0 || !lookup.rows[0].is_public) {
      throw new NotFoundException(
        JSON.stringify(apiError('ORDER_STORE_NOT_PUBLIC', 'Store is not public', 'store')),
      );
    }
    // MVP-04.1: a suspended/closed merchant's storefront is not publicly visible.
    const active = await this.pool.query(
      `SELECT gcos_tenant_is_active($1) AS active`, [lookup.rows[0].tenant_id],
    );
    if (!active.rows[0]?.active) {
      throw new NotFoundException(
        JSON.stringify(apiError('ORDER_STORE_NOT_PUBLIC', 'Store is not available', 'store')),
      );
    }
    const tenantId = lookup.rows[0].tenant_id as string;
    const storeId = lookup.rows[0].store_id as string;
    return withTenant(this.pool, { tenantId }, async (client) => {
      const s = await client.query(
        `SELECT id FROM store WHERE id=$1 AND tenant_id=$2 AND is_public=TRUE AND deleted_at IS NULL`,
        [storeId, tenantId],
      );
      if ((s.rowCount ?? 0) === 0) {
        throw new NotFoundException(
          JSON.stringify(apiError('ORDER_STORE_NOT_PUBLIC', 'Store is not public', 'store')),
        );
      }
      const r = await client.query(
        `SELECT id, name, description, category, amount_minor, pricing_currency, digital_file_id
           FROM product
          WHERE tenant_id=$1 AND store_id=$2 AND status='active' AND type='digital'
          ORDER BY created_at DESC`,
        [tenantId, storeId],
      );
      return r.rows.map((row) => ({
        id: row.id as string,
        name: row.name as string,
        description: (row.description as string | null) ?? null,
        category: (row.category as string | null) ?? null,
        amount_minor: Number(row.amount_minor),
        pricing_currency: row.pricing_currency as string,
        has_digital_file: Boolean(row.digital_file_id),
      }));
    });
  }

  /** Public product detail — resolved by (slug, productId) so the server
   *  confirms store ownership; only published digital products are visible. */
  async getPublicProduct(slug: string, productId: string): Promise<PublicProductView> {
    const lookup = await this.pool.query(
      `SELECT tenant_id, store_id, is_public FROM public_store_index WHERE slug=$1`, [slug],
    );
    if ((lookup.rowCount ?? 0) === 0 || !lookup.rows[0].is_public) {
      throw new NotFoundException(
        JSON.stringify(apiError('ORDER_STORE_NOT_PUBLIC', 'Store is not public', 'store')),
      );
    }
    // MVP-04.1: a suspended/closed merchant's storefront is not publicly visible.
    const active = await this.pool.query(
      `SELECT gcos_tenant_is_active($1) AS active`, [lookup.rows[0].tenant_id],
    );
    if (!active.rows[0]?.active) {
      throw new NotFoundException(
        JSON.stringify(apiError('ORDER_STORE_NOT_PUBLIC', 'Store is not available', 'store')),
      );
    }
    const tenantId = lookup.rows[0].tenant_id as string;
    const storeId = lookup.rows[0].store_id as string;
    return withTenant(this.pool, { tenantId }, async (client) => {
      const r = await client.query(
        `SELECT id, name, description, category, amount_minor, pricing_currency, digital_file_id
           FROM product
          WHERE id=$1 AND tenant_id=$2 AND store_id=$3 AND status='active' AND type='digital'`,
        [productId, tenantId, storeId],
      );
      if ((r.rowCount ?? 0) === 0) {
        throw new NotFoundException(
          JSON.stringify(apiError('ORDER_PRODUCT_NOT_FOUND', 'Product is not available', 'product')),
        );
      }
      const row = r.rows[0];
      return {
        id: row.id as string,
        name: row.name as string,
        description: (row.description as string | null) ?? null,
        category: (row.category as string | null) ?? null,
        amount_minor: Number(row.amount_minor),
        pricing_currency: row.pricing_currency as string,
        has_digital_file: Boolean(row.digital_file_id),
      };
    });
  }

  /* ===================== ORDER CREATION ===================== */

  async createOrder(dto: CreateOrderDto): Promise<CreatedOrderView> {
    const email = normalizeEmail(dto.buyerEmail);
    if (!EMAIL_RE.test(email)) {
      throw new BadRequestException(
        JSON.stringify(apiError('VALIDATION_ERROR', 'Invalid buyer email', 'buyerEmail')),
      );
    }
    // Resolve tenant strictly from the public slug (never from client).
    const lookup = await this.pool.query(
      `SELECT tenant_id, store_id, is_public FROM public_store_index WHERE slug=$1`, [dto.storeSlug],
    );
    if ((lookup.rowCount ?? 0) === 0 || !lookup.rows[0].is_public) {
      throw new BadRequestException(
        JSON.stringify(apiError('ORDER_STORE_NOT_PUBLIC', 'Store is not public', 'storeSlug')),
      );
    }
    // MVP-04.1: suspended/closed merchants cannot accept new orders.
    const active = await this.pool.query(
      `SELECT gcos_tenant_is_active($1) AS active`, [lookup.rows[0].tenant_id],
    );
    if (!active.rows[0]?.active) {
      throw new BadRequestException(
        JSON.stringify(apiError('MERCHANT_SUSPENDED', 'Store is not accepting orders', 'storeSlug')),
      );
    }
    const tenantId = lookup.rows[0].tenant_id as string;
    const storeId = lookup.rows[0].store_id as string;

    return withTenant(this.pool, { tenantId }, async (client) => {
      // Store must still be public in the authoritative RLS-protected row.
      const store = await client.query(
        `SELECT id FROM store WHERE id=$1 AND tenant_id=$2 AND is_public=TRUE AND deleted_at IS NULL`,
        [storeId, tenantId],
      );
      if ((store.rowCount ?? 0) === 0) {
        throw new BadRequestException(
          JSON.stringify(apiError('ORDER_STORE_NOT_PUBLIC', 'Store is not public', 'storeSlug')),
        );
      }
      // Product must belong to THAT store, be published and digital.
      const p = await client.query(
        `SELECT * FROM product
          WHERE id=$1 AND tenant_id=$2 AND store_id=$3 AND status='active' AND type='digital'`,
        [dto.productId, tenantId, storeId],
      );
      if ((p.rowCount ?? 0) === 0) {
        throw new BadRequestException(
          JSON.stringify(apiError('ORDER_PRODUCT_NOT_PUBLISHED', 'Product is not available for purchase', 'productId')),
        );
      }
      const product = p.rows[0];
      const fileId = product.digital_file_id as string | null;
      if (!fileId) {
        throw new BadRequestException(
          JSON.stringify(apiError('ORDER_NO_DELIVERABLE_FILE', 'Product has no deliverable file', 'productId')),
        );
      }
      // Deliverable file MUST be available + clean + final verified.
      const f = await client.query(
        `SELECT id FROM file_object
          WHERE id=$1 AND tenant_id=$2 AND purpose='digital_delivery'
            AND status='available' AND scan_status='clean'
            AND final_object_key IS NOT NULL AND final_version_id IS NOT NULL
            AND final_sha256 IS NOT NULL AND final_size_bytes IS NOT NULL`,
        [fileId, tenantId],
      );
      if ((f.rowCount ?? 0) === 0) {
        throw new BadRequestException(
          JSON.stringify(apiError('ORDER_FILE_UNSAFE', 'Deliverable file is not safe for distribution', 'productId')),
        );
      }

      // Money from the DB snapshot only; never from client.
      const amountMinor = Number(product.amount_minor);
      const currency = product.pricing_currency as string;
      if (!CURRENCY_RE.test(currency) || !Number.isSafeInteger(amountMinor)) {
        throw new BadRequestException(
          JSON.stringify(apiError('ORDER_STATE_CONFLICT', 'Product price is invalid', 'product')),
        );
      }

      const orderId = newUlid();
      const itemId = newUlid();
      const orderNo = newOrderNo();
      const token = generateSessionToken();
      const tokenHash = hashToken(token);

      // Transactional insert: order + item + credential index.
      await client.query(
        `INSERT INTO customer_order
           (id, tenant_id, order_no, store_id, product_id, status, buyer_email,
            amount_minor, pricing_currency, product_name_snapshot, product_desc_snapshot,
            is_mock_payment)
         VALUES ($1,$2,$3,$4,$5,'pending_payment',$6,$7,$8,$9,$10,TRUE)`,
        [orderId, tenantId, orderNo, storeId, product.id, email, amountMinor, currency,
         product.name, product.description ?? null],
      );
      await client.query(
        `INSERT INTO order_item
           (id, tenant_id, order_id, product_id, product_name, product_description,
            amount_minor, pricing_currency, digital_file_id, cover_file_id)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
        [itemId, tenantId, orderId, product.id, product.name, product.description ?? null,
         amountMinor, currency, fileId, product.cover_file_id ?? null],
      );
      // order_access has no RLS; inserted with the same connection (tenant set),
      // permitted because the table is granted to gcos_app and holds no secrets.
      await client.query(
        `INSERT INTO order_access (token_hash, order_no, order_id, tenant_id)
         VALUES ($1,$2,$3,$4)`,
        [tokenHash, orderNo, orderId, tenantId],
      );

      return {
        order_no: orderNo,
        status: 'pending_payment',
        buyer_email: email,
        amount_minor: amountMinor,
        pricing_currency: currency,
        product_name: product.name as string,
        is_mock_payment: true,
        access_token: token, // plaintext returned ONCE, never stored
        created_at: new Date().toISOString(),
      };
    });
  }

  /* ===================== CREDENTIAL RESOLUTION ===================== */

  /** Resolve (order_no, token) to {tenantId, orderId} via the non-RLS index.
   *  Constant-work hash comparison; token never logged. */
  private async resolveAccess(orderNo: string, token: string): Promise<{ tenantId: string; orderId: string }> {
    if (!ORDER_NO_RE.test(orderNo)) {
      throw new BadRequestException(
        JSON.stringify(apiError('ORDER_INVALID_ACCESS', 'Invalid order number', 'orderNo')),
      );
    }
    const tokenHash = hashToken(token);
    const r = await this.pool.query(
      `SELECT tenant_id, order_id FROM order_access WHERE order_no=$1 AND token_hash=$2`,
      [orderNo, tokenHash],
    );
    if ((r.rowCount ?? 0) === 0) {
      throw new ForbiddenException(
        JSON.stringify(apiError('ORDER_INVALID_ACCESS', 'Invalid order access credential', 'access')),
      );
    }
    return { tenantId: r.rows[0].tenant_id as string, orderId: r.rows[0].order_id as string };
  }

  /* ===================== MOCK PAYMENT ===================== */

  async mockPay(orderNo: string, dto: MockPayDto): Promise<BuyerOrderView> {
    if (!mockPaymentAllowed()) {
      throw new ForbiddenException(
        JSON.stringify(apiError('ORDER_PAYMENT_DISABLED', 'Mock payment is disabled in this environment', 'payment')),
      );
    }
    const { tenantId, orderId } = await this.resolveAccess(orderNo, dto.accessToken);

    return withTenant(this.pool, { tenantId }, async (client) => {
      // Serialize concurrent payments on the order row.
      const lock = await client.query(
        `SELECT status FROM customer_order WHERE id=$1 AND tenant_id=$2 FOR UPDATE`,
        [orderId, tenantId],
      );
      if ((lock.rowCount ?? 0) === 0) {
        throw new NotFoundException(
          JSON.stringify(apiError('ORDER_NOT_FOUND', 'Order not found', 'order')),
        );
      }
      const current = lock.rows[0].status as string;

      if (current === 'paid') {
        // Idempotent replay: already paid; ensure entitlement exists, return state.
        await this.ensureEntitlement(client, tenantId, orderId);
        return this.buyerView(client, tenantId, orderId);
      }
      if (!['pending_payment', 'payment_failed'].includes(current)) {
        throw new BadRequestException(
          JSON.stringify(apiError('ORDER_STATE_CONFLICT', `Cannot pay order in state ${current}`, 'payment')),
        );
      }

      // Guarded CAS transition.
      const upd = await client.query(
        `UPDATE customer_order
            SET status='paid', paid_at=now(), updated_at=now()
          WHERE id=$1 AND tenant_id=$2 AND status IN ('pending_payment','payment_failed')
          RETURNING id`,
        [orderId, tenantId],
      );
      if ((upd.rowCount ?? 0) === 0) {
        // Lost a race to a concurrent payment; reconcile idempotently.
        await this.ensureEntitlement(client, tenantId, orderId);
        return this.buyerView(client, tenantId, orderId);
      }

      await this.ensureEntitlement(client, tenantId, orderId);
      return this.buyerView(client, tenantId, orderId);
    });
  }

  /** Create the delivery entitlement exactly once (UNIQUE(order_id)). */
  private async ensureEntitlement(client: PoolClient, tenantId: string, orderId: string): Promise<void> {
    const item = await client.query(
      `SELECT i.id, i.digital_file_id, o.buyer_email
         FROM order_item i
         JOIN customer_order o ON o.id=i.order_id AND o.tenant_id=i.tenant_id
        WHERE i.order_id=$1 AND i.tenant_id=$2`,
      [orderId, tenantId],
    );
    if ((item.rowCount ?? 0) === 0 || !item.rows[0].digital_file_id) {
      throw new BadRequestException(
        JSON.stringify(apiError('ORDER_ENTITLEMENT_MISSING', 'Order item has no deliverable file', 'entitlement')),
      );
    }
    await client.query(
      `INSERT INTO delivery_entitlement
         (id, tenant_id, order_id, order_item_id, file_id, buyer_email, status)
       VALUES ($1,$2,$3,$4,$5,$6,'active')
       ON CONFLICT (order_id) DO NOTHING`,
      [newUlid(), tenantId, orderId, item.rows[0].id, item.rows[0].digital_file_id, item.rows[0].buyer_email],
    );
  }

  /* ===================== BUYER ORDER ACCESS ===================== */

  async getBuyerOrder(orderNo: string, dto: BuyerOrderQueryDto): Promise<BuyerOrderView> {
    const { tenantId, orderId } = await this.resolveAccess(orderNo, dto.accessToken);
    return withTenant(this.pool, { tenantId }, async (client) => {
      return this.buyerView(client, tenantId, orderId);
    });
  }

  private async buyerView(client: PoolClient, tenantId: string, orderId: string): Promise<BuyerOrderView> {
    const r = await client.query(
      `SELECT o.*, e.status AS entitlement_status
         FROM customer_order o
         LEFT JOIN delivery_entitlement e ON e.order_id=o.id AND e.tenant_id=o.tenant_id
        WHERE o.id=$1 AND o.tenant_id=$2`,
      [orderId, tenantId],
    );
    if ((r.rowCount ?? 0) === 0) {
      throw new NotFoundException(
        JSON.stringify(apiError('ORDER_NOT_FOUND', 'Order not found', 'order')),
      );
    }
    const row = r.rows[0];
    const paid = row.status === 'paid' && row.entitlement_status === 'active';
    return {
      order_no: row.order_no as string,
      status: row.status as string,
      buyer_email: row.buyer_email as string,
      amount_minor: Number(row.amount_minor),
      pricing_currency: row.pricing_currency as string,
      product_name: row.product_name_snapshot as string,
      product_description: (row.product_desc_snapshot as string | null) ?? null,
      is_mock_payment: Boolean(row.is_mock_payment),
      can_download: paid,
      paid_at: iso(row.paid_at),
      created_at: iso(row.created_at)!,
    };
  }

  /* ===================== BUYER DOWNLOAD (SEPARATE AUTHORIZATION PATH) ===================== */

  /**
   * Buyer download authorization. Completely SEPARATE from the merchant path
   * (FileService.getDownloadUrl). All checks must pass:
   *   order paid + valid credential + active entitlement + file snapshot match
   *   + file belongs to order's product + available + clean + final verified.
   */
  async getBuyerDownload(orderNo: string, dto: BuyerOrderQueryDto): Promise<BuyerDownloadView> {
    const { tenantId, orderId } = await this.resolveAccess(orderNo, dto.accessToken);
    return withTenant(this.pool, { tenantId }, async (client) => {
      const r = await client.query(
        `SELECT o.status AS order_status,
                e.status AS entitlement_status, e.file_id AS entitlement_file_id,
                i.digital_file_id AS item_file_id, i.product_id AS item_product_id,
                f.status AS file_status, f.scan_status, f.filename, f.content_type,
                f.size_bytes, f.final_sha256, f.final_object_key, f.final_version_id
           FROM customer_order o
           JOIN order_item i ON i.order_id=o.id AND i.tenant_id=o.tenant_id
           JOIN delivery_entitlement e ON e.order_id=o.id AND e.tenant_id=o.tenant_id
           JOIN file_object f ON f.id=e.file_id AND f.tenant_id=o.tenant_id
          WHERE o.id=$1 AND o.tenant_id=$2`,
        [orderId, tenantId],
      );
      if ((r.rowCount ?? 0) === 0) {
        throw new ForbiddenException(
          JSON.stringify(apiError('ORDER_ENTITLEMENT_MISSING', 'No active delivery entitlement', 'download')),
        );
      }
      const row = r.rows[0];
      if (row.order_status !== 'paid' || row.entitlement_status !== 'active') {
        throw new ForbiddenException(
          JSON.stringify(apiError('ORDER_NOT_PAID', 'Order is not paid or entitlement is inactive', 'download')),
        );
      }
      // Entitlement file must equal the purchased item's snapshotted file.
      if (row.entitlement_file_id !== row.item_file_id) {
        throw new ForbiddenException(
          JSON.stringify(apiError('ORDER_INVALID_ACCESS', 'Entitlement file mismatch', 'download')),
        );
      }
      // File safety: same bar as MVP-02.1.
      if (
        row.file_status !== 'available' || row.scan_status !== 'clean' ||
        !row.final_object_key || !row.final_version_id || !row.final_sha256
      ) {
        throw new ForbiddenException(
          JSON.stringify(apiError('ORDER_FILE_UNSAFE', 'Deliverable file failed safety checks', 'download')),
        );
      }
      const command = new GetObjectCommand({
        Bucket: this.bucket,
        Key: row.final_object_key as string,
        VersionId: row.final_version_id as string,
      });
      const downloadUrl = await getSignedUrl(this.s3, command, { expiresIn: PRESIGN_TTL });
      return {
        download_url: downloadUrl,
        filename: row.filename as string,
        content_type: row.content_type as string,
        size_bytes: Number(row.size_bytes),
        sha256: (row.final_sha256 as string | null) ?? null,
        expires_in: PRESIGN_TTL,
      };
    });
  }

  /* ===================== MERCHANT ORDER ADMIN ===================== */

  /** Merchant order list query options. `tenantId` is NEVER taken from this
   *  object's client-facing form — it only arrives from the server session via
   *  the controller. `paymentStatus` is a presentation filter mapped onto the
   *  single authoritative `status` column. */
  private buildOrderWhere(
    tenantId: string,
    opts?: { orderNo?: string; status?: string; paymentStatus?: string; from?: string; to?: string },
  ): { where: string; params: unknown[] } {
    const params: unknown[] = [tenantId];
    let where = ` WHERE o.tenant_id=$1`;
    if (opts?.orderNo) {
      params.push(opts.orderNo);
      where += ` AND o.order_no=$${params.length}`;
    }
    if (opts?.status) {
      params.push(opts.status);
      where += ` AND o.status=$${params.length}`;
    }
    // payment_status is a presentation alias of status; validate against the
    // known state set so arbitrary SQL cannot be introduced through this param.
    if (opts?.paymentStatus && ORDER_STATUS_SET.has(opts.paymentStatus)) {
      params.push(opts.paymentStatus);
      where += ` AND o.status=$${params.length}`;
    }
    if (opts?.from) {
      params.push(opts.from);
      where += ` AND o.created_at >= $${params.length}::timestamptz`;
    }
    if (opts?.to) {
      params.push(opts.to);
      where += ` AND o.created_at <= $${params.length}::timestamptz`;
    }
    return { where, params };
  }

  /** Legacy non-paginated list (kept intact for existing callers/tests). */
  async listMerchantOrders(
    userId: string,
    tenantId: string,
    opts?: { orderNo?: string; status?: string; paymentStatus?: string; from?: string; to?: string },
  ): Promise<MerchantOrderView[]> {
    const { where, params } = this.buildOrderWhere(tenantId, opts);
    return withTenant(this.pool, { tenantId, userId }, async (client) => {
      const r = await client.query(
        `SELECT o.*, e.status AS entitlement_status, e.created_at AS entitlement_created_at
           FROM customer_order o
           LEFT JOIN delivery_entitlement e ON e.order_id=o.id AND e.tenant_id=o.tenant_id${where}
          ORDER BY o.created_at DESC, o.id DESC`,
        params,
      );
      return r.rows.map((row) => this.merchantView(row));
    });
  }

  /** Paginated merchant order list. Runs entirely under withTenant (RLS FORCE);
   *  the total COUNT and the page query use the SAME where clause so pagination
   *  cannot silently drift from the filters. */
  async listMerchantOrdersPage(
    userId: string,
    tenantId: string,
    opts: {
      orderNo?: string; status?: string; paymentStatus?: string; from?: string; to?: string;
      page?: number; pageSize?: number;
    } = {},
  ): Promise<MerchantOrderPage> {
    const page = normalizePage(String(opts.page ?? 1));
    const pageSize = normalizePageSize(String(opts.pageSize ?? DEFAULT_PAGE_SIZE));
    const { where, params } = this.buildOrderWhere(tenantId, opts);
    return withTenant(this.pool, { tenantId, userId }, async (client) => {
      const count = await client.query(
        `SELECT count(*)::int AS total
           FROM customer_order o
           LEFT JOIN delivery_entitlement e ON e.order_id=o.id AND e.tenant_id=o.tenant_id${where}`,
        params,
      );
      const total = Number(count.rows[0]?.total ?? 0);
      const pageParams = [...params, pageSize, (page - 1) * pageSize];
      const r = await client.query(
        `SELECT o.*, e.status AS entitlement_status, e.created_at AS entitlement_created_at
           FROM customer_order o
           LEFT JOIN delivery_entitlement e ON e.order_id=o.id AND e.tenant_id=o.tenant_id${where}
          ORDER BY o.created_at DESC, o.id DESC
          LIMIT $${pageParams.length - 1} OFFSET $${pageParams.length}`,
        pageParams,
      );
      return {
        items: r.rows.map((row) => this.merchantView(row)),
        total,
        page,
        pageSize,
        totalPages: total === 0 ? 0 : Math.ceil(total / pageSize),
      };
    });
  }

  async getMerchantOrder(userId: string, tenantId: string, orderNo: string): Promise<MerchantOrderView> {
    return withTenant(this.pool, { tenantId, userId }, async (client) => {
      const r = await client.query(
        `SELECT o.*, e.status AS entitlement_status, e.created_at AS entitlement_created_at,
                i.digital_file_id, i.product_name AS item_product_name,
                i.amount_minor AS item_amount_minor, i.pricing_currency AS item_currency,
                f.filename AS delivery_filename
           FROM customer_order o
           LEFT JOIN delivery_entitlement e ON e.order_id=o.id AND e.tenant_id=o.tenant_id
           LEFT JOIN order_item i ON i.order_id=o.id AND i.tenant_id=o.tenant_id
           LEFT JOIN file_object f ON f.id=e.file_id AND f.tenant_id=o.tenant_id
          WHERE o.order_no=$1 AND o.tenant_id=$2`,
        [orderNo, tenantId],
      );
      if ((r.rowCount ?? 0) === 0) {
        throw new NotFoundException(
          JSON.stringify(apiError('ORDER_NOT_FOUND', 'Order not found', 'order')),
        );
      }
      return this.merchantView(r.rows[0]);
    });
  }

  private merchantView(row: Record<string, unknown>): MerchantOrderView {
    const status = row.status as string;
    const entitlementStatus = (row.entitlement_status as string | null) ?? null;
    return {
      id: row.id as string,
      order_no: row.order_no as string,
      status,
      buyer_email: row.buyer_email as string,
      amount_minor: Number(row.amount_minor),
      pricing_currency: row.pricing_currency as string,
      product_name: (row.item_product_name as string | null) ?? (row.product_name_snapshot as string),
      product_description: (row.product_desc_snapshot as string | null) ?? null,
      is_mock_payment: Boolean(row.is_mock_payment),
      has_entitlement: Boolean(entitlementStatus),
      entitlement_status: entitlementStatus,
      digital_file_id: (row.digital_file_id as string | null) ?? null,
      paid_at: iso(row.paid_at),
      created_at: iso(row.created_at)!,
      payment_status: derivePaymentStatus(status),
      quantity: 1,
      status_updated_at: iso(row.updated_at),
      delivery_created_at: iso(row.entitlement_created_at),
      delivery_filename: (row.delivery_filename as string | null) ?? null,
    };
  }
}
