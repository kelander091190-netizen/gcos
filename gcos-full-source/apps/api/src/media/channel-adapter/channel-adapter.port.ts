import type { ChannelStatus } from '../media.constants';

/**
 * Channel adapter boundary (port).
 *
 * The native Media module NEVER talks to a real social platform. It talks to a
 * `ChannelAdapter` looked up by the provider code stored on the channel account
 * (provider catalog: public.media_channel_provider). The only registered
 * implementation in this phase is the deterministic Mock adapter.
 */

export interface ChannelCapabilities {
  image: boolean;
  video: boolean;
  text: boolean;
  max_caption: number;
  schedulable: boolean;
}

/** The subset of a channel account an adapter needs (no secrets are ever stored). */
export interface ChannelAccountRef {
  readonly id: string;
  readonly providerCode: string;
  readonly externalAccountRef: string | null;
  readonly displayName: string;
  readonly status: ChannelStatus;
  readonly grantedScopes: readonly string[];
  readonly authMode: string;
}

export interface ConnectInput {
  readonly accountId: string;
  readonly providerCode: string;
  readonly externalAccountRef: string | null;
  readonly displayName: string;
  readonly grantedScopes: readonly string[];
}

export interface ConnectResult {
  /** Status the account should be persisted with after the (mock) connect handshake. */
  readonly status: ChannelStatus;
  readonly externalAccountRef: string | null;
  readonly grantedScopes: readonly string[];
  readonly tokenExpiresAt: string | null;
  readonly error: string | null;
}

export interface HealthCheckResult {
  readonly status: ChannelStatus;
  readonly detail: string;
  readonly checkedAt: string;
}

export interface PublishAssetRef {
  readonly id: string;
  readonly versionNo: number;
  readonly fileName: string;
  readonly contentType: string;
}

export interface PublishRequest {
  readonly distributionId: string;
  readonly tenantId: string;
  readonly attemptNo: number;
  readonly caption: string | null;
  readonly asset: PublishAssetRef | null;
  readonly channelAccountRef: ChannelAccountRef;
  /** ISO timestamp supplied by the caller (worker) so mock output stays deterministic. */
  readonly now?: string;
}

export type PublishOutcomeStatus = 'SUCCEEDED' | 'FAILED' | 'TIMEOUT';

export interface PublishResult {
  readonly status: PublishOutcomeStatus;
  readonly retryable: boolean;
  readonly errorCode: string | null;
  readonly errorMessage: string | null;
  readonly platformPostRef: string | null;
  readonly result: Record<string, unknown> | null;
}

export interface QueryPublishInput {
  readonly distributionId: string;
  readonly attemptNo: number;
  readonly platformPostRef: string | null;
}

export interface QueryPublishResult {
  readonly found: boolean;
  readonly state: 'PUBLISHED' | 'UNKNOWN';
  readonly platformPostRef: string | null;
}

/* -------------------------------------------------------------------------- */
/* Reliable publish contract (external side effects must be idempotent and     */
/* queryable; a timeout is NEVER a failure — it is an UNKNOWN result).          */
/* -------------------------------------------------------------------------- */

export interface ReliablePublishRequest extends PublishRequest {
  /**
   * Stable provider-side idempotency key. It is derived from the distribution id
   * (and an optional logical publish key) and NEVER changes across retries, so a
   * duplicate external request is recognised by the provider as the same intent.
   */
  readonly providerIdempotencyKey: string;
  /** Fencing token (media_distribution.generation) of the claiming worker. */
  readonly generation: number;
}

