import { Inject, Injectable } from '@nestjs/common';
import { createHash } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import { isUlid, newUlid } from '@gcos/shared';
import { DATABASE_POOL, withTenant } from '../../db/database.module';
import type { SettlementOutcome, SettlementPort } from '../../payment-intake/types';
import type { SettlementTransaction } from '../ports/settlement-transaction.port';
import { validateQuoteSnapshot, type QuoteFinancialSnapshot } from '../domain/quote-snapshot';
import { resolveV1PostingPolicy } from '../domain/policy';
import { stableStringify } from '../domain/money';
import type { FinancialEventInput } from '../domain/financial-event';
import {
  assertMockOrderBindingInput,
  MOCK_ONLY_FACT_MODE,
  mockOrderBindingDigest,
  ORDER_BINDING_POLICY_VERSION,
  type MockOrderBindingDigestInput,
  type MockOrderBindingInput,
  type RecordedMockOrderBinding,
} from '../../order-binding/order-binding.domain';

const SETTLEABLE_STATES = new Set(['pending_payment', 'payment_failed']);

interface TrustedSettlementEvidence {
  orderId: string;
  orderNo: string;
  orderItemId: string;
  paymentEventDigest: string;
  snapshot: QuoteFinancialSnapshot;
}

function json(value: unknown): string {
  return stableStringify(value);
}

function fixedDigest(input: string): string {
  return createHash('sha256').update(input).digest('hex');
}

/**
 * Same-transaction order settlement + financial event adapter.
 *
 * It writes order CAS, entitlement, bridge, financial event, transition,
 * idempotency and audit on the SAME PoolClient/transaction. v1 records facts
 * and observations only; no revenue journal is created without a Finance
 * policy. No Provider API or network call occurs here.
 */
@Injectable()
export class OrderSettlementLedgerAdapter implements SettlementPort {
  constructor(@Inject(DATABASE_POOL) private readonly pool: Pool) {}

