import { Controller, Get, Inject, Injectable, Req, UseGuards } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Pool } from 'pg';
import type { Request } from 'express';
import { ok, newUlid } from '@gcos/shared';
import { PLATFORM_DATABASE_POOL } from '../db/platform-database.module';
import { PlatformGuard, RequirePlatform } from '../platform/platform.guard';
import { withPlatformContext } from './media.repository';

const PLATFORM_MEDIA_PERMISSION = 'platform:ops:media:read';

export interface PlatformMediaEnvelope {
  readonly subdomain: string;
  readonly read_only: true;
  readonly cross_tenant: true;
  readonly tenant_scoped: true;
  readonly items: unknown[];
  readonly not_implemented: boolean;
}

/**
 * Platform-scope READ-ONLY cross-tenant Media monitoring (taskbook §7.10).
 *
 * Trust boundary — stated explicitly:
 *  - Every query runs on the DEDICATED PLATFORM_DATABASE_POOL (platform role, 0066)
 *    inside withPlatformContext(): transaction-local
 *    app.platform_ops_scope='1' + app.platform_actor_id=<platform user id>.
 *    That is the ONLY way the FORCE-RLS tenant policies open up; the pool role
 *    is gcos_app (NOSUPERUSER NOBYPASSRLS) and the merchant-scope controllers
 *    are NOT relaxed in any way.
 *  - Every row returned carries its tenant_id so the operator can attribute it.
 *    No lead contact fields, no credentials, no raw result payloads are exposed.
 *  - Each read writes one ops_audit_entry (actor_scope='PLATFORM') in the SAME
 *    transaction as the read.
 *  - No write route exists on this controller.
 */
@Injectable()
export class PlatformMediaService {
  constructor(@Inject(PLATFORM_DATABASE_POOL) private readonly pool: Pool) {}

  async read(
    actorId: string,
    requestId: string,
    subdomain: string,
    fn: (client: Parameters<Parameters<typeof withPlatformContext>[2]>[0]) => Promise<unknown[]>,
  ): Promise<PlatformMediaEnvelope> {
    return withPlatformContext(this.pool, `platform:${actorId}`.slice(0, 120), async (client) => {
      const items = await fn(client);
      await client.query(
        `INSERT INTO ops_audit_entry
           (id, actor_scope, actor_id, actor_role, action, target, result, request_id, created_at)
         VALUES ($1, 'PLATFORM', $2, 'PLATFORM_OPERATOR', 'PLATFORM_MEDIA_READ', $3, 'success', $4, now())`,
        [newUlid(), actorId, `platform/media/${subdomain}`.slice(0, 120), requestId],
      );
      return {
        subdomain,
        read_only: true as const,
        cross_tenant: true as const,
        tenant_scoped: true as const,
        items,
        not_implemented: items.length === 0,
      };
    });
  }
}

const LIMIT = 200;

@ApiTags('Platform Media (read-only)')
@Controller('platform/media')
@UseGuards(PlatformGuard)
export class PlatformMediaController {
  constructor(private readonly platformMedia: PlatformMediaService) {}

  private actorId(req: Request): string {
    return req.platform?.userId ?? 'unknown-platform-actor';
  }

  private rid(req: Request): string {
    return req.requestId || 'unknown';
  }

  /** Home — cross-tenant Media counters. */
  @Get('overview')
  @RequirePlatform(PLATFORM_MEDIA_PERMISSION)
  async overview(@Req() req: Request): Promise<unknown> {
    const rid = this.rid(req);
    return ok(
      await this.platformMedia.read(this.actorId(req), rid, 'overview', async (client) => {
        const result = await client.query(
          `SELECT t.tenant_id,
                  (SELECT COUNT(*)::int FROM media_channel_account c WHERE c.tenant_id = t.tenant_id AND c.deleted_at IS NULL) AS channels,
                  (SELECT COUNT(*)::int FROM media_channel_account c WHERE c.tenant_id = t.tenant_id AND c.status = 'CONNECTED' AND c.deleted_at IS NULL) AS connected_channels,
                  (SELECT COUNT(*)::int FROM media_asset a WHERE a.tenant_id = t.tenant_id AND a.status <> 'DELETED') AS assets,
                  (SELECT COUNT(*)::int FROM media_distribution d WHERE d.tenant_id = t.tenant_id) AS distributions,
                  (SELECT COUNT(*)::int FROM media_distribution d WHERE d.tenant_id = t.tenant_id AND d.status IN ('QUEUED','PROCESSING','PUBLISHING','RETRY_WAIT')) AS in_flight,
                  (SELECT COUNT(*)::int FROM media_distribution d WHERE d.tenant_id = t.tenant_id AND d.reconciliation_required) AS reconciliation_required,
                  (SELECT COUNT(*)::int FROM media_distribution d WHERE d.tenant_id = t.tenant_id AND d.status = 'DEAD_LETTER') AS dead_letter,
                  (SELECT COUNT(*)::int FROM media_lead l WHERE l.tenant_id = t.tenant_id AND l.deleted_at IS NULL) AS leads,
                  (SELECT COUNT(*)::int FROM media_traffic_event e WHERE e.tenant_id = t.tenant_id) AS traffic_events
             FROM (SELECT DISTINCT tenant_id FROM media_distribution UNION SELECT DISTINCT tenant_id FROM media_channel_account) t
            ORDER BY t.tenant_id
            LIMIT $1`,
          [LIMIT],
        );
        return result.rows;
      }),
      rid,
    );
  }

