import { createHash } from 'node:crypto';
import {
  LEAD_RETENTION_BATCH_LIMIT,
  LEAD_RETENTION_MAX_DAYS,
  LEAD_RETENTION_MIN_DAYS,
  PROVIDER_IDEMPOTENCY_PREFIX,
  PUBLIC_DEDUPE_WINDOW_SECONDS,
  PUBLIC_RATE_LIMIT_MAX,
  PUBLIC_RATE_LIMIT_WINDOW_MS,
  RECONCILE_BACKOFF_SECONDS,
  RETRY_BACKOFF_CAP_SECONDS,
  RETRY_BASE_BACKOFF_SECONDS,
  WORKER_LEASE_HEARTBEAT_MAX_MS,
  WORKER_LEASE_HEARTBEAT_MIN_MS,
  WORKER_LEASE_HEARTBEAT_MS,
  type DistributionStatus,
  type LeadRetentionPurgeMode,
} from './media.constants';
import type {
  ExternalPublishState,
  ReliablePublishResult,
} from './channel-adapter/channel-adapter.port';

/**
 * Pure helpers for the RELIABLE external publish protocol.
 *
 * Rules encoded here (no DB, no Nest, fully unit-testable):
 *  1. The external call is idempotent by a STABLE provider key that never changes
 *     across retries.
 *  2. A timeout / lost response / transport error is UNKNOWN, never a failure:
 *     the distribution goes to UNKNOWN_RESULT with reconciliation_required and is
 *     only resolved by querying the provider (or by an explicit manual decision).
 *  3. A fencing token (media_distribution.generation) + lease_owner guard every
 *     write, so a late result from an old worker can never overwrite a newer one.
 *  4. Recovery after a crash MUST query the provider before publishing again.
 */

/* -------------------------------------------------------------------------- */
/* Provider idempotency key                                                    */
/* -------------------------------------------------------------------------- */

/**
 * Stable provider-side idempotency key: derived from the distribution id and an
 * optional logical publish key (defaults to 'publish'). It is persisted once in
 * media_distribution.provider_idempotency_key and reused for every retry, so the
 * provider recognises a re-send as the same intent instead of double publishing.
 */
export function deriveProviderIdempotencyKey(distributionId: string, logicalKey = 'publish'): string {
  const safeLogical = logicalKey.replace(/[^A-Za-z0-9._:-]/g, '-').slice(0, 64) || 'publish';
  return `${PROVIDER_IDEMPOTENCY_PREFIX}:${distributionId}:${safeLogical}`;
}

/* -------------------------------------------------------------------------- */
/* Outcome classification (unknown != failed)                                  */
/* -------------------------------------------------------------------------- */

export type ReliableDecisionStatus =
  | 'SUCCEEDED'
  | 'RETRY_WAIT'
  | 'FAILED'
  | 'DEAD_LETTER'
  | 'UNKNOWN_RESULT';

export type ReliableAttemptStatus = 'PROCESSING' | 'SUCCEEDED' | 'FAILED' | 'TIMEOUT' | 'UNKNOWN' | 'FENCED';

export interface ReliableDecision {
  readonly status: ReliableDecisionStatus;
  readonly attemptStatus: ReliableAttemptStatus;
  readonly retryable: boolean;
  readonly uncertain: boolean;
  readonly reconciliationRequired: boolean;
  readonly backoffSeconds: number | null;
  readonly nextAttemptAt: Date | null;
  readonly errorCode: string | null;
  readonly errorMessage: string | null;
  readonly externalRequestId: string | null;
  readonly externalStatus: string | null;
  readonly platformPostRef: string | null;
  readonly resultPayload: Record<string, unknown> | null;
}

export function computeBackoff(attemptCount: number): number {
  const attempt = Number.isFinite(attemptCount) ? Math.max(1, Math.floor(attemptCount)) : 1;
  const raw = RETRY_BASE_BACKOFF_SECONDS * 2 ** (Math.min(attempt, 30) - 1);
  return Math.min(RETRY_BACKOFF_CAP_SECONDS, raw);
}

/**
 * Map an adapter result to the next distribution state.
 *  - uncertain               -> UNKNOWN_RESULT (+ reconciliation_required, re-check backoff)
 *  - SUCCEEDED               -> SUCCEEDED
 *  - definite non-retryable  -> FAILED
 *  - definite retryable:
 *      attempt >= max        -> DEAD_LETTER
 *      otherwise             -> RETRY_WAIT with exponential backoff
 */
