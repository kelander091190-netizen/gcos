import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import type { Pool } from 'pg';
import { apiError } from '../common/api-error';
import { DATABASE_POOL, withTenant } from '../db/database.module';
import { paymentEventIdempotencyKey } from '../financial-ledger/domain/financial-event';
import { RefundService } from '../refund/refund.service';
import { toRefundView } from '../refund/refund.types';
import { PlatformService } from './platform.service';

interface MerchantRow {
  id: string;
  status?: string;
  name?: string;
}

export interface OrderRow {
  order_no: string;
  status?: string;
  entitlement_active?: number;
  buyer_email?: string;
  [key: string]: unknown;
}

export interface OrderRefundLink {
  refundId: string;
  status: string;
  amountMinor: string;
  currency: string;
  createdAt: string;
}

export interface OrderDetailView extends OrderRow {
  refunds: OrderRefundLink[];
}

export interface PlatformLedgerIndexItem {
  tenant_id: string;
  source: 'FINANCIAL_EVENT' | 'REFUND';
  reference: string;
  order_no: string;
  status: string;
  amount_minor: string;
  currency: string;
  event_id: string | null;
  journal_id: string | null;
  recorded_state: string | null;
  digest: string | null;
  policy_version: number | null;
}

export interface PlatformRiskItem {
  kind:
    'REFUND_UNKNOWN' | 'REFUND_LEDGER_REVIEW' | 'ORDER_ENTITLEMENT_MISSING' | 'MERCHANT_SUSPENDED';
  tenant_id: string;
  reference: string;
  detail: string;
}

/**
 * Platform operational reads composed from existing permission-gated platform
 * functions and tenant-scoped DEFINER functions. No direct ledger table SELECT
 * and no ledger mutation is performed: the dedicated platform ledger reader
 * role is not authorized for this phase.
 */
@Injectable()
export class PlatformOperationsService {
  constructor(
    @Inject(DATABASE_POOL) private readonly pool: Pool,
    private readonly platform: PlatformService,
    private readonly refunds: RefundService,
  ) {}

  private async tenants(tokenHash: string): Promise<MerchantRow[]> {
    const rows = (await this.platform.merchants(tokenHash, '')) as MerchantRow[] | null;
    return Array.isArray(rows) ? rows : [];
  }

  async orderDetail(tokenHash: string, orderNo: string): Promise<OrderDetailView> {
    const rows = (await this.platform.orders(tokenHash, '')) as OrderRow[] | null;
    const row = (rows ?? []).find((item) => item.order_no === orderNo);
    if (!row) {
      throw new NotFoundException(
        JSON.stringify(apiError('ORDER_NOT_FOUND', 'Order not found', 'order')),
      );
    }
    const tenantId = String(row.tenant_id ?? '');
    const refunds = tenantId ? await this.refunds.listForTenant(tenantId) : [];
    const linked = refunds
      .filter((record) => record.orderNo === orderNo)
      .map((record) => ({
        refundId: record.refundId,
        status: record.status,
        amountMinor: record.amountMinor.toString(),
        currency: record.currency,
        createdAt: record.createdAt,
      }));
    return { ...row, refunds: linked };
  }

  /** Migration 0026 M26-A: token-hash gated KYB review list (DEFINER). */
  async merchantReviews(tokenHash: string, limit = 100): Promise<unknown> {
    const r = await this.pool.query(
      `SELECT public.gcos_platform_merchant_review_list($1, $2) AS data`,
      [tokenHash, limit],
    );
    return r.rows[0]?.data ?? [];
  }

  async decideMerchantReview(
    tokenHash: string,
    tenantId: string,
    decision: string,
    reasonCode: string,
    reviewerUserId: string,
  ): Promise<unknown> {
    const r = await this.pool.query(
      `SELECT public.gcos_platform_merchant_review_decide($1, $2, $3, $4, $5) AS data`,
      [tokenHash, tenantId, decision, reasonCode, reviewerUserId],
    );
    return r.rows[0]?.data ?? null;
  }

  /**
   * Migration 0026 M26-B: token-hash gated ledger list via DEFINER projection.
   * `gcos_platform_require(...,'platform:ledger:read')` is enforced inside the
   * function; no direct table SELECT and no journal_line detail is exposed.
   */
  async platformLedger(
    tokenHash: string,
    limit = 100,
    afterEvents: string | null = null,
    afterJournals: string | null = null,
  ): Promise<{
    events: unknown[];
    journals: unknown[];
  }> {
    const [e, j] = await Promise.all([
      this.pool.query(
        `SELECT public.gcos_financial_platform_list_events($1, NULL, $2, $3) AS data`,
        [tokenHash, limit, afterEvents],
      ),
      this.pool.query(
        `SELECT public.gcos_financial_platform_list_journals($1, NULL, $2, $3) AS data`,
        [tokenHash, limit, afterJournals],
      ),
    ]);
    return {
      events: (e.rows[0]?.data as unknown[]) ?? [],
      journals: (j.rows[0]?.data as unknown[]) ?? [],
    };
  }

