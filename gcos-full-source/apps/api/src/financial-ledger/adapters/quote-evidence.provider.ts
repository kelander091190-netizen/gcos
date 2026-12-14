import { Inject, Injectable } from '@nestjs/common';
import type { Pool } from 'pg';
import { isUlid } from '@gcos/shared';
import { DATABASE_POOL, withTenant } from '../../db/database.module';
import type { QuoteEvidence, QuoteEvidencePort } from '../ports/quote-evidence.port';

function toBigInt(value: unknown): bigint | null {
  const text = String(value ?? '');
  if (!/^\d+$/.test(text)) return null;
  const parsed = BigInt(text);
  return parsed <= 9_007_199_254_740_991n ? parsed : null;
}

/**
 * Trusted Quote snapshot reader. The payment event cannot supply amounts;
 * all posting amounts come from the committed checkout/order/quote binding.
 */
@Injectable()
export class QuoteEvidenceProvider implements QuoteEvidencePort {
  constructor(@Inject(DATABASE_POOL) private readonly pool: Pool) {}

  async getTrustedEvidence(
    tenantId: string,
    paymentIntentId: string,
  ): Promise<QuoteEvidence | null> {
    if (!isUlid(tenantId) || !isUlid(paymentIntentId)) return null;
    return withTenant(this.pool, { tenantId }, async (client) => {
      const result = await client.query<{
        tenant_id: string;
        order_no: string;
        quote_id: string;
        request_hash: string;
        product_amount_minor: string;
        buyer_platform_fee_minor: string;
        merchant_commission_minor: string;
        buyer_payable_total_minor: string;
        merchant_net_amount_minor: string;
        pricing_currency: string;
        transaction_currency: string;
      }>(
        `SELECT a.tenant_id, a.order_no, q.id AS quote_id, q.request_hash,
                q.product_amount_minor, q.buyer_platform_fee_minor,
                q.merchant_commission_minor, q.buyer_payable_total_minor,
                q.merchant_net_amount_minor, q.pricing_currency, q.transaction_currency
           FROM public.checkout_attempt a
           JOIN public.customer_order o
             ON o.id = a.order_id AND o.tenant_id = a.tenant_id
           JOIN public.quote q
             ON q.id = a.quote_id AND q.tenant_id = a.tenant_id
          WHERE a.id = $1 AND a.tenant_id = $2 AND a.status = 'succeeded'
            AND q.status = 'consumed' AND q.consumed_order_id = o.id
            AND o.status IN ('pending_payment','payment_failed','paid')`,
        [paymentIntentId, tenantId],
      );
      const row = result.rows[0];
      if (!row || row.tenant_id !== tenantId || !row.order_no) return null;

      const amounts = {
        P0: toBigInt(row.product_amount_minor),
        B0: toBigInt(row.buyer_platform_fee_minor),
        M0: toBigInt(row.merchant_commission_minor),
        T0: toBigInt(row.buyer_payable_total_minor),
        N0: toBigInt(row.merchant_net_amount_minor),
      };
      if (Object.values(amounts).some((value) => value === null)) return null;
      const requestHash = row.request_hash.trim();
      if (!/^[a-f0-9]{64}$/.test(requestHash)) return null;

      return {
        tenantId: row.tenant_id,
        checkoutAttemptId: paymentIntentId,
        orderReference: row.order_no,
        expectedAmountMinor: amounts.T0!,
        expectedCurrency: row.transaction_currency.trim(),
        snapshot: {
          quoteId: row.quote_id,
          quoteHash: requestHash,
          productAmountMinor: amounts.P0!,
          buyerPlatformFeeMinor: amounts.B0!,
          merchantCommissionMinor: amounts.M0!,
          buyerPayableTotalMinor: amounts.T0!,
          merchantNetAmountMinor: amounts.N0!,
          pricingCurrency: row.pricing_currency.trim(),
          transactionCurrency: row.transaction_currency.trim(),
          feePolicyVersion: 1,
        },
      };
    });
  }
}
