import {
  Inject,
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
  Optional,
} from '@nestjs/common';
import type { Pool, PoolClient } from 'pg';
import { newUlid } from '@gcos/shared';
import { PLATFORM_DATABASE_POOL } from '../db/platform-database.module';
import {
  EXTERNAL_STATUS,
  WORKER_ACTOR_ID,
  WORKER_LEASE_SECONDS,
  type ChannelStatus,
} from './media.constants';
import { withPlatformContext } from './media.repository';
import { utcDayKey } from './media.logic';
import { BusinessMeteringBridge } from '../unified/business-metering.bridge';
import type { MeteredBusinessAction } from '../unified/trusted-usage-metering';
import { ChannelAdapterRegistry } from './channel-adapter/channel-adapter.registry';
import {
  CHANNEL_ERROR_CODES,
  type ChannelAccountRef,
  type ExternalPublishState,
  type ReliablePublishRequest,
  type ReliablePublishResult,
} from './channel-adapter/channel-adapter.port';
import {
  evaluatePublishPreconditions,
  isWorkerEnabled,
  resolveWorkerBatchLimit,
  resolveWorkerId,
  workerPollIntervalMs,
} from './distribution.logic';
import {
  classifyExternalState,
  classifyPublishOutcome,
  decideRecoveryAction,
  deriveProviderIdempotencyKey,
  reconciledSuccess,
  resolveLeaseHeartbeatMs,
  type ReliableDecision,
} from './media-reliability.logic';
import { MediaAnalyticsService } from './media-analytics.service';

/**
 * Media distribution worker — RELIABLE external publish protocol.
 *
 * The external side effect (adapter.publishReliable / adapter.queryResult) is
 * NEVER executed inside a database transaction:
 *
 *   1. SHORT claim transaction
 *        - lease due rows (QUEUED / RETRY_WAIT due, PROCESSING|PUBLISHING with an
 *          expired lease, UNKNOWN_RESULT eligible for reconciliation)
 *        - status -> PROCESSING, generation + 1 (fencing token), lease_owner,
 *          lease_until = now + 60s, attempt_count + 1, publish_intent_at
 *        - expire stale attempts of re-claimed rows (TIMEOUT / LEASE_EXPIRED)
 *        - insert one attempt row (PROCESSING, generation, provider idempotency key)
 *        - persist provider_idempotency_key (stable across retries) + last_attempt_id
 *      COMMIT
 *   2. OUTSIDE any transaction
 *        - recovery: if an external call may already have been issued, query the
 *          provider by idempotency key BEFORE publishing anything
 *        - otherwise: short intent transaction (PROCESSING -> PUBLISHING, CAS on
 *          id + generation + lease_owner) then adapter.publishReliable(...)
 *        - a lease heartbeat renews lease_until while the call is in flight
 *   3. SHORT finalize transaction (CAS on id + generation + lease_owner +
 *      status IN ('PROCESSING','PUBLISHING'))
 *        - SUCCEEDED / RETRY_WAIT / FAILED / DEAD_LETTER / UNKNOWN_RESULT
 *        - on SUCCEEDED: attempt row + 3 MOCK_ADAPTER traffic events (same tx)
 *        - a CAS miss fences the attempt (FENCED) and NEVER overwrites a newer
 *          worker's result
 *
 * Timeout / lost response / transport error is UNKNOWN, never a failure: the row
 * goes to UNKNOWN_RESULT with reconciliation_required = true and is only resolved
 * by querying the provider (automatically, or through the merchant-triggered
 * reconcile / resolve endpoints).
 *
 * Every transaction runs on the DEDICATED PLATFORM_DATABASE_POOL (0066 platform
 * role `gcos_platform_app`: that is what selects the platform RLS branch) via
 * withPlatformContext(), which additionally sets the transaction-local audit
 * GUCs (app.platform_ops_scope='1' + app.platform_actor_id='system:media-worker').
 * The shared gcos_app pool can no longer authorise cross-tenant access.
 */

const WORKER_ACTOR = WORKER_ACTOR_ID;
const ATTEMPT_STATUS_PROCESSING = 'PROCESSING';
/** attempt stays PROCESSING while in flight (6-value CHECK: no PUBLISHING at attempt level) */
const ATTEMPT_STATUS_IN_FLIGHT = 'PROCESSING';
const ATTEMPT_STATUS_FENCED = 'FENCED';

/** Claim due rows and bump the fencing token (generation) in the same statement. */
export const CLAIM_SQL = `
WITH due AS (
  SELECT id, status AS prior_status, publish_intent_at AS prior_intent_at
    FROM media_distribution
   WHERE (
           (status IN ('QUEUED', 'RETRY_WAIT')
            AND (next_attempt_at IS NULL OR next_attempt_at <= $3::timestamptz))
           OR
           (status IN ('PROCESSING', 'PUBLISHING')
            AND lease_until IS NOT NULL AND lease_until < $3::timestamptz)
           OR
           (status = 'UNKNOWN_RESULT' AND reconciliation_required = true
            AND (next_attempt_at IS NULL OR next_attempt_at <= $3::timestamptz))
         )
     AND (lease_until IS NULL OR lease_until < $3::timestamptz)
   ORDER BY created_at ASC, id ASC
   FOR UPDATE SKIP LOCKED
   LIMIT $4
)
UPDATE media_distribution AS d
   SET status = 'PROCESSING',
       generation = d.generation + 1,
       lease_owner = $1,
       lease_until = $2::timestamptz,
       attempt_count = d.attempt_count + 1,
       publish_intent_at = COALESCE(d.publish_intent_at, $3::timestamptz),
       updated_at = $3::timestamptz
  FROM due
 WHERE d.id = due.id
RETURNING d.*, due.prior_status, due.prior_intent_at`;

/**
 * R-4 tenant-scoped variant of CLAIM_SQL. Identical selection plus
 * `AND tenant_id = $5` inside the LIMIT-ed `due` CTE, so a merchant-triggered
 * dispatch can only claim rows of its own tenant. The platform background loop
 * keeps using CLAIM_SQL (4 params, cross-tenant).
 */
