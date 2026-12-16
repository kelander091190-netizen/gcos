import { Injectable } from '@nestjs/common';
import { newUlid } from '@gcos/shared';
import type { PoolClient } from 'pg';
import { ATTRIBUTION_MODELS, PRIMARY_ATTRIBUTION_MODEL, type AttributionModel } from './media.constants';
import { mediaError } from './media.errors';
import { normalizePagination, toSafeNumber } from './media.logic';
import { MediaRepository, paginationMeta, type MediaActor } from './media.repository';
import { allocateLinear, computeAllModels } from './media-attribution.models';
import { markLeadsConvertedForOrder } from './media-leads.logic';
import type {
  ComputeOrderAttributionDto,
  IngestAttributionDto,
  ListAttributionOrdersQueryDto,
} from './media.dto';

/**
 * Attribution: tracking-link ingest (traffic event + touch) and order
 * attribution against the AUTHORITATIVE order row.
 *
 * Rules:
 *  - Touches belong to a first-party `visitor_ref` within the tenant.
 *  - An order is attributable ONLY when customer_order.status = 'paid' (the
 *    only paid/fulfilled-equivalent value in customer_order.status:
 *    pending_payment | paid | cancelled | payment_failed).
 *  - The attributed amount is ALWAYS customer_order.amount_minor (BIGINT minor
 *    units) and the currency is customer_order.pricing_currency. No money is
 *    ever taken from the request body, and this module never writes to
 *    customer_order / payment tables.
 *  - Rows are written for all three models (FIRST_TOUCH, LAST_TOUCH, LINEAR);
 *    reporting reads ONLY PRIMARY_ATTRIBUTION_MODEL (LAST_TOUCH) to avoid
 *    triple-counting an order.
 */

const ATTRIBUTION_COLUMNS =
  'id, order_no, order_id, model, attributed_revenue_minor, currency, touch_ids, computed_at, created_at';

const TOUCH_COLUMNS =
  'id, visitor_ref, touch_type, channel_account_id, asset_id, campaign_id, tracking_link_id, traffic_event_id, occurred_at, is_first_touch, created_at';

export function mapTouch(row: Record<string, unknown>): Record<string, unknown> {
  return {
    id: row.id,
    visitor_ref: row.visitor_ref,
    touch_type: row.touch_type,
    channel_account_id: row.channel_account_id ?? null,
    asset_id: row.asset_id ?? null,
    campaign_id: row.campaign_id ?? null,
    tracking_link_id: row.tracking_link_id ?? null,
    traffic_event_id: row.traffic_event_id ?? null,
    occurred_at: row.occurred_at,
    is_first_touch: row.is_first_touch === true,
    created_at: row.created_at,
  };
}

export function mapOrderAttribution(row: Record<string, unknown>): Record<string, unknown> {
  const touchIds = Array.isArray(row.touch_ids) ? (row.touch_ids as string[]).map(String) : [];
  return {
    id: row.id,
    order_no: row.order_no,
    order_id: row.order_id ?? null,
    model: row.model,
    attributed_revenue_minor: toSafeNumber(row.attributed_revenue_minor),
    currency: row.currency,
    touch_ids: touchIds,
    computed_at: row.computed_at,
    created_at: row.created_at,
  };
}

/** Per-touch revenue split for display (derived from the stored model + amount). */
export function sharesForRow(
  model: string,
  amountMinor: number,
  touchIds: readonly string[],
): Array<{ touch_id: string; amount_minor: number }> {
  if (touchIds.length === 0) return [];
  if (model === 'LINEAR') {
    const amounts = allocateLinear(amountMinor, touchIds.length);
    return touchIds.map((touchId, index) => ({ touch_id: touchId, amount_minor: amounts[index] }));
  }
  const chosen = model === 'FIRST_TOUCH' ? touchIds[0] : touchIds[touchIds.length - 1];
  return [{ touch_id: chosen, amount_minor: amountMinor }];
}

interface AuthoritativeOrder {
  id: string;
  order_no: string;
  status: string;
  amount_minor: number;
  currency: string;
  paid_at: unknown;
}

@Injectable()
export class MediaAttributionService {
  constructor(private readonly repo: MediaRepository) {}

