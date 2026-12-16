import { Injectable } from '@nestjs/common';
import { newUlid } from '@gcos/shared';
import type { PoolClient } from 'pg';
import {
  PRIMARY_ATTRIBUTION_MODEL,
  ROLLUP_ATTRIBUTION_SOURCE,
  ROLLUP_LEAD_SOURCE,
  type TrafficSourceType,
} from './media.constants';
import { mediaError } from './media.errors';
import {
  addUtcDays,
  listUtcDayKeys,
  parseUtcDayKey,
  toSafeNumber,
  utcDayKey,
  utcDayStart,
  utcMonthStart,
} from './media.logic';
import {
  MediaRepository,
  resolveMerchantId,
  type MediaActor,
  type MediaWriteContext,
} from './media.repository';
import {
  buildDailyTrend,
  buildTodos,
  buildUsageView,
  computeDistributionRates,
  detectVisitAnomalies,
  normalizeBySource,
  safeRatio,
  sumTraffic,
  type AnomalyItem,
  type TrendPoint,
  type UsageView,
} from './media-analytics.logic';
import type {
  AnalyticsOverviewQueryDto,
  AnalyticsRangeQueryDto,
  RefreshAnalyticsDto,
} from './media.dto';

/**
 * Media analytics. EVERY number is computed by SQL over the tenant's own rows
 * (RLS-scoped via withTenant). There are no hard-coded demo metrics.
 *
 * Provenance: media_traffic_event.source_type tells the caller whether a metric
 * is mock (MOCK_ADAPTER), first-party store traffic (GCOS_STORE) or internal
 * tracking-link ingest (INTERNAL); responses repeat this as `by_source` / `sources`.
 *
 * Attributed orders/revenue come from media_order_attribution rows of the
 * PRIMARY model (LAST_TOUCH) — the stored attributed_revenue_minor, which was
 * copied from customer_order.amount_minor at attribution time.
 *
 * Time buckets are UTC calendar days. Window = `days` days ending TODAY (UTC),
 * both ends inclusive -> [dayStart(today)-(days-1), dayStart(today)+1).
 */

const DAY_MS = 24 * 60 * 60 * 1000;

function iso(date: Date): string {
  return date.toISOString();
}

export interface AnalyticsFilters {
  channelAccountId: string | null;
  assetId: string | null;
}

export interface AnalyticsWindow {
  days: number;
  from: Date;
  to: Date;
  dayKeys: string[];
}

export function resolveAnalyticsWindow(days: number, now: Date): AnalyticsWindow {
  const todayStart = utcDayStart(now);
  const from = addUtcDays(todayStart, -(days - 1));
  const to = addUtcDays(todayStart, 1);
  return { days, from, to, dayKeys: listUtcDayKeys(from, days) };
}

const LAST_TOUCH_TOUCH_ID = 'oa.touch_ids[array_length(oa.touch_ids, 1)]';

@Injectable()
export class MediaAnalyticsService {
  constructor(private readonly repo: MediaRepository) {}

  /* ====================================================================== */
  /* Shared aggregation queries (tenant-scoped client, explicit tenant_id)   */
  /* ====================================================================== */

  async loadTrafficBySource(
    client: PoolClient,
    tenantId: string,
    from: Date | null,
    to: Date | null,
    filters: AnalyticsFilters,
  ): Promise<ReturnType<typeof normalizeBySource>> {
    const result = await client.query(
      `SELECT source_type,
              COUNT(*) FILTER (WHERE event_type = 'IMPRESSION')::int AS impressions,
              COUNT(*) FILTER (WHERE event_type = 'CLICK')::int AS clicks,
              COUNT(*) FILTER (WHERE event_type = 'VISIT')::int AS visits
         FROM media_traffic_event
        WHERE tenant_id = $1
          AND ($2::timestamptz IS NULL OR occurred_at >= $2::timestamptz)
          AND ($3::timestamptz IS NULL OR occurred_at < $3::timestamptz)
          AND ($4::char(26) IS NULL OR channel_account_id = $4::char(26))
          AND ($5::char(26) IS NULL OR asset_id = $5::char(26))
        GROUP BY source_type
        ORDER BY source_type ASC`,
      [
        tenantId,
        from ? iso(from) : null,
        to ? iso(to) : null,
        filters.channelAccountId,
        filters.assetId,
      ],
    );
    return normalizeBySource(result.rows);
  }

  private async loadLeadCount(
    client: PoolClient,
    tenantId: string,
    from: Date | null,
    to: Date | null,
    filters: AnalyticsFilters,
  ): Promise<number> {
    const result = await client.query<{ leads: number }>(
      `SELECT COUNT(*)::int AS leads
         FROM media_lead
        WHERE tenant_id = $1 AND deleted_at IS NULL
          AND ($2::timestamptz IS NULL OR first_seen_at >= $2::timestamptz)
          AND ($3::timestamptz IS NULL OR first_seen_at < $3::timestamptz)
          AND ($4::char(26) IS NULL OR source_channel_account_id = $4::char(26))
          AND ($5::char(26) IS NULL OR source_asset_id = $5::char(26))`,
      [
        tenantId,
        from ? iso(from) : null,
        to ? iso(to) : null,
        filters.channelAccountId,
        filters.assetId,
      ],
    );
    return toSafeNumber(result.rows[0]?.leads);
  }