  async markPaidOnce(input: {
    readonly tenantId: string;
    readonly paymentIntentId: string;
    readonly orderReference: string;
    readonly externalEventId: string;
  }): Promise<SettlementOutcome> {
    if (!isUlid(input.tenantId) || !isUlid(input.paymentIntentId)) return 'REJECTED';
    try {
      return await withTenant(this.pool, { tenantId: input.tenantId }, async (client) => {
        const tx = new ClientSettlementTransaction(client);
        const evidence = await this.readTrustedEvidence(client, input);
        if (!evidence) return 'REJECTED';
        const validation = validateQuoteSnapshot(evidence.snapshot);
        if (validation.kind !== 'VALID') return 'REJECTED';
        if (resolveV1PostingPolicy(validation.snapshot).kind !== 'ZERO_FEE_OBSERVATION_ONLY')
          return 'REJECTED';

        const digest = fixedDigest(
          `${input.tenantId}:${input.paymentIntentId}:${input.externalEventId}:${validation.snapshot.quoteHash}`,
        );
        const idempotencyKey = `payment:${input.tenantId}:${input.paymentIntentId}:${input.externalEventId}`;

        const binding = await tx.casOrderToPaid({
          tenantId: input.tenantId,
          orderId: evidence.orderId,
          orderNo: evidence.orderNo,
          expectedStates: [...SETTLEABLE_STATES],
        });
        if (binding === 'REJECTED') return 'REJECTED';
        if (binding === 'ALREADY_PAID') {
          const consistency = await this.checkAlreadyPaidConsistency(client, {
            tenantId: input.tenantId,
            orderId: evidence.orderId,
            orderNo: evidence.orderNo,
          });
          if (consistency !== 'CONSISTENT') {
            await tx.writeAudit({
              tenantId: input.tenantId,
              ownerScope: 'TENANT',
              action: 'PAYMENT_SETTLEMENT_ALREADY_PAID_INCONSISTENT',
              targetTable: 'customer_order',
              targetId: evidence.orderId,
              afterDigest: digest,
              reasonCode: consistency,
              policyVersion: 1,
            });
            return 'REJECTED';
          }
          return 'ALREADY_FULFILLED';
        }

        await tx.ensureEntitlement({ tenantId: input.tenantId, orderId: evidence.orderId });
        await tx.advanceBridge({
          tenantId: input.tenantId,
          orderId: evidence.orderId,
          orderNo: evidence.orderNo,
        });
        const event: FinancialEventInput = {
          tenantId: input.tenantId,
          ownerScope: 'TENANT',
          eventType: 'PAYMENT_CAPTURED',
          sourceDomain: 'PAYMENT',
          externalReference: input.externalEventId,
          idempotencyScope: 'payment-captured',
          idempotencyKey,
          digest,
          amountMinor: validation.snapshot.buyerPayableTotalMinor,
          currency: validation.snapshot.transactionCurrency,
          effectiveAt: new Date().toISOString(),
          policyVersion: 1,
          payloadSha256: digest,
        };
        const eventId = await tx.recordFinancialEvent(event);

        // E stage: bind this order to its verified mock payment evidence.
        // No journal is written; journalId is always null in v1.
        const amountMinor = validation.snapshot.buyerPayableTotalMinor.toString();
        const digestInput: MockOrderBindingDigestInput = {
          factMode: MOCK_ONLY_FACT_MODE,
          tenantId: input.tenantId,
          orderId: evidence.orderId,
          orderItemId: evidence.orderItemId,
          quoteId: validation.snapshot.quoteId,
          quoteHash: validation.snapshot.quoteHash,
          checkoutAttemptId: input.paymentIntentId,
          paymentEventId: newUlid(),
          paymentEventRef: input.externalEventId,
          financialEventId: eventId,
          journalId: null,
          amountMinor,
          currency: validation.snapshot.transactionCurrency,
          policyVersion: String(ORDER_BINDING_POLICY_VERSION),
        };
        const evidenceSha256 = mockOrderBindingDigest(digestInput);
        const bindingInput: MockOrderBindingInput = {
          ...digestInput,
          bindingId: newUlid(),
          orderNo: evidence.orderNo,
          paymentEventDigest: evidence.paymentEventDigest,
          financialEventDigest: digest,
          evidenceSha256,
        };
        assertMockOrderBindingInput(bindingInput);

        await tx.recordFinancialObservation({
          tenantId: input.tenantId,
          accountCode: '9000-MERCHANT-PROCEEDS-OBS',
          sourceEventId: eventId,
          amountMinor: validation.snapshot.merchantNetAmountMinor,
          currency: validation.snapshot.transactionCurrency,
          providerReference: input.externalEventId,
          payloadSha256: digest,
        });
        await tx.recordFinancialObservation({
          tenantId: input.tenantId,
          accountCode: '9010-PROVIDER-SETTLEMENT-OBS',
          sourceEventId: eventId,
          amountMinor: validation.snapshot.buyerPayableTotalMinor,
          currency: validation.snapshot.transactionCurrency,
          providerReference: input.externalEventId,
          payloadSha256: digest,
        });
        const recordedBinding = await tx.recordOrderBinding(bindingInput);

        await tx.transitionEvent(eventId, 'POSTED');
        await tx.finalizeIdempotency(
          { scope: event.idempotencyScope, tenantId: input.tenantId, key: idempotencyKey },
          '',
          'INSERTED',
        );
        await tx.writeAudit({
          tenantId: input.tenantId,
          ownerScope: 'TENANT',
          action: 'PAYMENT_SETTLEMENT_COMMITTED',
          targetTable: 'financial_event',
          targetId: eventId,
          afterDigest: digest,
          reasonCode: 'V1_ZERO_FEE_OBSERVATION_ONLY',
          policyVersion: 1,
        });
        await tx.writeAudit({
          tenantId: input.tenantId,
          ownerScope: 'TENANT',
          action: 'MOCK_ONLY_ORDER_BINDING_COMMITTED',
          targetTable: 'order_settlement_evidence_binding',
          targetId: recordedBinding.bindingId,
          afterDigest: evidenceSha256,
          reasonCode: recordedBinding.duplicate
            ? 'ORDER_BINDING_DUPLICATE_NOOP'
            : 'MOCK_ONLY_ORDER_BINDING',
          policyVersion: 1,
        });
        return 'FULFILLED';
      });
    } catch {
      return 'REJECTED';
    }
  }

