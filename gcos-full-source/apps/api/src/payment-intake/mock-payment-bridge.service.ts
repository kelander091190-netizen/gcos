import { Inject, Injectable } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { isUlid } from '@gcos/shared';
import type { Pool } from 'pg';
import { hashToken } from '../auth/crypto';
import { DATABASE_POOL, withTenant } from '../db/database.module';
import { PaymentIntakeService } from './payment-intake.service';
import type { IntakeResult, RawPaymentEvent } from './types';

/**
 * D-7 MOCK_ONLY payment bridge.
 *
 * A Checkout-created order has a `succeeded` checkout_attempt whose id is the
 * local payment-intent identity. Paying such an order MUST go through the
 * authoritative PAY-EI → fact.to → Settlement chain. Legacy dev orders without
 * a checkout_attempt stay on the old `mockPay` path (explicitly MOCK_ONLY).
 *
 * Hard rules:
 *  - the only client input is the ONE-TIME order access token; amount, currency,
 *    tenant, order reference and provider reference are ALL read from committed
 *    server rows (order_access / customer_order / checkout_attempt / quote);
 *  - `external_event_id` is deterministic, so replays are L1 duplicates in the
 *    intake store and never produce a second settlement / financial posting;
 *  - no Provider is contacted, no real funds move, no Migration is executed.
 */

export const MOCK_PAYMENT_PROVIDER = 'MOCK_ONLY' as const;
export const MOCK_PAYMENT_EVENT_TYPE = 'payment_intent.succeeded' as const;

export interface MockPaymentBridgeInput {
  readonly tenantId: string;
  readonly orderNo: string;
  readonly accessToken: string;
}

export type MockPaymentBridgeResult =
  | {
      readonly kind: 'BRIDGED';
      readonly attemptId: string;
      readonly externalEventId: string;
      readonly intake: IntakeResult;
    }
  | { readonly kind: 'LEGACY'; readonly reason: 'NO_CHECKOUT_ATTEMPT' }
  | {
      readonly kind: 'PATH_CONFLICT';
      readonly reason:
        | 'ORDER_ACCESS_MISMATCH'
        | 'CHECKOUT_ATTEMPT_NOT_SUCCEEDED'
        | 'QUOTE_NOT_CONSUMED'
        | 'AMOUNT_INCONSISTENT'
        | 'AUTHORITATIVE_EVENT_REJECTED';
    };

function conflict(reason: Extract<MockPaymentBridgeResult, { kind: 'PATH_CONFLICT' }>['reason']): MockPaymentBridgeResult {
  return { kind: 'PATH_CONFLICT', reason };
}

@Injectable()
export class MockPaymentBridgeService {
  constructor(
    @Inject(DATABASE_POOL) private readonly pool: Pool,
    @Inject(PaymentIntakeService) private readonly intake: PaymentIntakeService,
  ) {}

  /**
   * Deterministic idempotency identity. Stable across process restarts and
   * retries because it depends only on server-owned ids.
   */
  static intentEventId(tenantId: string, attemptId: string): string {
    return createHash('sha256')
      .update(`${MOCK_PAYMENT_PROVIDER}:intent:${tenantId}:${attemptId}`)
      .digest('hex');
  }

  static externalEventId(tenantId: string, attemptId: string): string {
    return createHash('sha256')
      .update(`${MOCK_PAYMENT_PROVIDER}:succeeded:${tenantId}:${attemptId}`)
      .digest('hex');
  }

