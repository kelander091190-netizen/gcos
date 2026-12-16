import { Inject, Injectable, Logger, OnModuleDestroy, OnModuleInit, Optional } from '@nestjs/common';
import type { Pool } from 'pg';
import { newUlid } from '@gcos/shared';
import { DATABASE_POOL } from '../db/database.module';
import {
  WORKER_ACTOR_ID,
  WORKER_LEASE_SECONDS,
  type ChannelStatus,
} from './media.constants';
import { withPlatformContext } from './media.repository';
import { utcDayKey } from './media.logic';
import { ChannelAdapterRegistry } from './channel-adapter/channel-adapter.registry';
import type {
  ChannelAccountRef,
  PublishRequest,
  PublishResult,
} from './channel-adapter/channel-adapter.port';
import {
  decideDistributionOutcome,
  evaluatePublishPreconditions,
  isWorkerEnabled,
  resolveWorkerBatchLimit,
  resolveWorkerId,
  workerPollIntervalMs,
} from './distribution.logic';
import { MediaAnalyticsService } from './media-analytics.service';

/**
 * Media distribution worker.
 *
 * Polling is OFF unless MEDIA_WORKER_ENABLED === '1' (deterministic tests).
 * `runOnce(now?, {limit?})` is public and is also invoked by the internal
 * trigger POST /api/v1/media/distributions/dispatch.
 *
 * Concurrency & RLS:
 *  - The worker is cross-tenant. Every transaction it opens sets the
 *    TRANSACTION-LOCAL platform dual GUCs via withPlatformContext()
 *    (app.platform_ops_scope='1' + app.platform_actor_id='system:media-worker'),
 *    which the 0060 RLS policy accepts in addition to the tenant branch.
 *  - Claim: one short transaction that leases up to N due rows
 *    (FOR UPDATE SKIP LOCKED) and marks stale PROCESSING attempts TIMEOUT.
 *  - Processing: ONE TRANSACTION PER DISTRIBUTION — attempt row, status update,
 *    post ref / error and the three mock traffic events commit atomically.
 *    If anything fails the transaction rolls back, the lease is left to expire
 *    (lease_until = claim time + 60s) and a later claim re-claims the row
 *    (crash recovery). No partial state is ever visible.
 */

const WORKER_ACTOR = WORKER_ACTOR_ID;
const ATTEMPT_STATUS_PROCESSING = 'PROCESSING';

/** Claim due distributions: QUEUED/RETRY_WAIT whose next_attempt_at is due, or PROCESSING with an expired lease. */
export const CLAIM_SQL = `
UPDATE media_distribution AS d
   SET status = 'PROCESSING',
       lease_owner = $1,
       lease_until = $2::timestamptz,
       attempt_count = d.attempt_count + 1,
       updated_at = $3::timestamptz
 WHERE d.id IN (
   SELECT id
     FROM media_distribution
    WHERE (
            (status IN ('QUEUED', 'RETRY_WAIT')
             AND (next_attempt_at IS NULL OR next_attempt_at <= $3::timestamptz))
            OR
            (status = 'PROCESSING' AND lease_until IS NOT NULL AND lease_until < $3::timestamptz)
          )
      AND (lease_until IS NULL OR lease_until < $3::timestamptz)
    ORDER BY created_at ASC, id ASC
    FOR UPDATE SKIP LOCKED
    LIMIT $4
 )
RETURNING d.*`;

export const EXPIRE_STALE_ATTEMPTS_SQL = `
UPDATE media_distribution_attempt
   SET status = 'TIMEOUT',
       finished_at = $2::timestamptz,
       error_code = 'LEASE_EXPIRED',
       error_message = 'Worker lease expired before completion'
 WHERE distribution_id = ANY($1::char(26)[])
   AND status = 'PROCESSING'`;

