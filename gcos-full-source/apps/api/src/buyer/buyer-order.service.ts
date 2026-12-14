import { Inject, Injectable } from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import type { Pool } from 'pg';
import { newUlid } from '@gcos/shared';
import { DATABASE_POOL, withTenant } from '../db/database.module';
import { generateSessionToken, hashToken, normalizeEmail } from '../auth/crypto';
import { mockPaymentAllowed } from '../common/deployment-environment';
import { CreatedOrderView } from '../order/order.dto';
import { BuyerDomainError } from './buyer.errors';
import { GuestOrderTrustAnchorService } from './guest-order-trust-anchor.service';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const CURRENCY_RE = /^[A-Z]{3}$/;

function newOrderNo(): string {
  const d = new Date();
  const day = `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, '0')}${String(d.getUTCDate()).padStart(2, '0')}`;
  return `GC-${day}-${randomBytes(6).toString('hex').toUpperCase().slice(0, 8)}`;
}

export interface CreateBuyerOrderInput {
  readonly buyerRef: string;
  readonly appUserId: string | null;
  readonly storeSlug: string;
  readonly productId: string;
  readonly buyerEmail: string;
  readonly checkoutAttemptId?: string | null;
}

/**
 * Buyer-trusted order creation path. Unlike legacy POST /public/orders, this
 * path writes a server-derived Guest Principal trust anchor inside the same
 * database transaction as the order, item and access credential. The D-7
 * quote-to-order fulfillment bridge is created only by the Quote Checkout
 * path, which supplies the quote_id required by the MATCH FULL foreign key.
 */
@Injectable()
export class BuyerOrderService {
  constructor(
    @Inject(DATABASE_POOL) private readonly pool: Pool,
    private readonly anchors: GuestOrderTrustAnchorService,
  ) {}

  async createOrder(input: CreateBuyerOrderInput): Promise<CreatedOrderView> {
    if (!mockPaymentAllowed()) {
      throw new BuyerDomainError(
        'ORDER_PAYMENT_DISABLED',
        'Mock payment orders are not allowed in this environment',
      );
    }
    const email = normalizeEmail(input.buyerEmail);
    if (!EMAIL_RE.test(email)) {
      throw new BuyerDomainError('VALIDATION_ERROR', 'Invalid buyer email');
    }
    const lookup = await this.pool.query(
      `SELECT tenant_id, store_id, is_public FROM public_store_index WHERE slug = $1`,
      [input.storeSlug],
    );
    if ((lookup.rowCount ?? 0) === 0 || !lookup.rows[0].is_public) {
      throw new BuyerDomainError('ORDER_STORE_NOT_PUBLIC', 'Store is not public');
    }
    const active = await this.pool.query(`SELECT gcos_tenant_is_active($1) AS active`, [
      lookup.rows[0].tenant_id,
    ]);
    if (!active.rows[0]?.active) {
      throw new BuyerDomainError('MERCHANT_SUSPENDED', 'Store is not accepting orders');
    }
    const tenantId = lookup.rows[0].tenant_id as string;
    const storeId = lookup.rows[0].store_id as string;

    return withTenant(
      this.pool,
      { tenantId, userId: input.appUserId ?? undefined },
      async (client) => {
        const store = await client.query(
          `SELECT id FROM store
          WHERE id = $1 AND tenant_id = $2 AND is_public = TRUE AND deleted_at IS NULL`,
          [storeId, tenantId],
        );
        if ((store.rowCount ?? 0) === 0) {
          throw new BuyerDomainError('ORDER_STORE_NOT_PUBLIC', 'Store is not public');
        }
        const productResult = await client.query(
          `SELECT * FROM product
          WHERE id = $1 AND tenant_id = $2 AND store_id = $3
            AND status = 'active' AND type = 'digital'`,
          [input.productId, tenantId, storeId],
        );
        if ((productResult.rowCount ?? 0) === 0) {
          throw new BuyerDomainError('ORDER_PRODUCT_NOT_PUBLISHED', 'Product is not available');
        }
        const product = productResult.rows[0];
        const fileId = product.digital_file_id as string | null;
        if (!fileId) {
          throw new BuyerDomainError(
            'ORDER_NO_DELIVERABLE_FILE',
            'Product has no deliverable file',
          );
        }
        const file = await client.query(
          `SELECT id FROM file_object
          WHERE id = $1 AND tenant_id = $2 AND purpose = 'digital_delivery'
            AND status = 'available' AND scan_status = 'clean'
            AND final_object_key IS NOT NULL AND final_version_id IS NOT NULL
            AND final_sha256 IS NOT NULL AND final_size_bytes IS NOT NULL`,
          [fileId, tenantId],
        );
        if ((file.rowCount ?? 0) === 0) {
          throw new BuyerDomainError('ORDER_FILE_UNSAFE', 'Deliverable file is not safe');
        }
        const amountMinor = Number(product.amount_minor);
        const currency = product.pricing_currency as string;
        if (!CURRENCY_RE.test(currency) || !Number.isSafeInteger(amountMinor)) {
          throw new BuyerDomainError('ORDER_STATE_CONFLICT', 'Product price is invalid');
        }

        const orderId = newUlid();
        const itemId = newUlid();
        const orderNo = newOrderNo();
        const token = generateSessionToken();
        const tokenHash = hashToken(token);

        await client.query(
          `INSERT INTO customer_order
           (id, tenant_id, order_no, store_id, product_id, status, buyer_email,
            amount_minor, pricing_currency, product_name_snapshot, product_desc_snapshot,
            is_mock_payment)
         VALUES ($1,$2,$3,$4,$5,'pending_payment',$6,$7,$8,$9,$10,TRUE)`,
          [
            orderId,
            tenantId,
            orderNo,
            storeId,
            product.id,
            email,
            amountMinor,
            currency,
            product.name,
            product.description ?? null,
          ],
        );
        await client.query(
          `INSERT INTO order_item
           (id, tenant_id, order_id, product_id, product_name, product_description,
            amount_minor, pricing_currency, digital_file_id, cover_file_id)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
          [
            itemId,
            tenantId,
            orderId,
            product.id,
            product.name,
            product.description ?? null,
            amountMinor,
            currency,
            fileId,
            product.cover_file_id ?? null,
          ],
        );
        await client.query(
          `INSERT INTO order_access (token_hash, order_no, order_id, tenant_id)
         VALUES ($1,$2,$3,$4)`,
          [tokenHash, orderNo, orderId, tenantId],
        );

        await this.anchors.createInTransaction(client, {
          orderId,
          orderNo,
          tenantId,
          buyerRef: input.buyerRef,
          createdAppUserId: input.appUserId,
          email,
          sourceChannel: 'PUBLIC_BUYER_ORDER',
          quoteId: null,
          checkoutAttemptId: input.checkoutAttemptId ?? null,
        });
        // No order_fulfillment_bridge row here: the 0019 bridge FK uses
        // MATCH FULL on (quote_id, tenant_id), and this legacy direct path has
        // no quote. The Quote Checkout path writes the bridge with a quote id.

        return {
          order_no: orderNo,
          status: 'pending_payment',
          buyer_email: email,
          amount_minor: amountMinor,
          pricing_currency: currency,
          product_name: product.name as string,
          is_mock_payment: true,
          access_token: token,
          created_at: new Date().toISOString(),
        };
      },
    );
  }
}
