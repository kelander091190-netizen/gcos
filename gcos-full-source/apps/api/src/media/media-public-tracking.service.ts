import { Inject, Injectable } from '@nestjs/common';
import type { Pool } from 'pg';
import { newUlid } from '@gcos/shared';
import { PLATFORM_DATABASE_POOL } from '../db/platform-database.module';
import {
  PUBLIC_DEDUPE_WINDOW_SECONDS,
  PUBLIC_RATE_LIMIT_MAX,
  PUBLIC_RATE_LIMIT_WINDOW_MS,
  PUBLIC_TRACKING_ACTOR,
  PUBLIC_TRACKING_EVENT_TYPE,
  TRAFFIC_EVENT_IDEMPOTENCY_METADATA_KEY,
} from './media.constants';
import { mediaError } from './media.errors';
import { isSafeDestinationPath } from './media.logic';
import { withPlatformContext } from './media.repository';
import { fingerprintClient, resolvePublicRateLimitConfig } from './media-reliability.logic';

const SLUG_RE = /^[0-9a-z]{10}$/;

export interface PublicRedirectResult {
  readonly slug: string;
  readonly destination_path: string;
  readonly deduplicated: boolean;
}

export interface PublicRedirectAudit {
  readonly slug: string;
  readonly result: 'OK' | 'DEDUPLICATED' | 'NOT_FOUND' | 'GONE' | 'UNSAFE_TARGET' | 'RATE_LIMITED';
}

/**
 * Anonymous public tracking redirect (GET /t/:slug).
 *
 * Trust boundary — stated explicitly:
 *  - The caller is anonymous; NO tenant context exists, so the slug lookup runs
 *    on the DEDICATED PLATFORM_DATABASE_POOL (platform role, 0066)
 *    under the platform dual GUC (app.platform_ops_scope='1' +
 *    app.platform_actor_id='system:media-public-redirect') which is the only
 *    way to find a tenant row by a global slug under FORCE RLS. This module
 *    NEVER returns anything derived from that cross-tenant read except the
 *    already-public slug + the validated destination_path.
 *  - Rate limiting and click de-duplication are IN-PROCESS (sliding window).
 *    Multi-instance deployments MUST add a gateway / shared-store limiter; the
 *    response carries X-RateLimit-Scope: in-process so that is observable.
 *  - Raw IP / User-Agent are never persisted or returned: only a salted SHA-256
 *    fingerprint (visitor_ref) is stored on the event / touch row.
 *  - Unknown slug, malformed slug and an unsafe stored destination all produce
 *    the SAME 404; inactive and expired links both produce the SAME 410.
 */
@Injectable()
export class MediaPublicTrackingService {
  private readonly hits = new Map<string, number[]>();
  private readonly lastEventAt = new Map<string, number>();
  private readonly salt = `${process.pid}:${Math.random().toString(36).slice(2)}`;

  constructor(@Inject(PLATFORM_DATABASE_POOL) private readonly pool: Pool) {}

  /** Headers / config exposed to the controller. */
  publicConfig(): { window_ms: number; max: number; dedupe_window_seconds: number; scope: 'in-process' } {
    const cfg = resolvePublicRateLimitConfig();
    return {
      window_ms: cfg.windowMs || PUBLIC_RATE_LIMIT_WINDOW_MS,
      max: cfg.max || PUBLIC_RATE_LIMIT_MAX,
      dedupe_window_seconds: cfg.dedupeWindowSeconds,
      scope: 'in-process',
    };
  }

  /** Sliding-window rate limit keyed by (client fingerprint, slug). */
  private checkRateLimit(key: string, nowMs: number): { allowed: boolean; retryAfterSeconds: number } {
    const cfg = resolvePublicRateLimitConfig();
    const windowMs = cfg.windowMs;
    const max = cfg.max;
    const cutoff = nowMs - windowMs;
    const list = (this.hits.get(key) ?? []).filter((t) => t > cutoff);
    if (list.length >= max) {
      this.hits.set(key, list);
      const retryMs = Math.max(0, list[0] + windowMs - nowMs);
      return { allowed: false, retryAfterSeconds: Math.max(1, Math.ceil(retryMs / 1000)) };
    }
    list.push(nowMs);
    this.hits.set(key, list);
    if (this.hits.size > 50_000) this.hits.clear(); // bounded memory (best effort)
    return { allowed: true, retryAfterSeconds: 0 };
  }

  private async audit(
    client: Pick<Pool, 'query'> | { query: (sql: string, params?: unknown[]) => Promise<unknown> },
    slug: string,
    result: PublicRedirectAudit['result'],
    requestId: string,
    nowIso: string,
  ): Promise<void> {
    try {
      await client.query(
        `INSERT INTO ops_audit_entry
           (id, actor_scope, actor_id, actor_role, action, target, result, request_id, created_at)
         VALUES ($1, 'SYSTEM', $2, 'ANONYMOUS', 'MEDIA_PUBLIC_REDIRECT', $3, $4, $5, $6)`,
        [newUlid(), PUBLIC_TRACKING_ACTOR, slug.slice(0, 32), result, requestId, nowIso],
      );
    } catch {
      // Audit must never break the public redirect path.
    }
  }

