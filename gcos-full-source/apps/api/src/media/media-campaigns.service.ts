import { Injectable } from '@nestjs/common';
import { newUlid } from '@gcos/shared';
import type { PoolClient } from 'pg';
import { PRIMARY_ATTRIBUTION_MODEL, type CampaignStatus } from './media.constants';
import { mediaError } from './media.errors';
import {
  buildTrackingUrl,
  generateTrackingSlug,
  normalizePagination,
  toSafeNumber,
} from './media.logic';
import { MediaRepository, paginationMeta, type MediaActor } from './media.repository';
import { canTransitionCampaign } from './media.constants';
import type {
  CampaignStatusDto,
  CreateCampaignDto,
  CreateTrackingLinkDto,
  ListCampaignsQueryDto,
  ListTrackingLinksQueryDto,
  UpdateCampaignDto,
  UpdateTrackingLinkDto,
} from './media.dto';
import { safeRatio } from './media-analytics.logic';

/**
 * Campaigns + tracking links.
 *
 * Campaign status machine: DRAFT -> ACTIVE|ENDED, ACTIVE -> PAUSED|ENDED,
 * PAUSED -> ACTIVE|ENDED, ENDED -> (terminal). Same-status requests are
 * idempotent no-ops. A tracking link's `slug` is a random 10-char base36 value
 * and `tracking_url` is the relative path `/t/<slug>`; there is NO public
 * redirect controller in this phase (events are ingested internally via
 * POST /media/attribution/ingest).
 */

const CAMPAIGN_COLUMNS = 'id, name, objective, status, starts_at, ends_at, created_by, created_at, updated_at';

const LINK_COLUMNS =
  'id, campaign_id, slug, destination_path, utm_source, utm_medium, utm_campaign, utm_content, channel_account_id, asset_id, created_at, updated_at, expires_at, is_active, click_count, last_click_at';

