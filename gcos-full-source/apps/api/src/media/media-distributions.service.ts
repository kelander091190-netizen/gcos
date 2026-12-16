import { Injectable } from '@nestjs/common';
import { newUlid } from '@gcos/shared';
import type { PoolClient } from 'pg';
import { DEFAULT_MAX_ATTEMPTS, type DistributionStatus } from './media.constants';
import type { ChannelCapabilities } from './channel-adapter/channel-adapter.port';
import { MediaDomainError, mediaError } from './media.errors';
import { normalizePagination, resolveIdempotencyKey, toSafeNumber } from './media.logic';
import {
  MediaRepository,
  paginationMeta,
  type MediaActor,
} from './media.repository';
import {
  canCancelDistribution,
  canRetryDistribution,
} from './distribution.logic';
import { normalizeCapabilities } from './media-channels.service';
import type {
  BatchDistributionsDto,
  CreateDistributionDto,
  ListDistributionsQueryDto,
} from './media.dto';

/**
 * Distribution lifecycle (merchant side). The worker (distribution.worker.ts)
 * owns QUEUED/RETRY_WAIT -> PROCESSING -> terminal transitions; this service
 * only creates QUEUED rows and performs the guarded merchant actions
 * (retry / cancel).
 */

const DISTRIBUTION_SELECT = `
  SELECT d.id, d.tenant_id, d.merchant_id, d.asset_id, d.channel_account_id, d.campaign_id, d.idempotency_key,
         d.status, d.caption, d.schedule_at, d.attempt_count, d.max_attempts, d.next_attempt_at,
         d.lease_owner, d.lease_until, d.result, d.error_code, d.error_message, d.request_id,
         d.platform_post_ref, d.created_by, d.created_at, d.updated_at, d.cancelled_at,
         a.title AS asset_title, c.display_name AS channel_display_name, c.provider_code AS provider_code
    FROM media_distribution d
    LEFT JOIN media_asset a ON a.id = d.asset_id
    LEFT JOIN media_channel_account c ON c.id = d.channel_account_id`;

export function mapDistribution(row: Record<string, unknown>): Record<string, unknown> {
  return {
    id: row.id,
    asset_id: row.asset_id,
    asset_title: row.asset_title ?? null,
    channel_account_id: row.channel_account_id,
    channel_display_name: row.channel_display_name ?? null,
    provider_code: row.provider_code ?? null,
    campaign_id: row.campaign_id ?? null,
    idempotency_key: row.idempotency_key,
    status: row.status,
    caption: row.caption ?? null,
    schedule_at: row.schedule_at ?? null,
    attempt_count: toSafeNumber(row.attempt_count),
    max_attempts: toSafeNumber(row.max_attempts, DEFAULT_MAX_ATTEMPTS),
    next_attempt_at: row.next_attempt_at ?? null,
    result: row.result ?? null,
    error_code: row.error_code ?? null,
    error_message: row.error_message ?? null,
    request_id: row.request_id ?? null,
    platform_post_ref: row.platform_post_ref ?? null,
    created_by: row.created_by ?? null,
    created_at: row.created_at,
    updated_at: row.updated_at,
    cancelled_at: row.cancelled_at ?? null,
  };
}

export function mediaKindOf(contentType: string | null | undefined): 'image' | 'video' | 'text' {
  const value = String(contentType ?? '').toLowerCase();
  if (value.startsWith('video/')) return 'video';
  if (value.startsWith('image/')) return 'image';
  return 'text';
}

export interface CreateDistributionOptions {
  requestId: string;
  /** Raw `Idempotency-Key` request header (undefined when the client sent none). */
  headerIdempotencyKey?: string | null;
  now?: Date;
}

export interface CreateDistributionResult {
  distribution: Record<string, unknown>;
  created: boolean;
}

@Injectable()
export class MediaDistributionsService {
  constructor(private readonly repo: MediaRepository) {}

  /* ---------------------------- creation ------------------------------- */

