import { Inject, Injectable } from '@nestjs/common';
import type { Pool } from 'pg';
import type { PaymentEvidence } from '@gcos/contracts';
import { isUlid } from '@gcos/shared';
import { DATABASE_POOL, withTenant } from '../../db/database.module';
import type { ExpectedEvidenceProvider } from '../types';

/**
 * Trusted local expected-evidence source.
 *
 * The local payment-intent identity is the succeeded checkout_attempt id
 * returned by Buyer Checkout. Amount, currency and order reference are read
 * from the committed order/quote snapshot, never from the payment event.
 * provider_reference is the local opaque intent id because no Provider
 * connected-account or charge identity exists in the authorized scope.
 */
@Injectable()
export class OrderExpectedEvidenceProvider implements ExpectedEvidenceProvider {
  constructor(@Inject(DATABASE_POOL) private readonly pool: Pool) {}

  async getEvidence(tenantId: string, paymentIntentId: string): Promise<PaymentEvidence | null> {
    if (!isUlid(tenantId) || !isUlid(paymentIntentId)) return null;

    return withTenant(this.pool, { tenantId }, async (client) => {
      const result = await client.query<{
        tenant_id: string;
        order_no: string;
        amount_minor: string;
        pricing_currency: string;
        transaction_currency: string;
      }>(
        `SELECT o.tenant_id, o.order_no, o.amount_minor,
                q.pricing_currency, q.transaction_currency
           FROM public.checkout_attempt a
           JOIN public.customer_order o
             ON o.id = a.order_id AND o.tenant_id = a.tenant_id
           JOIN public.quote q
             ON q.id = a.quote_id AND q.tenant_id = a.tenant_id
          WHERE a.id = $1 AND a.tenant_id = $2 AND a.status = 'succeeded'
            AND o.status IN ('pending_payment','payment_failed','paid')`,
        [paymentIntentId, tenantId],
      );
      const row = result.rows[0];
      if (!row) return null;

      const amount = Number(row.amount_minor);
      if (!Number.isSafeInteger(amount) || amount < 0) return null;

      return {
        amount_minor: amount,
        currency: row.pricing_currency as PaymentEvidence['currency'],
        transaction_currency: row.transaction_currency as PaymentEvidence['transaction_currency'],
        order_reference: row.order_no,
        provider_reference: paymentIntentId,
        tenant_id: row.tenant_id as PaymentEvidence['tenant_id'],
        is_authoritative: true,
      };
    });
  }
}
