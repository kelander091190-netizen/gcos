import { Inject, Injectable } from '@nestjs/common';
import type { Pool } from 'pg';
import { DATABASE_POOL, withTenant } from '../db/database.module';
import { BuyerDomainError } from './buyer.errors';
import { GuestOrderTrustAnchorService } from './guest-order-trust-anchor.service';
import type { BuyerContext } from './buyer.types';

const ORDER_NO_RE = /^GC-[0-9]{8}-[A-Z0-9]{8}$/;

export interface ResolvedBuyerOrder {
  readonly orderId: string;
  readonly tenantId: string;
  readonly orderNo: string;
  readonly status: string;
  readonly amountMinor: number;
  readonly pricingCurrency: string;
  readonly isMockPayment: boolean;
}

interface OrderRow {
  id: string;
  tenant_id: string;
  order_no: string;
  status: string;
  amount_minor: number | string;
  pricing_currency: string;
  is_mock_payment: boolean;
}

function mapResolved(row: OrderRow): ResolvedBuyerOrder {
  return {
    orderId: String(row.id).trim(),
    tenantId: String(row.tenant_id).trim(),
    orderNo: String(row.order_no),
    status: String(row.status),
    amountMinor: Number(row.amount_minor),
    pricingCurrency: String(row.pricing_currency).trim(),
    isMockPayment: Boolean(row.is_mock_payment),
  };
}

/**
 * Phase 24 B-02 safe display-order-number resolver.
 *
 * The public order number is resolved through the ACTIVE guest trust anchor
 * controlled DEFINER lookup, which returns the authoritative internal order
 * id and tenant. The subsequent order read is performed inside an RLS-bound
 * transaction; no client-supplied tenantId, buyerId or internal orderId is
 * ever trusted. This replaces the unavailable 0043 DEFINER reader without
 * creating any database object or modifying frozen payment/refund semantics.
 */
@Injectable()
export class BuyerOrderResolverService {
  constructor(
    @Inject(DATABASE_POOL) private readonly pool: Pool,
    private readonly anchors: GuestOrderTrustAnchorService,
  ) {}

  async resolveOwnedOrder(buyer: BuyerContext, orderNo: string): Promise<ResolvedBuyerOrder> {
    if (typeof orderNo !== 'string' || !ORDER_NO_RE.test(orderNo)) {
      throw new BuyerDomainError('VALIDATION_ERROR', 'Invalid order number', 422);
    }
    const session = await this.pool.query<{ email: string | null }>(
      `SELECT email FROM buyer_session
        WHERE id = $1 AND revoked_at IS NULL AND expires_at > now() AND risk_state = 'active'`,
      [buyer.buyerSessionId],
    );
    const email = session.rows[0]?.email;
    if (!email) {
      throw new BuyerDomainError('BUYER_SESSION_INVALID', 'Buyer session has no trusted email');
    }
    const anchor = await this.anchors.lookupActive({ buyerRef: buyer.buyerRef, orderNo, email });
    const result = await withTenant(this.pool, { tenantId: anchor.tenantId }, async (client) =>
      client.query<OrderRow>(
        `SELECT id, tenant_id, order_no, status, amount_minor, pricing_currency, is_mock_payment
             FROM public.customer_order
            WHERE tenant_id = $1 AND id = $2 AND order_no = $3`,
        [anchor.tenantId, anchor.orderId, orderNo],
      ),
    );
    const row = result.rows[0];
    if (!row) {
      throw new BuyerDomainError('BUYER_ORDER_NOT_FOUND', 'Order not found', 404);
    }
    return mapResolved(row);
  }
}