export function classifyPublishOutcome(input: {
  publish: ReliablePublishResult;
  attemptCount: number;
  maxAttempts: number;
  now: Date;
}): ReliableDecision {
  const { publish, now } = input;
  const attemptCount = Math.max(1, Math.floor(input.attemptCount));
  const maxAttempts = Math.max(1, Math.floor(input.maxAttempts));
  const base = {
    externalRequestId: publish.externalRequestId ?? null,
    externalStatus: publish.externalStatus ?? null,
    platformPostRef: publish.platformPostRef ?? null,
    resultPayload: publish.resultPayload ?? publish.result ?? null,
  };

  if (publish.uncertain === true) {
    return {
      status: 'UNKNOWN_RESULT',
      attemptStatus: 'UNKNOWN',
      retryable: true,
      uncertain: true,
      reconciliationRequired: true,
      backoffSeconds: RECONCILE_BACKOFF_SECONDS,
      nextAttemptAt: new Date(now.getTime() + RECONCILE_BACKOFF_SECONDS * 1000),
      errorCode: publish.errorCode ?? 'RESULT_UNKNOWN',
      errorMessage: publish.errorMessage ?? 'External publish outcome is unknown',
      ...base,
      platformPostRef: null,
    };
  }

  if (publish.status === 'SUCCEEDED') {
    return {
      status: 'SUCCEEDED',
      attemptStatus: 'SUCCEEDED',
      retryable: false,
      uncertain: false,
      reconciliationRequired: false,
      backoffSeconds: null,
      nextAttemptAt: null,
      errorCode: null,
      errorMessage: null,
      ...base,
    };
  }

  const errorCode = publish.errorCode ?? 'PUBLISH_FAILED';
  const errorMessage = publish.errorMessage ?? 'Publish failed';
  const attemptStatus: ReliableAttemptStatus = publish.status === 'TIMEOUT' ? 'TIMEOUT' : 'FAILED';

  if (!publish.retryable) {
    return {
      status: 'FAILED',
      attemptStatus,
      retryable: false,
      uncertain: false,
      reconciliationRequired: false,
      backoffSeconds: null,
      nextAttemptAt: null,
      errorCode,
      errorMessage,
      ...base,
      platformPostRef: null,
    };
  }

  if (attemptCount >= maxAttempts) {
    return {
      status: 'DEAD_LETTER',
      attemptStatus,
      retryable: true,
      uncertain: false,
      reconciliationRequired: false,
      backoffSeconds: null,
      nextAttemptAt: null,
      errorCode,
      errorMessage,
      ...base,
      platformPostRef: null,
    };
  }

  const backoffSeconds = computeBackoff(attemptCount);
  return {
    status: 'RETRY_WAIT',
    attemptStatus,
    retryable: true,
    uncertain: false,
    reconciliationRequired: false,
    backoffSeconds,
    nextAttemptAt: new Date(now.getTime() + backoffSeconds * 1000),
    errorCode,
    errorMessage,
    ...base,
    platformPostRef: null,
  };
}

/* -------------------------------------------------------------------------- */
/* Recovery after a crash / lease expiry                                       */
/* -------------------------------------------------------------------------- */

export type RecoveryAction = 'QUERY_EXTERNAL' | 'PUBLISH';

export interface RecoveryInput {
  /** Status the row had BEFORE this claim. */
  readonly priorStatus: string | null | undefined;
  /** publish_intent_at as it was BEFORE this claim (null = no external call was ever intended). */
  readonly priorIntentAt: string | Date | null | undefined;
}

/**
 * A re-claimed row MUST first ask the provider what happened when an external
 * call may already have been issued. Only a row that never intended to publish
 * (or whose intent marker is absent) may be published directly.
 */
export function decideRecoveryAction(input: RecoveryInput): RecoveryAction {
  const status = String(input.priorStatus ?? '');
  const hadIntent = input.priorIntentAt !== null && input.priorIntentAt !== undefined;
  if (hadIntent) return 'QUERY_EXTERNAL';
  if (status === 'UNKNOWN_RESULT' || status === 'PUBLISHING') return 'QUERY_EXTERNAL';
  return 'PUBLISH';
}

/* -------------------------------------------------------------------------- */
/* External query result -> decision                                           */
/* -------------------------------------------------------------------------- */

export type QueryOutcome = 'PUBLISHED' | 'EXTERNAL_FAILED' | 'NOT_FOUND' | 'STILL_UNKNOWN';

export function classifyExternalState(state: ExternalPublishState): QueryOutcome {
  if (state.uncertain === true) return 'STILL_UNKNOWN';
  const value = String(state.state ?? '').toUpperCase();
  if (state.found && value === 'PUBLISHED') return 'PUBLISHED';
  if (value === 'FAILED') return 'EXTERNAL_FAILED';
  if (value === 'PENDING') return 'STILL_UNKNOWN';
  return 'NOT_FOUND';
}