export interface ReliablePublishResult extends PublishResult {
  /**
   * True when the external outcome is UNKNOWN (timeout, lost response, transport
   * error after the request may have been accepted). Callers MUST NOT treat it
   * as a failure: they persist UNKNOWN_RESULT + reconciliation_required and
   * query the provider later with the same idempotency key.
   */
  readonly uncertain: boolean;
  /** Provider-side request identifier (when the provider returned one). */
  readonly externalRequestId: string | null;
  /** Provider-side status vocabulary (PUBLISHED / FAILED / PENDING / UNKNOWN / NOT_FOUND). */
  readonly externalStatus: string | null;
  /** Raw provider payload to persist in media_distribution_attempt.result_payload. */
  readonly resultPayload: Record<string, unknown> | null;
  /** True when the provider recognised the request as a duplicate of an earlier one. */
  readonly duplicate: boolean;
}

export interface QueryResultInput {
  readonly providerIdempotencyKey: string;
  readonly distributionId: string;
  readonly attemptNo: number;
  readonly providerCode: string;
  readonly now?: string;
}

/** Authoritative external state for a provider idempotency key. */
export interface ExternalPublishState {
  /** true when the provider knows this key at all. */
  readonly found: boolean;
  /** PUBLISHED / FAILED / PENDING / UNKNOWN / NOT_FOUND. */
  readonly state: string;
  readonly externalRequestId: string | null;
  readonly platformPostRef: string | null;
  readonly publishedAt: string | null;
  readonly payload: Record<string, unknown> | null;
  /** true when even the query could not determine the state (transport error). */
  readonly uncertain: boolean;
}

export interface NormalizedChannelError {
  readonly code: string;
  readonly message: string;
  readonly retryable: boolean;
}

export interface DisconnectResult {
  readonly status: ChannelStatus;
  readonly detail: string;
}

export interface ChannelAdapter {
  /** Stable adapter code (e.g. 'mock'); matched against provider code prefix. */
  readonly code: string;
  /** Adapter-default capabilities (the DB provider catalog stays authoritative). */
  capabilities(): ChannelCapabilities;
  connect(input: ConnectInput): ConnectResult | Promise<ConnectResult>;
  healthCheck(account: ChannelAccountRef): HealthCheckResult | Promise<HealthCheckResult>;
  publish(request: PublishRequest): Promise<PublishResult> | PublishResult;
  /**
   * Idempotent external publish. MUST be safe to call more than once with the
   * same `providerIdempotencyKey` and MUST report an unknown outcome as
   * `uncertain: true` instead of inventing a failure.
   */
  publishReliable(request: ReliablePublishRequest): Promise<ReliablePublishResult> | ReliablePublishResult;
  /** Authoritative lookup of a previous external publish by idempotency key. */
  queryResult(input: QueryResultInput): Promise<ExternalPublishState> | ExternalPublishState;
  queryPublish(input: QueryPublishInput): QueryPublishResult | Promise<QueryPublishResult>;
  /** Explicit merchant-triggered re-publish of a failed attempt. */
  retry(request: PublishRequest): Promise<PublishResult> | PublishResult;
  disconnect(account: ChannelAccountRef): DisconnectResult | Promise<DisconnectResult>;
  normalizeError(err: unknown): NormalizedChannelError;
}

/** Error codes emitted by adapters (persisted in media_distribution.error_code). */
export const CHANNEL_ERROR_CODES = {
  notConnected: 'NOT_CONNECTED',
  authExpired: 'AUTH_EXPIRED',
  insufficientScope: 'INSUFFICIENT_SCOPE',
  channelPaused: 'CHANNEL_PAUSED',
  channelError: 'CHANNEL_ERROR',
  publishFailed: 'PUBLISH_FAILED',
  rateLimited: 'RATE_LIMITED',
  timeout: 'TIMEOUT',
  adapterError: 'ADAPTER_ERROR',
  /** The provider accepted the request but the response never reached us. */
  responseLost: 'RESPONSE_LOST',
  /** The outcome cannot be determined even by querying the provider. */
  resultUnknown: 'RESULT_UNKNOWN',
  /** A stale worker tried to write after its fencing token was superseded. */
  fenced: 'FENCED',
  /** The row needs an external reconciliation before any transition. */
  reconcileRequired: 'RECONCILIATION_REQUIRED',
} as const;
