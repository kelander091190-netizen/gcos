import { Inject, Injectable } from '@nestjs/common';
import type { Pool } from 'pg';
import { DATABASE_POOL, withTenant } from '../db/database.module';
import { BuyerDomainError } from './buyer.errors';
import { GuestOrderTrustAnchorService } from './guest-order-trust-anchor.service';
import type { BuyerContext } from './buyer.types';

const ORDER_NO_RE = /^GC-[0-9]{8}-[A-Z0-9]{8}$/;

export interface BuyerFulfillmentView {
  readonly orderNo: string;
  readonly orderStatus: string;
  readonly paymentFactMode: 'MOCK_ONLY' | 'UNKNOWN';
  readonly entitlements: ReadonlyArray<Record<string, unknown>>;
  readonly serviceFulfillment: ReadonlyArray<Record<string, unknown>>;
  readonly serviceFulfillmentStatus: 'AVAILABLE' | 'BLOCKED_MIGRATION_0043';
  readonly fulfillmentBridgeStatus: string | null;
  readonly latestRefundStatus: string | null;
  readonly unavailable?: boolean;
}

interface OrderRow {
  status: string;
  is_mock_payment: boolean;
}

interface EntitlementRow {
  id: string;
  file_id: string;
  status: string;
  created_at: Date | string;
}

interface BridgeRow {
  status: string;
}

interface RefundListRow {
  list: unknown;
}

function latestRefundStatus(value: unknown, orderId: string): string | null {
  if (!Array.isArray(value)) return null;
  const matches = value.filter((item) => {
    if (!item || typeof item !== 'object') return false;
    const row = item as Record<string, unknown>;
    return String(row.orderId ?? row.order_id ?? '').trim() === orderId;
  });
  if (matches.length === 0) return null;
  const sorted = [...matches].sort((a, b) => {
    const rowA = a as Record<string, unknown>;
    const rowB = b as Record<string, unknown>;
    return String(rowA.createdAt ?? rowA.created_at ?? '').localeCompare(
      String(rowB.createdAt ?? rowB.created_at ?? ''),
    );
  });
  const latest = sorted[sorted.length - 1] as Record<string, unknown>;
  return latest.status === undefined || latest.status === null ? null : String(latest.status);
}

/**
 * Phase 24 B-03 authoritative buyer fulfillment view.
 *
 * Ownership is resolved from the ACTIVE guest trust anchor and every read is
 * performed under tenant RLS. Digital entitlement and refund facts come from
 * authoritative tables. Service-order fulfilment remains explicitly BLOCKED
 * because Migration 0043 is not authorized or executed; no inferred or mocked
 * service delivery state is returned.
 */
@Injectable()
export class BuyerFulfillmentService {
  constructor(
    @Inject(DATABASE_POOL) private readonly pool: Pool,
    private readonly anchors: GuestOrderTrustAnchorService,
  ) {}

  async get(buyer: BuyerContext, orderNo: string): Promise<BuyerFulfillmentView> {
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

    const facts = await withTenant(this.pool, { tenantId: anchor.tenantId }, async (client) => {
      const order = await client.query<OrderRow>(
        `SELECT status, is_mock_payment
           FROM public.customer_order
          WHERE tenant_id = $1 AND id = $2 AND order_no = $3`,
        [anchor.tenantId, anchor.orderId, orderNo],
      );
      if (order.rowCount !== 1) return null;
      const entitlements = await client.query<EntitlementRow>(
        `SELECT id, file_id, status, created_at
           FROM public.delivery_entitlement
          WHERE tenant_id = $1 AND order_id = $2
          ORDER BY created_at ASC`,
        [anchor.tenantId, anchor.orderId],
      );
      const bridge = await client.query<BridgeRow>(
        `SELECT status FROM public.order_fulfillment_bridge
          WHERE tenant_id = $1 AND order_id = $2
          ORDER BY created_at DESC LIMIT 1`,
        [anchor.tenantId, anchor.orderId],
      );
      // refund_request is exposed only through controlled DEFINER readers;
      // gcos_app intentionally has no direct SELECT grant on that table.
      const refund = await client.query<RefundListRow>(
        `SELECT public.gcos_refund_list_by_tenant($1) AS list`,
        [anchor.tenantId],
      );
      return {
        order: order.rows[0],
        entitlements: entitlements.rows.map((row) => ({
          id: String(row.id).trim(),
          fileId: String(row.file_id).trim(),
          status: String(row.status),
          createdAt: new Date(row.created_at).toISOString(),
        })),
        bridgeStatus: bridge.rows[0] ? String(bridge.rows[0].status) : null,
        latestRefundStatus: latestRefundStatus(refund.rows[0]?.list, anchor.orderId),
      };
    });
    if (!facts) {
      throw new BuyerDomainError('BUYER_ORDER_NOT_FOUND', 'Order not found', 404);
    }
    return {
      orderNo,
      orderStatus: String(facts.order.status),
      paymentFactMode: facts.order.is_mock_payment ? 'MOCK_ONLY' : 'UNKNOWN',
      entitlements: facts.entitlements,
      serviceFulfillment: [],
      serviceFulfillmentStatus: 'BLOCKED_MIGRATION_0043',
      fulfillmentBridgeStatus: facts.bridgeStatus,
      latestRefundStatus: facts.latestRefundStatus,
    };
  }
}
