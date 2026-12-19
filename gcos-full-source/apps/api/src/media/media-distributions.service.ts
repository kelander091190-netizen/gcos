import { Injectable, Optional } from '@nestjs/common';
import { newUlid } from '@gcos/shared';
import { BusinessMeteringBridge } from '../unified/business-metering.bridge';
import type { PoolClient } from 'pg';
import { DEFAULT_MAX_ATTEMPTS, type DistributionStatus } from './media.constants';
import type { ChannelCapabilities } from './channel-adapter/channel-adapter.port';
import { mediaError } from './media.errors';
import { normalizePagination, resolveIdempotencyKey, toSafeNumber } from './media.logic';
import { MediaRepository, paginationMeta, type MediaActor } from './media.repository';
import { canCancelDistribution, canRetryDistribution } from './distribution.logic';
import { normalizeCapabilities } from './media-channels.service';
import { deriveProviderIdempotencyKey } from './media-reliability.logic';
import type {
  BatchDistributionsDto,
  CreateDistributionDto,
  ListDistributionsQueryDto,
  QueueDistributionDto,
  ReconcileDistributionDto,
} from './media.dto';

/**
 * Distribution lifecycle (merchant side).
 *
 *   POST /distributions               -> DRAFT   (no publish precondition evaluated yet)
 *   POST /distributions/:id/queue     -> QUEUED  (full publish preconditions evaluated here)
 *   POST /distributions/:id/retry     -> QUEUED  (FAILED / DEAD_LETTER / CANCELLED only)
 *   POST /distributions/:id/cancel    -> CANCELLED (never from UNKNOWN_RESULT / in flight)
 *   POST /distributions/:id/reconcile -> SUCCEEDED | FAILED (UNKNOWN_RESULT only)
 *
 * The worker (distribution.worker.ts) owns QUEUED/RETRY_WAIT -> PROCESSING ->
 * PUBLISHING -> terminal transitions with generation fencing.
 */