  /**
   * Attributed orders/revenue for the PRIMARY model (LAST_TOUCH). Channel/asset
   * filters apply to the LAST-TOUCH credit touch of each order.
   */
  async loadAttributionSummary(
    client: PoolClient,
    tenantId: string,
    from: Date | null,
    to: Date | null,
    filters: AnalyticsFilters,
  ): Promise<{ orders: number; revenue_minor: number; currency: string }> {
    const result = await client.query(
      `SELECT COUNT(*)::int AS orders,
              COALESCE(SUM(oa.attributed_revenue_minor), 0)::bigint AS revenue_minor,
              COALESCE(MAX(oa.currency), 'CNY') AS currency
         FROM media_order_attribution oa
        WHERE oa.tenant_id = $1
          AND oa.model = $6
          AND ($2::timestamptz IS NULL OR oa.computed_at >= $2::timestamptz)
          AND ($3::timestamptz IS NULL OR oa.computed_at < $3::timestamptz)
          AND ($4::char(26) IS NULL OR EXISTS (
                SELECT 1 FROM media_attribution_touch t
                 WHERE t.id = ${LAST_TOUCH_TOUCH_ID} AND t.tenant_id = oa.tenant_id
                   AND t.channel_account_id = $4::char(26)))
          AND ($5::char(26) IS NULL OR EXISTS (
                SELECT 1 FROM media_attribution_touch t
                 WHERE t.id = ${LAST_TOUCH_TOUCH_ID} AND t.tenant_id = oa.tenant_id
                   AND t.asset_id = $5::char(26)))`,
      [
        tenantId,
        from ? iso(from) : null,
        to ? iso(to) : null,
        filters.channelAccountId,
        filters.assetId,
        PRIMARY_ATTRIBUTION_MODEL,
      ],
    );
    const row = result.rows[0] ?? {};
    return {
      orders: toSafeNumber(row.orders),
      revenue_minor: toSafeNumber(row.revenue_minor),
      currency: String(row.currency ?? 'CNY'),
    };
  }

  async loadDistributionSummary(
    client: PoolClient,
    tenantId: string,
    from: Date | null,
    to: Date | null,
  ): Promise<{
    total: number;
    succeeded: number;
    failed: number;
    failed_only: number;
    dead_letter: number;
    cancelled: number;
    in_flight: number;
    success_rate: number;
    failure_rate: number;
  }> {
    const result = await client.query(
      `SELECT COUNT(*)::int AS total,
              COUNT(*) FILTER (WHERE status = 'SUCCEEDED')::int AS succeeded,
              COUNT(*) FILTER (WHERE status IN ('FAILED', 'DEAD_LETTER'))::int AS failed,
              COUNT(*) FILTER (WHERE status = 'FAILED')::int AS failed_only,
              COUNT(*) FILTER (WHERE status = 'DEAD_LETTER')::int AS dead_letter,
              COUNT(*) FILTER (WHERE status = 'CANCELLED')::int AS cancelled,
              COUNT(*) FILTER (WHERE status IN ('DRAFT', 'QUEUED', 'PROCESSING', 'RETRY_WAIT'))::int AS in_flight
         FROM media_distribution
        WHERE tenant_id = $1
          AND ($2::timestamptz IS NULL OR created_at >= $2::timestamptz)
          AND ($3::timestamptz IS NULL OR created_at < $3::timestamptz)`,
      [tenantId, from ? iso(from) : null, to ? iso(to) : null],
    );
    const row = result.rows[0] ?? {};
    const counts = {
      total: toSafeNumber(row.total),
      succeeded: toSafeNumber(row.succeeded),
      failed: toSafeNumber(row.failed),
      failed_only: toSafeNumber(row.failed_only),
      dead_letter: toSafeNumber(row.dead_letter),
      cancelled: toSafeNumber(row.cancelled),
      in_flight: toSafeNumber(row.in_flight),
    };
    return { ...counts, ...computeDistributionRates(counts) };
  }

  async loadChannelSummary(
    client: PoolClient,
    tenantId: string,
  ): Promise<{ total: number; connected: number; attention: number }> {
    const result = await client.query(
      `SELECT COUNT(*)::int AS total,
              COUNT(*) FILTER (WHERE status = 'CONNECTED')::int AS connected,
              COUNT(*) FILTER (WHERE status IN ('AUTH_EXPIRED', 'INSUFFICIENT_SCOPE', 'ERROR'))::int AS attention
         FROM media_channel_account
        WHERE tenant_id = $1 AND deleted_at IS NULL`,
      [tenantId],
    );
    const row = result.rows[0] ?? {};
    return {
      total: toSafeNumber(row.total),
      connected: toSafeNumber(row.connected),
      attention: toSafeNumber(row.attention),
    };
  }

  async loadContentSummary(
    client: PoolClient,
    tenantId: string,
  ): Promise<{ assets: number; clean_assets: number; pending_scan: number; scan_blocked: number }> {
    const result = await client.query(
      `SELECT COUNT(*)::int AS assets,
              COUNT(*) FILTER (WHERE v.scan_status = 'CLEAN')::int AS clean_assets,
              COUNT(*) FILTER (WHERE v.scan_status IN ('UPLOADED', 'PENDING_SCAN', 'SCANNING'))::int AS pending_scan,
              COUNT(*) FILTER (WHERE v.scan_status IN ('INFECTED', 'SCAN_FAILED', 'QUARANTINED'))::int AS scan_blocked
         FROM media_asset a
         LEFT JOIN media_asset_version v
           ON v.asset_id = a.id AND v.version_no = a.current_version
        WHERE a.tenant_id = $1 AND a.status IN ('DRAFT', 'ACTIVE')`,
      [tenantId],
    );
    const row = result.rows[0] ?? {};
    return {
      assets: toSafeNumber(row.assets),
      clean_assets: toSafeNumber(row.clean_assets),
      pending_scan: toSafeNumber(row.pending_scan),
      scan_blocked: toSafeNumber(row.scan_blocked),
    };
  }

  async loadLeadTotals(
    client: PoolClient,
    tenantId: string,
  ): Promise<{ total: number; new: number; converted: number }> {
    const result = await client.query(
      `SELECT COUNT(*)::int AS total,
              COUNT(*) FILTER (WHERE status = 'NEW')::int AS new,
              COUNT(*) FILTER (WHERE status = 'CONVERTED')::int AS converted
         FROM media_lead
        WHERE tenant_id = $1 AND deleted_at IS NULL`,
      [tenantId],
    );
    const row = result.rows[0] ?? {};
    return {
      total: toSafeNumber(row.total),
      new: toSafeNumber(row.new),
      converted: toSafeNumber(row.converted),
    };
  }

  async loadOpenInsightCount(client: PoolClient, tenantId: string): Promise<number> {
    const result = await client.query<{ total: number }>(
      `SELECT COUNT(*)::int AS total FROM media_growth_insight WHERE tenant_id = $1 AND status = 'OPEN'`,
      [tenantId],
    );
    return toSafeNumber(result.rows[0]?.total);
  }