  /* --------------------------- tracking ingest -------------------------- */

  /**
   * Merchant-scoped internal ingest for a tracking-link event. Creates:
   *   1. media_traffic_event  (source_type='INTERNAL', append-only)
   *   2. media_attribution_touch (touch_type = event_type, first-touch flagged)
   * The slug is resolved under the tenant's RLS context, so another tenant's
   * slug is simply "not found".
   */
  async ingest(actor: MediaActor, dto: IngestAttributionDto): Promise<Record<string, unknown>> {
    return this.repo.writeTenant(actor, async (client, ctx) => {
      const linkResult = await client.query(
        `SELECT id, slug, campaign_id, channel_account_id, asset_id
           FROM media_tracking_link
          WHERE tenant_id = $1 AND slug = $2`,
        [ctx.tenantId, dto.slug],
      );
      if (linkResult.rowCount === 0) throw mediaError.notFound('Tracking link');
      const link = linkResult.rows[0];

      const eventId = newUlid();
      const metadata = {
        mock: false,
        internal: true,
        source: 'tracking_link_ingest',
        slug: String(link.slug),
        campaign_id: link.campaign_id ?? null,
        channel_account_id: link.channel_account_id ?? null,
        asset_id: link.asset_id ?? null,
      };
      const eventResult = await client.query(
        `INSERT INTO media_traffic_event
           (id, tenant_id, merchant_id, event_type, source_type, channel_account_id, asset_id,
            distribution_id, campaign_id, tracking_link_id, visitor_ref, occurred_at, metadata, created_at)
         VALUES ($1,$2,$3,$4,'INTERNAL',$5,$6,NULL,$7,$8,$9,now(),$10::jsonb,now())
         RETURNING occurred_at`,
        [
          eventId,
          ctx.tenantId,
          ctx.merchantId,
          dto.event_type,
          link.channel_account_id ?? null,
          link.asset_id ?? null,
          link.campaign_id ?? null,
          link.id,
          dto.visitor_ref,
          JSON.stringify(metadata),
        ],
      );
      const occurredAt = eventResult.rows[0].occurred_at;
      const touchResult = await client.query(
        `INSERT INTO media_attribution_touch
           (id, tenant_id, merchant_id, visitor_ref, touch_type, channel_account_id, asset_id,
            campaign_id, tracking_link_id, traffic_event_id, occurred_at, is_first_touch, created_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,
                 NOT EXISTS (SELECT 1 FROM media_attribution_touch t WHERE t.tenant_id = $2 AND t.visitor_ref = $4),
                 now())
         RETURNING ${TOUCH_COLUMNS}`,
        [
          newUlid(),
          ctx.tenantId,
          ctx.merchantId,
          dto.visitor_ref,
          dto.event_type,
          link.channel_account_id ?? null,
          link.asset_id ?? null,
          link.campaign_id ?? null,
          link.id,
          eventId,
          occurredAt,
        ],
      );
      return {
        traffic_event: {
          id: eventId,
          event_type: dto.event_type,
          source_type: 'INTERNAL',
          channel_account_id: link.channel_account_id ?? null,
          asset_id: link.asset_id ?? null,
          distribution_id: null,
          campaign_id: link.campaign_id ?? null,
          tracking_link_id: link.id,
          visitor_ref: dto.visitor_ref,
          occurred_at: occurredAt,
          metadata,
        },
        touch: mapTouch(touchResult.rows[0]),
      };
    });
  }

  /* --------------------------- order attribution ------------------------ */

  private async loadAuthoritativeOrder(
    client: PoolClient,
    tenantId: string,
    orderNo: string,
  ): Promise<AuthoritativeOrder | null> {
    const result = await client.query(
      `SELECT id, order_no, status, amount_minor, pricing_currency, paid_at
         FROM customer_order
        WHERE tenant_id = $1 AND order_no = $2`,
      [tenantId, orderNo],
    );
    if (result.rowCount === 0) return null;
    const row = result.rows[0];
    return {
      id: String(row.id),
      order_no: String(row.order_no),
      status: String(row.status),
      amount_minor: toSafeNumber(row.amount_minor),
      currency: String(row.pricing_currency),
      paid_at: row.paid_at ?? null,
    };
  }

