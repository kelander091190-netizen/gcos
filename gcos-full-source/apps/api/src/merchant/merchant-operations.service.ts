import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { newUlid } from '@gcos/shared';
import type { Pool } from 'pg';
import { DATABASE_POOL, withTenant } from '../db/database.module';
import { apiError } from '../common/api-error';
import { paymentEventIdempotencyKey } from '../financial-ledger/domain/financial-event';
import { OrderService } from '../order/order.service';
import { REFUND_REPOSITORY } from '../refund/refund.tokens';
import type { RefundRepositoryPort } from '../refund/refund.ports';
import { RefundService } from '../refund/refund.service';
import { toRefundView } from '../refund/refund.types';

export interface LedgerLinkView {
  source: 'FINANCIAL_EVENT';
  scope: string;
  idempotency_key: string;
  event_id: string | null;
  recorded_state: string | null;
  amount_minor: string | null;
  currency: string | null;
  digest: string | null;
  policy_version: number | null;
}

export interface MerchantTransactionView {
  type: 'ORDER' | 'REFUND';
  reference: string;
  order_no: string;
  status: string;
  amount_minor: number;
  currency: string;
  created_at: string;
  counterparty: string | null;
  ledger: LedgerLinkView | null;
  ledger_status: string | null;
  ledger_journal_id: string | null;
  /** Refund evidence digest; never a wallet balance or payout reference. */
  evidence_digest: string | null;
}

export interface MerchantReviewStatusView {
  tenant_id: string;
  operational_status: string;
  review_decision: string | null;
  review_decision_source: 'MERCHANT_REVIEW' | 'NOT_SUBMITTED' | 'NOT_IMPLEMENTED';
  note: string;
}

/**
 * ADM-002: KYB data bridge for merchant/account management. Reads the SAME
 * authoritative identity tables used by the KYB self-service domain (no new
 * table, no duplicate storage) and projects a read-only, tenant-scoped view.
 * Review state is explicitly NOT a payment/settlement/payout capability.
 */
export interface MerchantKybBridgeView {
  tenant_id: string;
  submission: {
    review_state: string;
    submission_count: number;
    last_submitted_at: string | null;
    last_evidence_sha256: string | null;
  } | null;
  entity: {
    subject_type: string;
    legal_name: string;
    country_code: string;
  } | null;
  cases: Array<{ id: string; type: string; state: string }>;
  decision_authority: 'PLATFORM_INTERNAL_REVIEW_ONLY';
  payout_eligibility: 'NOT_DERIVED_FROM_IDENTITY_REVIEW';
  note: string;
}

/**
 * Merchant-side read operations composed exclusively from already-validated
 * services and controlled DEFINER functions. This module never writes orders,
 * refunds, ledger rows, or another tenant's data.
 */
@Injectable()
export class MerchantOperationsService {
  constructor(
    @Inject(DATABASE_POOL) private readonly pool: Pool,
    private readonly orders: OrderService,
    private readonly refunds: RefundService,
    @Inject(REFUND_REPOSITORY) private readonly refundRepository: RefundRepositoryPort,
  ) {}

  /** Refund list for the authenticated merchant tenant only. */
  async listRefunds(
    userId: string,
    tenantId: string,
    orderNo?: string,
  ): Promise<ReturnType<typeof toRefundView>[]> {
    await this.assertTenantActive(userId, tenantId);
    const rows = await this.refunds.listForTenant(tenantId);
    return rows
      .filter((row) => !orderNo || row.orderNo === orderNo)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((row) => ({ ...toRefundView(row), orderNo: row.orderNo }));
  }

  /**
   * Merchant-initiated refund request. Buyer identity, order identity and
   * currency are resolved from authoritative tenant-scoped order context;
   * the request never accepts another tenant's buyer or order identifier.
   */
  async requestRefund(
    userId: string,
    tenantId: string,
    input: { orderNo: string; amountMinor: number; reason: string },
  ) {
    await this.assertTenantActive(userId, tenantId);
    if (!Number.isSafeInteger(input.amountMinor) || input.amountMinor <= 0) {
      throw new NotFoundException(
        JSON.stringify(
          apiError('REFUND_AMOUNT_INVALID', 'Refund amount must be positive', 'refund'),
        ),
      );
    }
    const order = await this.orders.getMerchantOrder(userId, tenantId, input.orderNo);
    const context = await this.refundRepository.getOrderContext(tenantId, order.id);
    if (!context || context.tenantId !== tenantId) {
      throw new NotFoundException(
        JSON.stringify(apiError('REFUND_NOT_FOUND', 'Order not found', 'refund')),
      );
    }
    const record = await this.refunds.requestRefund({
      tenantId,
      buyerRef: context.buyerRef,
      orderId: context.orderId,
      amountMinor: BigInt(input.amountMinor),
      currency: context.currency,
      reason: input.reason,
      idempotencyKey: newUlid(),
      requestId: newUlid(),
    });
    return toRefundView(record);
  }

