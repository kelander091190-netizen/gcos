import { Injectable } from '@nestjs/common';
import { newUlid } from '@gcos/shared';
import type { PoolClient } from 'pg';
import { PRIMARY_ATTRIBUTION_MODEL } from './media.constants';
import { mediaError } from './media.errors';
import { normalizePagination, toSafeNumber, addUtcDays, utcDayStart } from './media.logic';
import { MediaRepository, paginationMeta, type MediaActor, type MediaWriteContext } from './media.repository';
import {
  evaluateGrowthRules,
  growthRuleCatalog,
  type GrowthFinding,
  type GrowthRuleInput,
} from './media-growth.rules';
import type { ListInsightsQueryDto, MediaWindowQueryDto } from './media.dto';
import { buildGrowthFunnel } from './media-reliability.logic';

/**
 * Growth insights: runs the deterministic rule engine (media-growth.rules.ts)
 * over tenant metrics and persists findings idempotently.
 *
 * Dedupe: the partial unique index
 *   media_growth_insight (tenant_id, rule_code, entity_type, entity_id)
 *   WHERE status IN ('OPEN','ACKNOWLEDGED')
 * guarantees at most ONE live insight per rule+entity. Recompute upserts that
 * live row in place (refreshing evidence/metric_snapshot) and creates a new row
 * only when no live insight exists (e.g. after ACTIONED/DISMISSED).
 * No AI, no fabricated data: every number comes from SQL over tenant rows.
 */

const INSIGHT_COLUMNS = `
  id, insight_type, severity, entity_type, entity_id, rule_code, rule_version, title, summary,
  evidence, metric_snapshot, status, action_note, created_at, updated_at`;