  /**
   * Compute / recompute FIRST_TOUCH, LAST_TOUCH and LINEAR attribution for an
   * order. `visitorRef` selects the visitor's touches; when omitted the visitor
   * of an EXISTING attribution for the order is reused (recompute path) —
   * otherwise the request is rejected (never guessed).
   */
  async attributeOrder(
    actor: MediaActor,
    orderNo: string,
    dto?: ComputeOrderAttributionDto,
  ): Promise<Record<string, unknown>> {
    return this.repo.writeTenant(actor, async (client, ctx) => {
      const now = new Date();
      const nowIso = now.toISOString();
      const order = await this.loadAuthoritativeOrder(client, ctx.tenantId, orderNo);
      if (!order) throw mediaError.notFound('Order');
      if (order.status !== 'paid') {
        throw mediaError.orderNotAttributable(
          `Order status "${order.status}" is not attributable; only paid orders can be attributed`,
        );
      }
      if (!Number.isSafeInteger(order.amount_minor) || order.amount_minor < 0) {
        throw mediaError.orderNotAttributable('Authoritative order amount is not a valid minor-unit integer');
      }

      let visitorRef = dto?.visitor_ref ?? null;
      if (!visitorRef) {
        const prior = await client.query<{ touch_ids: string[] | null }>(
          `SELECT touch_ids FROM media_order_attribution WHERE tenant_id = $1 AND order_no = $2`,
          [ctx.tenantId, orderNo],
        );
        const priorTouchIds = prior.rows
          .flatMap((row) => (Array.isArray(row.touch_ids) ? row.touch_ids : []))
          .filter((value) => typeof value === 'string');
        if (priorTouchIds.length > 0) {
          const visitor = await client.query<{ visitor_ref: string }>(
            `SELECT visitor_ref FROM media_attribution_touch
              WHERE tenant_id = $1 AND id = ANY($2::text[])
              ORDER BY occurred_at ASC, id ASC LIMIT 1`,
            [ctx.tenantId, priorTouchIds],
          );
          visitorRef = visitor.rows[0]?.visitor_ref ?? null;
        }
      }
      if (!visitorRef) {
        throw mediaError.orderNotAttributable(
          'visitor_ref is required: no existing attribution touches can identify the visitor for this order',
        );
      }

      const touchResult = await client.query(
        `SELECT ${TOUCH_COLUMNS} FROM media_attribution_touch
          WHERE tenant_id = $1 AND visitor_ref = $2
          ORDER BY occurred_at ASC, id ASC`,
        [ctx.tenantId, visitorRef],
      );
      if (touchResult.rowCount === 0) {
        throw mediaError.orderNotAttributable(
          `No attribution touches exist for visitor_ref "${visitorRef}"`,
        );
      }
      const touches = touchResult.rows.map(mapTouch);
      const allocations = computeAllModels(
        order.amount_minor,
        touches.map((touch) => ({ id: String(touch.id), occurred_at: String(touch.occurred_at) })),
      );

      const models: Record<string, unknown>[] = [];
      for (const model of ATTRIBUTION_MODELS) {
        const allocation = allocations[model as AttributionModel];
        const saved = await client.query(
          `INSERT INTO media_order_attribution
             (id, tenant_id, merchant_id, order_no, order_id, model, attributed_revenue_minor,
              currency, touch_ids, computed_at, created_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$10)
           ON CONFLICT (tenant_id, order_no, model) DO UPDATE
             SET order_id = EXCLUDED.order_id,
                 attributed_revenue_minor = EXCLUDED.attributed_revenue_minor,
                 currency = EXCLUDED.currency,
                 touch_ids = EXCLUDED.touch_ids,
                 computed_at = EXCLUDED.computed_at
           RETURNING ${ATTRIBUTION_COLUMNS}`,
          [
            newUlid(),
            ctx.tenantId,
            ctx.merchantId,
            orderNo,
            order.id,
            model,
            allocation.attributed_revenue_minor,
            order.currency,
            allocation.touch_ids,
            nowIso,
          ],
        );
        models.push({
          ...mapOrderAttribution(saved.rows[0]),
          shares: allocation.shares,
        });
      }

      const convertedLeadIds = await markLeadsConvertedForOrder(client, {
        tenantId: ctx.tenantId,
        merchantId: ctx.merchantId,
        orderNo,
        actorId: ctx.userId,
        now,
      });

      return {
        order_no: orderNo,
        order: {
          id: order.id,
          order_no: order.order_no,
          status: order.status,
          amount_minor: order.amount_minor,
          currency: order.currency,
          paid_at: order.paid_at,
        },
        visitor_ref: visitorRef,
        touch_count: touches.length,
        models,
        conversion: { leads_converted: convertedLeadIds },
      };
    });
  }