const DISTRIBUTION_SELECT = `
  SELECT d.id, d.tenant_id, d.merchant_id, d.asset_id, d.channel_account_id, d.campaign_id, d.idempotency_key,
         d.status, d.caption, d.schedule_at, d.attempt_count, d.max_attempts, d.next_attempt_at,
         d.lease_owner, d.lease_until, d.result, d.error_code, d.error_message, d.request_id,
         d.platform_post_ref, d.created_by, d.created_at, d.updated_at, d.cancelled_at,
         d.generation, d.publish_intent_at, d.provider_idempotency_key, d.external_request_id,
         d.external_status, d.reconciliation_required, d.reconciled_at, d.published_at, d.last_attempt_id,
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
    // --- reliable publish protocol (0063) ---
    generation: toSafeNumber(row.generation),
    publish_intent_at: row.publish_intent_at ?? null,
    provider_idempotency_key: row.provider_idempotency_key ?? null,
    external_request_id: row.external_request_id ?? null,
    external_status: row.external_status ?? null,
    reconciliation_required: row.reconciliation_required === true,
    reconciled_at: row.reconciled_at ?? null,
    published_at: row.published_at ?? null,
    last_attempt_id: row.last_attempt_id ?? null,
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
  constructor(
    private readonly repo: MediaRepository,
    @Optional() private readonly metering?: BusinessMeteringBridge,
  ) {}

  /* ---------------------------- creation ------------------------------- */

  /** Normalize schedule_at / scheduled_at (alias); both at once -> 400. */
  private resolveSchedule(dto: CreateDistributionDto): Date | null {
    const a = dto.schedule_at ?? null;
    const b = dto.scheduled_at ?? null;
    if (a !== null && b !== null && new Date(a).getTime() !== new Date(b).getTime()) {
      throw mediaError.invalidInput(
        'schedule_at and scheduled_at must not disagree; send only one of them',
      );
    }
    const raw = a ?? b;
    if (raw === null) return null;
    const parsed = new Date(raw);
    if (Number.isNaN(parsed.getTime()))
      throw mediaError.invalidInput('schedule_at must be an ISO 8601 timestamp');
    return parsed;
  }

  async create(
    actor: MediaActor,
    dto: CreateDistributionDto,
    options: CreateDistributionOptions,
  ): Promise<CreateDistributionResult> {
    return this.repo.writeTenant(actor, async (client, ctx) => {
      const now = options.now ?? new Date();
      const nowIso = now.toISOString();

      // 1. Asset must exist for this tenant (soft existence check only — the
      //    CLEAN / ACTIVE / capability gates run when the draft is QUEUED).
      const assetResult = await client.query(
        `SELECT a.id, a.status AS asset_status
           FROM media_asset a
          WHERE a.tenant_id = $1 AND a.id = $2`,
        [ctx.tenantId, dto.asset_id],
      );
      if (assetResult.rowCount === 0 || assetResult.rows[0].asset_status === 'DELETED') {
        throw mediaError.notFound('Asset');
      }

      // 2. Channel account must exist for this tenant (CONNECTED gate is at queue time).
      const channelResult = await client.query(
        `SELECT c.id, c.deleted_at
           FROM media_channel_account c
          WHERE c.tenant_id = $1 AND c.id = $2`,
        [ctx.tenantId, dto.channel_account_id],
      );
      if (channelResult.rowCount === 0 || channelResult.rows[0].deleted_at) {
        throw mediaError.notFound('Channel account');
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
        idempotencyKey = resolveIdempotencyKey(
          options.headerIdempotencyKey,
          dto.idempotency_key,
          () => newUlid(),
        );
      } catch (error) {
        const message = error instanceof Error ? error.message : '';
        if (message === 'MEDIA_IDEMPOTENCY_KEY_MISMATCH') {
          throw mediaError.invalidInput(
            'Idempotency-Key header and body idempotency_key must match',
          );
        }
        throw mediaError.invalidInput(
          'idempotency_key must be 8-128 characters of [A-Za-z0-9._:-]',
        );
      }

      const scheduleAt = this.resolveSchedule(dto);
      const maxAttempts = dto.max_attempts ?? DEFAULT_MAX_ATTEMPTS;
      const caption = dto.caption ?? null;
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

      const id = newUlid();
      let insertedRows: Record<string, unknown>[] = [];
      try {
        const inserted = await client.query(
          `INSERT INTO media_distribution
             (id, tenant_id, merchant_id, asset_id, channel_account_id, campaign_id, idempotency_key,
              status, caption, schedule_at, attempt_count, max_attempts, next_attempt_at,
              result, error_code, error_message, request_id, platform_post_ref, created_by, created_at, updated_at,
              generation, provider_idempotency_key, reconciliation_required)
           VALUES ($1,$2,$3,$4,$5,$6,$7,'DRAFT',$8,$9,0,$10,NULL,NULL,NULL,NULL,$11,NULL,$12,$13,$13,
                   0,$14,false)
           ON CONFLICT (tenant_id, idempotency_key) DO NOTHING
           RETURNING id`,
          [
            id,
            ctx.tenantId,
            ctx.merchantId,
            dto.asset_id,
            dto.channel_account_id,
            dto.campaign_id ?? null,
            idempotencyKey,
            caption,
            scheduleAt ? scheduleAt.toISOString() : null,
            maxAttempts,
            options.requestId,
            ctx.userId,
            nowIso,
            deriveProviderIdempotencyKey(id),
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

      const created = await this.loadView(client, ctx.tenantId, id);
      return { distribution: created, created: true };
    });
  }

  /**
   * DRAFT -> QUEUED. Every publish precondition is evaluated HERE, inside the
   * same transaction that flips the status, so a draft can sit in the table
   * while the asset is still being scanned / the channel is still being bound.
   */
  async queue(
    actor: MediaActor,
    id: string,
    dto: QueueDistributionDto,
    requestId: string,
  ): Promise<Record<string, unknown>> {
    return this.repo.writeTenant(actor, async (client, ctx) => {
      const now = new Date();
      const current = await client.query(
        `SELECT id, status, asset_id, channel_account_id, caption, schedule_at
           FROM media_distribution
          WHERE tenant_id = $1 AND id = $2
          FOR UPDATE`,
        [ctx.tenantId, id],
      );
      if (current.rowCount === 0) throw mediaError.notFound('Distribution');
      const row = current.rows[0];
      const status = String(row.status);
      if (status !== 'DRAFT') {
        throw mediaError.stateConflict(
          `Only DRAFT distributions can be queued (current status=${status})`,
        );
      }

      // --- full publish preconditions -------------------------------------
      const assetResult = await client.query(
        `SELECT a.id, a.status AS asset_status, a.current_version,
                v.version_no, v.scan_status, v.content_type
           FROM media_asset a
           LEFT JOIN media_asset_version v
             ON v.asset_id = a.id AND v.version_no = a.current_version
          WHERE a.tenant_id = $1 AND a.id = $2`,
        [ctx.tenantId, row.asset_id],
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

      const channelResult = await client.query(
        `SELECT c.id, c.status, c.deleted_at, c.provider_code, c.display_name,
                p.capabilities, p.enabled AS provider_enabled
           FROM media_channel_account c
           LEFT JOIN media_channel_provider p ON p.code = c.provider_code
          WHERE c.tenant_id = $1 AND c.id = $2`,
        [ctx.tenantId, row.channel_account_id],
      );
      if (channelResult.rowCount === 0 || channelResult.rows[0].deleted_at) {
        throw mediaError.notFound('Channel account');
      }
      const channel = channelResult.rows[0];
      if (channel.provider_enabled !== true) {
        throw mediaError.channelUnavailable(
          `Channel provider is not available: ${String(channel.provider_code)}`,
        );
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
      const caption = (row.caption as string | null) ?? null;
      if (caption !== null && caption.length > capabilities.max_caption) {
        throw mediaError.invalidInput(
          `caption exceeds provider max_caption (${capabilities.max_caption})`,
        );
      }
      const scheduleAt = row.schedule_at ? new Date(String(row.schedule_at)) : null;
      const scheduledInFuture = scheduleAt !== null && scheduleAt.getTime() > now.getTime();
      if (scheduledInFuture && capabilities.schedulable !== true) {
        throw mediaError.channelUnavailable(
          'Channel provider does not support scheduled publishing',
        );
      }

      const nextAttemptAt = scheduledInFuture && scheduleAt ? scheduleAt : now;
      const updated = await client.query(
        `UPDATE media_distribution
            SET status = 'QUEUED', next_attempt_at = $3, request_id = $4, updated_at = $5
          WHERE tenant_id = $1 AND id = $2 AND status = 'DRAFT'`,
        [ctx.tenantId, id, nextAttemptAt.toISOString(), requestId, now.toISOString()],
      );
      if ((updated.rowCount ?? 0) === 0) {
        throw mediaError.fencingRejected({ reason: 'DRAFT status changed concurrently' });
      }

      // R1.1: reserve DB-level quota at the real publish request point. The
      // action is derived from the asset's server-known content type; the
      // merchant cannot choose metric/quantity. Bridge is a no-op when DB
      // metering is not configured.
      const meteredAction = kind === 'video' ? 'VIDEO_PUBLISH' : 'POST_PUBLISH';
      await this.metering?.reserveInTx(client, {
        tenantId: ctx.tenantId,
        userId: ctx.userId,
        action: meteredAction,
        businessRef: id,
        correlationId: requestId,
      });

      const distribution = await this.loadView(client, ctx.tenantId, id);
      return { distribution, queued: true, reason: dto?.reason ?? null };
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
        const domain = error as { code?: unknown; message?: unknown; status?: unknown };
        if (typeof domain?.code !== 'string' || typeof domain?.status !== 'number') throw error;
        failed += 1;
        results.push({
          index,
          outcome: 'error',
          error: {
            code: domain.code,
            message: String(domain.message ?? ''),
            status: domain.status,
          },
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
        `SELECT id, attempt_no, status, worker_id, error_code, error_message, request_id, started_at, finished_at, created_at,
                generation, idempotency_key, external_request_id, external_status, result_payload, adapter_name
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
          generation: toSafeNumber(row.generation),
          idempotency_key: row.idempotency_key ?? null,
          external_request_id: row.external_request_id ?? null,
          external_status: row.external_status ?? null,
          result_payload: row.result_payload ?? null,
          adapter_name: row.adapter_name ?? null,
        })),
      };
    });
  }

  /* -------------------------- merchant actions -------------------------- */

  /**
   * Re-queue a FAILED / DEAD_LETTER / CANCELLED distribution.
   * attempt_count is MONOTONIC and history is never reset. UNKNOWN_RESULT can
   * NEVER be retried (it must be reconciled first).
   */
  async retry(actor: MediaActor, id: string, requestId: string): Promise<Record<string, unknown>> {
    return this.repo.writeTenant(actor, async (client, ctx) => {
      const current = await client.query(
        `SELECT status FROM media_distribution WHERE tenant_id = $1 AND id = $2 FOR UPDATE`,
        [ctx.tenantId, id],
      );
      if (current.rowCount === 0) throw mediaError.notFound('Distribution');
      const status = String(current.rows[0].status);
      if (status === 'UNKNOWN_RESULT') {
        throw mediaError.stateConflict(
          'Distribution outcome is unknown; reconcile it before retrying',
        );
      }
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
        `SELECT d.status,
                (SELECT v.content_type
                   FROM media_asset_version v
                   JOIN media_asset a ON a.id = d.asset_id AND a.current_version = v.version_no
                 ) AS content_type
           FROM media_distribution d
          WHERE d.tenant_id = $1 AND d.id = $2
          FOR UPDATE OF d`,
        [ctx.tenantId, id],
      );
      if (current.rowCount === 0) throw mediaError.notFound('Distribution');
      const status = String(current.rows[0].status);
      if (status === 'CANCELLED') return this.loadView(client, ctx.tenantId, id);
      if (status === 'UNKNOWN_RESULT') {
        throw mediaError.stateConflict(
          'Distribution outcome is unknown; reconcile it before cancelling',
        );
      }
      if (status === 'PUBLISHING') {
        throw mediaError.stateConflict('Distribution is being published and cannot be cancelled');
      }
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
      // R1.2: cancellation of a not-yet-published distribution releases its
      // quota reservation in the SAME tenant transaction. The action is derived
      // from the server-known content_type; a CONFIRMED reservation makes the
      // Bridge throw, which rolls back the cancellation instead of releasing
      // already-metered usage. Missing/RELEASED/EXPIRED are idempotent no-ops.
      const kind = mediaKindOf((current.rows[0].content_type as string | null) ?? null);
      await this.metering?.onBusinessFailureInTx(client, {
        tenantId: ctx.tenantId,
        userId: ctx.userId,
        action: kind === 'video' ? 'VIDEO_PUBLISH' : 'POST_PUBLISH',
        businessRef: id,
        correlationId: id,
      });
      return this.loadView(client, ctx.tenantId, id);
    });
  }

  /**
   * Manual reconciliation of an UNKNOWN_RESULT distribution — the ONLY exit
   * from that state. Guarded by the generation fencing token (a stale or
   * out-of-order reconciliation is rejected with MEDIA_FENCING_REJECTED) and
   * always recorded in ops_audit_entry in the SAME transaction.
   */
  async reconcile(
    actor: MediaActor,
    id: string,
    dto: ReconcileDistributionDto,
    requestId: string,
  ): Promise<Record<string, unknown>> {
    return this.repo.writeTenant(actor, async (client, ctx) => {
      const current = await client.query(
        `SELECT id, status, generation, reconciliation_required, platform_post_ref
           FROM media_distribution
          WHERE tenant_id = $1 AND id = $2
          FOR UPDATE`,
        [ctx.tenantId, id],
      );
      if (current.rowCount === 0) throw mediaError.notFound('Distribution');
      const row = current.rows[0];
      const status = String(row.status);
      if (status !== 'UNKNOWN_RESULT' && row.reconciliation_required !== true) {
        throw mediaError.stateConflict(
          `Distribution in status ${status} does not require reconciliation`,
        );
      }
      const generation = toSafeNumber(row.generation);
      const now = new Date().toISOString();
      const externalId = dto.external_id ?? null;

      const updated = await client.query(
        `UPDATE media_distribution
            SET status = $4,
                reconciliation_required = false,
                reconciled_at = $5,
                published_at = CASE WHEN $4 = 'SUCCEEDED' THEN $5::timestamptz ELSE published_at END,
                platform_post_ref = CASE WHEN $4 = 'SUCCEEDED' THEN COALESCE($6, platform_post_ref) ELSE platform_post_ref END,
                error_code = CASE WHEN $4 = 'SUCCEEDED' THEN NULL ELSE 'MANUAL_RECONCILE_FAILED' END,
                error_message = CASE WHEN $4 = 'SUCCEEDED' THEN NULL ELSE $7 END,
                next_attempt_at = NULL,
                lease_owner = NULL,
                lease_until = NULL,
                updated_at = $5
          WHERE tenant_id = $1 AND id = $2 AND generation = $3
            AND (status = 'UNKNOWN_RESULT' OR reconciliation_required = true)`,
        [
          ctx.tenantId,
          id,
          generation,
          dto.resolution,
          now,
          externalId,
          `Manually reconciled as ${dto.resolution}: ${dto.note}`.slice(0, 500),
        ],
      );
      if ((updated.rowCount ?? 0) === 0) {
        throw mediaError.fencingRejected({ reason: 'generation or reconciliation state changed' });
      }

      // Same-transaction audit trail (note + request_id are mandatory columns).
      await client.query(
        `INSERT INTO ops_audit_entry
           (id, actor_scope, actor_id, actor_role, action, target, reason, result, request_id, created_at)
         VALUES ($1, 'MERCHANT', $2, $3, 'MEDIA_DISTRIBUTION_RECONCILE', $4, $5, $6, $7, $8)`,
        [
          newUlid(),
          ctx.userId,
          actor.role ?? null,
          id,
          dto.note,
          dto.resolution === 'SUCCEEDED' ? 'RECONCILED_SUCCEEDED' : 'RECONCILED_FAILED',
          requestId,
          now,
        ],
      );

      const distribution = await this.loadView(client, ctx.tenantId, id);
      return {
        distribution,
        resolution: dto.resolution,
        reconciled: true,
        external_id: externalId,
      };
    });
  }
}