  /** Refund detail with an explicit tenant ownership check. */
  async getRefund(userId: string, tenantId: string, refundId: string) {
    await this.assertTenantActive(userId, tenantId);
    const record = await this.refunds.get(refundId);
    if (!record || record.tenantId !== tenantId) {
      throw new NotFoundException(
        JSON.stringify(apiError('REFUND_NOT_FOUND', 'Refund not found', 'refund')),
      );
    }
    return toRefundView(record);
  }

  /**
   * Read-only transaction index. Order amounts/currency come from the order
   * snapshot; refund amounts come from Refund R2 records; the ledger link is
   * resolved through gcos_financial_get_event() under the tenant RLS context.
   * No wallet, balance, payout, or ledger mutation is exposed.
   */
  async listTransactions(userId: string, tenantId: string): Promise<MerchantTransactionView[]> {
    await this.assertTenantActive(userId, tenantId);
    const [orders, refunds, events] = await Promise.all([
      this.orders.listMerchantOrders(userId, tenantId),
      this.refunds.listForTenant(tenantId),
      this.readPaymentEvents(tenantId),
    ]);

    const orderViews: MerchantTransactionView[] = orders.map((order) => {
      const event = events.get(order.order_no) ?? null;
      return {
        type: 'ORDER',
        reference: order.order_no,
        order_no: order.order_no,
        status: order.status,
        amount_minor: Number(order.amount_minor),
        currency: order.pricing_currency,
        created_at: order.created_at,
        counterparty: order.buyer_email ?? null,
        ledger: event,
        ledger_status: event?.recorded_state ?? 'NOT_ATTEMPTED',
        ledger_journal_id: null,
        evidence_digest: event?.digest ?? null,
      };
    });

    const refundViews: MerchantTransactionView[] = refunds.map((record) => ({
      type: 'REFUND',
      reference: record.refundId,
      order_no: record.orderNo,
      status: record.status,
      amount_minor: Number(record.amountMinor),
      currency: record.currency,
      created_at: record.createdAt,
      counterparty: record.buyerRef ?? null,
      ledger: null,
      ledger_status: record.ledgerStatus,
      ledger_journal_id: record.ledgerJournalId,
      evidence_digest: record.evidenceDigest,
    }));

    return [...orderViews, ...refundViews].sort((a, b) => b.created_at.localeCompare(a.created_at));
  }

  /**
   * Operational status remains authoritative for store/buyer availability.
   * KYB review decision is read from the independent `merchant_review` table
   * (Migration 0026) under tenant RLS; APPROVED never auto-activates the tenant.
   */
  async reviewStatus(userId: string, tenantId: string): Promise<MerchantReviewStatusView> {
    const result = await withTenant(this.pool, { tenantId, userId }, async (client) => {
      const r = await client.query(
        `SELECT t.status::text AS status,
                mr.state::text AS review_state
           FROM tenant t
           LEFT JOIN merchant_review mr ON mr.tenant_id = t.id
          WHERE t.id=$1 AND t.deleted_at IS NULL`,
        [tenantId],
      );
      return r.rows[0] as { status?: string; review_state?: string } | undefined;
    });
    if (!result?.status) {
      throw new NotFoundException(
        JSON.stringify(apiError('TENANT_ACCESS_DENIED', 'Merchant not found', 'review')),
      );
    }
    const reviewState = result.review_state ?? null;
    const source: MerchantReviewStatusView['review_decision_source'] = reviewState
      ? 'MERCHANT_REVIEW'
      : 'NOT_SUBMITTED';
    return {
      tenant_id: tenantId,
      operational_status: result.status,
      review_decision: reviewState,
      review_decision_source: source,
      note:
        reviewState && reviewState !== 'APPROVED'
          ? 'KYB review state is independent of store availability; operational suspend/resume is unchanged.'
          : 'Operational status is authoritative. Formal KYB approval is managed by the platform.',
    };
  }