  async resolve(
    rawSlug: string,
    clientParts: { ip?: string | null; userAgent?: string | null },
    requestId: string,
    now: Date = new Date(),
  ): Promise<PublicRedirectResult> {
    const slug = String(rawSlug ?? '');
    const nowIso = now.toISOString();
    if (!SLUG_RE.test(slug)) {
      await this.audit(this.pool, 'invalid', 'NOT_FOUND', requestId, nowIso);
      throw mediaError.publicNotFound();
    }

    const fingerprint = fingerprintClient([clientParts.ip, clientParts.userAgent], this.salt);
    const rate = this.checkRateLimit(`${fingerprint}|${slug}`, now.getTime());
    if (!rate.allowed) {
      await this.audit(this.pool, slug, 'RATE_LIMITED', requestId, nowIso);
      throw mediaError.publicRateLimited(rate.retryAfterSeconds);
    }

    return withPlatformContext(this.pool, PUBLIC_TRACKING_ACTOR, async (client) => {
      const found = await client.query(
        `SELECT id, tenant_id, merchant_id, campaign_id, channel_account_id, asset_id, slug,
                destination_path, expires_at, is_active
           FROM media_tracking_link
          WHERE slug = $1
          LIMIT 1`,
        [slug],
      );
      if (!found.rowCount || found.rowCount === 0) {
        await this.audit(client, slug, 'NOT_FOUND', requestId, nowIso);
        throw mediaError.publicNotFound();
      }
      const link = found.rows[0];

      const expired = link.expires_at !== null && link.expires_at !== undefined && new Date(String(link.expires_at)).getTime() <= now.getTime();
      if (link.is_active === false || expired) {
        // Inactive and expired are deliberately indistinguishable.
        await this.audit(client, slug, 'GONE', requestId, nowIso);
        throw mediaError.publicGone();
      }

      if (!isSafeDestinationPath(link.destination_path)) {
        // Fail closed: an unsafe stored target is reported exactly like a missing link.
        await this.audit(client, slug, 'UNSAFE_TARGET', requestId, nowIso);
        throw mediaError.publicNotFound();
      }
      const destinationPath = String(link.destination_path);

      // Atomic click counter increment (every successful visit).
      await client.query(
        `UPDATE media_tracking_link
            SET click_count = click_count + 1, last_click_at = $3::timestamptz
          WHERE tenant_id = $1 AND id = $2`,
        [String(link.tenant_id), String(link.id), nowIso],
      );

      // Click de-duplication: one traffic event + touch per fingerprint per window.
      const dedupeKey = `${slug}|${fingerprint}`;
      const dedupeMs = Math.max(0, resolvePublicRateLimitConfig().dedupeWindowSeconds) * 1000 || PUBLIC_DEDUPE_WINDOW_SECONDS * 1000;
      const last = this.lastEventAt.get(dedupeKey) ?? 0;
      const deduplicated = now.getTime() - last < dedupeMs;
      if (!deduplicated) {
        this.lastEventAt.set(dedupeKey, now.getTime());
        if (this.lastEventAt.size > 50_000) this.lastEventAt.clear();
        const eventId = newUlid();
        const visitorRef = `pub_${fingerprint}`.slice(0, 80);
        const idempotencyKey = `pub:${slug}:${fingerprint}:${Math.floor(now.getTime() / Math.max(1, dedupeMs))}`.slice(0, 120);
        const metadata = JSON.stringify({
          slug,
          source: 'public_redirect',
          [TRAFFIC_EVENT_IDEMPOTENCY_METADATA_KEY]: idempotencyKey,
        });
        await client.query(
          `INSERT INTO media_traffic_event
             (id, tenant_id, merchant_id, event_type, source_type, channel_account_id, asset_id,
              campaign_id, tracking_link_id, visitor_ref, occurred_at, metadata)
           VALUES ($1,$2,$3,$4,'GCOS_STORE',$5,$6,$7,$8,$9,$10::timestamptz,$11::jsonb)`,
          [
            eventId,
            String(link.tenant_id),
            String(link.merchant_id),
            PUBLIC_TRACKING_EVENT_TYPE,
            link.channel_account_id ?? null,
            link.asset_id ?? null,
            link.campaign_id ?? null,
            String(link.id),
            visitorRef,
            nowIso,
            metadata,
          ],
        );
        await client.query(
          `INSERT INTO media_attribution_touch
             (id, tenant_id, merchant_id, visitor_ref, touch_type, channel_account_id, asset_id,
              campaign_id, tracking_link_id, traffic_event_id, occurred_at, is_first_touch)
           VALUES ($1,$2,$3,$4,'CLICK',$5,$6,$7,$8,$9,$10::timestamptz,false)`,
          [
            newUlid(),
            String(link.tenant_id),
            String(link.merchant_id),
            visitorRef,
            link.channel_account_id ?? null,
            link.asset_id ?? null,
            link.campaign_id ?? null,
            String(link.id),
            eventId,
            nowIso,
          ],
        );
      }

      await this.audit(client, slug, deduplicated ? 'DEDUPLICATED' : 'OK', requestId, nowIso);
      return { slug, destination_path: destinationPath, deduplicated };
    });
  }
}