  async create(
    actor: MediaActor,
    dto: CreateDistributionDto,
    options: CreateDistributionOptions,
  ): Promise<CreateDistributionResult> {
    return this.repo.writeTenant(actor, async (client, ctx) => {
      const now = options.now ?? new Date();
      const nowIso = now.toISOString();

      // 1. Asset + current version (scan gate).
      const assetResult = await client.query(
        `SELECT a.id, a.status AS asset_status, a.current_version,
                v.version_no, v.scan_status, v.content_type
           FROM media_asset a
           LEFT JOIN media_asset_version v
             ON v.asset_id = a.id AND v.version_no = a.current_version
          WHERE a.tenant_id = $1 AND a.id = $2`,
        [ctx.tenantId, dto.asset_id],
      );
      if (assetResult.rowCount === 0 || assetResult.rows[0].asset_status === 'DELETED') {
        throw mediaError.notFound('Asset');
      }
      const asset = assetResult.rows[0];
      if (asset.asset_status === 'ARCHIVED') {
        throw mediaError.stateConflict('Archived assets cannot be distributed');
      }
      if (asset.version_no === null || asset.version_no === undefined) {
        throw mediaError.scanNotClean('MISSING');
      }
      if (String(asset.scan_status) !== 'CLEAN') {
        throw mediaError.scanNotClean(String(asset.scan_status));
      }

      // 2. Channel account + provider catalog (enabled, capabilities).
      const channelResult = await client.query(
        `SELECT c.id, c.status, c.deleted_at, c.provider_code, c.display_name,
                p.capabilities, p.enabled AS provider_enabled
           FROM media_channel_account c
           LEFT JOIN media_channel_provider p ON p.code = c.provider_code
          WHERE c.tenant_id = $1 AND c.id = $2`,
        [ctx.tenantId, dto.channel_account_id],
      );
      if (channelResult.rowCount === 0 || channelResult.rows[0].deleted_at) {
        throw mediaError.notFound('Channel account');
      }
      const channel = channelResult.rows[0];
      if (channel.provider_enabled !== true) {
        throw mediaError.channelUnavailable(`Channel provider is not available: ${String(channel.provider_code)}`);
      }
      if (String(channel.status) !== 'CONNECTED') {
        throw mediaError.channelUnavailable(
          `Channel account is not connected (status=${String(channel.status)})`,
        );
      }
      const capabilities: ChannelCapabilities = normalizeCapabilities(channel.capabilities);
      const kind = mediaKindOf(asset.content_type);
      if (capabilities[kind] !== true) {
        throw mediaError.channelUnavailable(`Channel provider does not support ${kind} content`);
      }
      const caption = dto.caption ?? null;
      if (caption !== null && caption.length > capabilities.max_caption) {
        throw mediaError.invalidInput(
          `caption exceeds provider max_caption (${capabilities.max_caption})`,
        );
      }
      const scheduleAt = dto.schedule_at ? new Date(dto.schedule_at) : null;
      if (scheduleAt && Number.isNaN(scheduleAt.getTime())) {
        throw mediaError.invalidInput('schedule_at must be an ISO 8601 timestamp');
      }
      const scheduledInFuture = scheduleAt !== null && scheduleAt.getTime() > now.getTime();
      if (scheduledInFuture && capabilities.schedulable !== true) {
        throw mediaError.channelUnavailable('Channel provider does not support scheduled publishing');
      }

      // 3. Optional campaign.
      if (dto.campaign_id) {
        const campaign = await client.query(
          `SELECT status FROM media_campaign WHERE tenant_id = $1 AND id = $2`,
          [ctx.tenantId, dto.campaign_id],
        );
        if (campaign.rowCount === 0) throw mediaError.notFound('Campaign');
        if (String(campaign.rows[0].status) === 'ENDED') {
          throw mediaError.stateConflict('Ended campaigns cannot receive new distributions');
        }
      }

      // 4. Idempotency key (header > body > generated).
      let idempotencyKey: string;
      try {
        idempotencyKey = resolveIdempotencyKey(options.headerIdempotencyKey, dto.idempotency_key, () =>
          newUlid(),
        );
      } catch (error) {
        const message = error instanceof Error ? error.message : '';
        if (message === 'MEDIA_IDEMPOTENCY_KEY_MISMATCH') {
          throw mediaError.invalidInput('Idempotency-Key header and body idempotency_key must match');
        }
        throw mediaError.invalidInput('idempotency_key must be 8-128 characters of [A-Za-z0-9._:-]');
      }

      const maxAttempts = dto.max_attempts ?? DEFAULT_MAX_ATTEMPTS;
      const fingerprint = {
        asset_id: dto.asset_id,
        channel_account_id: dto.channel_account_id,
        campaign_id: dto.campaign_id ?? null,
        caption: caption ?? '',
        max_attempts: maxAttempts,
        schedule_at: scheduleAt ? scheduleAt.getTime() : null,
      };

      const existingResult = await client.query(
        `${DISTRIBUTION_SELECT} WHERE d.tenant_id = $1 AND d.idempotency_key = $2`,
        [ctx.tenantId, idempotencyKey],
      );
      if (existingResult.rowCount && existingResult.rowCount > 0) {
        const existing = existingResult.rows[0];
        if (!this.sameRequest(existing, fingerprint)) throw mediaError.idempotencyConflict();
        return { distribution: mapDistribution(existing), created: false };
      }

      const nextAttemptAt = scheduledInFuture && scheduleAt ? scheduleAt : now;
      let insertedRows: Record<string, unknown>[] = [];
      try {
        const inserted = await client.query(
          `INSERT INTO media_distribution
             (id, tenant_id, merchant_id, asset_id, channel_account_id, campaign_id, idempotency_key,
              status, caption, schedule_at, attempt_count, max_attempts, next_attempt_at,
              result, error_code, error_message, request_id, platform_post_ref, created_by, created_at, updated_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7,'QUEUED',$8,$9,0,$10,$11,NULL,NULL,NULL,$12,NULL,$13,$14,$14)
           ON CONFLICT (tenant_id, idempotency_key) DO NOTHING
           RETURNING id`,
          [
            newUlid(),
            ctx.tenantId,
            ctx.merchantId,
            dto.asset_id,
            dto.channel_account_id,
            dto.campaign_id ?? null,
            idempotencyKey,
            caption,
            scheduleAt ? scheduleAt.toISOString() : null,
            maxAttempts,
            nextAttemptAt.toISOString(),
            options.requestId,
            ctx.userId,
            nowIso,
          ],
        );
        insertedRows = inserted.rows;
      } catch (error) {
        const code = (error as { code?: unknown } | null)?.code;
        if (code !== '23505') throw error;
      }

      if (insertedRows.length === 0) {
        // Lost an insert race on the same idempotency key: resolve to replay / conflict.
        const raced = await client.query(
          `${DISTRIBUTION_SELECT} WHERE d.tenant_id = $1 AND d.idempotency_key = $2`,
          [ctx.tenantId, idempotencyKey],
        );
        if (raced.rowCount === 0) throw mediaError.conflict('Distribution idempotency conflict');
        if (!this.sameRequest(raced.rows[0], fingerprint)) throw mediaError.idempotencyConflict();
        return { distribution: mapDistribution(raced.rows[0]), created: false };
      }

      const created = await this.loadView(client, ctx.tenantId, String(insertedRows[0].id));
      return { distribution: created, created: true };
    });
  }