export const CLAIM_SCOPED_SQL = CLAIM_SQL.replace(
  '     AND (lease_until IS NULL OR lease_until < $3::timestamptz)\n   ORDER BY created_at ASC, id ASC',
  '     AND (lease_until IS NULL OR lease_until < $3::timestamptz)\n     AND tenant_id = $5::text\n   ORDER BY created_at ASC, id ASC',
);

export const EXPIRE_STALE_ATTEMPTS_SQL = `
UPDATE media_distribution_attempt
   SET status = 'TIMEOUT',
       finished_at = $2::timestamptz,
       error_code = 'LEASE_EXPIRED',
       error_message = 'Worker lease expired before completion'
 WHERE distribution_id = ANY($1::char(26)[])
   AND status IN ('PROCESSING', 'PUBLISHING')`;

export const CONTEXT_SQL = `
  SELECT d.id, d.tenant_id, d.merchant_id, d.asset_id, d.channel_account_id, d.campaign_id, d.caption,
         d.attempt_count, d.max_attempts, d.request_id, d.lease_owner, d.status, d.generation,
         d.provider_idempotency_key, d.publish_intent_at, d.external_request_id, d.external_status,
         d.reconciliation_required,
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

export const INSERT_ATTEMPT_SQL = `
INSERT INTO media_distribution_attempt
  (id, distribution_id, tenant_id, merchant_id, attempt_no, status, worker_id, request_id,
   started_at, created_at, generation, idempotency_key, adapter_name)
VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::timestamptz,$9::timestamptz,$10,$11,$12)`;

export const ATTACH_ATTEMPT_SQL = `
UPDATE media_distribution
   SET provider_idempotency_key = COALESCE(provider_idempotency_key, $3),
       last_attempt_id = $4,
       updated_at = $5::timestamptz
 WHERE id = $1 AND tenant_id = $2`;

export const BEGIN_PUBLISH_SQL = `
UPDATE media_distribution
   SET status = 'PUBLISHING', updated_at = $4::timestamptz
 WHERE id = $1 AND tenant_id = $2 AND generation = $3
   AND lease_owner = $5 AND status = 'PROCESSING'
RETURNING id`;

export const HEARTBEAT_SQL = `
UPDATE media_distribution
   SET lease_until = $4::timestamptz, updated_at = $5::timestamptz
 WHERE id = $1 AND tenant_id = $2 AND generation = $3
   AND lease_owner = $6 AND status IN ('PROCESSING', 'PUBLISHING')
RETURNING id`;

export const FINALIZE_SQL = `
UPDATE media_distribution
   SET status = $4,
       result = $5::jsonb,
       error_code = $6,
       error_message = $7,
       next_attempt_at = $8::timestamptz,
       lease_owner = NULL,
       lease_until = NULL,
       platform_post_ref = $9,
       external_request_id = $10,
       external_status = $11,
       reconciliation_required = $12,
       reconciled_at = $13::timestamptz,
       published_at = $14::timestamptz,
       updated_at = $15::timestamptz
 WHERE id = $1 AND tenant_id = $2 AND generation = $3
   AND lease_owner = $16 AND status IN ('PROCESSING', 'PUBLISHING')
RETURNING id`;

export const CLOSE_ATTEMPT_SQL = `
UPDATE media_distribution_attempt
   SET status = $3,
       finished_at = $4::timestamptz,
       error_code = $5,
       error_message = $6,
       external_request_id = $7,
       external_status = $8,
       result_payload = $9::jsonb,
       adapter_name = COALESCE(adapter_name, $10)
 WHERE id = $1 AND tenant_id = $2 AND generation = $11`;

export const FENCE_ATTEMPT_SQL = `
UPDATE media_distribution_attempt
   SET status = '${ATTEMPT_STATUS_FENCED}',
       finished_at = $3::timestamptz,
       error_code = $4,
       error_message = $5
 WHERE id = $1 AND tenant_id = $2 AND generation = $6`;

export const RECONCILE_LOAD_SQL = `
  SELECT d.id, d.tenant_id, d.merchant_id, d.asset_id, d.channel_account_id, d.campaign_id, d.caption,
         d.attempt_count, d.max_attempts, d.request_id, d.status, d.generation,
         d.provider_idempotency_key, d.publish_intent_at, d.reconciliation_required,
         d.last_attempt_id, d.external_request_id, d.external_status, d.platform_post_ref,
         a.status AS asset_status, a.deleted_at AS asset_deleted_at, a.current_version,
         v.version_no, v.scan_status, v.content_type, v.file_name,
         c.status AS channel_status, c.provider_code, c.external_account_ref,
         c.display_name AS channel_display_name, c.deleted_at AS channel_deleted_at,
         c.granted_scopes, c.auth_mode
    FROM media_distribution d
    LEFT JOIN media_asset a ON a.id = d.asset_id
    LEFT JOIN media_asset_version v ON v.asset_id = d.asset_id AND v.version_no = a.current_version
    LEFT JOIN media_channel_account c ON c.id = d.channel_account_id
   WHERE d.id = $1 AND d.tenant_id = $2`;

export const MANUAL_RESOLVE_SQL = `
UPDATE media_distribution
   SET status = $4,
       result = $5::jsonb,
       error_code = $6,
       error_message = $7,
       next_attempt_at = $8::timestamptz,
       reconciliation_required = false,
       reconciled_at = $9::timestamptz,
       published_at = $10::timestamptz,
       platform_post_ref = $11,
       external_status = $12,
       lease_owner = NULL,
       lease_until = NULL,
       updated_at = $13::timestamptz
 WHERE id = $1 AND tenant_id = $2 AND generation = $3
   AND status IN ('UNKNOWN_RESULT', 'PUBLISHING', 'PROCESSING')