export function mapCampaign(row: Record<string, unknown>): Record<string, unknown> {
  return {
    id: row.id,
    name: row.name,
    objective: row.objective ?? null,
    status: row.status,
    starts_at: row.starts_at ?? null,
    ends_at: row.ends_at ?? null,
    created_by: row.created_by ?? null,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

export function mapTrackingLink(row: Record<string, unknown>): Record<string, unknown> {
  const slug = String(row.slug);
  return {
    id: row.id,
    campaign_id: row.campaign_id,
    slug,
    tracking_url: buildTrackingUrl(slug),
    destination_path: row.destination_path,
    utm_source: row.utm_source ?? null,
    utm_medium: row.utm_medium ?? null,
    utm_campaign: row.utm_campaign ?? null,
    utm_content: row.utm_content ?? null,
    channel_account_id: row.channel_account_id ?? null,
    asset_id: row.asset_id ?? null,
    created_at: row.created_at,
    updated_at: row.updated_at,
    expires_at: row.expires_at ?? null,
    is_active: row.is_active !== false,
    click_count: toSafeNumber(row.click_count),
    last_click_at: row.last_click_at ?? null,
  };
}

function parseIsoOrNull(value: string | null | undefined): Date | null {
  if (value === null || value === undefined) return null;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

@Injectable()
export class MediaCampaignsService {
  constructor(private readonly repo: MediaRepository) {}

  /* ----------------------------- campaigns ----------------------------- */

  private async loadCampaign(
    client: PoolClient,
    tenantId: string,
    id: string,
  ): Promise<Record<string, unknown>> {
    const result = await client.query(
      `SELECT ${CAMPAIGN_COLUMNS} FROM media_campaign WHERE tenant_id = $1 AND id = $2`,
      [tenantId, id],
    );
    if (result.rowCount === 0) throw mediaError.notFound('Campaign');
    return mapCampaign(result.rows[0]);
  }

  async listCampaigns(actor: MediaActor, query: ListCampaignsQueryDto): Promise<Record<string, unknown>> {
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
      const whereSql = where.join(' AND ');
      const totalResult = await client.query<{ total: number }>(
        `SELECT COUNT(*)::int AS total FROM media_campaign WHERE ${whereSql}`,
        params,
      );
      const rows = await client.query(
        `SELECT ${CAMPAIGN_COLUMNS} FROM media_campaign
          WHERE ${whereSql}
          ORDER BY created_at DESC, id DESC
          LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
        [...params, pageSize, offset],
      );
      return {
        items: rows.rows.map(mapCampaign),
        pagination: paginationMeta(page, pageSize, toSafeNumber(totalResult.rows[0]?.total)),
      };
    });
  }

  async createCampaign(actor: MediaActor, dto: CreateCampaignDto): Promise<Record<string, unknown>> {
    const startsAt = parseIsoOrNull(dto.starts_at);
    const endsAt = parseIsoOrNull(dto.ends_at);
    if ((dto.starts_at && !startsAt) || (dto.ends_at && !endsAt)) {
      throw mediaError.invalidInput('starts_at / ends_at must be ISO 8601 timestamps');
    }
    if (startsAt && endsAt && endsAt.getTime() <= startsAt.getTime()) {
      throw mediaError.invalidInput('ends_at must be after starts_at');
    }
    return this.repo.writeTenant(actor, async (client, ctx) => {
      const id = newUlid();
      await client.query(
        `INSERT INTO media_campaign
           (id, tenant_id, merchant_id, name, objective, status, starts_at, ends_at, created_by, created_at, updated_at)
         VALUES ($1,$2,$3,$4,$5,'DRAFT',$6,$7,$8,now(),now())`,
        [
          id,
          ctx.tenantId,
          ctx.merchantId,
          dto.name,
          dto.objective ?? null,
          startsAt ? startsAt.toISOString() : null,
          endsAt ? endsAt.toISOString() : null,
          ctx.userId,
        ],
      );
      return this.loadCampaign(client, ctx.tenantId, id);
    });
  }

  async getCampaign(actor: MediaActor, id: string): Promise<Record<string, unknown>> {
    return this.repo.readTenant(actor, (client) => this.loadCampaign(client, actor.tenantId, id));
  }

  async updateCampaign(
    actor: MediaActor,
    id: string,
    dto: UpdateCampaignDto,
  ): Promise<Record<string, unknown>> {
    return this.repo.writeTenant(actor, async (client, ctx) => {
      const current = await client.query(
        `SELECT ${CAMPAIGN_COLUMNS} FROM media_campaign WHERE tenant_id = $1 AND id = $2 FOR UPDATE`,
        [ctx.tenantId, id],
      );
      if (current.rowCount === 0) throw mediaError.notFound('Campaign');
      const row = current.rows[0];
      if (String(row.status) === 'ENDED') {
        throw mediaError.stateConflict('Ended campaigns cannot be modified');
      }
      const nextStarts =
        dto.starts_at !== undefined ? parseIsoOrNull(dto.starts_at) : (row.starts_at as Date | null);
      const nextEnds =
        dto.ends_at !== undefined ? parseIsoOrNull(dto.ends_at) : (row.ends_at as Date | null);
      if ((dto.starts_at && !nextStarts) || (dto.ends_at && !nextEnds)) {
        throw mediaError.invalidInput('starts_at / ends_at must be ISO 8601 timestamps');
      }
      if (nextStarts && nextEnds && new Date(nextEnds).getTime() <= new Date(nextStarts).getTime()) {
        throw mediaError.invalidInput('ends_at must be after starts_at');
      }
      const sets: string[] = [];
      const params: unknown[] = [ctx.tenantId, id];
      const push = (column: string, value: unknown): void => {
        params.push(value);
        sets.push(`${column} = $${params.length}`);
      };
      if (dto.name !== undefined) push('name', dto.name);
      if (dto.objective !== undefined) push('objective', dto.objective);
      if (dto.starts_at !== undefined) push('starts_at', nextStarts ? nextStarts.toISOString() : null);
      if (dto.ends_at !== undefined) push('ends_at', nextEnds ? nextEnds.toISOString() : null);
      if (sets.length > 0) {
        await client.query(
          `UPDATE media_campaign SET ${sets.join(', ')}, updated_at = now() WHERE tenant_id = $1 AND id = $2`,
          params,
        );
      }
      return this.loadCampaign(client, ctx.tenantId, id);
    });
  }

  async setCampaignStatus(
    actor: MediaActor,
    id: string,
    dto: CampaignStatusDto,
  ): Promise<Record<string, unknown>> {
    return this.repo.writeTenant(actor, async (client, ctx) => {
      const current = await client.query(
        `SELECT status FROM media_campaign WHERE tenant_id = $1 AND id = $2 FOR UPDATE`,
        [ctx.tenantId, id],
      );
      if (current.rowCount === 0) throw mediaError.notFound('Campaign');
      const from = String(current.rows[0].status) as CampaignStatus;
      const to = dto.status as CampaignStatus;
      if (from === to) return this.loadCampaign(client, ctx.tenantId, id);
      if (!canTransitionCampaign(from, to)) {
        throw mediaError.stateConflict(`Campaign status cannot transition from ${from} to ${to}`);
      }
      await client.query(
        `UPDATE media_campaign SET status = $3, updated_at = now() WHERE tenant_id = $1 AND id = $2`,
        [ctx.tenantId, id, to],
      );
      return this.loadCampaign(client, ctx.tenantId, id);
    });
  }

  async campaignPerformance(actor: MediaActor, id: string): Promise<Record<string, unknown>> {
    return this.repo.readTenant(actor, async (client) => {
      const campaign = await this.loadCampaign(client, actor.tenantId, id);
      const traffic = await client.query(
        `SELECT COUNT(*) FILTER (WHERE event_type = 'IMPRESSION')::int AS impressions,
                COUNT(*) FILTER (WHERE event_type = 'CLICK')::int AS clicks,
                COUNT(*) FILTER (WHERE event_type = 'VISIT')::int AS visits
           FROM media_traffic_event
          WHERE tenant_id = $1 AND campaign_id = $2`,
        [actor.tenantId, id],
      );
      const leads = await client.query(
        `SELECT COUNT(*)::int AS total,
                COUNT(*) FILTER (WHERE status = 'NEW')::int AS new,
                COUNT(*) FILTER (WHERE status = 'CONVERTED')::int AS converted
           FROM media_lead
          WHERE tenant_id = $1 AND source_campaign_id = $2 AND deleted_at IS NULL`,
        [actor.tenantId, id],
      );
      const attribution = await client.query(
        `SELECT COUNT(*)::int AS orders,
                COALESCE(SUM(oa.attributed_revenue_minor), 0)::bigint AS revenue_minor,
                COALESCE(MAX(oa.currency), 'CNY') AS currency
           FROM media_order_attribution oa
           JOIN media_attribution_touch t
             ON t.id = oa.touch_ids[array_length(oa.touch_ids, 1)]
            AND t.tenant_id = oa.tenant_id
          WHERE oa.tenant_id = $1 AND oa.model = $2 AND t.campaign_id = $3`,
        [actor.tenantId, PRIMARY_ATTRIBUTION_MODEL, id],
      );
      const links = await client.query<{ total: number }>(
        `SELECT COUNT(*)::int AS total FROM media_tracking_link WHERE tenant_id = $1 AND campaign_id = $2`,
        [actor.tenantId, id],
      );
      const distributions = await client.query(
        `SELECT COUNT(*)::int AS total, COUNT(*) FILTER (WHERE status = 'SUCCEEDED')::int AS succeeded
           FROM media_distribution WHERE tenant_id = $1 AND campaign_id = $2`,
        [actor.tenantId, id],
      );
      const t = traffic.rows[0];
      const l = leads.rows[0];
      const a = attribution.rows[0];
      const impressions = toSafeNumber(t.impressions);
      const clicks = toSafeNumber(t.clicks);
      return {
        campaign,
        performance: {
          traffic: {
            impressions,
            clicks,
            visits: toSafeNumber(t.visits),
            ctr: safeRatio(clicks, impressions),
          },
          leads: {
            total: toSafeNumber(l.total),
            new: toSafeNumber(l.new),
            converted: toSafeNumber(l.converted),
          },
          attribution: {
            model: PRIMARY_ATTRIBUTION_MODEL,
            orders: toSafeNumber(a.orders),
            revenue_minor: toSafeNumber(a.revenue_minor),
            currency: String(a.currency ?? 'CNY'),
          },
          tracking_links: toSafeNumber(links.rows[0]?.total),
          distributions: {
            total: toSafeNumber(distributions.rows[0]?.total),
            succeeded: toSafeNumber(distributions.rows[0]?.succeeded),
          },
        },
      };
    });
  }

  /* --------------------------- tracking links -------------------------- */

  async listTrackingLinks(
    actor: MediaActor,
    query: ListTrackingLinksQueryDto,
  ): Promise<Record<string, unknown>> {
    const { page, pageSize, offset } = normalizePagination(query.page, query.page_size, {
      maxPageSize: 100,
      defaultPageSize: 20,
    });
    return this.repo.readTenant(actor, async (client) => {
      const params: unknown[] = [actor.tenantId];
      const where: string[] = ['tenant_id = $1'];
      if (query.campaign_id) {
        params.push(query.campaign_id);
        where.push(`campaign_id = $${params.length}`);
      }
      const whereSql = where.join(' AND ');
      const totalResult = await client.query<{ total: number }>(
        `SELECT COUNT(*)::int AS total FROM media_tracking_link WHERE ${whereSql}`,
        params,
      );
      const rows = await client.query(
        `SELECT ${LINK_COLUMNS} FROM media_tracking_link
          WHERE ${whereSql}
          ORDER BY created_at DESC, id DESC
          LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
        [...params, pageSize, offset],
      );
      return {
        items: rows.rows.map(mapTrackingLink),
        pagination: paginationMeta(page, pageSize, toSafeNumber(totalResult.rows[0]?.total)),
      };
    });
  }

  async createTrackingLink(
    actor: MediaActor,
    dto: CreateTrackingLinkDto,
  ): Promise<Record<string, unknown>> {
    return this.repo.writeTenant(actor, async (client, ctx) => {
      const campaign = await client.query(
        `SELECT status FROM media_campaign WHERE tenant_id = $1 AND id = $2`,
        [ctx.tenantId, dto.campaign_id],
      );
      if (campaign.rowCount === 0) throw mediaError.notFound('Campaign');
      if (String(campaign.rows[0].status) === 'ENDED') {
        throw mediaError.stateConflict('Tracking links cannot be created for an ended campaign');
      }
      if (dto.channel_account_id) {
        const channel = await client.query(
          `SELECT 1 FROM media_channel_account
            WHERE tenant_id = $1 AND id = $2 AND deleted_at IS NULL`,
          [ctx.tenantId, dto.channel_account_id],
        );
        if (channel.rowCount === 0) throw mediaError.notFound('Channel account');
      }
      if (dto.asset_id) {
        const asset = await client.query(
          `SELECT 1 FROM media_asset WHERE tenant_id = $1 AND id = $2 AND status <> 'DELETED'`,
          [ctx.tenantId, dto.asset_id],
        );
        if (asset.rowCount === 0) throw mediaError.notFound('Asset');
      }
      const expiresAt = parseIsoOrNull(dto.expires_at);
      if (dto.expires_at !== undefined && dto.expires_at !== null && expiresAt === null) {
        throw mediaError.invalidInput('expires_at must be an ISO 8601 timestamp');
      }
      if (expiresAt !== null && expiresAt.getTime() <= Date.now()) {
        throw mediaError.invalidInput('expires_at must be in the future');
      }
      for (let attempt = 0; attempt < 6; attempt += 1) {
        const slug = generateTrackingSlug();
        const inserted = await client.query(
          `INSERT INTO media_tracking_link
             (id, tenant_id, merchant_id, campaign_id, slug, destination_path, utm_source, utm_medium,
              utm_campaign, utm_content, channel_account_id, asset_id, created_at, updated_at,
              expires_at, is_active, click_count)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,now(),now(),$13,true,0)
           ON CONFLICT (slug) DO NOTHING
           RETURNING ${LINK_COLUMNS}`,
          [
            newUlid(),
            ctx.tenantId,
            ctx.merchantId,
            dto.campaign_id,
            slug,
            dto.destination_path,
            dto.utm_source ?? null,
            dto.utm_medium ?? null,
            dto.utm_campaign ?? null,
            dto.utm_content ?? null,
            dto.channel_account_id ?? null,
            dto.asset_id ?? null,
            expiresAt ? expiresAt.toISOString() : null,
          ],
        );
        if (inserted.rowCount && inserted.rowCount > 0) {
          return mapTrackingLink(inserted.rows[0]);
        }
      }
      throw mediaError.conflict('Could not allocate a unique tracking slug; retry the request');
    });
  }

  /** PATCH /tracking-links/:id — single toggle route for is_active. */
  async updateTrackingLink(
    actor: MediaActor,
    id: string,
    dto: UpdateTrackingLinkDto,
  ): Promise<Record<string, unknown>> {
    return this.repo.writeTenant(actor, async (client, ctx) => {
      const updated = await client.query(
        `UPDATE media_tracking_link
            SET is_active = $3, updated_at = now()
          WHERE tenant_id = $1 AND id = $2
          RETURNING ${LINK_COLUMNS}`,
        [ctx.tenantId, id, dto.is_active],
      );
      if (updated.rowCount === 0) throw mediaError.notFound('Tracking link');
      return mapTrackingLink(updated.rows[0]);
    });
  }
}