  async listOrderAttributions(
    actor: MediaActor,
    query: ListAttributionOrdersQueryDto,
  ): Promise<Record<string, unknown>> {
    const { page, pageSize, offset } = normalizePagination(query.page, query.page_size, {
      maxPageSize: 100,
      defaultPageSize: 20,
    });
    return this.repo.readTenant(actor, async (client) => {
      const params: unknown[] = [actor.tenantId];
      const where: string[] = ['tenant_id = $1'];
      if (query.model) {
        params.push(query.model);
        where.push(`model = $${params.length}`);
      }
      const whereSql = where.join(' AND ');
      const totalResult = await client.query<{ total: number }>(
        `SELECT COUNT(*)::int AS total FROM media_order_attribution WHERE ${whereSql}`,
        params,
      );
      const total = toSafeNumber(totalResult.rows[0]?.total);
      const rows = await client.query(
        `SELECT ${ATTRIBUTION_COLUMNS} FROM media_order_attribution
          WHERE ${whereSql}
          ORDER BY computed_at DESC, order_no ASC, model ASC
          LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
        [...params, pageSize, offset],
      );
      return {
        items: rows.rows.map(mapOrderAttribution),
        pagination: paginationMeta(page, pageSize, total),
        primary_model: PRIMARY_ATTRIBUTION_MODEL,
      };
    });
  }

  async getOrderAttribution(actor: MediaActor, orderNo: string): Promise<Record<string, unknown>> {
    return this.repo.readTenant(actor, async (client) => {
      const rows = await client.query(
        `SELECT ${ATTRIBUTION_COLUMNS} FROM media_order_attribution
          WHERE tenant_id = $1 AND order_no = $2
          ORDER BY model ASC`,
        [actor.tenantId, orderNo],
      );
      const order = await this.loadAuthoritativeOrder(client, actor.tenantId, orderNo);
      if ((rows.rowCount ?? 0) === 0 && !order) {
        throw mediaError.notFound('Order attribution');
      }
      const touchIdSet = new Set<string>();
      for (const row of rows.rows) {
        if (Array.isArray(row.touch_ids)) {
          for (const id of row.touch_ids) touchIdSet.add(String(id));
        }
      }
      const touchIds = [...touchIdSet];
      let touches: Record<string, unknown>[] = [];
      if (touchIds.length > 0) {
        const touchRows = await client.query(
          `SELECT ${TOUCH_COLUMNS} FROM media_attribution_touch
            WHERE tenant_id = $1 AND id = ANY($2::text[])
            ORDER BY occurred_at ASC, id ASC`,
          [actor.tenantId, touchIds],
        );
        touches = touchRows.rows.map(mapTouch);
      }
      const models = rows.rows.map((row) => {
        const mapped = mapOrderAttribution(row);
        return {
          ...mapped,
          shares: sharesForRow(
            String(mapped.model),
            Number(mapped.attributed_revenue_minor),
            mapped.touch_ids as string[],
          ),
        };
      });
      return {
        order_no: orderNo,
        order: order
          ? {
              id: order.id,
              order_no: order.order_no,
              status: order.status,
              amount_minor: order.amount_minor,
              currency: order.currency,
              paid_at: order.paid_at,
            }
          : null,
        attribution_status: models.length > 0 ? 'ATTRIBUTED' : 'NOT_ATTRIBUTED',
        primary_model: PRIMARY_ATTRIBUTION_MODEL,
        models,
        touches,
      };
    });
  }
}