  private async readTrustedEvidence(
    client: PoolClient,
    input: {
      tenantId: string;
      paymentIntentId: string;
      orderReference: string;
      externalEventId: string;
    },
  ): Promise<TrustedSettlementEvidence | null> {
    const result = await client.query<{
      order_id: string;
      order_no: string;
      order_item_id: string;
      payment_event_digest: string;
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
      `SELECT o.id AS order_id, o.order_no, i.id AS order_item_id,
              pe.first_digest AS payment_event_digest,
              q.id AS quote_id, q.request_hash,
              q.product_amount_minor, q.buyer_platform_fee_minor,
              q.merchant_commission_minor, q.buyer_payable_total_minor,
              q.merchant_net_amount_minor, q.pricing_currency, q.transaction_currency
         FROM public.checkout_attempt a
         JOIN public.customer_order o ON o.id = a.order_id AND o.tenant_id = a.tenant_id
         JOIN public.order_item i ON i.order_id = o.id AND i.tenant_id = o.tenant_id
         JOIN public.quote q ON q.id = a.quote_id AND q.tenant_id = a.tenant_id
         JOIN public.provider_event_inbox pe
           ON pe.tenant_id = a.tenant_id
          AND pe.payment_intent_id = a.id
          AND pe.external_event_id = $4
        WHERE a.id = $1 AND a.tenant_id = $2 AND a.status = 'succeeded'
          AND a.order_no = $3 AND q.status = 'consumed' AND q.consumed_order_id = o.id`,
      [input.paymentIntentId, input.tenantId, input.orderReference, input.externalEventId],
    );
    const row = result.rows[0];
    if (!row) return null;
    const amount = (value: string): bigint => BigInt(String(value));
    return {
      orderId: row.order_id,
      orderNo: row.order_no,
      orderItemId: row.order_item_id,
      paymentEventDigest: row.payment_event_digest.trim(),
      snapshot: {
        quoteId: row.quote_id,
        quoteHash: row.request_hash.trim(),
        productAmountMinor: amount(row.product_amount_minor),
        buyerPlatformFeeMinor: amount(row.buyer_platform_fee_minor),
        merchantCommissionMinor: amount(row.merchant_commission_minor),
        buyerPayableTotalMinor: amount(row.buyer_payable_total_minor),
        merchantNetAmountMinor: amount(row.merchant_net_amount_minor),
        pricingCurrency: row.pricing_currency.trim(),
        transactionCurrency: row.transaction_currency.trim(),
        feePolicyVersion: 1,
      },
    };
  }

  /**
   * Replay safety for an already-paid order. The order, entitlement and
   * fulfillment bridge must agree before the operation is classified as a
   * harmless duplicate. Any missing or inconsistent evidence fails closed.
   */
  private async checkAlreadyPaidConsistency(
    client: PoolClient,
    input: { tenantId: string; orderId: string; orderNo: string },
  ): Promise<
    | 'CONSISTENT'
    | 'ORDER_STATE_MISMATCH'
    | 'ENTITLEMENT_MISSING'
    | 'BRIDGE_MISSING'
    | 'BRIDGE_STATE_MISMATCH'
  > {
    const order = await client.query(
      `SELECT id FROM public.customer_order
        WHERE id = $1 AND tenant_id = $2 AND order_no = $3 AND status = 'paid'`,
      [input.orderId, input.tenantId, input.orderNo],
    );
    if ((order.rowCount ?? 0) !== 1) return 'ORDER_STATE_MISMATCH';

    const entitlement = await client.query(
      `SELECT id FROM public.delivery_entitlement
        WHERE tenant_id = $1 AND order_id = $2 AND status = 'active' LIMIT 1`,
      [input.tenantId, input.orderId],
    );
    if ((entitlement.rowCount ?? 0) === 0) return 'ENTITLEMENT_MISSING';

    const bridge = await client.query<{ status: string }>(
      `SELECT status FROM public.order_fulfillment_bridge
        WHERE tenant_id = $1 AND order_id = $2 AND order_no = $3`,
      [input.tenantId, input.orderId, input.orderNo],
    );
    if ((bridge.rowCount ?? 0) === 0) return 'BRIDGE_MISSING';
    if (bridge.rows[0]?.status !== 'fulfilled') return 'BRIDGE_STATE_MISMATCH';
    return 'CONSISTENT';
  }
}