export interface WorkerRowResult {
  distribution_id: string;
  tenant_id: string;
  attempt_no: number;
  status: 'SUCCEEDED' | 'FAILED' | 'RETRY_WAIT' | 'DEAD_LETTER' | 'SKIPPED' | 'ERROR';
  error_code: string | null;
  /** True when the row reached a terminal state (SUCCEEDED / FAILED / DEAD_LETTER). */
  final: boolean;
}

export interface WorkerRunSummary {
  worker_id: string;
  started_at: string;
  finished_at: string;
  duration_ms: number;
  claimed: number;
  succeeded: number;
  failed: number;
  retry_wait: number;
  dead_letter: number;
  skipped: number;
  errored: number;
  results: WorkerRowResult[];
}

const CONTEXT_SQL = `
  SELECT d.id, d.tenant_id, d.merchant_id, d.asset_id, d.channel_account_id, d.campaign_id, d.caption,
         d.attempt_count, d.max_attempts, d.request_id, d.lease_owner, d.status,
         a.status AS asset_status, a.current_version, a.deleted_at AS asset_deleted_at, a.title AS asset_title,
         v.version_no, v.scan_status, v.content_type, v.file_name,
         c.status AS channel_status, c.provider_code, c.external_account_ref,
         c.display_name AS channel_display_name, c.deleted_at AS channel_deleted_at,
         c.granted_scopes, c.auth_mode
    FROM media_distribution d
    LEFT JOIN media_asset a ON a.id = d.asset_id
    LEFT JOIN media_asset_version v ON v.asset_id = d.asset_id AND v.version_no = a.current_version
    LEFT JOIN media_channel_account c ON c.id = d.channel_account_id
   WHERE d.id = $1 AND d.tenant_id = $2 AND d.status = 'PROCESSING' AND d.lease_owner = $3`;