  async loadUsageCounts(client: PoolClient, tenantId: string, now: Date): Promise<{
    assets: number;
    asset_versions: number;
    distributions_month: number;
    leads: number;
    channel_accounts: number;
    campaigns: number;
  }> {
    const monthStart = utcMonthStart(now);
    const result = await client.query(
      `SELECT (SELECT COUNT(*) FROM media_asset WHERE tenant_id = $1 AND status <> 'DELETED')::int AS assets,
              (SELECT COUNT(*) FROM media_asset_version WHERE tenant_id = $1)::int AS asset_versions,
              (SELECT COUNT(*) FROM media_distribution WHERE tenant_id = $1 AND created_at >= $2::timestamptz)::int AS distributions_month,
              (SELECT COUNT(*) FROM media_lead WHERE tenant_id = $1 AND deleted_at IS NULL)::int AS leads,
              (SELECT COUNT(*) FROM media_channel_account WHERE tenant_id = $1 AND deleted_at IS NULL)::int AS channel_accounts,
              (SELECT COUNT(*) FROM media_campaign WHERE tenant_id = $1)::int AS campaigns`,
      [tenantId, iso(monthStart)],
    );
    const row = result.rows[0] ?? {};
    return {
      assets: toSafeNumber(row.assets),
      asset_versions: toSafeNumber(row.asset_versions),
      distributions_month: toSafeNumber(row.distributions_month),
      leads: toSafeNumber(row.leads),
      channel_accounts: toSafeNumber(row.channel_accounts),
      campaigns: toSafeNumber(row.campaigns),
    };
  }

  /**
   * Dense, zero-filled per-day trend for `dayKeys` (UTC). Starts are derived
   * from the first day key; every source is aggregated into one 'ALL' row/day.
   */
  async loadDailyTrend(
    client: PoolClient,
    tenantId: string,
    dayKeys: readonly string[],
    filters: AnalyticsFilters,
  ): Promise<TrendPoint[]> {
    if (dayKeys.length === 0) return [];
    const firstDay = parseUtcDayKey(dayKeys[0]);
    if (!firstDay) return [];
    const from = firstDay;
    const to = new Date(firstDay.getTime() + dayKeys.length * DAY_MS);

    const eventRows = await client.query(
      `SELECT to_char((occurred_at AT TIME ZONE 'UTC')::date, 'YYYY-MM-DD') AS day,
              COUNT(*) FILTER (WHERE event_type = 'IMPRESSION')::int AS impressions,
              COUNT(*) FILTER (WHERE event_type = 'CLICK')::int AS clicks,
              COUNT(*) FILTER (WHERE event_type = 'VISIT')::int AS visits
         FROM media_traffic_event
        WHERE tenant_id = $1 AND occurred_at >= $2::timestamptz AND occurred_at < $3::timestamptz
          AND ($4::char(26) IS NULL OR channel_account_id = $4::char(26))
          AND ($5::char(26) IS NULL OR asset_id = $5::char(26))
        GROUP BY 1`,
      [tenantId, iso(from), iso(to), filters.channelAccountId, filters.assetId],
    );
    const leadRows = await client.query(
      `SELECT to_char((first_seen_at AT TIME ZONE 'UTC')::date, 'YYYY-MM-DD') AS day,
              COUNT(*)::int AS leads
         FROM media_lead
        WHERE tenant_id = $1 AND deleted_at IS NULL
          AND first_seen_at >= $2::timestamptz AND first_seen_at < $3::timestamptz
          AND ($4::char(26) IS NULL OR source_channel_account_id = $4::char(26))
          AND ($5::char(26) IS NULL OR source_asset_id = $5::char(26))
        GROUP BY 1`,
      [tenantId, iso(from), iso(to), filters.channelAccountId, filters.assetId],
    );
    const orderRows = await client.query(
      `SELECT to_char((oa.computed_at AT TIME ZONE 'UTC')::date, 'YYYY-MM-DD') AS day,
              COUNT(*)::int AS orders,
              COALESCE(SUM(oa.attributed_revenue_minor), 0)::bigint AS revenue_minor
         FROM media_order_attribution oa
        WHERE oa.tenant_id = $1 AND oa.model = $6
          AND oa.computed_at >= $2::timestamptz AND oa.computed_at < $3::timestamptz
          AND ($4::char(26) IS NULL OR EXISTS (
                SELECT 1 FROM media_attribution_touch t
                 WHERE t.id = ${LAST_TOUCH_TOUCH_ID} AND t.tenant_id = oa.tenant_id
                   AND t.channel_account_id = $4::char(26)))
          AND ($5::char(26) IS NULL OR EXISTS (
                SELECT 1 FROM media_attribution_touch t
                 WHERE t.id = ${LAST_TOUCH_TOUCH_ID} AND t.tenant_id = oa.tenant_id
                   AND t.asset_id = $5::char(26)))
        GROUP BY 1`,
      [tenantId, iso(from), iso(to), filters.channelAccountId, filters.assetId, PRIMARY_ATTRIBUTION_MODEL],
    );

    return buildDailyTrend(
      dayKeys,
      eventRows.rows.map((row) => ({
        day: String(row.day),
        impressions: toSafeNumber(row.impressions),
        clicks: toSafeNumber(row.clicks),
        visits: toSafeNumber(row.visits),
      })),
      leadRows.rows.map((row) => ({ day: String(row.day), leads: toSafeNumber(row.leads) })),
      orderRows.rows.map((row) => ({
        day: String(row.day),
        orders: toSafeNumber(row.orders),
        revenue_minor: toSafeNumber(row.revenue_minor),
      })),
    );
  }

  /* ====================================================================== */
  /* Home overview + usage                                                   */
  /* ====================================================================== */