/** SettlementTransaction implementation over one existing PoolClient. */
export class ClientSettlementTransaction implements SettlementTransaction {
  constructor(private readonly client: PoolClient) {}

  async recordFinancialEvent(input: FinancialEventInput): Promise<string> {
    // gcos_financial_record_event() requires an authoritative 26-char eventId
    // in the payload (FINANCIAL_EVENT_ID_INVALID / 22023 otherwise). The
    // adapter owns event identity here, exactly as FinancialEventService does
    // via newUlid(); the SQL function remains the sole insert authority and
    // enforces first-digest immutability on replay.
    const result = await this.client.query<{ payload: { eventId?: string } | null }>(
      `SELECT public.gcos_financial_record_event($1::jsonb) AS payload`,
      [json({ ...input, eventId: newUlid() })],
    );
    const id = result.rows[0]?.payload?.eventId;
    if (!id) throw new Error('FINANCIAL_EVENT_RECORD_FAILED');
    const eventId = String(id);
    // gcos_financial_idempotency_finalize() updates an existing reservation row
    // and raises FINANCIAL_IDEMPOTENCY_MISSING (22023) if none exists. The
    // record_event() function inserts only the event + initial transition, so
    // the reservation must be created here on the SAME transaction. Replay is
    // safe: insert() is a no-op when the first digest is identical and fails
    // closed with FINANCIAL_IDEMPOTENCY_DIGEST_CONFLICT otherwise.
    await this.client.query(`SELECT public.gcos_financial_idempotency_insert($1::jsonb)`, [
      json({
        idempotencyKey: {
          scope: input.idempotencyScope,
          tenantId: input.tenantId,
          key: input.idempotencyKey,
        },
        requestHash: input.digest,
        firstEventId: eventId,
        firstJournalId: null,
        outcome: 'INSERTED',
      }),
    ]);
    return eventId;
  }

  async recordFinancialObservation(input: {
    tenantId: string;
    accountCode: string;
    sourceEventId: string;
    amountMinor: bigint;
    currency: string;
    providerReference: string;
    payloadSha256: string;
  }): Promise<void> {
    await this.client.query(`SELECT public.gcos_financial_record_observation($1::jsonb)`, [
      json({
        tenantId: input.tenantId,
        accountCode: input.accountCode,
        sourceEventId: input.sourceEventId,
        amountMinor: input.amountMinor.toString(),
        currency: input.currency,
        providerReference: input.providerReference,
        payloadSha256: input.payloadSha256,
      }),
    ]);
  }

  async recordOrderBinding(input: MockOrderBindingInput): Promise<RecordedMockOrderBinding> {
    assertMockOrderBindingInput(input);
    const result = await this.client.query<{
      payload: { bindingId?: string; evidenceSha256?: string; duplicate?: boolean } | null;
    }>(`SELECT public.gcos_order_binding_insert_v1($1::jsonb) AS payload`, [json(input)]);
    const payload = result.rows[0]?.payload;
    if (!payload?.bindingId || !payload.evidenceSha256) {
      throw new Error('ORDER_BINDING_RECORD_FAILED');
    }
    return {
      bindingId: String(payload.bindingId),
      evidenceSha256: String(payload.evidenceSha256),
      duplicate: payload.duplicate === true,
    };
  }