  async ledgerIndex(tokenHash: string): Promise<{
    mode: 'FINANCIAL_EVENT_INDEX';
    raw_journal_access: 'BLOCKED_UNAUTHORIZED_ROLE';
    items: PlatformLedgerIndexItem[];
  }> {
    const items: PlatformLedgerIndexItem[] = [];
    for (const merchant of await this.tenants(tokenHash)) {
      const tenantId = String(merchant.id ?? '');
      if (!tenantId) continue;
      const events = await this.readPaymentEvents(tenantId);
      for (const event of events.values()) {
        items.push({
          tenant_id: tenantId,
          source: 'FINANCIAL_EVENT',
          reference: event.idempotency_key,
          order_no: event.order_no,
          status: event.recorded_state ?? 'UNKNOWN',
          amount_minor: event.amount_minor ?? '0',
          currency: event.currency ?? '—',
          event_id: event.event_id,
          journal_id: null,
          recorded_state: event.recorded_state,
          digest: event.digest,
          policy_version: event.policy_version,
        });
      }
      for (const record of await this.refunds.listForTenant(tenantId)) {
        const view = toRefundView(record);
        items.push({
          tenant_id: tenantId,
          source: 'REFUND',
          reference: view.refundId,
          order_no: record.orderNo,
          status: view.ledgerStatus,
          amount_minor: view.amountMinor,
          currency: view.currency,
          event_id: null,
          journal_id: view.ledgerStatus === 'POSTED' ? record.ledgerJournalId : null,
          recorded_state: view.status,
          digest: view.evidenceDigest,
          policy_version: null,
        });
      }
    }
    items.sort((a, b) => b.reference.localeCompare(a.reference));
    return {
      mode: 'FINANCIAL_EVENT_INDEX',
      raw_journal_access: 'BLOCKED_UNAUTHORIZED_ROLE',
      items,
    };
  }

  async risk(tokenHash: string): Promise<PlatformRiskItem[]> {
    const risks: PlatformRiskItem[] = [];
    const merchants = await this.tenants(tokenHash);
    for (const merchant of merchants) {
      const tenantId = String(merchant.id ?? '');
      if (!tenantId) continue;
      if (merchant.status === 'suspended') {
        risks.push({
          kind: 'MERCHANT_SUSPENDED',
          tenant_id: tenantId,
          reference: tenantId,
          detail: `Merchant ${merchant.name ?? tenantId} is suspended`,
        });
      }
      for (const record of await this.refunds.listForTenant(tenantId)) {
        if (record.status === 'UNKNOWN' || record.providerStatus === 'UNKNOWN') {
          risks.push({
            kind: 'REFUND_UNKNOWN',
            tenant_id: tenantId,
            reference: record.refundId,
            detail: `Refund ${record.orderNo} requires authoritative resolution`,
          });
        }
        if (record.ledgerStatus === 'NEEDS_REVIEW') {
          risks.push({
            kind: 'REFUND_LEDGER_REVIEW',
            tenant_id: tenantId,
            reference: record.refundId,
            detail: `Refund ${record.orderNo} ledger state needs review`,
          });
        }
      }
    }
    const orders = ((await this.platform.orders(tokenHash, '')) as OrderRow[] | null) ?? [];
    for (const order of orders) {
      if (order.status === 'paid' && !order.entitlement_active) {
        risks.push({
          kind: 'ORDER_ENTITLEMENT_MISSING',
          tenant_id: String(order.tenant_id ?? ''),
          reference: String(order.order_no),
          detail: 'Paid order has no active delivery entitlement',
        });
      }
    }
    return risks;
  }

  private async readPaymentEvents(tenantId: string): Promise<
    Map<
      string,
      {
        order_no: string;
        event_id: string | null;
        recorded_state: string | null;
        amount_minor: string | null;
        currency: string | null;
        digest: string | null;
        policy_version: number | null;
        idempotency_key: string;
      }
    >
  > {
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
      const orderNumbers = await client.query<{ id: string; order_no: string }>(
        `SELECT id::text, order_no FROM customer_order WHERE tenant_id=$1`,
        [tenantId],
      );
      const orderNoById = new Map(orderNumbers.rows.map((row) => [row.id, row.order_no]));
      const result = new Map<
        string,
        {
          order_no: string;
          event_id: string | null;
          recorded_state: string | null;
          amount_minor: string | null;
          currency: string | null;
          digest: string | null;
          policy_version: number | null;
          idempotency_key: string;
        }
      >();
      const seen = new Set<string>();
      for (const row of mapping.rows) {
        if (!row.external_event_id || seen.has(row.payment_intent_id)) continue;
        seen.add(row.payment_intent_id);
        const orderNo = orderNoById.get(row.order_id);
        if (!orderNo) continue;
        const key = paymentEventIdempotencyKey({
          tenantId,
          paymentIntentId: row.payment_intent_id,
          externalEventId: row.external_event_id,
        });
        const event = await client.query<{ payload: Record<string, unknown> | null }>(
          `SELECT public.gcos_financial_get_event($1,$2,$3) AS payload`,
          [tenantId, 'payment-captured', key],
        );
        const payload = event.rows[0]?.payload;
        if (!payload) continue;
        result.set(orderNo, {
          order_no: orderNo,
          event_id: String(payload.eventId ?? '') || null,
          recorded_state: String(payload.recordedState ?? '') || null,
          amount_minor: payload.amountMinor ? String(payload.amountMinor) : null,
          currency: payload.currency ? String(payload.currency) : null,
          digest: payload.digest ? String(payload.digest) : null,
          policy_version: payload.policyVersion ? Number(payload.policyVersion) : null,
          idempotency_key: key,
        });
      }
      return result;
    });
  }
}