export function mapInsight(row: Record<string, unknown>): Record<string, unknown> {
  return {
    id: row.id,
    insight_type: row.insight_type,
    severity: row.severity,
    entity_type: row.entity_type,
    entity_id: row.entity_id,
    rule_code: row.rule_code,
    rule_version: row.rule_version,
    title: row.title,
    summary: row.summary,
    evidence: row.evidence ?? {},
    metric_snapshot: row.metric_snapshot ?? {},
    status: row.status,
    action_note: row.action_note ?? null,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

@Injectable()
export class MediaGrowthService {
  constructor(private readonly repo: MediaRepository) {}

  private async lockInsight(
    client: PoolClient,
    tenantId: string,
    id: string,
  ): Promise<Record<string, unknown>> {
    const result = await client.query(
      `SELECT ${INSIGHT_COLUMNS} FROM media_growth_insight WHERE tenant_id = $1 AND id = $2 FOR UPDATE`,
      [tenantId, id],
    );
    if (result.rowCount === 0) throw mediaError.notFound('Insight');
    return result.rows[0];
  }

  async listInsights(actor: MediaActor, query: ListInsightsQueryDto): Promise<Record<string, unknown>> {
    const { page, pageSize, offset } = normalizePagination(query.page, query.page_size, {
      maxPageSize: 100,
      defaultPageSize: 20,
    });
    return this.repo.readTenant(actor, async (client) => {
      const params: unknown[] = [actor.tenantId];
      const where: string[] = ['tenant_id = $1'];
      if (query.status) {
        params.push(query.status);
        where.push(`status = $${params.length}`);
      }
      if (query.severity) {
        params.push(query.severity);
        where.push(`severity = $${params.length}`);
      }
      if (query.rule_code) {
        params.push(query.rule_code);
        where.push(`rule_code = $${params.length}`);
      }
      const whereSql = where.join(' AND ');
      const totalResult = await client.query<{ total: number }>(
        `SELECT COUNT(*)::int AS total FROM media_growth_insight WHERE ${whereSql}`,
        params,
      );
      const rows = await client.query(
        `SELECT ${INSIGHT_COLUMNS} FROM media_growth_insight
          WHERE ${whereSql}
          ORDER BY created_at DESC, id DESC
          LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
        [...params, pageSize, offset],
      );
      return {
        items: rows.rows.map(mapInsight),
        pagination: paginationMeta(page, pageSize, toSafeNumber(totalResult.rows[0]?.total)),
      };
    });
  }

  /** Collect the rule-engine input snapshot from the database (tenant-scoped client). */
  async collectMetrics(client: PoolClient, tenantId: string, now: Date): Promise<GrowthRuleInput> {
    const todayStart = utcDayStart(now);
    const windowDays = 14;
    const windowFrom = addUtcDays(todayStart, -(windowDays - 1));
    const windowTo = addUtcDays(todayStart, 1);
    const windowFromIso = windowFrom.toISOString();
    const windowToIso = windowTo.toISOString();

    // Completed-day visits for TRAFFIC_DROP: 6 days ending yesterday (today is partial).
    const dailyFrom = addUtcDays(todayStart, -6);
    const dailyToExclusive = todayStart;

    const totalsResult = await client.query(
      `SELECT COUNT(*) FILTER (WHERE event_type = 'IMPRESSION')::int AS impressions,
              COUNT(*) FILTER (WHERE event_type = 'CLICK')::int AS clicks,
              COUNT(*) FILTER (WHERE event_type = 'VISIT')::int AS visits
         FROM media_traffic_event
        WHERE tenant_id = $1 AND occurred_at >= $2 AND occurred_at < $3`,
      [tenantId, windowFromIso, windowToIso],
    );
    const totals = totalsResult.rows[0] ?? {};

    const assetRows = await client.query(
      `SELECT e.asset_id AS asset_id,
              COALESCE(a.title, e.asset_id) AS title,
              COUNT(*) FILTER (WHERE e.event_type = 'IMPRESSION')::int AS impressions,
              COUNT(*) FILTER (WHERE e.event_type = 'CLICK')::int AS clicks
         FROM media_traffic_event e
         LEFT JOIN media_asset a ON a.id = e.asset_id AND a.tenant_id = e.tenant_id
        WHERE e.tenant_id = $1 AND e.asset_id IS NOT NULL
          AND e.occurred_at >= $2 AND e.occurred_at < $3
        GROUP BY e.asset_id, a.title`,
      [tenantId, windowFromIso, windowToIso],
    );

    const channelRows = await client.query(
      `WITH ev AS (
         SELECT channel_account_id, COUNT(*) FILTER (WHERE event_type = 'VISIT')::int AS visits
           FROM media_traffic_event
          WHERE tenant_id = $1 AND channel_account_id IS NOT NULL
            AND occurred_at >= $2 AND occurred_at < $3
          GROUP BY channel_account_id
       ), att AS (
         SELECT t.channel_account_id, COUNT(*)::int AS orders
           FROM media_order_attribution oa
           JOIN media_attribution_touch t
             ON t.id = oa.touch_ids[array_length(oa.touch_ids, 1)] AND t.tenant_id = oa.tenant_id
          WHERE oa.tenant_id = $1 AND oa.model = $4
            AND oa.computed_at >= $2 AND oa.computed_at < $3
            AND t.channel_account_id IS NOT NULL
          GROUP BY t.channel_account_id
       )
       SELECT c.id AS channel_account_id, c.display_name,
              COALESCE(ev.visits, 0)::int AS visits, COALESCE(att.orders, 0)::int AS orders
         FROM media_channel_account c
         LEFT JOIN ev ON ev.channel_account_id = c.id
         LEFT JOIN att ON att.channel_account_id = c.id
        WHERE c.tenant_id = $1 AND c.deleted_at IS NULL`,
      [tenantId, windowFromIso, windowToIso, PRIMARY_ATTRIBUTION_MODEL],
    );

    const dailyRows = await client.query(
      `SELECT to_char((occurred_at AT TIME ZONE 'UTC')::date, 'YYYY-MM-DD') AS day, COUNT(*)::int AS visits
         FROM media_traffic_event
        WHERE tenant_id = $1 AND event_type = 'VISIT' AND occurred_at >= $2 AND occurred_at < $3
        GROUP BY 1`,
      [tenantId, dailyFrom.toISOString(), dailyToExclusive.toISOString()],
    );
    const dailyMap = new Map<string, number>();
    for (const row of dailyRows.rows) dailyMap.set(String(row.day), toSafeNumber(row.visits));
    const dailyVisits: Array<{ day: string; visits: number }> = [];
    for (let i = 0; i < 6; i += 1) {
      const day = addUtcDays(dailyFrom, i).toISOString().slice(0, 10);
      dailyVisits.push({ day, visits: dailyMap.get(day) ?? 0 });
    }

    const sevenDayFrom = addUtcDays(todayStart, -6).toISOString();
    const distResult = await client.query(
      `SELECT COUNT(*)::int AS total,
              COUNT(*) FILTER (WHERE status = 'SUCCEEDED')::int AS succeeded,
              COUNT(*) FILTER (WHERE status = 'FAILED')::int AS failed,
              COUNT(*) FILTER (WHERE status = 'DEAD_LETTER')::int AS dead_letter
         FROM media_distribution
        WHERE tenant_id = $1 AND created_at >= $2 AND created_at < $3`,
      [tenantId, sevenDayFrom, windowToIso],
    );
    const dist = distResult.rows[0] ?? {};

    return {
      tenant_id: tenantId,
      window: {
        from: windowFrom.toISOString(),
        to: windowToIso,
        days: windowDays,
      },
      impressions: toSafeNumber(totals.impressions),
      clicks: toSafeNumber(totals.clicks),
      visits: toSafeNumber(totals.visits),
      assets: assetRows.rows.map((row) => ({
        asset_id: String(row.asset_id),
        title: String(row.title),
        impressions: toSafeNumber(row.impressions),
        clicks: toSafeNumber(row.clicks),
      })),
      channels: channelRows.rows.map((row) => ({
        channel_account_id: String(row.channel_account_id),
        display_name: String(row.display_name),
        visits: toSafeNumber(row.visits),
        orders: toSafeNumber(row.orders),
      })),
      daily_visits: dailyVisits,
      distributions_7d: {
        total: toSafeNumber(dist.total),
        succeeded: toSafeNumber(dist.succeeded),
        failed: toSafeNumber(dist.failed),
        dead_letter: toSafeNumber(dist.dead_letter),
      },
    };
  }

  private async persistFinding(
    client: PoolClient,
    ctx: MediaWriteContext,
    finding: GrowthFinding,
    nowIso: string,
  ): Promise<Record<string, unknown> & { inserted: boolean }> {
    const result = await client.query(
      `INSERT INTO media_growth_insight
         (id, tenant_id, merchant_id, insight_type, severity, entity_type, entity_id, rule_code,
          rule_version, title, summary, evidence, metric_snapshot, status, created_at, updated_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12::jsonb,$13::jsonb,'OPEN',$14,$14)
       ON CONFLICT (tenant_id, rule_code, entity_type, entity_id) WHERE status IN ('OPEN','ACKNOWLEDGED')
       DO UPDATE SET severity = EXCLUDED.severity,
                     title = EXCLUDED.title,
                     summary = EXCLUDED.summary,
                     evidence = EXCLUDED.evidence,
                     metric_snapshot = EXCLUDED.metric_snapshot,
                     rule_version = EXCLUDED.rule_version,
                     updated_at = EXCLUDED.updated_at
       RETURNING ${INSIGHT_COLUMNS}, (xmax = 0) AS inserted`,
      [
        newUlid(),
        ctx.tenantId,
        ctx.merchantId,
        finding.insight_type,
        finding.severity,
        finding.entity_type,
        finding.entity_id,
        finding.rule_code,
        finding.rule_version,
        finding.title,
        finding.summary,
        JSON.stringify(finding.evidence),
        JSON.stringify(finding.metric_snapshot),
        nowIso,
      ],
    );
    const row = result.rows[0];
    return { ...mapInsight(row), inserted: row.inserted === true };
  }

  async recomputeInsights(actor: MediaActor): Promise<Record<string, unknown>> {
    return this.repo.writeTenant(actor, async (client, ctx) => {
      const now = new Date();
      const nowIso = now.toISOString();
      const snapshot = await this.collectMetrics(client, ctx.tenantId, now);
      const findings = evaluateGrowthRules(snapshot);
      const insights: Record<string, unknown>[] = [];
      let created = 0;
      let refreshed = 0;
      for (const finding of findings) {
        const persisted = await this.persistFinding(client, ctx, finding, nowIso);
        if (persisted.inserted) created += 1;
        else refreshed += 1;
        insights.push(persisted);
      }
      return {
        evaluated_at: nowIso,
        rules: growthRuleCatalog(),
        findings: findings.length,
        created,
        refreshed,
        insights,
      };
    });
  }

  async acknowledgeInsight(actor: MediaActor, id: string): Promise<Record<string, unknown>> {
    return this.repo.writeTenant(actor, async (client, ctx) => {
      const row = await this.lockInsight(client, ctx.tenantId, id);
      const status = String(row.status);
      if (status === 'ACKNOWLEDGED') return mapInsight(row);
      if (status !== 'OPEN') {
        throw mediaError.stateConflict(`Insight in status ${status} cannot be acknowledged`);
      }
      const updated = await client.query(
        `UPDATE media_growth_insight SET status = 'ACKNOWLEDGED', updated_at = now()
          WHERE tenant_id = $1 AND id = $2 RETURNING ${INSIGHT_COLUMNS}`,
        [ctx.tenantId, id],
      );
      return mapInsight(updated.rows[0]);
    });
  }

  async actionInsight(actor: MediaActor, id: string, note: string): Promise<Record<string, unknown>> {
    return this.repo.writeTenant(actor, async (client, ctx) => {
      const row = await this.lockInsight(client, ctx.tenantId, id);
      const status = String(row.status);
      if (status !== 'OPEN' && status !== 'ACKNOWLEDGED') {
        throw mediaError.stateConflict(`Insight in status ${status} cannot be actioned`);
      }
      const updated = await client.query(
        `UPDATE media_growth_insight SET status = 'ACTIONED', action_note = $3, updated_at = now()
          WHERE tenant_id = $1 AND id = $2 RETURNING ${INSIGHT_COLUMNS}`,
        [ctx.tenantId, id, note],
      );
      return mapInsight(updated.rows[0]);
    });
  }

  async dismissInsight(actor: MediaActor, id: string, note?: string): Promise<Record<string, unknown>> {
    return this.repo.writeTenant(actor, async (client, ctx) => {
      const row = await this.lockInsight(client, ctx.tenantId, id);
      const status = String(row.status);
      if (status !== 'OPEN' && status !== 'ACKNOWLEDGED') {
        throw mediaError.stateConflict(`Insight in status ${status} cannot be dismissed`);
      }
      const updated = await client.query(
        `UPDATE media_growth_insight SET status = 'DISMISSED', action_note = $3, updated_at = now()
          WHERE tenant_id = $1 AND id = $2 RETURNING ${INSIGHT_COLUMNS}`,
        [ctx.tenantId, id, note ?? null],
      );
      return mapInsight(updated.rows[0]);
    });
  }

  /* -------------------- external funnel + lead sources ------------------ */

  /** from/to MUST be given together; otherwise the last N days (default 14) UTC days are used. */
  private resolveGrowthWindow(query: MediaWindowQueryDto, now: Date): { days: number; from: Date; to: Date } {
    const hasFrom = typeof query.from === 'string' && query.from.length > 0;
    const hasTo = typeof query.to === 'string' && query.to.length > 0;
    if (hasFrom !== hasTo) throw mediaError.invalidInput('from and to must be provided together');
    if (hasFrom && hasTo) {
      const from = new Date(query.from as string);
      const to = new Date(query.to as string);
      if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime())) throw mediaError.invalidInput('from/to must be ISO 8601 timestamps');
      if (to.getTime() <= from.getTime()) throw mediaError.invalidInput('to must be after from');
      return { days: Math.max(1, Math.ceil((to.getTime() - from.getTime()) / 86_400_000)), from, to };
    }
    const days = query.days ?? 14;
    const todayStart = utcDayStart(now);
    const from = addUtcDays(todayStart, -(days - 1));
    const to = addUtcDays(todayStart, 1);
    return { days, from, to };
  }

  /**
   * GET /growth/funnel — 4 external stages IMPRESSION -> CLICK -> LEAD -> CONVERSION.
   * Simulated (MOCK_ADAPTER) traffic is counted SEPARATELY in mock_events and is
   * NEVER mixed into the stages.
   */
  async funnel(
    actor: MediaActor,
    query: MediaWindowQueryDto,
    now: Date = new Date(),
  ): Promise<Record<string, unknown>> {
    const win = this.resolveGrowthWindow(query, now);
    const fromIso = win.from.toISOString();
    const toIso = win.to.toISOString();
    return this.repo.readTenant(actor, async (client) => {
      const traffic = await client.query(
        `SELECT COUNT(*) FILTER (WHERE event_type = 'IMPRESSION' AND COALESCE(metadata->>'adapter', '') <> 'mock')::int AS impressions,
                COUNT(*) FILTER (WHERE event_type = 'CLICK' AND COALESCE(metadata->>'adapter', '') <> 'mock')::int AS clicks,
                COUNT(*) FILTER (WHERE event_type = 'VISIT' AND COALESCE(metadata->>'adapter', '') <> 'mock')::int AS visits,
                COUNT(*) FILTER (WHERE COALESCE(metadata->>'adapter', '') = 'mock')::int AS mock_events
           FROM media_traffic_event
          WHERE tenant_id = $1 AND occurred_at >= $2::timestamptz AND occurred_at < $3::timestamptz`,
        [actor.tenantId, fromIso, toIso],
      );
      const leads = await client.query(
        `SELECT COUNT(*)::int AS total FROM media_lead
          WHERE tenant_id = $1 AND deleted_at IS NULL
            AND created_at >= $2::timestamptz AND created_at < $3::timestamptz`,
        [actor.tenantId, fromIso, toIso],
      );
      const orders = await client.query(
        `SELECT COUNT(*)::int AS total FROM media_order_attribution
          WHERE tenant_id = $1 AND model = $4
            AND created_at >= $2::timestamptz AND created_at < $3::timestamptz`,
        [actor.tenantId, fromIso, toIso, PRIMARY_ATTRIBUTION_MODEL],
      );
      const t = traffic.rows[0] ?? {};
      const impressions = toSafeNumber(t.impressions);
      const clicks = toSafeNumber(t.clicks);
      const leadCount = toSafeNumber(leads.rows[0]?.total);
      const conversions = toSafeNumber(orders.rows[0]?.total);
      return {
        window: { days: win.days, from: fromIso, to: toIso, timezone: 'UTC' },
        stages: buildGrowthFunnel({ impressions, clicks, leads: leadCount, conversions }),
        visits: toSafeNumber(t.visits),
        mock_events: toSafeNumber(t.mock_events),
        simulated_traffic_excluded: true,
        attribution_model: PRIMARY_ATTRIBUTION_MODEL,
      };
    });
  }

  /** GET /growth/lead-sources — leads grouped by their source channel provider. */
  async leadSources(
    actor: MediaActor,
    query: MediaWindowQueryDto,
    now: Date = new Date(),
  ): Promise<Record<string, unknown>> {
    const win = this.resolveGrowthWindow(query, now);
    const fromIso = win.from.toISOString();
    const toIso = win.to.toISOString();
    return this.repo.readTenant(actor, async (client) => {
      const result = await client.query(
        `SELECT COALESCE(p.code, 'UNKNOWN') AS source, COUNT(*)::int AS count
           FROM media_lead l
           LEFT JOIN media_channel_account c
             ON c.id = l.source_channel_account_id AND c.tenant_id = l.tenant_id
           LEFT JOIN media_channel_provider p ON p.code = c.provider_code
          WHERE l.tenant_id = $1 AND l.deleted_at IS NULL
            AND l.created_at >= $2::timestamptz AND l.created_at < $3::timestamptz
          GROUP BY 1
          ORDER BY 2 DESC, 1 ASC
          LIMIT 50`,
        [actor.tenantId, fromIso, toIso],
      );
      const total = result.rows.reduce((sum, row) => sum + toSafeNumber(row.count), 0);
      return {
        window: { days: win.days, from: fromIso, to: toIso, timezone: 'UTC' },
        total,
        sources: result.rows.map((row) => {
          const count = toSafeNumber(row.count);
          return {
            source: String(row.source),
            count,
            share: total > 0 ? Math.round((count / total) * 10000) / 10000 : 0,
          };
        }),
      };
    });
  }
}