/** A reconciled success carries the provider's own identifiers and timestamps. */
export function reconciledSuccess(state: ExternalPublishState, now: Date): {
  externalRequestId: string | null;
  externalStatus: string;
  platformPostRef: string | null;
  publishedAt: string;
  resultPayload: Record<string, unknown>;
} {
  const publishedAt = state.publishedAt ?? now.toISOString();
  return {
    externalRequestId: state.externalRequestId ?? null,
    externalStatus: 'PUBLISHED',
    platformPostRef: state.platformPostRef ?? null,
    publishedAt,
    resultPayload: {
      ...(state.payload ?? {}),
      reconciled: true,
      reconciled_at: now.toISOString(),
      published_at: publishedAt,
    },
  };
}

/* -------------------------------------------------------------------------- */
/* Lease heartbeat                                                             */
/* -------------------------------------------------------------------------- */

export function resolveLeaseHeartbeatMs(env: NodeJS.ProcessEnv = process.env): number {
  const raw = Number(env.MEDIA_WORKER_LEASE_HEARTBEAT_MS);
  if (!Number.isFinite(raw) || raw < WORKER_LEASE_HEARTBEAT_MIN_MS || raw > WORKER_LEASE_HEARTBEAT_MAX_MS) {
    return WORKER_LEASE_HEARTBEAT_MS;
  }
  return Math.floor(raw);
}

/* -------------------------------------------------------------------------- */
/* Public tracking redirect: rate limit, de-duplication, fingerprint            */
/* -------------------------------------------------------------------------- */

export interface PublicRateLimitConfig {
  readonly windowMs: number;
  readonly max: number;
  readonly dedupeWindowSeconds: number;
  /** Multi-instance deployments MUST enforce this at the gateway / shared store. */
  readonly scope: 'in-process';
}

export function resolvePublicRateLimitConfig(env: NodeJS.ProcessEnv = process.env): PublicRateLimitConfig {
  const windowMs = Number(env.MEDIA_PUBLIC_RATE_LIMIT_WINDOW_MS);
  const max = Number(env.MEDIA_PUBLIC_RATE_LIMIT_MAX);
  const dedupe = Number(env.MEDIA_PUBLIC_DEDUPE_WINDOW_SECONDS);
  return {
    windowMs:
      Number.isFinite(windowMs) && windowMs >= 1000 && windowMs <= 3_600_000
        ? Math.floor(windowMs)
        : PUBLIC_RATE_LIMIT_WINDOW_MS,
    max: Number.isFinite(max) && max >= 1 && max <= 100_000 ? Math.floor(max) : PUBLIC_RATE_LIMIT_MAX,
    dedupeWindowSeconds:
      Number.isFinite(dedupe) && dedupe >= 0 && dedupe <= 86_400
        ? Math.floor(dedupe)
        : PUBLIC_DEDUPE_WINDOW_SECONDS,
    scope: 'in-process',
  };
}

/**
 * Opaque, non-reversible fingerprint used ONLY for in-process rate limiting and
 * click de-duplication. Raw IP / User-Agent are never persisted or returned.
 */
export function fingerprintClient(parts: ReadonlyArray<string | null | undefined>, salt: string): string {
  const material = parts.map((part) => String(part ?? '')).join('\u0001');
  return createHash('sha256').update(`${salt}\u0001${material}`).digest('hex').slice(0, 32);
}

/** Stable, tenant-scoped de-duplication key for an ingested traffic event. */
export function deriveTrafficEventIdempotencyKey(input: {
  slug: string;
  eventType: string;
  visitorRef: string;
  occurredAt: string;
}): string {
  return createHash('sha256')
    .update(`${input.slug}|${input.eventType}|${input.visitorRef}|${input.occurredAt}`)
    .digest('hex')
    .slice(0, 40);
}

/* -------------------------------------------------------------------------- */
/* Growth funnel (never mixes simulated and first-party data)                   */
/* -------------------------------------------------------------------------- */

export interface FunnelCounts {
  readonly impressions: number;
  readonly clicks: number;
  readonly visits: number;
  readonly leads: number;
  readonly orders: number;
}

export interface FunnelStep {
  readonly step: 'IMPRESSIONS' | 'CLICKS' | 'VISITS' | 'LEADS' | 'ORDERS';
  readonly count: number;
  /** Rate against the PREVIOUS step; 0 when the previous step is 0 (never NaN). */
  readonly rate_from_previous: number;
}

export function buildFunnel(counts: FunnelCounts): FunnelStep[] {
  const steps: Array<[FunnelStep['step'], number, number]> = [
    ['IMPRESSIONS', counts.impressions, counts.impressions],
    ['CLICKS', counts.clicks, counts.impressions],
    ['VISITS', counts.visits, counts.clicks],
    ['LEADS', counts.leads, counts.visits],
    ['ORDERS', counts.orders, counts.leads],
  ];
  return steps.map(([step, count, previous]) => ({
    step,
    count: Math.max(0, Math.floor(Number.isFinite(count) ? count : 0)),
    rate_from_previous: previous > 0 ? Math.round((count / previous) * 10000) / 10000 : 0,
  }));
}

