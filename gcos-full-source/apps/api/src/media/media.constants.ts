/**
 * GCOS Media (native module) — shared vocabulary and pure state-machine tables.
 *
 * This file has NO NestJS / DB imports so it can be imported by DTOs, pure
 * logic modules and unit tests without bootstrapping anything.
 *
 * Ownership: apps/api/src/media/** + infrastructure/db/0060_phase_media_native_core*.sql.
 */

/** Same Crockford base32 shape as @gcos/shared isUlid (26 chars). */
export const MEDIA_ID_RE = /^[0-9A-HJKMNP-TV-Z]{26}$/;
export const MEDIA_ID_PATTERN = MEDIA_ID_RE.source;

/** Client-supplied business idempotency keys: 8-128 chars of [A-Za-z0-9._:-]. */
export const MEDIA_IDEMPOTENCY_KEY_RE = /^[A-Za-z0-9._:-]{8,128}$/;

/** Provider codes seeded by 0060 into public.media_channel_provider (Mock only). */
export const MOCK_PROVIDER_CODES = [
  'mock_social_feed',
  'mock_video_channel',
  'mock_shop_broadcast',
] as const;
export const PROVIDER_CODE_RE = /^[a-z][a-z0-9_]{1,63}$/;

export const CHANNEL_STATUSES = [
  'CONNECTED',
  'DISCONNECTED',
  'AUTH_EXPIRED',
  'INSUFFICIENT_SCOPE',
  'PAUSED',
  'ERROR',
] as const;
export type ChannelStatus = (typeof CHANNEL_STATUSES)[number];

/**
 * Channel states that require a merchant action ("needs attention").
 * PAUSED is an intentional merchant choice (resume is one click, not a repair)
 * and DISCONNECTED is an explicit end state, so neither counts as attention.
 */
export const CHANNEL_ATTENTION_STATUSES: readonly ChannelStatus[] = [
  'AUTH_EXPIRED',
  'INSUFFICIENT_SCOPE',
  'ERROR',
];

export const ASSET_STATUSES = ['DRAFT', 'ACTIVE', 'ARCHIVED', 'DELETED'] as const;
export type AssetStatus = (typeof ASSET_STATUSES)[number];

export const ASSET_REVIEW_STATUSES = ['NOT_REQUIRED', 'PENDING', 'APPROVED', 'REJECTED'] as const;
export type AssetReviewStatus = (typeof ASSET_REVIEW_STATUSES)[number];

export const ASSET_SOURCE_TYPES = ['UPLOAD', 'IMPORT'] as const;
export type AssetSourceType = (typeof ASSET_SOURCE_TYPES)[number];

export const SCAN_STATUSES = [
  'UPLOADED',
  'PENDING_SCAN',
  'SCANNING',
  'CLEAN',
  'INFECTED',
  'SCAN_FAILED',
  'QUARANTINED',
] as const;
export type ScanStatus = (typeof SCAN_STATUSES)[number];

/** Scans that are still in progress (counted as pending_scan in overview). */
export const PENDING_SCAN_STATUSES: readonly ScanStatus[] = [
  'UPLOADED',
  'PENDING_SCAN',
  'SCANNING',
];

/** Scans that permanently block publishing until a new clean version arrives. */
export const BLOCKED_SCAN_STATUSES: readonly ScanStatus[] = [
  'INFECTED',
  'SCAN_FAILED',
  'QUARANTINED',
];

export const DISTRIBUTION_STATUSES = [
  'DRAFT',
  'QUEUED',
  'PROCESSING',
  'RETRY_WAIT',
  'SUCCEEDED',
  'FAILED',
  'CANCELLED',
  'DEAD_LETTER',
] as const;
export type DistributionStatus = (typeof DISTRIBUTION_STATUSES)[number];

/** Terminal distribution states that a merchant may re-queue via /retry. */
export const RETRYABLE_DISTRIBUTION_STATUSES: readonly DistributionStatus[] = [
  'FAILED',
  'DEAD_LETTER',
  'CANCELLED',
];

/** States that a merchant may cancel (PROCESSING is deliberately excluded -> 409). */
export const CANCELLABLE_DISTRIBUTION_STATUSES: readonly DistributionStatus[] = [
  'DRAFT',
  'QUEUED',
  'RETRY_WAIT',
];

