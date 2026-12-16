import {
  ACTIVE_DISTRIBUTION_STATUSES,
  CANCELLABLE_DISTRIBUTION_STATUSES,
  RETRYABLE_DISTRIBUTION_STATUSES,
  RETRY_BACKOFF_CAP_SECONDS,
  RETRY_BASE_BACKOFF_SECONDS,
  WORKER_BATCH_LIMIT,
  WORKER_BATCH_LIMIT_MAX,
  type DistributionAttemptStatus,
  type DistributionStatus,
} from './media.constants';
import type { PublishResult } from './channel-adapter/channel-adapter.port';

/**
 * Pure distribution state-machine logic shared by the worker and its tests.
 *
 * Status graph (media_distribution.status):
 *
 *   QUEUED ──claim──▶ PROCESSING ──success──▶ SUCCEEDED (terminal)
 *     ▲                   │ ├─non-retryable failure / precheck fail──▶ FAILED (terminal)
 *     │                   │ ├─retryable failure, attempt < max────────▶ RETRY_WAIT ──(next_attempt_at due)──▶ claim
 *     │                   │ ├─retryable failure, attempt >= max───────▶ DEAD_LETTER (terminal)
 *     │                   │ └─worker crash / lease expiry─────────────▶ reclaimed by lease-expiry claim
 *     │                   └─merchant cancel is rejected with 409 while PROCESSING
 *     ├─merchant retry── FAILED / DEAD_LETTER / CANCELLED
 *   QUEUED / RETRY_WAIT / DRAFT ──merchant cancel──▶ CANCELLED
 *   DRAFT: reserved, never produced by the current HTTP surface.
 */

export type DistributionDecisionStatus = Extract<
  DistributionStatus,
  'SUCCEEDED' | 'FAILED' | 'RETRY_WAIT' | 'DEAD_LETTER'
>;

export interface DistributionDecision {
  readonly status: DistributionDecisionStatus;
  readonly attemptStatus: Extract<DistributionAttemptStatus, 'SUCCEEDED' | 'FAILED' | 'TIMEOUT'>;
  readonly retryable: boolean;
  /** Backoff used only for RETRY_WAIT; null otherwise. */
  readonly backoffSeconds: number | null;
  /** Due time used only for RETRY_WAIT; null otherwise. */
  readonly nextAttemptAt: Date | null;
  readonly errorCode: string | null;
  readonly errorMessage: string | null;
}

/**
 * Exponential backoff: 10s * 2^(attempt-1), capped at 300s.
 * attempt 1 -> 10, 2 -> 20, 3 -> 40, 4 -> 80, 5 -> 160, 6+ -> 300.
 */
export function computeBackoffSeconds(attemptCount: number): number {
  const attempt = Number.isFinite(attemptCount) ? Math.max(1, Math.floor(attemptCount)) : 1;
  const raw = RETRY_BASE_BACKOFF_SECONDS * 2 ** (Math.min(attempt, 30) - 1);
  return Math.min(RETRY_BACKOFF_CAP_SECONDS, raw);
}

export function computeNextAttemptAt(now: Date, backoffSeconds: number): Date {
  return new Date(now.getTime() + backoffSeconds * 1000);
}

export interface DecideOutcomeInput {
  readonly publish: PublishResult;
  /** attempt_count AFTER the claim increment (1-based). */
  readonly attemptCount: number;
  readonly maxAttempts: number;
  readonly now: Date;
}

/**
 * Map an adapter PublishResult + attempt counters to the next distribution state.
 *  - SUCCEEDED adapter status -> SUCCEEDED (terminal)
 *  - non-retryable failure    -> FAILED (terminal, no further attempts)
 *  - retryable failure:
 *      attemptCount >= maxAttempts -> DEAD_LETTER (terminal, exhausted)
 *      otherwise                   -> RETRY_WAIT with next_attempt_at = now + backoff
 */
export function decideDistributionOutcome(input: DecideOutcomeInput): DistributionDecision {
  const { publish, now } = input;
  const attemptCount = Math.max(1, Math.floor(input.attemptCount));
  const maxAttempts = Math.max(1, Math.floor(input.maxAttempts));
  const attemptStatus: DistributionDecision['attemptStatus'] =
    publish.status === 'SUCCEEDED' ? 'SUCCEEDED' : publish.status === 'TIMEOUT' ? 'TIMEOUT' : 'FAILED';

  if (publish.status === 'SUCCEEDED') {
    return {
      status: 'SUCCEEDED',
      attemptStatus: 'SUCCEEDED',
      retryable: false,
      backoffSeconds: null,
      nextAttemptAt: null,
      errorCode: null,
      errorMessage: null,
    };
  }

  const errorCode = publish.errorCode ?? 'PUBLISH_FAILED';
  const errorMessage = publish.errorMessage ?? 'Publish failed';

  if (!publish.retryable) {
    return {
      status: 'FAILED',
      attemptStatus,
      retryable: false,
      backoffSeconds: null,
      nextAttemptAt: null,
      errorCode,
      errorMessage,
    };
  }

  if (attemptCount >= maxAttempts) {
    return {
      status: 'DEAD_LETTER',
      attemptStatus,
      retryable: true,
      backoffSeconds: null,
      nextAttemptAt: null,
      errorCode,
      errorMessage,
    };
  }

  const backoffSeconds = computeBackoffSeconds(attemptCount);
  return {
    status: 'RETRY_WAIT',
    attemptStatus,
    retryable: true,
    backoffSeconds,
    nextAttemptAt: computeNextAttemptAt(now, backoffSeconds),
    errorCode,
    errorMessage,
  };
}