  private sameRequest(
    existing: Record<string, unknown>,
    fingerprint: {
      asset_id: string;
      channel_account_id: string;
      campaign_id: string | null;
      caption: string;
      max_attempts: number;
      schedule_at: number | null;
    },
  ): boolean {
    const existingSchedule =
      existing.schedule_at === null || existing.schedule_at === undefined
        ? null
        : new Date(String(existing.schedule_at)).getTime();
    return (
      String(existing.asset_id) === fingerprint.asset_id &&
      String(existing.channel_account_id) === fingerprint.channel_account_id &&
      ((existing.campaign_id as string | null) ?? null) === fingerprint.campaign_id &&
      String(existing.caption ?? '') === fingerprint.caption &&
      toSafeNumber(existing.max_attempts) === fingerprint.max_attempts &&
      existingSchedule === fingerprint.schedule_at
    );
  }

  async createBatch(
    actor: MediaActor,
    dto: BatchDistributionsDto,
    options: { requestId: string; now?: Date },
  ): Promise<Record<string, unknown>> {
    const results: Array<Record<string, unknown>> = [];
    let created = 0;
    let replayed = 0;
    let failed = 0;
    for (let index = 0; index < dto.items.length; index += 1) {
      try {
        const result = await this.create(actor, dto.items[index], {
          requestId: options.requestId,
          headerIdempotencyKey: null,
          now: options.now,
        });
        if (result.created) created += 1;
        else replayed += 1;
        results.push({
          index,
          outcome: result.created ? 'created' : 'replayed',
          distribution: result.distribution,
        });
      } catch (error) {
        if (!(error instanceof MediaDomainError)) throw error;
        failed += 1;
        results.push({
          index,
          outcome: 'error',
          error: { code: error.code, message: error.message, status: error.status },
        });
      }
    }
    return { results, created, replayed, failed, total: dto.items.length };
  }

  /* ------------------------------ reads --------------------------------- */

  private async loadView(
    client: PoolClient,
    tenantId: string,
    id: string,
  ): Promise<Record<string, unknown>> {
    const result = await client.query(
      `${DISTRIBUTION_SELECT} WHERE d.tenant_id = $1 AND d.id = $2`,
      [tenantId, id],
    );
    if (result.rowCount === 0) throw mediaError.notFound('Distribution');
    return mapDistribution(result.rows[0]);
  }

