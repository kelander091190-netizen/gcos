import { Inject, Injectable } from '@nestjs/common';
import type { Pool, PoolClient } from 'pg';
import { newUlid } from '@gcos/shared';
import { DATABASE_POOL, withTenant } from '../../db/database.module';
import type { SettlementOutcome, SettlementPort } from '../types';

/**
 * Real settlement side effect for the authorized integration scope.
 *
 * A PAY-SM CANDIDATE is only a fact signal. This adapter is the single trusted
 * entry that may move an order to paid and create its delivery entitlement.
 * It never calls a Provider, never moves funds and never writes a ledger.
 */

const SETTLEMENT_ORDER_STATES = new Set(['pending_payment', 'payment_failed']);

@Injectable()
export class OrderSettlementAdapter implements SettlementPort {
  constructor(@Inject(DATABASE_POOL) private readonly pool: Pool) {}

  async markPaidOnce(input: {
    readonly tenantId: string;
    readonly paymentIntentId: string;
    readonly orderReference: string;
    readonly externalEventId: string;
  }): Promise<SettlementOutcome> {
    try {
      return await withTenant(this.pool, { tenantId: input.tenantId }, async (client) => {
        const binding = await client.query<{ order_id: string; order_no: string }>(
          `SELECT order_id, order_no
             FROM public.checkout_attempt
            WHERE id = $1 AND tenant_id = $2 AND status = 'succeeded' AND order_no = $3`,
          [input.paymentIntentId, input.tenantId, input.orderReference],
        );
        const bound = binding.rows[0];
        if (!bound) return 'REJECTED';

        const locked = await client.query<{ status: string }>(
          `SELECT status FROM public.customer_order
            WHERE id = $1 AND tenant_id = $2 AND order_no = $3 FOR UPDATE`,
          [bound.order_id, input.tenantId, bound.order_no],
        );
        const order = locked.rows[0];
        if (!order) return 'REJECTED';

        if (order.status === 'paid') {
          await this.ensureEntitlement(client, input.tenantId, bound.order_id);
          await this.markBridgeFulfilled(client, input.tenantId, bound.order_id, bound.order_no);
          return 'ALREADY_FULFILLED';
        }
        if (!SETTLEMENT_ORDER_STATES.has(order.status)) return 'REJECTED';

        const updated = await client.query(
          `UPDATE public.customer_order
              SET status = 'paid', paid_at = now(), updated_at = now()
            WHERE id = $1 AND tenant_id = $2 AND order_no = $3
              AND status IN ('pending_payment','payment_failed')
            RETURNING id`,
          [bound.order_id, input.tenantId, bound.order_no],
        );
        if ((updated.rowCount ?? 0) === 0) {
          // A concurrent settlement won the CAS. Reconcile idempotently.
          const recheck = await client.query<{ status: string }>(
            `SELECT status FROM public.customer_order
              WHERE id = $1 AND tenant_id = $2 AND order_no = $3`,
            [bound.order_id, input.tenantId, bound.order_no],
          );
          if (recheck.rows[0]?.status !== 'paid') return 'REJECTED';
          await this.ensureEntitlement(client, input.tenantId, bound.order_id);
          await this.markBridgeFulfilled(client, input.tenantId, bound.order_id, bound.order_no);
          return 'ALREADY_FULFILLED';
        }

        await this.ensureEntitlement(client, input.tenantId, bound.order_id);
        await this.markBridgeFulfilled(client, input.tenantId, bound.order_id, bound.order_no);
        return 'FULFILLED';
      });
    } catch {
      // A rejected settlement must never be reported as fulfilled. The
      // authoritative payment fact remains committed; only the side effect is
      // refused, and PAY-EI records it as REJECTED for recovery.
      return 'REJECTED';
    }
  }

  private async ensureEntitlement(
    client: PoolClient,
    tenantId: string,
    orderId: string,
  ): Promise<void> {
    const item = await client.query<{
      id: string;
      digital_file_id: string;
      buyer_email: string;
    }>(
      `SELECT i.id, i.digital_file_id, o.buyer_email
         FROM public.order_item i
         JOIN public.customer_order o ON o.id = i.order_id AND o.tenant_id = i.tenant_id
        WHERE i.order_id = $1 AND i.tenant_id = $2`,
      [orderId, tenantId],
    );
    const row = item.rows[0];
    if (!row?.digital_file_id) throw new Error('ORDER_ENTITLEMENT_MISSING');

    await client.query(
      `INSERT INTO public.delivery_entitlement
         (id, tenant_id, order_id, order_item_id, file_id, buyer_email, status)
       VALUES ($1,$2,$3,$4,$5,$6,'active')
       ON CONFLICT (order_id) DO NOTHING`,
      [newUlid(), tenantId, orderId, row.id, row.digital_file_id, row.buyer_email],
    );
  }

  private async markBridgeFulfilled(
    client: PoolClient,
    tenantId: string,
    orderId: string,
    orderNo: string,
  ): Promise<void> {
    await client.query(
      `UPDATE public.order_fulfillment_bridge
          SET status = 'fulfilled', updated_at = now()
        WHERE tenant_id = $1 AND order_id = $2 AND order_no = $3
          AND status IN ('pending','ready')`,
      [tenantId, orderId, orderNo],
    );
  }
}