/* -------------------------------------------------------------------------- */
/* Lead retention policy + duplicate detection                                  */
/* -------------------------------------------------------------------------- */

export interface RetentionPolicyView {
  readonly enabled: boolean;
  readonly retention_days: number | null;
  readonly purge_mode: LeadRetentionPurgeMode;
  readonly decision_status: string;
  /** True when the policy exists but no business decision has been recorded yet. */
  readonly pending_business_decision: boolean;
  readonly destructive: boolean;
}

export function normalizeRetentionPolicy(row: Record<string, unknown> | null | undefined): RetentionPolicyView {
  const enabled = row?.enabled === true;
  const rawDays = row?.retention_days;
  const days =
    typeof rawDays === 'number' && Number.isInteger(rawDays) && rawDays >= LEAD_RETENTION_MIN_DAYS && rawDays <= LEAD_RETENTION_MAX_DAYS
      ? rawDays
      : null;
  const mode = String(row?.purge_mode ?? 'MARK_EXPIRED');
  const purgeMode: LeadRetentionPurgeMode = mode === 'ANONYMIZE' ? 'ANONYMIZE' : 'MARK_EXPIRED';
  const decisionStatus = String(row?.decision_status ?? 'PENDING_BUSINESS_DECISION');
  return {
    enabled,
    retention_days: days,
    purge_mode: purgeMode,
    decision_status: decisionStatus,
    pending_business_decision: decisionStatus === 'PENDING_BUSINESS_DECISION',
    // ANONYMIZE rewrites personal data; MARK_EXPIRED only stamps expired_at.
    destructive: purgeMode === 'ANONYMIZE',
  };
}

export function resolveRetentionBatchLimit(value?: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return LEAD_RETENTION_BATCH_LIMIT;
  return Math.min(1000, Math.max(1, Math.floor(value)));
}

/** Normalized identity used for lead duplicate detection (never persisted). */
export function leadDuplicateKey(input: {
  contactEmail?: string | null;
  contactPhone?: string | null;
  displayName?: string | null;
}): string | null {
  const email = typeof input.contactEmail === 'string' ? input.contactEmail.trim().toLowerCase() : '';
  if (email.length > 0) return `email:${email}`;
  const phone = typeof input.contactPhone === 'string' ? input.contactPhone.replace(/\D/g, '') : '';
  if (phone.length >= 7) return `phone:${phone}`;
  const name = typeof input.displayName === 'string' ? input.displayName.trim().toLowerCase() : '';
  if (name.length > 0) return `name:${name}`;
  return null;
}

/* -------------------------------------------------------------------------- */
/* Status helpers for the reliable protocol                                     */
/* -------------------------------------------------------------------------- */

export function isUncertainStatus(status: string | null | undefined): boolean {
  return String(status ?? '') === 'UNKNOWN_RESULT';
}

export function requiresReconciliation(row: {
  status?: string | null;
  reconciliation_required?: boolean | null;
}): boolean {
  if (row.reconciliation_required === true) return true;
  const status = String(row.status ?? '') as DistributionStatus;
  return status === 'UNKNOWN_RESULT';
}

/* -------------------------------------------------------------------------- */
/* External Growth funnel (4 public stages, mock traffic kept separate)        */
/* -------------------------------------------------------------------------- */

export type GrowthFunnelStageName = 'IMPRESSION' | 'CLICK' | 'LEAD' | 'CONVERSION';

export interface GrowthFunnelStage {
  readonly stage: GrowthFunnelStageName;
  readonly count: number;
  readonly conversion_rate: number;
}

export function buildGrowthFunnel(counts: {
  impressions: number;
  clicks: number;
  leads: number;
  conversions: number;
}): GrowthFunnelStage[] {
  const safe = (value: number): number => Math.max(0, Math.floor(Number.isFinite(value) ? value : 0));
  const steps: Array<[GrowthFunnelStageName, number, number]> = [
    ['IMPRESSION', safe(counts.impressions), 0],
    ['CLICK', safe(counts.clicks), safe(counts.impressions)],
    ['LEAD', safe(counts.leads), safe(counts.clicks)],
    ['CONVERSION', safe(counts.conversions), safe(counts.leads)],
  ];
  return steps.map(([stage, count, previous]) => ({
    stage,
    count,
    conversion_rate: previous > 0 ? Math.round((count / previous) * 10000) / 10000 : 0,
  }));
}