  @Get('channels')
  @RequirePlatform(PLATFORM_MEDIA_PERMISSION)
  async channels(@Req() req: Request): Promise<unknown> {
    const rid = this.rid(req);
    return ok(
      await this.platformMedia.read(this.actorId(req), rid, 'channels', async (client) => {
        const result = await client.query(
          `SELECT tenant_id, id, provider_code, status, display_name, auth_mode, last_health_at AS last_health_check_at, created_at
             FROM media_channel_account
            WHERE deleted_at IS NULL
            ORDER BY created_at DESC, id DESC
            LIMIT $1`,
          [LIMIT],
        );
        return result.rows;
      }),
      rid,
    );
  }

  @Get('assets')
  @RequirePlatform(PLATFORM_MEDIA_PERMISSION)
  async assets(@Req() req: Request): Promise<unknown> {
    const rid = this.rid(req);
    return ok(
      await this.platformMedia.read(this.actorId(req), rid, 'assets', async (client) => {
        const result = await client.query(
          `SELECT tenant_id, id, title, status, current_version, category, created_at, updated_at
             FROM media_asset
            ORDER BY created_at DESC, id DESC
            LIMIT $1`,
          [LIMIT],
        );
        return result.rows;
      }),
      rid,
    );
  }

  @Get('distributions')
  @RequirePlatform(PLATFORM_MEDIA_PERMISSION)
  async distributions(@Req() req: Request): Promise<unknown> {
    const rid = this.rid(req);
    return ok(
      await this.platformMedia.read(this.actorId(req), rid, 'distributions', async (client) => {
        const result = await client.query(
          `SELECT tenant_id, id, asset_id, channel_account_id, status, attempt_count, max_attempts, generation,
                  reconciliation_required, external_status, error_code, next_attempt_at, created_at, updated_at
             FROM media_distribution
            ORDER BY updated_at DESC, id DESC
            LIMIT $1`,
          [LIMIT],
        );
        return result.rows;
      }),
      rid,
    );
  }

  @Get('analytics')
  @RequirePlatform(PLATFORM_MEDIA_PERMISSION)
  async analytics(@Req() req: Request): Promise<unknown> {
    const rid = this.rid(req);
    return ok(
      await this.platformMedia.read(this.actorId(req), rid, 'analytics', async (client) => {
        const result = await client.query(
          `SELECT tenant_id,
                  COUNT(*) FILTER (WHERE event_type = 'IMPRESSION')::int AS impressions,
                  COUNT(*) FILTER (WHERE event_type = 'CLICK')::int AS clicks,
                  COUNT(*) FILTER (WHERE event_type = 'VISIT')::int AS visits,
                  COUNT(*) FILTER (WHERE source_type = 'MOCK_ADAPTER')::int AS mock_events,
                  COUNT(*)::int AS raw_events,
                  COUNT(DISTINCT COALESCE(metadata->>'event_idempotency_key', id))::int AS distinct_events
             FROM media_traffic_event
            GROUP BY tenant_id
            ORDER BY tenant_id
            LIMIT $1`,
          [LIMIT],
        );
        return result.rows.map((row) => ({
          ...row,
          deduplicated_events: Math.max(0, Number(row.raw_events) - Number(row.distinct_events)),
        }));
      }),
      rid,
    );
  }

  @Get('growth')
  @RequirePlatform(PLATFORM_MEDIA_PERMISSION)
  async growth(@Req() req: Request): Promise<unknown> {
    const rid = this.rid(req);
    return ok(
      await this.platformMedia.read(this.actorId(req), rid, 'growth', async (client) => {
        const result = await client.query(
          `SELECT l.tenant_id,
                  COUNT(*)::int AS leads,
                  COUNT(*) FILTER (WHERE l.status = 'CONVERTED')::int AS converted,
                  (SELECT COUNT(*)::int FROM media_order_attribution o WHERE o.tenant_id = l.tenant_id) AS attributed_orders
             FROM media_lead l
            WHERE l.deleted_at IS NULL
            GROUP BY l.tenant_id
            ORDER BY l.tenant_id
            LIMIT $1`,
          [LIMIT],
        );
        return result.rows;
      }),
      rid,
    );
  }

  @Get('leads')
  @RequirePlatform(PLATFORM_MEDIA_PERMISSION)
  async leads(@Req() req: Request): Promise<unknown> {
    const rid = this.rid(req);
    return ok(
      await this.platformMedia.read(this.actorId(req), rid, 'leads', async (client) => {
        const result = await client.query(
          `SELECT tenant_id,
                  COUNT(*)::int AS leads,
                  COUNT(*) FILTER (WHERE consent_status = 'CONSENTED')::int AS consented,
                  COUNT(*) FILTER (WHERE expired_at IS NOT NULL)::int AS expired,
                  COUNT(*) FILTER (WHERE anonymized_at IS NOT NULL)::int AS anonymized
             FROM media_lead
            WHERE deleted_at IS NULL
            GROUP BY tenant_id
            ORDER BY tenant_id
            LIMIT $1`,
          [LIMIT],
        );
        return result.rows;
      }),
      rid,
    );
  }

  @Get('attribution')
  @RequirePlatform(PLATFORM_MEDIA_PERMISSION)
  async attribution(@Req() req: Request): Promise<unknown> {
    const rid = this.rid(req);
    return ok(
      await this.platformMedia.read(this.actorId(req), rid, 'attribution', async (client) => {
        const result = await client.query(
          `SELECT tenant_id, model,
                  COUNT(*)::int AS orders,
                  COALESCE(SUM(attributed_revenue_minor), 0)::bigint AS attributed_revenue_minor,
                  COALESCE(MAX(currency), 'CNY') AS currency
             FROM media_order_attribution
            GROUP BY tenant_id, model
            ORDER BY tenant_id, model
            LIMIT $1`,
          [LIMIT],
        );
        return result.rows;
      }),
      rid,
    );
  }
}