/** States that block archiving / deleting an asset or cancelling a channel. */
export const ACTIVE_DISTRIBUTION_STATUSES: readonly DistributionStatus[] = [
  'DRAFT',
  'QUEUED',
  'PROCESSING',
  'RETRY_WAIT',
];

/** Counted as "failed" in success/failure rate reporting. */
export const FAILED_DISTRIBUTION_STATUSES: readonly DistributionStatus[] = [
  'FAILED',
  'DEAD_LETTER',
];

export const DISTRIBUTION_ATTEMPT_STATUSES = ['PROCESSING', 'SUCCEEDED', 'FAILED', 'TIMEOUT'] as const;
export type DistributionAttemptStatus = (typeof DISTRIBUTION_ATTEMPT_STATUSES)[number];

export const TRAFFIC_EVENT_TYPES = ['IMPRESSION', 'CLICK', 'VISIT'] as const;
export type TrafficEventType = (typeof TRAFFIC_EVENT_TYPES)[number];

/**
 * Data provenance labels. Mock traffic is NEVER presented as real platform data:
 * MOCK_ADAPTER = produced by the deterministic mock channel adapter (worker),
 * GCOS_STORE   = first-party store visit events (recordStoreVisitEvent helper),
 * INTERNAL     = merchant-scoped internal ingest (tracking-link events).
 */
export const TRAFFIC_SOURCE_TYPES = ['MOCK_ADAPTER', 'GCOS_STORE', 'INTERNAL'] as const;
export type TrafficSourceType = (typeof TRAFFIC_SOURCE_TYPES)[number];

/** Synthetic source_type buckets used only inside media_analytics_daily. */
export const ROLLUP_LEAD_SOURCE = 'LEAD';
export const ROLLUP_ATTRIBUTION_SOURCE = 'ATTRIBUTION';
/** Trends are day-level aggregates across all sources. */
export const TREND_SOURCE_ALL = 'ALL';

export const INSIGHT_SEVERITIES = ['INFO', 'LOW', 'MEDIUM', 'HIGH'] as const;
export type InsightSeverity = (typeof INSIGHT_SEVERITIES)[number];

export const INSIGHT_STATUSES = ['OPEN', 'ACKNOWLEDGED', 'ACTIONED', 'DISMISSED'] as const;
export type InsightStatus = (typeof INSIGHT_STATUSES)[number];

/** Statuses that count as an "open" insight (dedupe target of the partial unique index). */
export const LIVE_INSIGHT_STATUSES: readonly InsightStatus[] = ['OPEN', 'ACKNOWLEDGED'];

export const LEAD_CONSENT_STATUSES = ['CONSENTED', 'WITHDRAWN', 'UNKNOWN'] as const;
export type LeadConsentStatus = (typeof LEAD_CONSENT_STATUSES)[number];

export const LEAD_STATUSES = ['NEW', 'CONTACTED', 'QUALIFIED', 'CONVERTED', 'LOST'] as const;
export type LeadStatus = (typeof LEAD_STATUSES)[number];

export const LEAD_STATUS_TRANSITIONS: Readonly<Record<LeadStatus, readonly LeadStatus[]>> = {
  NEW: ['CONTACTED', 'QUALIFIED', 'CONVERTED', 'LOST'],
  CONTACTED: ['QUALIFIED', 'CONVERTED', 'LOST'],
  QUALIFIED: ['CONVERTED', 'LOST'],
  LOST: ['CONTACTED', 'CONVERTED'],
  CONVERTED: [],
};

export function canTransitionLead(from: LeadStatus, to: LeadStatus): boolean {
  if (from === to) return true;
  return LEAD_STATUS_TRANSITIONS[from].includes(to);
}

export const LEAD_ACTIVITY_TYPES = [
  'NOTE',
  'STATUS_CHANGE',
  'ASSIGNMENT',
  'CONTACT',
  'CONVERSION',
] as const;
export type LeadActivityType = (typeof LEAD_ACTIVITY_TYPES)[number];

