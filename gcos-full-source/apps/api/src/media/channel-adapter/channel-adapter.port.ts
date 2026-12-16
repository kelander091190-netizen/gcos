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
} as const;