@Injectable()
export class MediaDistributionWorker implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger('MediaDistributionWorker');
  private readonly workerId: string;
  private timer: ReturnType<typeof setInterval> | null = null;
  private ticking = false;

  constructor(
    @Inject(DATABASE_POOL) private readonly pool: Pool,
    private readonly adapters: ChannelAdapterRegistry,
    @Optional() private readonly analytics?: MediaAnalyticsService,
  ) {
    this.workerId = resolveWorkerId();
  }

  onModuleInit(): void {
    if (!isWorkerEnabled()) return;
    const interval = workerPollIntervalMs();
    this.timer = setInterval(() => {
      void this.tick();
    }, interval);
    if (typeof this.timer.unref === 'function') this.timer.unref();
    this.logger.log(
      `MediaDistributionWorker polling enabled (interval=${interval}ms, worker=${this.workerId})`,
    );
  }

  onModuleDestroy(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  /** Exposed for diagnostics/tests. */
  get id(): string {
    return this.workerId;
  }

  private async tick(): Promise<void> {
    if (this.ticking) return;
    this.ticking = true;
    try {
      const summary = await this.runOnce();
      if (summary.claimed > 0) {
        this.logger.log(
          `claimed=${summary.claimed} succeeded=${summary.succeeded} failed=${summary.failed} retry_wait=${summary.retry_wait} dead_letter=${summary.dead_letter}`,
        );
      }
    } catch (error) {
      this.logger.warn(`MediaDistributionWorker tick failed: ${String((error as Error)?.message ?? error)}`);
    } finally {
      this.ticking = false;
    }
  }

  /* ------------------------------ claim -------------------------------- */

  private async claimDue(now: Date, limit: number): Promise<Record<string, unknown>[]> {
    const nowIso = now.toISOString();
    const leaseUntilIso = new Date(now.getTime() + WORKER_LEASE_SECONDS * 1000).toISOString();
    return withPlatformContext(this.pool, WORKER_ACTOR, async (client) => {
      const claimed = await client.query<Record<string, unknown>>(CLAIM_SQL, [
        this.workerId,
        leaseUntilIso,
        nowIso,
        limit,
      ]);
      if (claimed.rows.length > 0) {
        // Crash recovery: the still-PROCESSING attempt row of a re-claimed row is stale.
        await client.query(EXPIRE_STALE_ATTEMPTS_SQL, [claimed.rows.map((row) => String(row.id)), nowIso]);
      }
      return claimed.rows;
    });
  }

  /* ---------------------------- processing ----------------------------- */

  private async insertMockTrafficEvents(
    client: import('pg').PoolClient,
    ctx: {
      tenant_id: string;
      merchant_id: string;
      channel_account_id: string | null;
      asset_id: string | null;
      campaign_id: string | null;
      provider_code: string | null;
    },
    distributionId: string,
    attemptNo: number,
    platformPostRef: string | null,
    now: Date,
  ): Promise<void> {
    const types = ['IMPRESSION', 'CLICK', 'VISIT'] as const;
    const visitorRef = `mock_visitor_${distributionId}`;
    for (let i = 0; i < types.length; i += 1) {
      const occurredAt = new Date(now.getTime() + i * 1000).toISOString();
      const metadata = {
        mock: true,
        simulated: true,
        adapter: 'mock',
        provider_code: ctx.provider_code,
        distribution_id: distributionId,
        attempt_no: attemptNo,
        platform_post_ref: platformPostRef,
        event_order: i,
      };
      await client.query(
        `INSERT INTO media_traffic_event
           (id, tenant_id, merchant_id, event_type, source_type, channel_account_id, asset_id,
            distribution_id, campaign_id, tracking_link_id, visitor_ref, occurred_at, metadata, created_at)
         VALUES ($1,$2,$3,$4,'MOCK_ADAPTER',$5,$6,$7,$8,NULL,$9,$10::timestamptz,$11::jsonb,$10::timestamptz)`,
        [
          newUlid(),
          ctx.tenant_id,
          ctx.merchant_id,
          types[i],
          ctx.channel_account_id,
          ctx.asset_id,
          distributionId,
          ctx.campaign_id,
          visitorRef,
          occurredAt,
          JSON.stringify(metadata),
        ],
      );
    }
  }

  private async processOne(
    claimed: Record<string, unknown>,
    now: Date,
  ): Promise<WorkerRowResult> {
    const distributionId = String(claimed.id);
    const tenantId = String(claimed.tenant_id);
    const attemptNo = Number(claimed.attempt_count);
    const nowIso = now.toISOString();

    try {
      return await withPlatformContext(this.pool, WORKER_ACTOR, async (client) => {
        const ctxResult = await client.query(CONTEXT_SQL, [distributionId, tenantId, this.workerId]);
        if ((ctxResult.rowCount ?? 0) === 0) {
          // Lease was lost or the row is no longer PROCESSING under this worker.
          return {
            distribution_id: distributionId,
            tenant_id: tenantId,
            attempt_no: attemptNo,
            status: 'SKIPPED',
            error_code: null,
            final: false,
          };
        }
        const ctx = ctxResult.rows[0];
        const merchantId = String(ctx.merchant_id);

        // 1. Attempt row (PROCESSING).
        const attemptId = newUlid();
        await client.query(
          `INSERT INTO media_distribution_attempt
             (id, distribution_id, tenant_id, merchant_id, attempt_no, status, worker_id, request_id,
              started_at, created_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::timestamptz,$9::timestamptz)`,
          [
            attemptId,
            distributionId,
            tenantId,
            merchantId,
            attemptNo,
            ATTEMPT_STATUS_PROCESSING,
            this.workerId,
            (ctx.request_id as string | null) ?? null,
            nowIso,
          ],
        );

        // 2. Preconditions (asset / current version scan / channel account / adapter).
        const providerCode = ctx.provider_code === null || ctx.provider_code === undefined ? null : String(ctx.provider_code);
        const adapter = providerCode ? this.adapters.get(providerCode) : null;
        const precheck = evaluatePublishPreconditions({
          asset: ctx.asset_id
            ? {
                id: String(ctx.asset_id),
                status: String(ctx.asset_status ?? 'DELETED'),
                deleted: Boolean(ctx.asset_deleted_at),
              }
            : null,
          assetScanStatus: ctx.scan_status === null || ctx.scan_status === undefined ? null : String(ctx.scan_status),
          channelAccount: ctx.channel_account_id
            ? { id: String(ctx.channel_account_id), deleted: Boolean(ctx.channel_deleted_at) }
            : null,
          adapterAvailable: adapter !== null,
        });

        // 3. Publish through the adapter (never throws: failures are normalized).
        let publish: PublishResult;
        if (precheck) {
          publish = {
            status: 'FAILED',
            retryable: false,
            errorCode: precheck.code,
            errorMessage: precheck.message,
            platformPostRef: null,
            result: null,
          };
        } else {
          const accountRef: ChannelAccountRef = {
            id: String(ctx.channel_account_id),
            providerCode: String(providerCode),
            externalAccountRef: (ctx.external_account_ref as string | null) ?? null,
            displayName: String(ctx.channel_display_name ?? ''),
            status: String(ctx.channel_status) as ChannelStatus,
            grantedScopes: Array.isArray(ctx.granted_scopes) ? (ctx.granted_scopes as string[]) : [],
            authMode: String(ctx.auth_mode ?? 'MOCK'),
          };
          const request: PublishRequest = {
            distributionId,
            tenantId,
            attemptNo,
            caption: (ctx.caption as string | null) ?? null,
            asset:
              ctx.version_no !== null && ctx.version_no !== undefined
                ? {
                    id: String(ctx.asset_id),
                    versionNo: Number(ctx.version_no),
                    fileName: String(ctx.file_name ?? ''),
                    contentType: String(ctx.content_type ?? ''),
                  }
                : null,
            channelAccountRef: accountRef,
            now: nowIso,
          };
          try {
            publish = await adapter!.publish(request);
          } catch (error) {
            const normalized = adapter!.normalizeError(error);
            publish = {
              status: 'FAILED',
              retryable: normalized.retryable,
              errorCode: normalized.code,
              errorMessage: normalized.message,
              platformPostRef: null,
              result: null,
            };
          }
        }

        // 4. Decide the next state (pure state machine).
        const decision = decideDistributionOutcome({
          publish,
          attemptCount: attemptNo,
          maxAttempts: Number(ctx.max_attempts),
          now,
        });

        // 5. Persist distribution + attempt + (on success) mock traffic — same tx.
        if (decision.status === 'SUCCEEDED') {
          const resultJson = JSON.stringify(
            publish.result ?? { mock: true, simulated: true, adapter: 'mock' },
          );
          const updated = await client.query(
            `UPDATE media_distribution
                SET status = 'SUCCEEDED', result = $3::jsonb, error_code = NULL, error_message = NULL,
                    platform_post_ref = $4, next_attempt_at = NULL, lease_owner = NULL, lease_until = NULL,
                    updated_at = $5::timestamptz
              WHERE id = $1 AND tenant_id = $2 AND status = 'PROCESSING' AND lease_owner = $6
              RETURNING id`,
            [distributionId, tenantId, resultJson, publish.platformPostRef, nowIso, this.workerId],
          );
          if ((updated.rowCount ?? 0) === 0) {
            return {
              distribution_id: distributionId,
              tenant_id: tenantId,
              attempt_no: attemptNo,
              status: 'SKIPPED',
              error_code: null,
              final: false,
            };
          }
          await this.insertMockTrafficEvents(
            client,
            {
              tenant_id: tenantId,
              merchant_id: merchantId,
              channel_account_id: (ctx.channel_account_id as string | null) ?? null,
              asset_id: (ctx.asset_id as string | null) ?? null,
              campaign_id: (ctx.campaign_id as string | null) ?? null,
              provider_code: providerCode,
            },
            distributionId,
            attemptNo,
            publish.platformPostRef,
            now,
          );
        } else if (decision.status === 'RETRY_WAIT') {
          await client.query(
            `UPDATE media_distribution
                SET status = 'RETRY_WAIT', error_code = $3, error_message = $4,
                    next_attempt_at = $5::timestamptz, lease_owner = NULL, lease_until = NULL,
                    updated_at = $6::timestamptz
              WHERE id = $1 AND tenant_id = $2`,
            [
              distributionId,
              tenantId,
              decision.errorCode,
              decision.errorMessage,
              decision.nextAttemptAt ? decision.nextAttemptAt.toISOString() : nowIso,
              nowIso,
            ],
          );
        } else {
          await client.query(
            `UPDATE media_distribution
                SET status = $3, error_code = $4, error_message = $5, next_attempt_at = NULL,
                    lease_owner = NULL, lease_until = NULL, updated_at = $6::timestamptz
              WHERE id = $1 AND tenant_id = $2`,
            [
              distributionId,
              tenantId,
              decision.status,
              decision.errorCode,
              decision.errorMessage,
              nowIso,
            ],
          );
        }

        await client.query(
          `UPDATE media_distribution_attempt
              SET status = $3, finished_at = $4::timestamptz, error_code = $5, error_message = $6
            WHERE id = $1 AND tenant_id = $2`,
          [attemptId, tenantId, decision.attemptStatus, nowIso, decision.errorCode, decision.errorMessage],
        );

        return {
          distribution_id: distributionId,
          tenant_id: tenantId,
          attempt_no: attemptNo,
          status: decision.status,
          error_code: decision.errorCode,
          final: decision.status !== 'RETRY_WAIT',
        };
      });
    } catch (error) {
      // Rolled back: the row stays PROCESSING with its lease until lease_until expires.
      this.logger.warn(
        `Distribution ${distributionId} attempt ${attemptNo} failed in worker transaction: ${String((error as Error)?.message ?? error)}`,
      );
      return {
        distribution_id: distributionId,
        tenant_id: tenantId,
        attempt_no: attemptNo,
        status: 'ERROR',
        error_code: 'WORKER_TRANSACTION_FAILED',
        final: false,
      };
    }
  }

  /* ------------------------------- runOnce ------------------------------ */

  /**
   * Claim and process one batch of due distributions.
   * @param now injectable clock for deterministic tests / replays.
   * @param options.limit batch size (1..50, default 10).
   */
  async runOnce(now: Date = new Date(), options?: { limit?: number }): Promise<WorkerRunSummary> {
    const startedAtMs = Date.now();
    const limit = resolveWorkerBatchLimit(options?.limit);
    const claimed = await this.claimDue(now, limit);
    const results: WorkerRowResult[] = [];
    for (const row of claimed) {
      results.push(await this.processOne(row, now));
    }

    const count = (status: WorkerRowResult['status']): number =>
      results.filter((result) => result.status === status).length;
    const summary: WorkerRunSummary = {
      worker_id: this.workerId,
      started_at: now.toISOString(),
      finished_at: new Date(now.getTime()).toISOString(),
      duration_ms: Date.now() - startedAtMs,
      claimed: claimed.length,
      succeeded: count('SUCCEEDED'),
      failed: count('FAILED'),
      retry_wait: count('RETRY_WAIT'),
      dead_letter: count('DEAD_LETTER'),
      skipped: count('SKIPPED'),
      errored: count('ERROR'),
      results,
    };

    // Best-effort: refresh today's analytics rollup for tenants that published something.
    if (this.analytics && summary.succeeded > 0) {
      const tenants = new Set(
        results.filter((result) => result.status === 'SUCCEEDED').map((result) => result.tenant_id),
      );
      const day = utcDayKey(now);
      for (const tenantId of tenants) {
        try {
          await this.analytics.refreshDailyForTenant(tenantId, day, now);
        } catch {
          // rollup refresh is best-effort and never affects the publish outcome
        }
      }
    }

    return summary;
  }
}