  async homeOverview(actor: MediaActor, now: Date = new Date()): Promise<{ overview: Record<string, unknown> }> {
    return this.repo.readTenant(actor, async (client) => {
      const tenantId = actor.tenantId;
      const bySource = await this.loadTrafficBySource(client, tenantId, null, null, {
        channelAccountId: null,
        assetId: null,
      });
      const traffic = sumTraffic(bySource);
      const distributions = await this.loadDistributionSummary(client, tenantId, null, null);
      const channels = await this.loadChannelSummary(client, tenantId);
      const content = await this.loadContentSummary(client, tenantId);
      const leads = await this.loadLeadTotals(client, tenantId);
      const attribution = await this.loadAttributionSummary(client, tenantId, null, null, {
        channelAccountId: null,
        assetId: null,
      });
      const insightsOpen = await this.loadOpenInsightCount(client, tenantId);
      const usageCounts = await this.loadUsageCounts(client, tenantId, now);
      const trendStart = addUtcDays(utcDayStart(now), -13);
      const trends = await this.loadDailyTrend(client, tenantId, listUtcDayKeys(trendStart, 14), {
        channelAccountId: null,
        assetId: null,
      });
      const todos = buildTodos({
        failed_distributions: distributions.failed_only,
        dead_letter_distributions: distributions.dead_letter,
        channels_attention: channels.attention,
        assets_scan_blocked: content.scan_blocked,
        assets_pending_scan: content.pending_scan,
        insights_open: insightsOpen,
      });
      return {
        overview: {
          generated_at: iso(now),
          traffic: {
            impressions: traffic.impressions,
            clicks: traffic.clicks,
            visits: traffic.visits,
            by_source: bySource,
          },
          distributions: {
            total: distributions.total,
            succeeded: distributions.succeeded,
            failed: distributions.failed,
            cancelled: distributions.cancelled,
            in_flight: distributions.in_flight,
            success_rate: distributions.success_rate,
            failure_rate: distributions.failure_rate,
          },
          channels,
          content: {
            assets: content.assets,
            clean_assets: content.clean_assets,
            pending_scan: content.pending_scan,
            scan_blocked: content.scan_blocked,
          },
          leads,
          attribution: {
            model: PRIMARY_ATTRIBUTION_MODEL,
            orders: attribution.orders,
            revenue_minor: attribution.revenue_minor,
            currency: attribution.currency,
          },
          trends,
          todos,
          insights_open: insightsOpen,
          usage: buildUsageView(usageCounts),
        },
      };
    });
  }

  async getUsage(actor: MediaActor, now: Date = new Date()): Promise<{ usage: UsageView }> {
    return this.repo.readTenant(actor, async (client) => {
      const counts = await this.loadUsageCounts(client, actor.tenantId, now);
      return { usage: buildUsageView(counts) };
    });
  }

  /* ====================================================================== */
  /* Analytics endpoints (read-only; always computed from raw tables)        */
  /* ====================================================================== */