RETURNING id`;

export type WorkerRowStatus =
  | 'SUCCEEDED'
  | 'FAILED'
  | 'RETRY_WAIT'
  | 'DEAD_LETTER'
  | 'UNKNOWN_RESULT'
  | 'RECONCILED'
  | 'SKIPPED'
  | 'ERROR';

export interface WorkerRowResult {
  distribution_id: string;
  tenant_id: string;
  attempt_no: number;
  status: WorkerRowStatus;
  error_code: string | null;
  /** True when the row reached a terminal state (SUCCEEDED / FAILED / DEAD_LETTER). */
  final: boolean;
  /** True when the write was rejected because the fencing token / lease was superseded. */
  fenced?: boolean;
  /** True when the terminal state was reached by reconciling the provider's own state. */
  reconciled?: boolean;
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
  unknown_result: number;
  reconciled: number;
  fenced: number;
  skipped: number;
  errored: number;
  results: WorkerRowResult[];
}

interface ClaimedRow {
  id: string;
  tenant_id: string;
  attempt_count: number;
  generation: number;
  attempt_id: string;
  provider_key: string;
  prior_status: string | null;
  prior_intent_at: string | null;
  ctx: Record<string, unknown> | null;
}

@Injectable()
export class MediaDistributionWorker implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger('MediaDistributionWorker');
  private readonly workerId: string;
  private readonly heartbeatMs: number;
  private timer: ReturnType<typeof setInterval> | null = null;
  private ticking = false;

  constructor(
    // 0066: the worker is a cross-tenant PLATFORM actor -> dedicated platform pool
    // (the platform RLS branch keys on current_user = 'gcos_platform_app'; GUCs are audit-only).
    @Inject(PLATFORM_DATABASE_POOL) private readonly pool: Pool,
    @Inject(ChannelAdapterRegistry) private readonly adapters: ChannelAdapterRegistry,
    @Optional() @Inject(MediaAnalyticsService) private readonly analytics?: MediaAnalyticsService,
    @Optional() @Inject(BusinessMeteringBridge) private readonly metering?: BusinessMeteringBridge,
  ) {
    this.workerId = resolveWorkerId();
    this.heartbeatMs = resolveLeaseHeartbeatMs();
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
          `claimed=${summary.claimed} succeeded=${summary.succeeded} failed=${summary.failed} retry_wait=${summary.retry_wait} dead_letter=${summary.dead_letter} unknown=${summary.unknown_result} fenced=${summary.fenced}`,
        );
      }
    } catch (error) {
      this.logger.warn(
        `MediaDistributionWorker tick failed: ${String((error as Error)?.message ?? error)}`,
      );
    } finally {
      this.ticking = false;
    }
  }

  /* ------------------------------ claim -------------------------------- */

  private async claimDue(
    now: Date,
    limit: number,
    tenantId?: string | null,
  ): Promise<ClaimedRow[]> {
    const nowIso = now.toISOString();
    const leaseUntilIso = new Date(now.getTime() + WORKER_LEASE_SECONDS * 1000).toISOString();
    return withPlatformContext(this.pool, WORKER_ACTOR, async (client) => {
      // R-4: a tenant-scoped caller (merchant dispatch) uses CLAIM_SCOPED_SQL
      // and can only claim rows of its own tenant. The platform background loop
      // (no tenantId) keeps the original 4-parameter cross-tenant CLAIM_SQL.
      // The platform GUC is only ever set inside the worker's own transaction.
      const claimed = tenantId
        ? await client.query<Record<string, unknown>>(CLAIM_SCOPED_SQL, [
            this.workerId,
            leaseUntilIso,
            nowIso,
            limit,
            tenantId,
          ])
        : await client.query<Record<string, unknown>>(CLAIM_SQL, [
            this.workerId,
            leaseUntilIso,
            nowIso,
            limit,
          ]);
      if (claimed.rows.length === 0) return [];
      await client.query(EXPIRE_STALE_ATTEMPTS_SQL, [
        claimed.rows.map((row) => String(row.id)),
        nowIso,
      ]);

      const rows: ClaimedRow[] = [];
      for (const claimedRow of claimed.rows) {
        const id = String(claimedRow.id);
        const tenantId = String(claimedRow.tenant_id);
        const merchantId = String(claimedRow.merchant_id);
        const attemptNo = Number(claimedRow.attempt_count);
        const generation = Number(claimedRow.generation ?? 0);
        const providerKey =
          String(claimedRow.provider_idempotency_key ?? '') || deriveProviderIdempotencyKey(id);

        const ctxResult = await client.query(CONTEXT_SQL, [id, tenantId, this.workerId]);
        const ctx = (ctxResult.rows[0] as Record<string, unknown> | undefined) ?? null;
        const providerCode =
          ctx?.provider_code === null || ctx?.provider_code === undefined
            ? null
            : String(ctx.provider_code);
        const adapterName = providerCode ? (this.adapters.get(providerCode)?.code ?? null) : null;

        const attemptId = newUlid();
        await client.query(INSERT_ATTEMPT_SQL, [
          attemptId,
          id,
          tenantId,
          merchantId,
          attemptNo,
          ATTEMPT_STATUS_PROCESSING,
          this.workerId,
          (claimedRow.request_id as string | null) ?? null,
          nowIso,
          generation,
          providerKey,
          adapterName,
        ]);
        await client.query(ATTACH_ATTEMPT_SQL, [id, tenantId, providerKey, attemptId, nowIso]);

        rows.push({
          id,
          tenant_id: tenantId,
          attempt_count: attemptNo,
          generation,
          attempt_id: attemptId,
          provider_key: providerKey,
          prior_status:
            claimedRow.prior_status === null || claimedRow.prior_status === undefined
              ? null
              : String(claimedRow.prior_status),
          prior_intent_at:
            claimedRow.prior_intent_at === null || claimedRow.prior_intent_at === undefined
              ? null
              : String(claimedRow.prior_intent_at),
          ctx,
        });
      }
      return rows;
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
    reconciled: boolean,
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
        reconciled,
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

  private buildAccountRef(ctx: Record<string, unknown>): ChannelAccountRef {
    return {
      id: String(ctx.channel_account_id),
      providerCode: String(ctx.provider_code),
      externalAccountRef: (ctx.external_account_ref as string | null) ?? null,
      displayName: String(ctx.channel_display_name ?? ''),
      status: String(ctx.channel_status) as ChannelStatus,
      grantedScopes: Array.isArray(ctx.granted_scopes) ? (ctx.granted_scopes as string[]) : [],
      authMode: String(ctx.auth_mode ?? 'MOCK'),
    };
  }

  private buildPublishRequest(
    row: ClaimedRow,
    ctx: Record<string, unknown>,
    now: Date,
  ): ReliablePublishRequest {
    return {
      distributionId: row.id,
      tenantId: row.tenant_id,
      attemptNo: row.attempt_count,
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
      channelAccountRef: this.buildAccountRef(ctx),
      now: now.toISOString(),
      providerIdempotencyKey: row.provider_key,
      generation: row.generation,
    };
  }

  /** A thrown adapter error is UNKNOWN unless it is a definite account-state failure. */
  private failureFromError(normalized: {
    code: string;
    message: string;
    retryable: boolean;
  }): ReliablePublishResult {
    const definite: string[] = [
      CHANNEL_ERROR_CODES.notConnected,
      CHANNEL_ERROR_CODES.authExpired,
      CHANNEL_ERROR_CODES.insufficientScope,
      CHANNEL_ERROR_CODES.channelPaused,
      CHANNEL_ERROR_CODES.channelError,
    ];
    const isDefinite = definite.includes(normalized.code);
    return {
      status: 'FAILED',
      retryable: !isDefinite,
      errorCode: normalized.code,
      errorMessage: normalized.message,
      platformPostRef: null,
      result: null,
      uncertain: !isDefinite,
      externalRequestId: null,
      externalStatus: isDefinite ? EXTERNAL_STATUS.failed : EXTERNAL_STATUS.unknown,
      resultPayload: null,
      duplicate: false,
    };
  }

  private precheckFailure(code: string, message: string): ReliablePublishResult {
    return {
      status: 'FAILED',
      retryable: false,
      errorCode: code,
      errorMessage: message,
      platformPostRef: null,
      result: null,
      uncertain: false,
      externalRequestId: null,
      externalStatus: EXTERNAL_STATUS.failed,
      resultPayload: null,
      duplicate: false,
    };
  }

  /** Short transaction: PROCESSING -> PUBLISHING (fenced). */
  private async beginPublish(row: ClaimedRow, now: Date): Promise<boolean> {
    return withPlatformContext(this.pool, WORKER_ACTOR, async (client) => {
      const updated = await client.query(BEGIN_PUBLISH_SQL, [
        row.id,
        row.tenant_id,
        row.generation,
        now.toISOString(),
        this.workerId,
      ]);
      if ((updated.rowCount ?? 0) === 0) return false;
      // Fenced touch of the attempt: it stays PROCESSING while in flight.
      await client.query(
        `UPDATE media_distribution_attempt
            SET status = $3
          WHERE id = $1 AND tenant_id = $2 AND generation = $4`,
        [row.attempt_id, row.tenant_id, ATTEMPT_STATUS_IN_FLIGHT, row.generation],
      );
      return true;
    });
  }

  /** Lease heartbeat while the external call is in flight. */
  private async renewLease(row: ClaimedRow, now: Date): Promise<boolean> {
    try {
      return await withPlatformContext(this.pool, WORKER_ACTOR, async (client) => {
        const updated = await client.query(HEARTBEAT_SQL, [
          row.id,
          row.tenant_id,
          row.generation,
          new Date(now.getTime() + WORKER_LEASE_SECONDS * 1000).toISOString(),
          now.toISOString(),
          this.workerId,
        ]);
        return (updated.rowCount ?? 0) > 0;
      });
    } catch {
      return false;
    }
  }

  /** External call, executed OUTSIDE any database transaction. */
  private async callAdapter(
    row: ClaimedRow,
    ctx: Record<string, unknown>,
    now: Date,
  ): Promise<{ result: ReliablePublishResult; leaseLost: boolean }> {
    const providerCode = String(ctx.provider_code);
    const adapter = this.adapters.get(providerCode);
    if (!adapter) {
      return {
        result: this.precheckFailure(
          'PROVIDER_UNSUPPORTED',
          'No channel adapter is registered for this provider',
        ),
        leaseLost: false,
      };
    }
    const request = this.buildPublishRequest(row, ctx, now);

    let leaseLost = false;
    const heartbeat = setInterval(() => {
      void this.renewLease(row, new Date()).then((ok) => {
        if (!ok) leaseLost = true;
      });
    }, this.heartbeatMs);
    if (typeof heartbeat.unref === 'function') heartbeat.unref();

    try {
      const result = await adapter.publishReliable(request);
      return { result, leaseLost };
    } catch (error) {
      return { result: this.failureFromError(adapter.normalizeError(error)), leaseLost };
    } finally {
      clearInterval(heartbeat);
    }
  }

  /** External reconciliation lookup, executed OUTSIDE any database transaction. */
  private async queryExternal(
    row: { id: string; tenant_id: string; attempt_count: number; provider_key: string },
    ctx: Record<string, unknown>,
    now: Date,
  ): Promise<{
    state: ExternalPublishState | null;
    adapter: ReturnType<ChannelAdapterRegistry['get']>;
  }> {
    const providerCode =
      ctx.provider_code === null || ctx.provider_code === undefined
        ? null
        : String(ctx.provider_code);
    const adapter = providerCode ? this.adapters.get(providerCode) : null;
    if (!adapter) return { state: null, adapter: null };
    try {
      const state = await adapter.queryResult({
        providerIdempotencyKey: row.provider_key,
        distributionId: row.id,
        attemptNo: row.attempt_count,
        providerCode: String(providerCode),
        now: now.toISOString(),
      });
      return { state, adapter };
    } catch {
      return {
        state: {
          found: false,
          state: EXTERNAL_STATUS.unknown,
          externalRequestId: null,
          platformPostRef: null,
          publishedAt: null,
          payload: null,
          uncertain: true,
        },
        adapter,
      };
    }
  }

  private async fenceAttempt(row: ClaimedRow, now: Date, reason: string): Promise<WorkerRowResult> {
    try {
      await withPlatformContext(this.pool, WORKER_ACTOR, async (client) => {
        await client.query(FENCE_ATTEMPT_SQL, [
          row.attempt_id,
          row.tenant_id,
          now.toISOString(),
          CHANNEL_ERROR_CODES.fenced,
          reason,
          row.generation,
        ]);
      });
    } catch {
      // fencing is best-effort; the row is already owned by a newer generation
    }
    return {
      distribution_id: row.id,
      tenant_id: row.tenant_id,
      attempt_no: row.attempt_count,
      status: 'SKIPPED',
      error_code: CHANNEL_ERROR_CODES.fenced,
      final: false,
      fenced: true,
    };
  }

  /** Server-owned action from the distribution's own asset content type. */
  private meteredActionFor(ctx: Record<string, unknown>): MeteredBusinessAction {
    const contentType = String(ctx.content_type ?? ctx.asset_content_type ?? '').toLowerCase();
    return contentType.startsWith('video/') ? 'VIDEO_PUBLISH' : 'POST_PUBLISH';
  }

  /**
   * THE single metering hook for EVERY real publish-success path: worker
   * SUCCEEDED, provider reconciliation and manual PUBLISHED all go through the
   * real Bridge.meterAndConfirmOnClient on the caller's transaction client.
   * A throw here rolls the success transaction back, so a publish can never be
   * committed as SUCCEEDED without usage. The stable provider idempotency key
   * stays on the row for the next reconciliation to recover the metering.
   */
  private async meterSuccessInTx(
    client: PoolClient,
    row: { id: string; tenant_id: string; provider_key?: string | null },
    ctx: Record<string, unknown>,
    occurredAt: string,
    correlationId?: string | null,
  ): Promise<void> {
    if (!this.metering?.isEnabled()) return;
    await this.metering.meterAndConfirmOnClient(client, {
      tenantId: row.tenant_id,
      userId: String(ctx.merchant_id ?? WORKER_ACTOR_ID),
      action: this.meteredActionFor(ctx),
      businessRef: row.id,
      occurredAt,
      correlationId: correlationId ?? row.provider_key ?? row.id,
    });
  }

  /**
   * Terminal FAILURE / DEAD_LETTER: release the reservation in the SAME tx so
   * a failed publish never holds quota. RETRY_WAIT / UNKNOWN_RESULT deliberately
   * do NOT call this — their reservation must survive for the retry / reconcile.
   */
  private async releaseFailureInTx(
    client: PoolClient,
    row: { id: string; tenant_id: string },
    ctx: Record<string, unknown>,
  ): Promise<void> {
    if (!this.metering?.isEnabled()) return;
    await this.metering.releaseByKeyOnClient(client, {
      tenantId: row.tenant_id,
      userId: String(ctx.merchant_id ?? WORKER_ACTOR_ID),
      action: this.meteredActionFor(ctx),
      businessRef: row.id,
    });
  }

  /** Short finalize transaction (fenced CAS). */
  private async finalize(
    row: ClaimedRow,
    ctx: Record<string, unknown>,
    decision: ReliableDecision,
    now: Date,
    reconciled: boolean,
  ): Promise<WorkerRowResult> {
    return withPlatformContext(this.pool, WORKER_ACTOR, async (client) => {
      const nowIso = now.toISOString();
      const resultJson = JSON.stringify(
        decision.resultPayload ?? { mock: true, simulated: true, adapter: 'mock', reconciled },
      );
      const publishedAt =
        decision.status === 'SUCCEEDED'
          ? ((decision.resultPayload?.published_at as string | undefined) ?? nowIso)
          : null;
      const reconciledAt = decision.status === 'SUCCEEDED' && reconciled ? nowIso : null;
      const updated = await client.query(FINALIZE_SQL, [
        row.id,
        row.tenant_id,
        row.generation,
        decision.status,
        resultJson,
        decision.errorCode,
        decision.errorMessage,
        decision.nextAttemptAt ? decision.nextAttemptAt.toISOString() : null,
        decision.platformPostRef,
        decision.externalRequestId,
        decision.externalStatus,
        decision.reconciliationRequired,
        reconciledAt,
        publishedAt,
        nowIso,
        this.workerId,
      ]);
      if ((updated.rowCount ?? 0) === 0) {
        await client.query(FENCE_ATTEMPT_SQL, [
          row.attempt_id,
          row.tenant_id,
          nowIso,
          CHANNEL_ERROR_CODES.fenced,
          'Finalize rejected: generation / lease / status no longer matches',
          row.generation,
        ]);
        return {
          distribution_id: row.id,
          tenant_id: row.tenant_id,
          attempt_no: row.attempt_count,
          status: 'SKIPPED' as const,
          error_code: CHANNEL_ERROR_CODES.fenced,
          final: false,
          fenced: true,
        };
      }

      if (decision.status === 'SUCCEEDED') {
        // Real success -> confirm + meter via the shared Bridge helper IN THIS
        // SAME transaction. Replays are idempotent; failures throw and roll back.
        await this.meterSuccessInTx(
          client,
          row,
          ctx,
          publishedAt ?? nowIso,
          decision.platformPostRef,
        );
        await this.insertMockTrafficEvents(
          client,
          {
            tenant_id: row.tenant_id,
            merchant_id: String(ctx.merchant_id),
            channel_account_id: (ctx.channel_account_id as string | null) ?? null,
            asset_id: (ctx.asset_id as string | null) ?? null,
            campaign_id: (ctx.campaign_id as string | null) ?? null,
            provider_code: (ctx.provider_code as string | null) ?? null,
          },
          row.id,
          row.attempt_count,
          decision.platformPostRef,
          now,
          reconciled,
        );
      } else if (decision.status === 'FAILED' || decision.status === 'DEAD_LETTER') {
        // Terminal failure -> free the reservation in this same transaction.
        // RETRY_WAIT / UNKNOWN_RESULT intentionally keep it for recovery.
        await this.releaseFailureInTx(client, row, ctx);
      }

      await client.query(CLOSE_ATTEMPT_SQL, [
        row.attempt_id,
        row.tenant_id,
        decision.attemptStatus,
        nowIso,
        decision.errorCode,
        decision.errorMessage,
        decision.externalRequestId,
        decision.externalStatus,
        JSON.stringify(decision.resultPayload ?? {}),
        null,
        row.generation,
      ]);

      return {
        distribution_id: row.id,
        tenant_id: row.tenant_id,
        attempt_no: row.attempt_count,
        status: decision.status as WorkerRowStatus,
        error_code: decision.errorCode,
        final: decision.status !== 'RETRY_WAIT' && decision.status !== 'UNKNOWN_RESULT',
        reconciled,
      };
    });
  }

  /** Fenced finalize for a recovery path that resolved the row by ASKING the provider. */
  private async finalizeReconciled(
    row: ClaimedRow,
    ctx: Record<string, unknown>,
    decision: ReliableDecision,
    now: Date,
  ): Promise<WorkerRowResult> {
    const result = await this.finalize(row, ctx, decision, now, true);
    if (result.fenced) return result;
    return { ...result, status: 'RECONCILED' };
  }

  /** Process one claimed row: recovery query -> publish -> fenced finalize. */ async processRow(
    row: ClaimedRow,
    now: Date,
  ): Promise<WorkerRowResult> {
    try {
      const ctx = row.ctx;
      if (!ctx) {
        return {
          distribution_id: row.id,
          tenant_id: row.tenant_id,
          attempt_no: row.attempt_count,
          status: 'SKIPPED',
          error_code: null,
          final: false,
        };
      }

      const maxAttempts = Number(ctx.max_attempts);

      // 1. Recovery: an external call may already have been issued.
      // CRASH RECOVERY: when a row is re-claimed from PROCESSING/PUBLISHING the
      // intent marker written by THAT claim is the authoritative evidence that an
      // external call may already have been issued. The pre-claim snapshot can be
      // NULL on the first re-claim, so use the current persisted marker here.
      // Fresh QUEUED/RETRY_WAIT rows keep the pre-claim snapshot semantics.
      const currentIntent = ctx.publish_intent_at;
      const persistedIntent =
        typeof currentIntent === 'string' || currentIntent instanceof Date
          ? currentIntent
          : row.prior_intent_at;
      const intentForRecovery =
        row.prior_status === 'PROCESSING' || row.prior_status === 'PUBLISHING'
          ? persistedIntent
          : row.prior_intent_at;
      const recovery = decideRecoveryAction({
        priorStatus: row.prior_status,
        priorIntentAt: intentForRecovery,
      });
      if (recovery === 'QUERY_EXTERNAL') {
        const { state } = await this.queryExternal(row, ctx, now);
        if (state) {
          const outcome = classifyExternalState(state);
          if (outcome === 'PUBLISHED') {
            const success = reconciledSuccess(state, now);
            const decision = classifyPublishOutcome({
              publish: {
                status: 'SUCCEEDED',
                retryable: false,
                errorCode: null,
                errorMessage: null,
                platformPostRef: success.platformPostRef,
                result: success.resultPayload,
                uncertain: false,
                externalRequestId: success.externalRequestId,
                externalStatus: success.externalStatus,
                resultPayload: success.resultPayload,
                duplicate: false,
              },
              attemptCount: row.attempt_count,
              maxAttempts,
              now,
            });
            return await this.finalizeReconciled(row, ctx, decision, now);
          }
          if (outcome === 'EXTERNAL_FAILED') {
            const decision = classifyPublishOutcome({
              publish: {
                status: 'FAILED',
                retryable: true,
                errorCode: 'EXTERNAL_FAILED',
                errorMessage: 'Provider reports the publish request failed',
                platformPostRef: null,
                result: null,
                uncertain: false,
                externalRequestId: state.externalRequestId ?? null,
                externalStatus: EXTERNAL_STATUS.failed,
                resultPayload: state.payload ?? null,
                duplicate: false,
              },
              attemptCount: row.attempt_count,
              maxAttempts,
              now,
            });
            return await this.finalize(row, ctx, decision, now, true);
          }
          if (outcome === 'STILL_UNKNOWN') {
            const decision = classifyPublishOutcome({
              publish: {
                status: 'TIMEOUT',
                retryable: true,
                errorCode: CHANNEL_ERROR_CODES.resultUnknown,
                errorMessage: 'External result is still unknown; manual review may be required',
                platformPostRef: null,
                result: null,
                uncertain: true,
                externalRequestId: state.externalRequestId ?? null,
                externalStatus: state.state ?? EXTERNAL_STATUS.unknown,
                resultPayload: state.payload ?? null,
                duplicate: false,
              },
              attemptCount: row.attempt_count,
              maxAttempts,
              now,
            });
            return await this.finalize(row, ctx, decision, now, true);
          }
          // NOT_FOUND: the provider never accepted the request -> safe to publish.
        }
      }

      // 2. Publish path: PROCESSING -> PUBLISHING (fenced) BEFORE the external call.
      const began = await this.beginPublish(row, now);
      if (!began) {
        return await this.fenceAttempt(
          row,
          now,
          'Publish intent rejected: generation / lease / status no longer matches',
        );
      }

      const providerCode =
        ctx.provider_code === null || ctx.provider_code === undefined
          ? null
          : String(ctx.provider_code);
      const adapter = providerCode ? this.adapters.get(providerCode) : null;
      const precheck = evaluatePublishPreconditions({
        asset: ctx.asset_id
          ? {
              id: String(ctx.asset_id),
              status: String(ctx.asset_status ?? 'DELETED'),
              deleted: Boolean(ctx.asset_deleted_at),
            }
          : null,
        assetScanStatus:
          ctx.scan_status === null || ctx.scan_status === undefined
            ? null
            : String(ctx.scan_status),
        channelAccount: ctx.channel_account_id
          ? { id: String(ctx.channel_account_id), deleted: Boolean(ctx.channel_deleted_at) }
          : null,
        adapterAvailable: adapter !== null,
      });

      const publish = precheck
        ? this.precheckFailure(precheck.code, precheck.message)
        : (await this.callAdapter(row, ctx, now)).result;

      const decision = classifyPublishOutcome({
        publish,
        attemptCount: row.attempt_count,
        maxAttempts,
        now,
      });
      return await this.finalize(row, ctx, decision, now, false);
    } catch (error) {
      this.logger.warn(
        `Distribution ${row.id} attempt ${row.attempt_count} failed in worker transaction: ${String((error as Error)?.message ?? error)}`,
      );
      return {
        distribution_id: row.id,
        tenant_id: row.tenant_id,
        attempt_no: row.attempt_count,
        status: 'ERROR',
        error_code: 'WORKER_TRANSACTION_FAILED',
        final: false,
      };
    }
  }

  /* ------------------------- reconciliation API ------------------------ */

  /**
   * Merchant-triggered reconciliation of one row (tenant-scoped identity check).
   * Resolves UNKNOWN_RESULT / PUBLISHING / PROCESSING rows by ASKING the provider.
   */
  async reconcileOne(
    distributionId: string,
    tenantId: string,
    now: Date = new Date(),
  ): Promise<WorkerRowResult> {
    try {
      const loaded = await withPlatformContext(this.pool, WORKER_ACTOR, async (client) => {
        const result = await client.query(RECONCILE_LOAD_SQL, [distributionId, tenantId]);
        return (result.rows[0] as Record<string, unknown> | undefined) ?? null;
      });
      if (!loaded) {
        return {
          distribution_id: distributionId,
          tenant_id: tenantId,
          attempt_no: 0,
          status: 'SKIPPED',
          error_code: 'MEDIA_NOT_FOUND',
          final: false,
        };
      }
      const row: ClaimedRow = {
        id: String(loaded.id),
        tenant_id: String(loaded.tenant_id),
        attempt_count: Number(loaded.attempt_count),
        generation: Number(loaded.generation ?? 0),
        attempt_id: String(loaded.last_attempt_id ?? ''),
        provider_key:
          String(loaded.provider_idempotency_key ?? '') ||
          deriveProviderIdempotencyKey(distributionId),
        prior_status: String(loaded.status),
        prior_intent_at: (loaded.publish_intent_at as string | null) ?? null,
        ctx: loaded,
      };
      const { state } = await this.queryExternal(row, loaded, now);
      if (!state) {
        return {
          distribution_id: row.id,
          tenant_id: row.tenant_id,
          attempt_no: row.attempt_count,
          status: 'SKIPPED',
          error_code: 'PROVIDER_UNSUPPORTED',
          final: false,
        };
      }
      const outcome = classifyExternalState(state);
      if (outcome === 'PUBLISHED') {
        const success = reconciledSuccess(state, now);
        const decision = classifyPublishOutcome({
          publish: {
            status: 'SUCCEEDED',
            retryable: false,
            errorCode: null,
            errorMessage: null,
            platformPostRef: success.platformPostRef,
            result: success.resultPayload,
            uncertain: false,
            externalRequestId: success.externalRequestId,
            externalStatus: success.externalStatus,
            resultPayload: success.resultPayload,
            duplicate: false,
          },
          attemptCount: row.attempt_count,
          maxAttempts: Number(loaded.max_attempts),
          now,
        });
        return await this.finalizeReconcile(row, loaded, decision, now, 'RECONCILED');
      }
      if (outcome === 'STILL_UNKNOWN') {
        return {
          distribution_id: row.id,
          tenant_id: row.tenant_id,
          attempt_no: row.attempt_count,
          status: 'UNKNOWN_RESULT',
          error_code: CHANNEL_ERROR_CODES.resultUnknown,
          final: false,
        };
      }
      return {
        distribution_id: row.id,
        tenant_id: row.tenant_id,
        attempt_no: row.attempt_count,
        status: 'SKIPPED',
        error_code: outcome === 'NOT_FOUND' ? 'EXTERNAL_NOT_FOUND' : 'EXTERNAL_FAILED',
        final: false,
      };
    } catch (error) {
      this.logger.warn(
        `Reconcile ${distributionId} failed: ${String((error as Error)?.message ?? error)}`,
      );
      return {
        distribution_id: distributionId,
        tenant_id: tenantId,
        attempt_no: 0,
        status: 'ERROR',
        error_code: 'WORKER_TRANSACTION_FAILED',
        final: false,
      };
    }
  }

  /** Fenced finalize for a reconciliation path (generation guard only, no lease needed). */
  private async finalizeReconcile(
    row: ClaimedRow,
    ctx: Record<string, unknown>,
    decision: ReliableDecision,
    now: Date,
    status: WorkerRowStatus,
  ): Promise<WorkerRowResult> {
    return withPlatformContext(this.pool, WORKER_ACTOR, async (client) => {
      const nowIso = now.toISOString();
      const updated = await client.query(
        `UPDATE media_distribution
            SET status = $4, result = $5::jsonb, error_code = $6, error_message = $7,
                next_attempt_at = NULL, lease_owner = NULL, lease_until = NULL,
                platform_post_ref = $8, external_request_id = $9, external_status = $10,
                reconciliation_required = false, reconciled_at = $11::timestamptz,
                published_at = $12::timestamptz, updated_at = $13::timestamptz
          WHERE id = $1 AND tenant_id = $2 AND generation = $3
            AND status IN ('UNKNOWN_RESULT', 'PUBLISHING', 'PROCESSING')
          RETURNING id`,
        [
          row.id,
          row.tenant_id,
          row.generation,
          decision.status,
          JSON.stringify(decision.resultPayload ?? { reconciled: true }),
          decision.errorCode,
          decision.errorMessage,
          decision.platformPostRef,
          decision.externalRequestId,
          decision.externalStatus,
          nowIso,
          (decision.resultPayload?.published_at as string | undefined) ?? nowIso,
          nowIso,
        ],
      );
      if ((updated.rowCount ?? 0) === 0) {
        return {
          distribution_id: row.id,
          tenant_id: row.tenant_id,
          attempt_no: row.attempt_count,
          status: 'SKIPPED' as const,
          error_code: CHANNEL_ERROR_CODES.fenced,
          final: false,
          fenced: true,
        };
      }
      // Reconciled success is a REAL publish success: same Bridge path as a
      // direct worker success, so a repeated reconcile never double-meters.
      await this.meterSuccessInTx(
        client,
        row,
        ctx,
        (decision.resultPayload?.published_at as string | undefined) ?? nowIso,
        decision.platformPostRef,
      );
      await this.insertMockTrafficEvents(
        client,
        {
          tenant_id: row.tenant_id,
          merchant_id: String(ctx.merchant_id),
          channel_account_id: (ctx.channel_account_id as string | null) ?? null,
          asset_id: (ctx.asset_id as string | null) ?? null,
          campaign_id: (ctx.campaign_id as string | null) ?? null,
          provider_code: (ctx.provider_code as string | null) ?? null,
        },
        row.id,
        row.attempt_count,
        decision.platformPostRef,
        now,
        true,
      );
      if (row.attempt_id) {
        await client.query(
          `UPDATE media_distribution_attempt
              SET status = 'SUCCEEDED', finished_at = $3::timestamptz, error_code = NULL, error_message = NULL,
                  external_request_id = $4, external_status = $5, result_payload = $6::jsonb
            WHERE id = $1 AND tenant_id = $2`,
          [
            row.attempt_id,
            row.tenant_id,
            nowIso,
            decision.externalRequestId,
            decision.externalStatus,
            JSON.stringify(decision.resultPayload ?? {}),
          ],
        );
      }
      return {
        distribution_id: row.id,
        tenant_id: row.tenant_id,
        attempt_no: row.attempt_count,
        status,
        error_code: decision.errorCode,
        final: true,
        reconciled: true,
      };
    });
  }

  /** Explicit human decision for a row whose external result cannot be determined. */
  async resolveManually(
    distributionId: string,
    tenantId: string,
    outcome: 'PUBLISHED' | 'FAILED' | 'RETRY',
    note: string,
    actorId: string,
    now: Date = new Date(),
  ): Promise<WorkerRowResult> {
    return withPlatformContext(this.pool, WORKER_ACTOR, async (client) => {
      const loaded = await client.query(RECONCILE_LOAD_SQL, [distributionId, tenantId]);
      const row = loaded.rows[0] as Record<string, unknown> | undefined;
      if (!row) {
        return {
          distribution_id: distributionId,
          tenant_id: tenantId,
          attempt_no: 0,
          status: 'SKIPPED',
          error_code: 'MEDIA_NOT_FOUND',
          final: false,
        };
      }
      const nowIso = now.toISOString();
      const generation = Number(row.generation ?? 0);
      const status =
        outcome === 'PUBLISHED' ? 'SUCCEEDED' : outcome === 'FAILED' ? 'FAILED' : 'QUEUED';
      const result = JSON.stringify({
        manual_resolution: true,
        outcome,
        note,
        actor_id: actorId,
        resolved_at: nowIso,
      });
      const updated = await client.query(MANUAL_RESOLVE_SQL, [
        distributionId,
        tenantId,
        generation,
        status,
        result,
        outcome === 'PUBLISHED' ? null : 'MANUAL_RESOLUTION',
        outcome === 'PUBLISHED' ? null : `Manually resolved as ${outcome}: ${note}`,
        outcome === 'RETRY' ? nowIso : null,
        nowIso,
        outcome === 'PUBLISHED' ? nowIso : null,
        outcome === 'PUBLISHED' ? `manual_${distributionId}` : null,
        outcome === 'PUBLISHED' ? EXTERNAL_STATUS.published : EXTERNAL_STATUS.unknown,
        nowIso,
      ]);
      if ((updated.rowCount ?? 0) === 0) {
        return {
          distribution_id: distributionId,
          tenant_id: tenantId,
          attempt_no: Number(row.attempt_count),
          status: 'SKIPPED' as const,
          error_code: CHANNEL_ERROR_CODES.fenced,
          final: false,
          fenced: true,
        };
      }
      // Manual PUBLISHED is a real publish success and manual FAILED is a
      // terminal failure: both use the same Bridge hooks in THIS transaction.
      const meteringRow = {
        id: distributionId,
        tenant_id: tenantId,
        provider_key: (row.provider_idempotency_key as string | null) ?? null,
      };
      if (outcome === 'PUBLISHED') {
        await this.meterSuccessInTx(client, meteringRow, row, nowIso, `manual_${distributionId}`);
      } else if (outcome === 'FAILED') {
        await this.releaseFailureInTx(client, meteringRow, row);
      }
      return {
        distribution_id: distributionId,
        tenant_id: tenantId,
        attempt_no: Number(row.attempt_count),
        status: outcome === 'RETRY' ? 'SKIPPED' : (status as WorkerRowStatus),
        error_code: outcome === 'PUBLISHED' ? null : 'MANUAL_RESOLUTION',
        final: outcome !== 'RETRY',
        reconciled: true,
      };
    });
  }

  /* ------------------------------- runOnce ------------------------------ */

  /**
   * Claim and process one batch of due distributions.
   * @param now injectable clock for deterministic tests / replays.
   * @param options.limit batch size (1..50, default 10).
   * @param options.tenantId optional tenant scope; when set, only that tenant's rows are claimed.
   */
  async runOnce(
    now: Date = new Date(),
    options?: { limit?: number; tenantId?: string | null },
  ): Promise<WorkerRunSummary> {
    const startedAtMs = Date.now();
    const limit = resolveWorkerBatchLimit(options?.limit);
    // R-4: a tenant-scoped caller (merchant dispatch) may only claim rows of its
    // own tenant. The platform background loop omits tenantId and keeps the
    // cross-tenant claim. The platform GUC is still only ever set inside the
    // worker's own transactions, never on the merchant request path.
    const claimed = await this.claimDue(now, limit, options?.tenantId ?? null);
    const results: WorkerRowResult[] = [];
    for (const row of claimed) {
      results.push(await this.processRow(row, now));
    }

    const count = (status: WorkerRowStatus): number =>
      results.filter((result) => result.status === status).length;
    const summary: WorkerRunSummary = {
      worker_id: this.workerId,
      started_at: now.toISOString(),
      finished_at: new Date(now.getTime()).toISOString(),
      duration_ms: Date.now() - startedAtMs,
      claimed: claimed.length,
      succeeded: count('SUCCEEDED') + count('RECONCILED'),
      failed: count('FAILED'),
      retry_wait: count('RETRY_WAIT'),
      dead_letter: count('DEAD_LETTER'),
      unknown_result: count('UNKNOWN_RESULT'),
      reconciled: results.filter((result) => result.reconciled === true).length,
      fenced: results.filter((result) => result.fenced === true).length,
      skipped: count('SKIPPED'),
      errored: count('ERROR'),
      results,
    };

    // Best-effort: refresh today's analytics rollup for tenants that published something.
    if (this.analytics && summary.succeeded > 0) {
      const tenants = new Set(
        results
          .filter((result) => result.status === 'SUCCEEDED' || result.status === 'RECONCILED')
          .map((result) => result.tenant_id),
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

export type { ClaimedRow as WorkerClaimedRow };