/** Activity types a merchant may append via POST leads/:id/activity. STATUS_CHANGE is system-written. */
export const MANUAL_LEAD_ACTIVITY_TYPES = ['NOTE', 'CONTACT', 'ASSIGNMENT', 'CONVERSION'] as const;
export type ManualLeadActivityType = (typeof MANUAL_LEAD_ACTIVITY_TYPES)[number];

export const CAMPAIGN_STATUSES = ['DRAFT', 'ACTIVE', 'PAUSED', 'ENDED'] as const;
export type CampaignStatus = (typeof CAMPAIGN_STATUSES)[number];

export const CAMPAIGN_STATUS_TRANSITIONS: Readonly<Record<CampaignStatus, readonly CampaignStatus[]>> =
  {
    DRAFT: ['ACTIVE', 'ENDED'],
    ACTIVE: ['PAUSED', 'ENDED'],
    PAUSED: ['ACTIVE', 'ENDED'],
    ENDED: [],
  };

export function canTransitionCampaign(from: CampaignStatus, to: CampaignStatus): boolean {
  if (from === to) return true;
  return CAMPAIGN_STATUS_TRANSITIONS[from].includes(to);
}

export const ATTRIBUTION_MODELS = ['FIRST_TOUCH', 'LAST_TOUCH', 'LINEAR'] as const;
export type AttributionModel = (typeof ATTRIBUTION_MODELS)[number];

/**
 * Reporting default: overview totals and daily rollups read ONLY this model so
 * an order is never triple-counted across the three attribution models.
 */
export const PRIMARY_ATTRIBUTION_MODEL: AttributionModel = 'LAST_TOUCH';

export const ATTRIBUTION_TOUCH_TYPES = ['CLICK', 'VISIT'] as const;

/** Worker / distribution constants. */
export const WORKER_BATCH_LIMIT = 10;
export const WORKER_BATCH_LIMIT_MAX = 50;
export const WORKER_LEASE_SECONDS = 60;
export const WORKER_ACTOR_ID = 'system:media-worker';
export const RETRY_BASE_BACKOFF_SECONDS = 10;
export const RETRY_BACKOFF_CAP_SECONDS = 300;
export const DEFAULT_MAX_ATTEMPTS = 3;
export const MAX_ATTEMPTS_LIMIT = 10;
export const MAX_BATCH_DISTRIBUTIONS = 50;
export const DEFAULT_PAGE_SIZE = 20;
export const MAX_PAGE_SIZE = 100;
export const MAX_CAPTION_LENGTH = 2200;

/** Provider capability default when the catalog row has no explicit value. */
export const DEFAULT_CAPABILITIES = {
  image: false,
  video: false,
  text: true,
  max_caption: 500,
  schedulable: false,
} as const;

/** Adapter marker tokens (documented in MEDIA_MOCK_ADAPTER_REPORT.md). */
export const MOCK_MARKERS = {
  failCaption: '[mock:fail]',
  timeoutCaption: '[mock:timeout]',
  rateLimitCaption: '[mock:ratelimit]',
  failRefPrefix: 'mock-fail-',
  timeoutRefPrefix: 'mock-timeout-',
  rateLimitRefPrefix: 'mock-rate-',
  expiredRefPrefix: 'mock-expired',
  noScopeRefPrefix: 'mock-noscope',
  pausedRefPrefix: 'mock-paused',
  disconnectedRefPrefix: 'mock-disconnected',
  errorRefPrefix: 'mock-error',
  postRefPrefix: 'mockpost_',
} as const;

/** Tables owned by migration 0060 (used by static tests / docs / diagnostics). */
export const MEDIA_TABLES = [
  'media_channel_provider',
  'media_channel_account',
  'media_asset',
  'media_asset_version',
  'media_campaign',
  'media_tracking_link',
  'media_distribution',
  'media_distribution_attempt',
  'media_traffic_event',
  'media_analytics_daily',
  'media_growth_insight',
  'media_lead',
  'media_lead_activity',
  'media_attribution_touch',
  'media_order_attribution',
] as const;

/** Tables that are append-only at the DB grant level (SELECT, INSERT only). */
export const APPEND_ONLY_MEDIA_TABLES = [
  'media_traffic_event',
  'media_lead_activity',
  'media_attribution_touch',
] as const;