  /**
   * ADM-002: bridge KYB submission/entity/case data into merchant management.
   * Tenant + user come from the session; every read runs under tenant RLS.
   * FAIL CLOSED: a missing tenant yields TENANT_ACCESS_DENIED.
   */
  async kybBridge(userId: string, tenantId: string): Promise<MerchantKybBridgeView> {
    return withTenant(this.pool, { tenantId, userId }, async (client) => {
      const [tenant, submission, entity, cases] = await Promise.all([
        client.query(`SELECT 1 FROM tenant WHERE id=$1 AND deleted_at IS NULL`, [tenantId]),
        client.query(
          `SELECT review_state, submission_count, last_submitted_at, last_evidence_sha256
             FROM identity_kyb_submission WHERE tenant_id=$1`,
          [tenantId],
        ),
        client.query(
          `SELECT subject_type, legal_name, country_code
             FROM identity_entity WHERE tenant_id=$1 ORDER BY created_at DESC LIMIT 1`,
          [tenantId],
        ),
        client.query(
          `SELECT id::text, type, state FROM identity_case WHERE tenant_id=$1 ORDER BY created_at DESC`,
          [tenantId],
        ),
      ]);
      if ((tenant.rowCount ?? 0) === 0) {
        throw new NotFoundException(
          JSON.stringify(apiError('TENANT_ACCESS_DENIED', 'Merchant not found', 'kyb-bridge')),
        );
      }
      const s = submission.rows[0] as
        | {
            review_state: string;
            submission_count: number;
            last_submitted_at: Date | null;
            last_evidence_sha256: string | null;
          }
        | undefined;
      const e = entity.rows[0] as
        | { subject_type: string; legal_name: string; country_code: string }
        | undefined;
      return {
        tenant_id: tenantId,
        submission: s
          ? {
              review_state: s.review_state,
              submission_count: Number(s.submission_count),
              last_submitted_at: s.last_submitted_at
                ? new Date(s.last_submitted_at).toISOString()
                : null,
              last_evidence_sha256: s.last_evidence_sha256 ?? null,
            }
          : null,
        entity: e
          ? { subject_type: e.subject_type, legal_name: e.legal_name, country_code: e.country_code }
          : null,
        cases: cases.rows.map((c) => ({ id: String(c.id), type: String(c.type), state: String(c.state) })),
        decision_authority: 'PLATFORM_INTERNAL_REVIEW_ONLY',
        payout_eligibility: 'NOT_DERIVED_FROM_IDENTITY_REVIEW',
        note: 'KYB review state is internal simulation only and never enables payment, settlement or payout.',
      };
    });
  }

  private async assertTenantActive(userId: string, tenantId: string): Promise<void> {
    await withTenant(this.pool, { tenantId, userId }, async (client) => {
      const r = await client.query(
        `SELECT 1 FROM membership m JOIN tenant t ON t.id=m.tenant_id
          WHERE m.tenant_id=$1 AND m.user_id=$2 AND t.status='active' AND t.deleted_at IS NULL`,
        [tenantId, userId],
      );
      if ((r.rowCount ?? 0) === 0) {
        throw new NotFoundException(
          JSON.stringify(apiError('TENANT_ACCESS_DENIED', 'Tenant not accessible', 'merchant')),
        );
      }
    });
  }

  private async readPaymentEvents(tenantId: string): Promise<Map<string, LedgerLinkView>> {
    return withTenant(this.pool, { tenantId }, async (client) => {
      const mapping = await client.query<{
        order_id: string;
        payment_intent_id: string;
        external_event_id: string;
      }>(
        `SELECT a.order_id::text, a.id::text AS payment_intent_id, e.external_event_id
           FROM checkout_attempt a
           LEFT JOIN provider_event_inbox e
             ON e.tenant_id=a.tenant_id AND e.payment_intent_id=a.id
          WHERE a.tenant_id=$1 AND a.status='succeeded'`,
        [tenantId],
      );
      const byOrder = new Map<string, string[]>();
      for (const row of mapping.rows) {
        if (!row.external_event_id) continue;
        const list = byOrder.get(row.order_id) ?? [];
        list.push(row.external_event_id);
        byOrder.set(row.order_id, list);
      }
      const result = new Map<string, LedgerLinkView>();
      const orderNumbers = await client.query<{ id: string; order_no: string }>(
        `SELECT id::text, order_no FROM customer_order WHERE tenant_id=$1`,
        [tenantId],
      );
      const orderNoById = new Map(orderNumbers.rows.map((r) => [r.id, r.order_no]));
      for (const [orderId, externalIds] of byOrder.entries()) {
        const orderNo = orderNoById.get(orderId);
        if (!orderNo) continue;
        for (const externalEventId of externalIds) {
          const key = paymentEventIdempotencyKey({
            tenantId,
            paymentIntentId: mapping.rows.find((r) => r.order_id === orderId)!.payment_intent_id,
            externalEventId,
          });
          const event = await client.query<{ payload: Record<string, unknown> | null }>(
            `SELECT public.gcos_financial_get_event($1,$2,$3) AS payload`,
            [tenantId, 'payment-captured', key],
          );
          const payload = event.rows[0]?.payload;
          if (!payload) continue;
          result.set(orderNo, {
            source: 'FINANCIAL_EVENT',
            scope: 'payment-captured',
            idempotency_key: key,
            event_id: String(payload.eventId ?? '') || null,
            recorded_state: String(payload.recordedState ?? '') || null,
            amount_minor: payload.amountMinor ? String(payload.amountMinor) : null,
            currency: payload.currency ? String(payload.currency) : null,
            digest: payload.digest ? String(payload.digest) : null,
            policy_version: payload.policyVersion ? Number(payload.policyVersion) : null,
          });
          break;
        }
      }
      return result;
    });
  }
}