  async listDistributions(
    actor: MediaActor,
    query: ListDistributionsQueryDto,
  ): Promise<Record<string, unknown>> {
    const { page, pageSize, offset } = normalizePagination(query.page, query.page_size, {
      maxPageSize: 100,
      defaultPageSize: 20,
    });
    return this.repo.readTenant(actor, async (client) => {
      const params: unknown[] = [actor.tenantId];
      const where: string[] = ['d.tenant_id = $1'];
      if (query.status) {
        params.push(query.status);
        where.push(`d.status = $${params.length}`);
      }
      if (query.channel_account_id) {
        params.push(query.channel_account_id);
        where.push(`d.channel_account_id = $${params.length}`);
      }
      if (query.asset_id) {
        params.push(query.asset_id);
        where.push(`d.asset_id = $${params.length}`);
      }
      if (query.campaign_id) {
        params.push(query.campaign_id);
        where.push(`d.campaign_id = $${params.length}`);
      }
      const whereSql = where.join(' AND ');
      const totalResult = await client.query<{ total: number }>(
        `SELECT COUNT(*)::int AS total FROM media_distribution d WHERE ${whereSql}`,
        params,
      );
      const total = toSafeNumber(totalResult.rows[0]?.total);
      const rows = await client.query(
        `${DISTRIBUTION_SELECT} WHERE ${whereSql}
          ORDER BY d.created_at DESC, d.id DESC
          LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
        [...params, pageSize, offset],
      );
      return {
        items: rows.rows.map(mapDistribution),
        pagination: paginationMeta(page, pageSize, total),
      };
    });
  }

  async getDistribution(actor: MediaActor, id: string): Promise<Record<string, unknown>> {
    return this.repo.readTenant(actor, async (client) => {
      const view = await this.loadView(client, actor.tenantId, id);
      const attempts = await client.query(
        `SELECT id, attempt_no, status, worker_id, error_code, error_message, request_id, started_at, finished_at, created_at
           FROM media_distribution_attempt
          WHERE tenant_id = $1 AND distribution_id = $2
          ORDER BY attempt_no DESC`,
        [actor.tenantId, id],
      );
      return {
        ...view,
        attempts: attempts.rows.map((row) => ({
          id: row.id,
          attempt_no: toSafeNumber(row.attempt_no),
          status: row.status,
          worker_id: row.worker_id ?? null,
          error_code: row.error_code ?? null,
          error_message: row.error_message ?? null,
          request_id: row.request_id ?? null,
          started_at: row.started_at,
          finished_at: row.finished_at ?? null,
          created_at: row.created_at,
        })),
      };
    });
  }

  /* -------------------------- merchant actions -------------------------- */

  /**
   * Re-queue a FAILED / DEAD_LETTER / CANCELLED distribution.
   * attempt_count is MONOTONIC and history is never reset (media_distribution_attempt
   * keeps every attempt; attempt_no = the incremented attempt_count). Therefore a
   * manual retry grants exactly one additional publish attempt; if it fails with a
   * retryable error the distribution goes DEAD_LETTER again (attempt_count >= max_attempts).
   */
  async retry(actor: MediaActor, id: string, requestId: string): Promise<Record<string, unknown>> {
    return this.repo.writeTenant(actor, async (client, ctx) => {
      const current = await client.query(
        `SELECT status FROM media_distribution WHERE tenant_id = $1 AND id = $2 FOR UPDATE`,
        [ctx.tenantId, id],
      );
      if (current.rowCount === 0) throw mediaError.notFound('Distribution');
      const status = String(current.rows[0].status);
      if (!canRetryDistribution(status as DistributionStatus)) {
        throw mediaError.stateConflict(`Distribution in status ${status} cannot be retried`);
      }
      const now = new Date().toISOString();
      await client.query(
        `UPDATE media_distribution
            SET status = 'QUEUED', next_attempt_at = $3, lease_owner = NULL, lease_until = NULL,
                error_code = NULL, error_message = NULL, result = NULL, platform_post_ref = NULL,
                request_id = $4, updated_at = $3
          WHERE tenant_id = $1 AND id = $2`,
        [ctx.tenantId, id, now, requestId],
      );
      return this.loadView(client, ctx.tenantId, id);
    });
  }

  async cancel(actor: MediaActor, id: string): Promise<Record<string, unknown>> {
    return this.repo.writeTenant(actor, async (client, ctx) => {
      const current = await client.query(
        `SELECT status FROM media_distribution WHERE tenant_id = $1 AND id = $2 FOR UPDATE`,
        [ctx.tenantId, id],
      );
      if (current.rowCount === 0) throw mediaError.notFound('Distribution');
      const status = String(current.rows[0].status);
      if (status === 'CANCELLED') return this.loadView(client, ctx.tenantId, id);
      if (!canCancelDistribution(status as DistributionStatus)) {
        if (status === 'PROCESSING') {
          throw mediaError.stateConflict('Distribution is being processed and cannot be cancelled');
        }
        throw mediaError.stateConflict(`Distribution in status ${status} cannot be cancelled`);
      }
      await client.query(
        `UPDATE media_distribution
            SET status = 'CANCELLED', cancelled_at = now(), next_attempt_at = NULL,
                lease_owner = NULL, lease_until = NULL, updated_at = now()
          WHERE tenant_id = $1 AND id = $2`,
        [ctx.tenantId, id],
      );
      return this.loadView(client, ctx.tenantId, id);
    });
  }
}