  async casOrderToPaid(input: {
    tenantId: string;
    orderId: string;
    orderNo: string;
    expectedStates: readonly string[];
  }): Promise<'UPDATED' | 'ALREADY_PAID' | 'REJECTED'> {
    const locked = await this.client.query<{ status: string }>(
      `SELECT status FROM public.customer_order
        WHERE id = $1 AND tenant_id = $2 AND order_no = $3 FOR UPDATE`,
      [input.orderId, input.tenantId, input.orderNo],
    );
    const status = locked.rows[0]?.status;
    if (!status) return 'REJECTED';
    if (status === 'paid') return 'ALREADY_PAID';
    if (!input.expectedStates.includes(status)) return 'REJECTED';
    const updated = await this.client.query(
      `UPDATE public.customer_order
          SET status = 'paid', paid_at = now(), updated_at = now()
        WHERE id = $1 AND tenant_id = $2 AND order_no = $3
          AND status IN ('pending_payment','payment_failed')`,
      [input.orderId, input.tenantId, input.orderNo],
    );
    return (updated.rowCount ?? 0) === 1 ? 'UPDATED' : 'REJECTED';
  }

  async ensureEntitlement(input: { tenantId: string; orderId: string }): Promise<void> {
    const item = await this.client.query<{
      id: string;
      digital_file_id: string;
      buyer_email: string;
    }>(
      `SELECT i.id, i.digital_file_id, o.buyer_email
         FROM public.order_item i
         JOIN public.customer_order o ON o.id = i.order_id AND o.tenant_id = i.tenant_id
        WHERE i.order_id = $1 AND i.tenant_id = $2`,
      [input.orderId, input.tenantId],
    );
    const row = item.rows[0];
    if (!row?.digital_file_id) throw new Error('ORDER_ENTITLEMENT_MISSING');
    await this.client.query(
      `INSERT INTO public.delivery_entitlement
         (id, tenant_id, order_id, order_item_id, file_id, buyer_email, status)
       VALUES ($1,$2,$3,$4,$5,$6,'active')
       ON CONFLICT (order_id) DO NOTHING`,
      [newUlid(), input.tenantId, input.orderId, row.id, row.digital_file_id, row.buyer_email],
    );
  }

  async advanceBridge(input: {
    tenantId: string;
    orderId: string;
    orderNo: string;
  }): Promise<void> {
    const result = await this.client.query(
      `UPDATE public.order_fulfillment_bridge
          SET status = 'fulfilled', updated_at = now()
        WHERE tenant_id = $1 AND order_id = $2 AND order_no = $3
          AND status IN ('pending','ready')`,
      [input.tenantId, input.orderId, input.orderNo],
    );
    if ((result.rowCount ?? 0) !== 1) throw new Error('ORDER_FULFILLMENT_BRIDGE_MISSING');
  }

  async postJournal(
    draft: Parameters<SettlementTransaction['postJournal']>[0],
    digest: string,
  ): Promise<string> {
    const result = await this.client.query<{ payload: { journalId?: string } | null }>(
      `SELECT public.gcos_financial_post_journal($1::jsonb) AS payload`,
      [json({ ...draft, digest })],
    );
    const id = result.rows[0]?.payload?.journalId;
    if (!id) throw new Error('FINANCIAL_JOURNAL_POST_FAILED');
    return String(id);
  }

  async transitionEvent(
    eventId: string,
    state: Parameters<SettlementTransaction['transitionEvent']>[1],
  ): Promise<void> {
    await this.client.query(`SELECT public.gcos_financial_transition_event($1::jsonb)`, [
      json({ eventId, state, transitionId: newUlid(), tenantId: null, ownerScope: 'TENANT' }),
    ]);
  }

  async appendTransition(
    transition: Parameters<SettlementTransaction['appendTransition']>[0],
  ): Promise<void> {
    await this.client.query(`SELECT public.gcos_financial_transition_event($1::jsonb)`, [
      json(transition),
    ]);
  }

  async finalizeIdempotency(
    key: Parameters<SettlementTransaction['finalizeIdempotency']>[0],
    journalId: string,
    outcome: string,
  ): Promise<void> {
    await this.client.query(`SELECT public.gcos_financial_idempotency_finalize($1,$2,$3,$4,$5)`, [
      key.scope,
      key.tenantId,
      key.key,
      journalId || null,
      outcome,
    ]);
  }

  async writeAudit(input: Parameters<SettlementTransaction['writeAudit']>[0]): Promise<void> {
    await this.client.query(`SELECT public.gcos_financial_write_audit($1::jsonb)`, [json(input)]);
  }
}