/* -------------------------------------------------------------------------- */
/* Merchant-facing transition guards (HTTP endpoints).                         */
/* -------------------------------------------------------------------------- */

export function canRetryDistribution(status: DistributionStatus): boolean {
  return RETRYABLE_DISTRIBUTION_STATUSES.includes(status);
}

export function canCancelDistribution(status: DistributionStatus): boolean {
  return CANCELLABLE_DISTRIBUTION_STATUSES.includes(status);
}

export function isActiveDistributionStatus(status: DistributionStatus): boolean {
  return ACTIVE_DISTRIBUTION_STATUSES.includes(status);
}

/* -------------------------------------------------------------------------- */
/* Worker publish preconditions (evaluated AFTER claim, BEFORE adapter call).  */
/* -------------------------------------------------------------------------- */

export interface PrecheckAsset {
  readonly id: string;
  readonly status: string;
  readonly deleted: boolean;
}

export interface PrecheckChannelAccount {
  readonly id: string;
  readonly deleted: boolean;
}

export interface PublishPreconditionsInput {
  readonly asset: PrecheckAsset | null;
  /** scan_status of the asset's CURRENT version; null when no version row exists. */
  readonly assetScanStatus: string | null;
  readonly channelAccount: PrecheckChannelAccount | null;
  readonly adapterAvailable: boolean;
}

export interface PrecheckFailure {
  /** Persisted in media_distribution.error_code. */
  readonly code: string;
  readonly message: string;
  readonly retryable: false;
}

/**
 * Non-retryable publish gates. The scan gate is the authoritative enforcement of
 * "never publish an asset version whose scan is not CLEAN" (the API also checks
 * at queue time, but a newer version may have been uploaded since).
 */
export function evaluatePublishPreconditions(
  input: PublishPreconditionsInput,
): PrecheckFailure | null {
  if (!input.asset || input.asset.deleted || input.asset.status === 'DELETED') {
    return { code: 'ASSET_UNAVAILABLE', message: 'Referenced asset no longer exists', retryable: false };
  }
  if (input.asset.status === 'ARCHIVED') {
    return { code: 'ASSET_UNAVAILABLE', message: 'Referenced asset is archived', retryable: false };
  }
  if (input.assetScanStatus !== 'CLEAN') {
    return {
      code: 'ASSET_NOT_CLEAN',
      message: `Current asset version is not CLEAN (scan_status=${input.assetScanStatus ?? 'MISSING'})`,
      retryable: false,
    };
  }
  if (!input.channelAccount || input.channelAccount.deleted) {
    return {
      code: 'CHANNEL_ACCOUNT_UNAVAILABLE',
      message: 'Channel account no longer exists',
      retryable: false,
    };
  }
  if (!input.adapterAvailable) {
    return {
      code: 'PROVIDER_UNSUPPORTED',
      message: 'No channel adapter is registered for this provider',
      retryable: false,
    };
  }
  return null;
}

/* -------------------------------------------------------------------------- */
/* Worker configuration helpers (pure, env-injectable for tests).              */
/* -------------------------------------------------------------------------- */

/** Polling starts ONLY when MEDIA_WORKER_ENABLED === '1' (tests stay deterministic). */
export function isWorkerEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.MEDIA_WORKER_ENABLED === '1';
}

export function workerPollIntervalMs(env: NodeJS.ProcessEnv = process.env): number {
  const raw = Number(env.MEDIA_WORKER_INTERVAL_MS);
  if (!Number.isFinite(raw) || raw < 200 || raw > 60_000) return 2_000;
  return Math.floor(raw);
}

export function resolveWorkerId(env: NodeJS.ProcessEnv = process.env): string {
  const explicit = typeof env.MEDIA_WORKER_ID === 'string' ? env.MEDIA_WORKER_ID.trim() : '';
  if (explicit.length > 0 && explicit.length <= 80) return explicit;
  return `media-worker:${process.pid}`;
}

export function resolveWorkerBatchLimit(value?: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return WORKER_BATCH_LIMIT;
  return Math.min(WORKER_BATCH_LIMIT_MAX, Math.max(1, Math.floor(value)));
}