  async pay(input: MockPaymentBridgeInput): Promise<MockPaymentBridgeResult> {
    if (!isUlid(input.tenantId)) return conflict('ORDER_ACCESS_MISMATCH');
    if (typeof input.orderNo !== 'string' || input.orderNo.length === 0) {
      return conflict('ORDER_ACCESS_MISMATCH');
    }
    if (typeof input.accessToken !== 'string' || input.accessToken.length === 0) {
      return conflict('ORDER_ACCESS_MISMATCH');
    }
    const tokenHash = hashToken(input.accessToken);

    const resolved = await withTenant(this.pool, { tenantId: input.tenantId }, async (client) => {
      // 1) One-time access credential resolves the order; no client id is trusted.
      const access = await client.query<{ order_id: string; order_no: string; amount_minor: string }>(
        `SELECT o.id AS order_id, o.order_no, o.amount_minor
           FROM public.order_access oa
           JOIN public.customer_order o
             ON o.id = oa.order_id AND o.tenant_id = oa.tenant_id
          WHERE oa.tenant_id = $1 AND oa.order_no = $2 AND oa.token_hash = $3`,
        [input.tenantId, input.orderNo, tokenHash],
      );
      const order = access.rows[0];
      if (!order || !isUlid(String(order.order_id))) return null;

      // 2) D-7 marker: a Checkout-created order always has a checkout_attempt.
      // Prefer a succeeded attempt when several exist (replay / conflict rows).
      const attempts = await client.query<{ id: string; quote_id: string; status: string }>(
        `SELECT id, quote_id, status
           FROM public.checkout_attempt
          WHERE tenant_id = $1 AND order_id = $2
          ORDER BY (status = 'succeeded') DESC, updated_at DESC, id DESC
          LIMIT 1`,
        [input.tenantId, String(order.order_id)],
      );
      const attempt = attempts.rows[0];
      // No attempt at all => legacy dev order, bridge must not write anything.
      if (!attempt) return { legacy: true as const };
      if (attempt.status !== 'succeeded' || !isUlid(String(attempt.id))) {
        return { conflict: 'CHECKOUT_ATTEMPT_NOT_SUCCEEDED' as const };
      }

      // 3) Authoritative money facts from the consumed server Quote.
      const quote = await client.query<{
        status: string;
        consumed_order_id: string | null;
        pricing_currency: string;
        transaction_currency: string;
        buyer_payable_total_minor: string;
      }>(
        `SELECT status, consumed_order_id, pricing_currency, transaction_currency,
                buyer_payable_total_minor
           FROM public.quote
          WHERE id = $1 AND tenant_id = $2`,
        [String(attempt.quote_id), input.tenantId],
      );
      const q = quote.rows[0];
      if (!q || q.status !== 'consumed' || String(q.consumed_order_id) !== String(order.order_id)) {
        return { conflict: 'QUOTE_NOT_CONSUMED' as const };
      }
      const payableTotal = Number(q.buyer_payable_total_minor);
      const orderAmount = Number(order.amount_minor);
      if (
        !Number.isSafeInteger(payableTotal) ||
        payableTotal < 0 ||
        payableTotal !== orderAmount
      ) {
        return { conflict: 'AMOUNT_INCONSISTENT' as const };
      }

      return {
        legacy: false as const,
        attemptId: String(attempt.id),
        orderNo: String(order.order_no),
        payableTotal,
        pricingCurrency: String(q.pricing_currency),
        transactionCurrency: String(q.transaction_currency),
      };
    });

    if (resolved === null) return conflict('ORDER_ACCESS_MISMATCH');
    if ('conflict' in resolved && resolved.conflict !== undefined) {
      return conflict(resolved.conflict);
    }
    if (resolved.legacy) return { kind: 'LEGACY', reason: 'NO_CHECKOUT_ATTEMPT' };

    const externalEventId = MockPaymentBridgeService.externalEventId(
      input.tenantId,
      resolved.attemptId,
    );
    // The frozen PAY-SM only accepts PROVIDER_SUCCEEDED from `processing`.
    // A MOCK_ONLY intent-submitted event therefore precedes the authoritative
    // success in the SAME bridge call; both ids are deterministic, so retries
    // are L1 duplicates at the intake layer.
    const intentRaw: RawPaymentEvent = Object.freeze({
      provider: MOCK_PAYMENT_PROVIDER,
      external_event_id: MockPaymentBridgeService.intentEventId(
        input.tenantId,
        resolved.attemptId,
      ),
      payment_intent_id: resolved.attemptId,
      tenant_id: input.tenantId,
      type: 'payment_intent.processing',
      is_authoritative: false,
    });
    const intent = await this.intake.ingest(intentRaw);
    if (intent.kind !== 'APPLIED' && intent.kind !== 'DUPLICATE_NOOP') {
      return conflict('AUTHORITATIVE_EVENT_REJECTED');
    }

    const raw: RawPaymentEvent = Object.freeze({
      provider: MOCK_PAYMENT_PROVIDER,
      external_event_id: externalEventId,
      payment_intent_id: resolved.attemptId,
      tenant_id: input.tenantId,
      type: MOCK_PAYMENT_EVENT_TYPE,
      is_authoritative: true,
      amount_minor: resolved.payableTotal,
      currency: resolved.pricingCurrency,
      transaction_currency: resolved.transactionCurrency,
      order_reference: resolved.orderNo,
      provider_reference: resolved.attemptId,
      // occurred_at intentionally absent: the canonical event digest must be
      // stable across retries, otherwise a replay becomes a false conflict.
    });

    const result = await this.intake.ingest(raw);
    if (
      result.kind !== 'APPLIED' &&
      result.kind !== 'DUPLICATE_NOOP'
    ) {
      return conflict('AUTHORITATIVE_EVENT_REJECTED');
    }
    if (result.settlement === 'REJECTED') {
      return conflict('AUTHORITATIVE_EVENT_REJECTED');
    }
    return {
      kind: 'BRIDGED',
      attemptId: resolved.attemptId,
      externalEventId,
      intake: result,
    };
  }
}