  /**
   * Analytics time window:
   *   - from + to (ISO 8601) MUST be supplied together; one alone -> 400
   *   - days and from/to together -> 400 (ambiguous request)
   *   - otherwise days (7/14/30, default 14) resolves the UTC day window as before
   */
  private resolveWindow(query: { days?: number; from?: string; to?: string }, now: Date): AnalyticsWindow {
    const hasFrom = typeof query.from === 'string' && query.from.length > 0;
    const hasTo = typeof query.to === 'string' && query.to.length > 0;
    if (hasFrom !== hasTo) {
      throw mediaError.invalidInput('from and to must be provided together');
    }
    if (hasFrom && hasTo) {
      if (query.days !== undefined && query.days !== null) {
        throw mediaError.invalidInput('Use either days or from/to, not both');
      }
      const from = new Date(query.from as string);
      const to = new Date(query.to as string);
      if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime())) {
        throw mediaError.invalidInput('from/to must be ISO 8601 timestamps');
      }
      if (to.getTime() <= from.getTime()) throw mediaError.invalidInput('to must be after from');
      const days = Math.max(1, Math.min(366, Math.ceil((to.getTime() - from.getTime()) / DAY_MS)));
      const dayKeys: string[] = [];
      for (let cursor = utcDayStart(from); cursor.getTime() < to.getTime() && dayKeys.length < 400; cursor = addUtcDays(cursor, 1)) {
        dayKeys.push(utcDayKey(cursor));
      }
      return { days, from, to, dayKeys };
    }
    const days = query.days ?? 14;
    return resolveAnalyticsWindow(days, now);
  }

  /**
   * Event de-duplication summary. The de-duplication key is the stable
   * idempotency key stored in media_traffic_event.metadata->>'event_idempotency_key'
   * (falling back to the row id for rows written before the key existed).
   */
  private async loadDedupSummary(
    client: PoolClient,
    tenantId: string,
    from: Date,
    to: Date,
  ): Promise<{ raw_events: number; deduplicated_events: number; dedup_key: string }> {
    const result = await client.query(
      `SELECT COUNT(*)::int AS raw_events,
              COUNT(DISTINCT COALESCE(metadata->>'event_idempotency_key', id))::int AS distinct_events
         FROM media_traffic_event
        WHERE tenant_id = $1 AND occurred_at >= $2::timestamptz AND occurred_at < $3::timestamptz`,
      [tenantId, from.toISOString(), to.toISOString()],
    );
    const raw = toSafeNumber(result.rows[0]?.raw_events);
    const distinct = toSafeNumber(result.rows[0]?.distinct_events);
    return {
      raw_events: raw,
      deduplicated_events: Math.max(0, raw - distinct),
      dedup_key: 'metadata.event_idempotency_key',
    };
  }

  async analyticsOverview(
    actor: MediaActor,
    query: AnalyticsOverviewQueryDto,
    now: Date = new Date(),
  ): Promise<Record<string, unknown>> {
    const filters: AnalyticsFilters = {
      channelAccountId: query.channel_account_id ?? null,
      assetId: query.asset_id ?? null,
    };
    // from/to (paired) or days — the SAME resolver as the other analytics endpoints.
    const win = this.resolveWindow(query, now);
    const days = win.days;
    return this.repo.readTenant(actor, async (client) => {
      const tenantId = actor.tenantId;
      const bySource = await this.loadTrafficBySource(client, tenantId, win.from, win.to, filters);
      const traffic = sumTraffic(bySource);
      const leads = await this.loadLeadCount(client, tenantId, win.from, win.to, filters);
      const attribution = await this.loadAttributionSummary(client, tenantId, win.from, win.to, filters);
      const distributions = await this.loadDistributionSummary(client, tenantId, win.from, win.to);
      const daily = await this.loadDailyTrend(client, tenantId, win.dayKeys, filters);
      return {
        window: { days, from: iso(win.from), to: iso(win.to), timezone: 'UTC' },
        ...(await this.loadDedupSummary(client, actor.tenantId, win.from, win.to)),
        totals: {
          impressions: traffic.impressions,
          clicks: traffic.clicks,
          visits: traffic.visits,
          leads,
          orders: attribution.orders,
          revenue_minor: attribution.revenue_minor,
          currency: attribution.currency,
        },
        rates: {
          ctr: safeRatio(traffic.clicks, traffic.impressions),
          visit_rate: safeRatio(traffic.visits, traffic.clicks),
          lead_rate: safeRatio(leads, traffic.visits),
          conversion_rate: safeRatio(attribution.orders, traffic.visits),
        },
        by_source: bySource,
        daily,
        distributions: {
          total: distributions.total,
          succeeded: distributions.succeeded,
          failed: distributions.failed,
          cancelled: distributions.cancelled,
          in_flight: distributions.in_flight,
          success_rate: distributions.success_rate,
          failure_rate: distributions.failure_rate,
        },
        attribution_model: PRIMARY_ATTRIBUTION_MODEL,
      };
    });
  }

  async analyticsChannels(
    actor: MediaActor,
    query: AnalyticsRangeQueryDto,
    now: Date = new Date(),
  ): Promise<Record<string, unknown>> {
    const win = this.resolveWindow(query, now);
    const days = win.days;
    return this.repo.readTenant(actor, async (client) => {
      const result = await client.query(
        `WITH ev AS (
           SELECT channel_account_id,
                  COUNT(*) FILTER (WHERE event_type = 'IMPRESSION')::int AS impressions,
                  COUNT(*) FILTER (WHERE event_type = 'CLICK')::int AS clicks,
                  COUNT(*) FILTER (WHERE event_type = 'VISIT')::int AS visits
             FROM media_traffic_event
            WHERE tenant_id = $1 AND channel_account_id IS NOT NULL
              AND occurred_at >= $2::timestamptz AND occurred_at < $3::timestamptz
            GROUP BY channel_account_id
         ), ld AS (
           SELECT source_channel_account_id AS channel_account_id, COUNT(*)::int AS leads
             FROM media_lead
            WHERE tenant_id = $1 AND deleted_at IS NULL AND source_channel_account_id IS NOT NULL
              AND first_seen_at >= $2::timestamptz AND first_seen_at < $3::timestamptz
            GROUP BY source_channel_account_id
         ), att AS (
           SELECT t.channel_account_id,
                  COUNT(*)::int AS orders,
                  COALESCE(SUM(oa.attributed_revenue_minor), 0)::bigint AS revenue_minor,
                  COALESCE(MAX(oa.currency), 'CNY') AS currency
             FROM media_order_attribution oa
             JOIN media_attribution_touch t
               ON t.id = ${LAST_TOUCH_TOUCH_ID} AND t.tenant_id = oa.tenant_id
            WHERE oa.tenant_id = $1 AND oa.model = $4
              AND oa.computed_at >= $2::timestamptz AND oa.computed_at < $3::timestamptz
              AND t.channel_account_id IS NOT NULL
            GROUP BY t.channel_account_id
         )
         SELECT c.id AS channel_account_id, c.display_name, c.provider_code, c.status,
                COALESCE(ev.impressions, 0)::int AS impressions,
                COALESCE(ev.clicks, 0)::int AS clicks,
                COALESCE(ev.visits, 0)::int AS visits,
                COALESCE(ld.leads, 0)::int AS leads,
                COALESCE(att.orders, 0)::int AS orders,
                COALESCE(att.revenue_minor, 0)::bigint AS revenue_minor,
                COALESCE(att.currency, 'CNY') AS currency
           FROM media_channel_account c
           LEFT JOIN ev ON ev.channel_account_id = c.id
           LEFT JOIN ld ON ld.channel_account_id = c.id
           LEFT JOIN att ON att.channel_account_id = c.id
          WHERE c.tenant_id = $1 AND c.deleted_at IS NULL
          ORDER BY COALESCE(ev.visits, 0) DESC, c.created_at DESC`,
        [actor.tenantId, iso(win.from), iso(win.to), PRIMARY_ATTRIBUTION_MODEL],
      );
      return {
        window: { days, from: iso(win.from), to: iso(win.to), timezone: 'UTC' },
        ...(await this.loadDedupSummary(client, actor.tenantId, win.from, win.to)),
        attribution_model: PRIMARY_ATTRIBUTION_MODEL,
        items: result.rows.map((row) => {
          const impressions = toSafeNumber(row.impressions);
          const clicks = toSafeNumber(row.clicks);
          const visits = toSafeNumber(row.visits);
          const leads = toSafeNumber(row.leads);
          const orders = toSafeNumber(row.orders);
          return {
            channel_account_id: row.channel_account_id,
            display_name: row.display_name,
            provider_code: row.provider_code,
            status: row.status,
            impressions,
            clicks,
            visits,
            leads,
            orders,
            revenue_minor: toSafeNumber(row.revenue_minor),
            currency: String(row.currency ?? 'CNY'),
            ctr: safeRatio(clicks, impressions),
            lead_rate: safeRatio(leads, visits),
            conversion_rate: safeRatio(orders, visits),
          };
        }),
      };
    });
  }

  async analyticsContent(
    actor: MediaActor,
    query: AnalyticsRangeQueryDto,
    now: Date = new Date(),
  ): Promise<Record<string, unknown>> {
    const win = this.resolveWindow(query, now);
    const days = win.days;
    return this.repo.readTenant(actor, async (client) => {
      const result = await client.query(
        `WITH ev AS (
           SELECT asset_id,
                  COUNT(*) FILTER (WHERE event_type = 'IMPRESSION')::int AS impressions,
                  COUNT(*) FILTER (WHERE event_type = 'CLICK')::int AS clicks,
                  COUNT(*) FILTER (WHERE event_type = 'VISIT')::int AS visits
             FROM media_traffic_event
            WHERE tenant_id = $1 AND asset_id IS NOT NULL
              AND occurred_at >= $2::timestamptz AND occurred_at < $3::timestamptz
            GROUP BY asset_id
         ), att AS (
           SELECT t.asset_id,
                  COUNT(*)::int AS orders,
                  COALESCE(SUM(oa.attributed_revenue_minor), 0)::bigint AS revenue_minor
             FROM media_order_attribution oa
             JOIN media_attribution_touch t
               ON t.id = ${LAST_TOUCH_TOUCH_ID} AND t.tenant_id = oa.tenant_id
            WHERE oa.tenant_id = $1 AND oa.model = $4
              AND oa.computed_at >= $2::timestamptz AND oa.computed_at < $3::timestamptz
              AND t.asset_id IS NOT NULL
            GROUP BY t.asset_id
         ), dist AS (
           SELECT asset_id,
                  COUNT(*)::int AS total,
                  COUNT(*) FILTER (WHERE status = 'SUCCEEDED')::int AS succeeded,
                  COUNT(*) FILTER (WHERE status IN ('FAILED', 'DEAD_LETTER'))::int AS failed
             FROM media_distribution
            WHERE tenant_id = $1
              AND created_at >= $2::timestamptz AND created_at < $3::timestamptz
            GROUP BY asset_id
         )
         SELECT a.id AS asset_id, a.title, a.status, a.current_version,
                v.scan_status AS current_scan_status, v.content_type AS content_type,
                COALESCE(ev.impressions, 0)::int AS impressions,
                COALESCE(ev.clicks, 0)::int AS clicks,
                COALESCE(ev.visits, 0)::int AS visits,
                COALESCE(att.orders, 0)::int AS orders,
                COALESCE(att.revenue_minor, 0)::bigint AS revenue_minor,
                COALESCE(dist.total, 0)::int AS distributions_total,
                COALESCE(dist.succeeded, 0)::int AS distributions_succeeded,
                COALESCE(dist.failed, 0)::int AS distributions_failed
           FROM media_asset a
           LEFT JOIN media_asset_version v
             ON v.asset_id = a.id AND v.version_no = a.current_version
           LEFT JOIN ev ON ev.asset_id = a.id
           LEFT JOIN att ON att.asset_id = a.id
           LEFT JOIN dist ON dist.asset_id = a.id
          WHERE a.tenant_id = $1 AND a.status <> 'DELETED'
          ORDER BY COALESCE(ev.clicks, 0) DESC, a.created_at DESC
          LIMIT 200`,
        [actor.tenantId, iso(win.from), iso(win.to), PRIMARY_ATTRIBUTION_MODEL],
      );
      return {
        window: { days, from: iso(win.from), to: iso(win.to), timezone: 'UTC' },
        ...(await this.loadDedupSummary(client, actor.tenantId, win.from, win.to)),
        attribution_model: PRIMARY_ATTRIBUTION_MODEL,
        items: result.rows.map((row) => {
          const impressions = toSafeNumber(row.impressions);
          const clicks = toSafeNumber(row.clicks);
          const visits = toSafeNumber(row.visits);
          const orders = toSafeNumber(row.orders);
          return {
            asset_id: row.asset_id,
            title: row.title,
            status: row.status,
            current_version: toSafeNumber(row.current_version, 1),
            current_scan_status: row.current_scan_status ?? null,
            content_type: row.content_type ?? null,
            impressions,
            clicks,
            visits,
            orders,
            revenue_minor: toSafeNumber(row.revenue_minor),
            distributions_total: toSafeNumber(row.distributions_total),
            distributions_succeeded: toSafeNumber(row.distributions_succeeded),
            distributions_failed: toSafeNumber(row.distributions_failed),
            ctr: safeRatio(clicks, impressions),
            conversion_rate: safeRatio(orders, visits),
          };
        }),
      };
    });
  }

  async analyticsQuality(
    actor: MediaActor,
    query: AnalyticsRangeQueryDto,
    now: Date = new Date(),
  ): Promise<Record<string, unknown>> {
    const win = this.resolveWindow(query, now);
    const days = win.days;
    return this.repo.readTenant(actor, async (client) => {
      const tenantId = actor.tenantId;
      const distributions = await this.loadDistributionSummary(client, tenantId, win.from, win.to);
      const attempts = await client.query(
        `SELECT status, COUNT(*)::int AS count
           FROM media_distribution_attempt
          WHERE tenant_id = $1 AND started_at >= $2::timestamptz AND started_at < $3::timestamptz
          GROUP BY status
          ORDER BY status ASC`,
        [tenantId, iso(win.from), iso(win.to)],
      );
      const errorCodes = await client.query(
        `SELECT error_code, COUNT(*)::int AS count
           FROM media_distribution_attempt
          WHERE tenant_id = $1 AND started_at >= $2::timestamptz AND started_at < $3::timestamptz
            AND error_code IS NOT NULL
          GROUP BY error_code
          ORDER BY count DESC, error_code ASC`,
        [tenantId, iso(win.from), iso(win.to)],
      );
      const bySource = await this.loadTrafficBySource(client, tenantId, win.from, win.to, {
        channelAccountId: null,
        assetId: null,
      });
      const scan = await client.query(
        `SELECT COALESCE(v.scan_status, 'MISSING') AS scan_status, COUNT(*)::int AS count
           FROM media_asset a
           LEFT JOIN media_asset_version v
             ON v.asset_id = a.id AND v.version_no = a.current_version
          WHERE a.tenant_id = $1 AND a.status IN ('DRAFT', 'ACTIVE')
          GROUP BY 1
          ORDER BY 1 ASC`,
        [tenantId],
      );
      return {
        window: { days, from: iso(win.from), to: iso(win.to), timezone: 'UTC' },
        ...(await this.loadDedupSummary(client, actor.tenantId, win.from, win.to)),
        distributions: {
          total: distributions.total,
          succeeded: distributions.succeeded,
          failed: distributions.failed,
          dead_letter: distributions.dead_letter,
          cancelled: distributions.cancelled,
          in_flight: distributions.in_flight,
          success_rate: distributions.success_rate,
          failure_rate: distributions.failure_rate,
        },
        attempts: attempts.rows.map((row) => ({
          status: row.status,
          count: toSafeNumber(row.count),
        })),
        error_codes: errorCodes.rows.map((row) => ({
          error_code: row.error_code,
          count: toSafeNumber(row.count),
        })),
        sources: bySource.map((row) => ({
          source_type: row.source_type as TrafficSourceType | string,
          events: row.impressions + row.clicks + row.visits,
          impressions: row.impressions,
          clicks: row.clicks,
          visits: row.visits,
          mock: row.source_type === 'MOCK_ADAPTER',
        })),
        asset_scan: scan.rows.map((row) => ({
          scan_status: row.scan_status,
          count: toSafeNumber(row.count),
        })),
      };
    });
  }

  async analyticsAnomalies(
    actor: MediaActor,
    query: AnalyticsRangeQueryDto,
    now: Date = new Date(),
  ): Promise<Record<string, unknown>> {
    const win = this.resolveWindow(query, now);
    const days = win.days;
    const baselineDays = 3;
    const keys = listUtcDayKeys(addUtcDays(win.from, -baselineDays), days + baselineDays);
    const queryFrom = addUtcDays(win.from, -baselineDays);
    return this.repo.readTenant(actor, async (client) => {
      const result = await client.query(
        `SELECT to_char((occurred_at AT TIME ZONE 'UTC')::date, 'YYYY-MM-DD') AS day,
                COUNT(*)::int AS visits
           FROM media_traffic_event
          WHERE tenant_id = $1 AND event_type = 'VISIT'
            AND occurred_at >= $2::timestamptz AND occurred_at < $3::timestamptz
          GROUP BY 1`,
        [actor.tenantId, iso(queryFrom), iso(win.to)],
      );
      const visitsByDay = new Map<string, number>();
      for (const row of result.rows) visitsByDay.set(String(row.day), toSafeNumber(row.visits));
      const points = keys.map((day) => ({ day, visits: visitsByDay.get(day) ?? 0 }));
      const items: AnomalyItem[] = detectVisitAnomalies(points, { window: baselineDays, threshold: 0.5 });
      return {
        window: { days, from: iso(win.from), to: iso(win.to), timezone: 'UTC' },
        ...(await this.loadDedupSummary(client, actor.tenantId, win.from, win.to)),
        method: {
          metric: 'visits (traffic events with event_type=VISIT, all sources)',
          baseline: `mean visits of the preceding ${baselineDays} UTC days`,
          threshold: 0.5,
          rule: 'visits < 0.5 * prior_mean',
          caveat: 'simple statistical heuristic; small baselines are noisy',
        },
        items,
      };
    });
  }

  /* ====================================================================== */
  /* Daily rollup (media_analytics_daily)                                    */
  /* ====================================================================== */

  private async upsertDailyRow(
    client: PoolClient,
    ctx: MediaWriteContext,
    row: {
      day: string;
      channel_account_id: string;
      asset_id: string;
      source_type: string;
      impressions: number;
      clicks: number;
      visits: number;
      leads: number;
      orders: number;
      revenue_minor: number;
      currency: string;
    },
    nowIso: string,
  ): Promise<void> {
    await client.query(
      `INSERT INTO media_analytics_daily
         (id, tenant_id, merchant_id, day, channel_account_id, asset_id, source_type, impressions,
          clicks, visits, leads, orders, revenue_minor, currency, created_at, updated_at)
       VALUES ($1,$2,$3,$4::date,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$15)
       ON CONFLICT (tenant_id, day, channel_account_id, asset_id, source_type) DO UPDATE
         SET impressions = EXCLUDED.impressions,
             clicks = EXCLUDED.clicks,
             visits = EXCLUDED.visits,
             leads = EXCLUDED.leads,
             orders = EXCLUDED.orders,
             revenue_minor = EXCLUDED.revenue_minor,
             currency = EXCLUDED.currency,
             updated_at = EXCLUDED.updated_at`,
      [
        newUlid(),
        ctx.tenantId,
        ctx.merchantId,
        row.day,
        row.channel_account_id,
        row.asset_id,
        row.source_type,
        row.impressions,
        row.clicks,
        row.visits,
        row.leads,
        row.orders,
        row.revenue_minor,
        row.currency,
        nowIso,
      ],
    );
  }

  /**
   * Recompute the rollup for one UTC day for the current tenant. Uses
   * '' (empty string) as the "no dimension" sentinel — see the DB model doc.
   * Row buckets: one per (source_type, channel_account_id, asset_id) for traffic
   * events; source_type='LEAD' for captured leads; source_type='ATTRIBUTION'
   * for PRIMARY-model attributed orders/revenue (bucketed by the last-touch
   * credit touch's channel/asset). All writes are idempotent upserts.
   */
  async refreshDailyCore(
    client: PoolClient,
    ctx: MediaWriteContext,
    dayIso: string,
    nowIso: string,
  ): Promise<number> {
    const dayStart = parseUtcDayKey(dayIso);
    if (!dayStart) throw mediaError.invalidInput('day must be a valid YYYY-MM-DD UTC calendar day');
    const fromIso = iso(dayStart);
    const toIso = iso(new Date(dayStart.getTime() + DAY_MS));
    let upserts = 0;

    const events = await client.query(
      `SELECT COALESCE(channel_account_id, '') AS channel_account_id,
              COALESCE(asset_id, '') AS asset_id,
              source_type,
              COUNT(*) FILTER (WHERE event_type = 'IMPRESSION')::int AS impressions,
              COUNT(*) FILTER (WHERE event_type = 'CLICK')::int AS clicks,
              COUNT(*) FILTER (WHERE event_type = 'VISIT')::int AS visits
         FROM media_traffic_event
        WHERE tenant_id = $1 AND occurred_at >= $2::timestamptz AND occurred_at < $3::timestamptz
        GROUP BY 1, 2, 3`,
      [ctx.tenantId, fromIso, toIso],
    );
    for (const row of events.rows) {
      await this.upsertDailyRow(
        client,
        ctx,
        {
          day: dayIso,
          channel_account_id: String(row.channel_account_id),
          asset_id: String(row.asset_id),
          source_type: String(row.source_type),
          impressions: toSafeNumber(row.impressions),
          clicks: toSafeNumber(row.clicks),
          visits: toSafeNumber(row.visits),
          leads: 0,
          orders: 0,
          revenue_minor: 0,
          currency: 'CNY',
        },
        nowIso,
      );
      upserts += 1;
    }

    const leads = await client.query(
      `SELECT COALESCE(source_channel_account_id, '') AS channel_account_id,
              COALESCE(source_asset_id, '') AS asset_id,
              COUNT(*)::int AS leads
         FROM media_lead
        WHERE tenant_id = $1 AND deleted_at IS NULL
          AND first_seen_at >= $2::timestamptz AND first_seen_at < $3::timestamptz
        GROUP BY 1, 2`,
      [ctx.tenantId, fromIso, toIso],
    );
    for (const row of leads.rows) {
      await this.upsertDailyRow(
        client,
        ctx,
        {
          day: dayIso,
          channel_account_id: String(row.channel_account_id),
          asset_id: String(row.asset_id),
          source_type: ROLLUP_LEAD_SOURCE,
          impressions: 0,
          clicks: 0,
          visits: 0,
          leads: toSafeNumber(row.leads),
          orders: 0,
          revenue_minor: 0,
          currency: 'CNY',
        },
        nowIso,
      );
      upserts += 1;
    }

    const attribution = await client.query(
      `SELECT COALESCE(t.channel_account_id, '') AS channel_account_id,
              COALESCE(t.asset_id, '') AS asset_id,
              COUNT(*)::int AS orders,
              COALESCE(SUM(oa.attributed_revenue_minor), 0)::bigint AS revenue_minor,
              COALESCE(MAX(oa.currency), 'CNY') AS currency
         FROM media_order_attribution oa
         LEFT JOIN media_attribution_touch t
           ON t.id = ${LAST_TOUCH_TOUCH_ID} AND t.tenant_id = oa.tenant_id
        WHERE oa.tenant_id = $1 AND oa.model = $4
          AND oa.computed_at >= $2::timestamptz AND oa.computed_at < $3::timestamptz
        GROUP BY 1, 2`,
      [ctx.tenantId, fromIso, toIso, PRIMARY_ATTRIBUTION_MODEL],
    );
    for (const row of attribution.rows) {
      await this.upsertDailyRow(
        client,
        ctx,
        {
          day: dayIso,
          channel_account_id: String(row.channel_account_id),
          asset_id: String(row.asset_id),
          source_type: ROLLUP_ATTRIBUTION_SOURCE,
          impressions: 0,
          clicks: 0,
          visits: 0,
          leads: 0,
          orders: toSafeNumber(row.orders),
          revenue_minor: toSafeNumber(row.revenue_minor),
          currency: String(row.currency ?? 'CNY'),
        },
        nowIso,
      );
      upserts += 1;
    }

    return upserts;
  }

  /**
   * POST /analytics/refresh — recompute the daily rollup for one day or the last
   * N days (default 30, max 90) ending today (UTC). Tenant-scoped write tx.
   */
  async refresh(actor: MediaActor, dto: RefreshAnalyticsDto, now: Date = new Date()): Promise<Record<string, unknown>> {
    let days: string[];
    if (dto.day) {
      if (!parseUtcDayKey(dto.day)) {
        throw mediaError.invalidInput('day must be a valid YYYY-MM-DD UTC calendar day');
      }
      days = [dto.day];
    } else {
      const count = dto.days ?? 30;
      days = listUtcDayKeys(addUtcDays(utcDayStart(now), -(count - 1)), count);
    }
    return this.repo.writeTenant(actor, async (client, ctx) => {
      const nowIso = iso(now);
      let rows = 0;
      for (const day of days) {
        rows += await this.refreshDailyCore(client, ctx, day, nowIso);
      }
      return {
        refreshed_days: days.length,
        from: days[0],
        to: days[days.length - 1],
        rows_upserted: rows,
        refreshed_at: nowIso,
      };
    });
  }

  /**
   * Best-effort rollup refresh for one tenant/day, used by the distribution
   * worker after publishing. Opens its own tenant-scoped transaction (the
   * worker's distribution transaction uses the platform GUC instead). Returns
   * false when the rollup could not be refreshed (never throws to the worker).
   */
  async refreshDailyForTenant(tenantId: string, dayIso: string, now: Date = new Date()): Promise<boolean> {
    try {
      return await this.repo.runInTenant(tenantId, async (client) => {
        const merchantId = await resolveMerchantId(client, tenantId);
        await this.refreshDailyCore(
          client,
          { tenantId, userId: 'system:media-worker', merchantId },
          dayIso,
          iso(now),
        );
        return true;
      });
    } catch {
      return false;
    }
  }

  /* ====================================================================== */
  /* First-party GCOS store visit helper (source_type='GCOS_STORE')          */
  /* ====================================================================== */

  /**
   * Record a first-party store visit. Not exposed over HTTP in this phase; it
   * is the integration hook for the storefront so GCOS_STORE traffic is clearly
   * distinguishable from MOCK_ADAPTER traffic.
   */
  async recordStoreVisitEvent(
    actor: MediaActor,
    input: {
      visitor_ref: string;
      campaign_id?: string | null;
      channel_account_id?: string | null;
      asset_id?: string | null;
      tracking_link_id?: string | null;
      path?: string | null;
      metadata?: Record<string, unknown>;
    },
    now: Date = new Date(),
  ): Promise<{ event_id: string; occurred_at: string }> {
    return this.repo.writeTenant(actor, async (client, ctx) => {
      const eventId = newUlid();
      const metadata = {
        ...(input.metadata ?? {}),
        source: 'gcos_store',
        mock: false,
        ...(input.path ? { path: input.path.slice(0, 300) } : {}),
      };
      const result = await client.query(
        `INSERT INTO media_traffic_event
           (id, tenant_id, merchant_id, event_type, source_type, channel_account_id, asset_id,
            distribution_id, campaign_id, tracking_link_id, visitor_ref, occurred_at, metadata, created_at)
         VALUES ($1,$2,$3,'VISIT','GCOS_STORE',$4,$5,NULL,$6,$7,$8,$9::timestamptz,$10::jsonb,$9::timestamptz)
         RETURNING occurred_at`,
        [
          eventId,
          ctx.tenantId,
          ctx.merchantId,
          input.channel_account_id ?? null,
          input.asset_id ?? null,
          input.campaign_id ?? null,
          input.tracking_link_id ?? null,
          input.visitor_ref,
          iso(now),
          JSON.stringify(metadata),
        ],
      );
      return { event_id: eventId, occurred_at: iso(new Date(result.rows[0].occurred_at)) };
    });
  }
}
