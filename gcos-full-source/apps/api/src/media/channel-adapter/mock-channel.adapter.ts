import {
  CHANNEL_STATUSES,
  DEFAULT_CAPABILITIES,
  EXTERNAL_STATUS,
  MOCK_MARKERS,
  type ChannelStatus,
} from '../media.constants';
import {
  CHANNEL_ERROR_CODES,
  type ChannelAccountRef,
  type ChannelAdapter,
  type ChannelCapabilities,
  type ConnectInput,
  type ConnectResult,
  type DisconnectResult,
  type ExternalPublishState,
  type HealthCheckResult,
  type NormalizedChannelError,
  type PublishRequest,
  type PublishResult,
  type QueryPublishInput,
  type QueryPublishResult,
  type QueryResultInput,
  type ReliablePublishRequest,
  type ReliablePublishResult,
} from './channel-adapter.port';

/**
 * Deterministic Mock channel adapter.
 *
 * There is no network, no OAuth and no real platform account. Every outcome is
 * a pure function of (account.status, account.external_account_ref, caption,
 * distributionId, attemptNo, now) so the same input always yields the same
 * output — see docs/internal-readiness/next-commerce-media/MEDIA_MOCK_ADAPTER_REPORT.md.
 *
 * Precedence for publish():
 *   1. account.status !== 'CONNECTED'  -> non-retryable failure keyed by status
 *   2. caption / external_account_ref marker -> TIMEOUT > RATE_LIMITED > PUBLISH_FAILED
 *      (all retryable; the worker decides RETRY_WAIT vs DEAD_LETTER)
 *   3. otherwise SUCCEEDED with platform_post_ref = 'mockpost_<distributionId>_<attemptNo>'
 */
export const MOCK_ADAPTER_CODE = 'mock';

const STATUS_FAILURE: Readonly<
  Record<Exclude<ChannelStatus, 'CONNECTED'>, { code: string; message: string }>
> = {
  DISCONNECTED: { code: CHANNEL_ERROR_CODES.notConnected, message: 'Channel account is not connected' },
  AUTH_EXPIRED: { code: CHANNEL_ERROR_CODES.authExpired, message: 'Channel authorization has expired' },
  INSUFFICIENT_SCOPE: {
    code: CHANNEL_ERROR_CODES.insufficientScope,
    message: 'Channel authorization lacks the publish scope',
  },
  PAUSED: { code: CHANNEL_ERROR_CODES.channelPaused, message: 'Channel account is paused' },
  ERROR: { code: CHANNEL_ERROR_CODES.channelError, message: 'Channel account is in an error state' },
};

const RETRYABLE_ERROR_CODES: readonly string[] = [
  CHANNEL_ERROR_CODES.publishFailed,
  CHANNEL_ERROR_CODES.rateLimited,
  CHANNEL_ERROR_CODES.timeout,
  CHANNEL_ERROR_CODES.adapterError,
];

/** Failure result without a post ref. */
export function mockFailure(
  code: string,
  message: string,
  options: { retryable: boolean; status?: 'FAILED' | 'TIMEOUT' },
): PublishResult {
  return {
    status: options.status ?? 'FAILED',
    retryable: options.retryable,
    errorCode: code,
    errorMessage: message,
    platformPostRef: null,
    result: null,
  };
}

function asChannelStatus(value: unknown): ChannelStatus {
  return (CHANNEL_STATUSES as readonly string[]).includes(String(value))
    ? (value as ChannelStatus)
    : 'ERROR';
}

function startsWithMarker(ref: string | null | undefined, prefix: string): boolean {
  return typeof ref === 'string' && ref.toLowerCase().startsWith(prefix);
}

/**
 * Resolve the initial status of a freshly bound mock account from the
 * operator-supplied external_account_ref prefix:
 *   mock-expired* -> AUTH_EXPIRED | mock-noscope* -> INSUFFICIENT_SCOPE
 *   mock-paused*  -> PAUSED       | mock-disconnected* -> DISCONNECTED
 *   mock-error*   -> ERROR        | anything else      -> CONNECTED
 */
export function resolveMockConnectStatus(externalAccountRef: string | null | undefined): ChannelStatus {
  const ref = typeof externalAccountRef === 'string' ? externalAccountRef.toLowerCase() : '';
  if (ref.startsWith(MOCK_MARKERS.expiredRefPrefix)) return 'AUTH_EXPIRED';
  if (ref.startsWith(MOCK_MARKERS.noScopeRefPrefix)) return 'INSUFFICIENT_SCOPE';
  if (ref.startsWith(MOCK_MARKERS.pausedRefPrefix)) return 'PAUSED';
  if (ref.startsWith(MOCK_MARKERS.disconnectedRefPrefix)) return 'DISCONNECTED';
  if (ref.startsWith(MOCK_MARKERS.errorRefPrefix)) return 'ERROR';
  return 'CONNECTED';
}

export class MockChannelAdapter implements ChannelAdapter {
  readonly code = MOCK_ADAPTER_CODE;

  capabilities(): ChannelCapabilities {
    return { ...DEFAULT_CAPABILITIES, text: true };
  }

  connect(input: ConnectInput): ConnectResult {
    const status = resolveMockConnectStatus(input.externalAccountRef);
    const error = status === 'CONNECTED' ? null : STATUS_FAILURE[status].message;
    return {
      status,
      externalAccountRef: input.externalAccountRef,
      grantedScopes: [...input.grantedScopes],
      tokenExpiresAt: null,
      error,
    };
  }

  healthCheck(account: ChannelAccountRef): HealthCheckResult {
    const status = asChannelStatus(account.status);
    return {
      status,
      detail:
        status === 'CONNECTED'
          ? 'Mock channel health check passed'
          : STATUS_FAILURE[status as Exclude<ChannelStatus, 'CONNECTED'>].message,
      checkedAt: new Date(0).toISOString(),
    };
  }

  publish(request: PublishRequest): PublishResult {
    const account = request.channelAccountRef;

    // 1. Account state gate (non-retryable: a worker retry cannot repair it).
    if (account.status !== 'CONNECTED') {
      const failure =
        STATUS_FAILURE[account.status as Exclude<ChannelStatus, 'CONNECTED'>] ??
        STATUS_FAILURE.ERROR;
      return mockFailure(failure.code, failure.message, { retryable: false });
    }

    // 2. Deterministic markers (retryable).
    const caption = request.caption ?? '';
    const ref = account.externalAccountRef ?? '';
    if (caption.includes(MOCK_MARKERS.timeoutCaption) || startsWithMarker(ref, MOCK_MARKERS.timeoutRefPrefix)) {
      return mockFailure(CHANNEL_ERROR_CODES.timeout, 'Mock publish timed out', {
        retryable: true,
        status: 'TIMEOUT',
      });
    }
    if (
      caption.includes(MOCK_MARKERS.rateLimitCaption) ||
      startsWithMarker(ref, MOCK_MARKERS.rateLimitRefPrefix)
    ) {
      return mockFailure(CHANNEL_ERROR_CODES.rateLimited, 'Mock publish rate limited', {
        retryable: true,
      });
    }
    if (caption.includes(MOCK_MARKERS.failCaption) || startsWithMarker(ref, MOCK_MARKERS.failRefPrefix)) {
      return mockFailure(CHANNEL_ERROR_CODES.publishFailed, 'Mock publish failed', {
        retryable: true,
      });
    }

    // 3. Success.
    const platformPostRef = `${MOCK_MARKERS.postRefPrefix}${request.distributionId}_${request.attemptNo}`;
    return {
      status: 'SUCCEEDED',
      retryable: false,
      errorCode: null,
      errorMessage: null,
      platformPostRef,
      result: {
        mock: true,
        simulated: true,
        adapter: MOCK_ADAPTER_CODE,
        provider_code: account.providerCode,
        distribution_id: request.distributionId,
        attempt_no: request.attemptNo,
        channel_account_id: account.id,
        asset_id: request.asset?.id ?? null,
        asset_version: request.asset?.versionNo ?? null,
        platform_post_ref: platformPostRef,
        published_at: request.now ?? null,
      },
    };
  }

  queryPublish(input: QueryPublishInput): QueryPublishResult {
    const found =
      typeof input.platformPostRef === 'string' &&
      input.platformPostRef.startsWith(MOCK_MARKERS.postRefPrefix);
    return {
      found,
      state: found ? 'PUBLISHED' : 'UNKNOWN',
      platformPostRef: found ? input.platformPostRef : null,
    };
  }

  retry(request: PublishRequest): PublishResult {
    // A mock retry is simply a deterministic re-publish with the new attemptNo.
    return this.publish(request);
  }

  disconnect(_account: ChannelAccountRef): DisconnectResult {
    return { status: 'DISCONNECTED', detail: 'Mock channel disconnected; no remote call was made' };
  }

  normalizeError(err: unknown): NormalizedChannelError {
    if (typeof err === 'object' && err !== null) {
      const candidate = err as { code?: unknown; message?: unknown; retryable?: unknown };
      if (typeof candidate.code === 'string' && candidate.code.length > 0) {
        const code = candidate.code.slice(0, 64);
        const message =
          typeof candidate.message === 'string' && candidate.message.length > 0
            ? candidate.message.slice(0, 300)
            : 'Mock channel error';
        const retryable =
          typeof candidate.retryable === 'boolean'
            ? candidate.retryable
            : RETRYABLE_ERROR_CODES.includes(code);
        return { code, message, retryable };
      }
      if (err instanceof Error) {
        return {
          code: CHANNEL_ERROR_CODES.adapterError,
          message: err.message ? err.message.slice(0, 300) : 'Unexpected mock adapter error',
          retryable: true,
        };
      }
    }
    return {
      code: CHANNEL_ERROR_CODES.adapterError,
      message: 'Unexpected mock adapter error',
      retryable: true,
    };
  }

  /* ====================================================================== */
  /* Reliable publish (idempotent, queryable, unknown != failed)             */
  /* ====================================================================== */

  /** Provider-side memory of accepted publishes, keyed by provider idempotency key. */
  private readonly published = new Map<
    string,
    { externalRequestId: string; platformPostRef: string; publishedAt: string; payload: Record<string, unknown> }
  >();

  /** Keys whose outcome is unknown even to the provider (transport error simulation). */
  private readonly indeterminate = new Set<string>();

  /** Diagnostics / tests only: keys the mock provider has accepted. */
  publishedKeys(): string[] {
    return [...this.published.keys()];
  }

  /** Diagnostics / tests only: forget every accepted publish. */
  resetPublished(): void {
    this.published.clear();
    this.indeterminate.clear();
  }

  private reliableFailure(
    code: string,
    message: string,
    options: {
      retryable: boolean;
      status?: 'FAILED' | 'TIMEOUT';
      uncertain?: boolean;
      externalStatus?: string | null;
      externalRequestId?: string | null;
      resultPayload?: Record<string, unknown> | null;
    } = { retryable: false },
  ): ReliablePublishResult {
    return {
      status: options.status ?? 'FAILED',
      retryable: options.retryable,
      errorCode: code,
      errorMessage: message,
      platformPostRef: null,
      result: null,
      uncertain: options.uncertain === true,
      externalRequestId: options.externalRequestId ?? null,
      externalStatus: options.externalStatus ?? EXTERNAL_STATUS.unknown,
      resultPayload: options.resultPayload ?? null,
      duplicate: false,
    };
  }

  private register(
    key: string,
    request: ReliablePublishRequest,
  ): { externalRequestId: string; platformPostRef: string; publishedAt: string; payload: Record<string, unknown> } {
    const account = request.channelAccountRef;
    const platformPostRef = `${MOCK_MARKERS.postRefPrefix}${request.distributionId}_${request.attemptNo}`;
    const externalRequestId = `${MOCK_MARKERS.requestRefPrefix}${request.distributionId}_${request.attemptNo}`;
    const payload: Record<string, unknown> = {
      mock: true,
      simulated: true,
      adapter: MOCK_ADAPTER_CODE,
      provider_code: account.providerCode,
      distribution_id: request.distributionId,
      attempt_no: request.attemptNo,
      generation: request.generation,
      channel_account_id: account.id,
      asset_id: request.asset?.id ?? null,
      asset_version: request.asset?.versionNo ?? null,
      platform_post_ref: platformPostRef,
      external_request_id: externalRequestId,
      provider_idempotency_key: key,
      published_at: request.now ?? null,
    };
    const record = {
      externalRequestId,
      platformPostRef,
      publishedAt: request.now ?? new Date(0).toISOString(),
      payload,
    };
    this.published.set(key, record);
    this.indeterminate.delete(key);
    return record;
  }

  /**
   * Idempotent external publish.
   *
   * Precedence:
   *   1. account.status !== 'CONNECTED'   -> definite, non-retryable failure
   *   2. provider already accepted the key -> SUCCEEDED + duplicate=true (no second publish)
   *   3. [mock:lost-response] / mock-lost- -> provider DID publish, our response was lost:
   *                                          uncertain=true, registered as PUBLISHED
   *   4. [mock:unknown]      / mock-unknown-> uncertain=true, and queryResult stays uncertain
   *   5. [mock:timeout]      / mock-timeout-> uncertain=true, NOT registered (queryResult = NOT_FOUND)
   *   6. [mock:ratelimit] / [mock:fail]     -> definite retryable failures
   *   7. otherwise                          -> SUCCEEDED, registered by idempotency key
   */
  publishReliable(request: ReliablePublishRequest): ReliablePublishResult {
    const account = request.channelAccountRef;
    const key = request.providerIdempotencyKey;

    if (account.status !== 'CONNECTED') {
      const failure =
        STATUS_FAILURE[account.status as Exclude<ChannelStatus, 'CONNECTED'>] ?? STATUS_FAILURE.ERROR;
      return this.reliableFailure(failure.code, failure.message, {
        retryable: false,
        externalStatus: EXTERNAL_STATUS.failed,
      });
    }

    const known = this.published.get(key);
    if (known) {
      const payload = { ...known.payload, duplicate: true };
      return {
        status: 'SUCCEEDED',
        retryable: false,
        errorCode: null,
        errorMessage: null,
        platformPostRef: known.platformPostRef,
        result: payload,
        uncertain: false,
        externalRequestId: known.externalRequestId,
        externalStatus: EXTERNAL_STATUS.published,
        resultPayload: payload,
        duplicate: true,
      };
    }

    const caption = request.caption ?? '';
    const ref = account.externalAccountRef ?? '';

    if (
      caption.includes(MOCK_MARKERS.lostResponseCaption) ||
      startsWithMarker(ref, MOCK_MARKERS.lostResponseRefPrefix)
    ) {
      const record = this.register(key, request);
      return this.reliableFailure(CHANNEL_ERROR_CODES.responseLost, 'Mock publish response was lost after the provider accepted the request', {
        retryable: true,
        status: 'TIMEOUT',
        uncertain: true,
        externalStatus: EXTERNAL_STATUS.published,
        externalRequestId: record.externalRequestId,
        resultPayload: { ...record.payload, response_lost: true },
      });
    }

    if (caption.includes(MOCK_MARKERS.unknownCaption) || startsWithMarker(ref, MOCK_MARKERS.unknownRefPrefix)) {
      this.indeterminate.add(key);
      return this.reliableFailure(CHANNEL_ERROR_CODES.resultUnknown, 'Mock publish outcome cannot be determined (transport error)', {
        retryable: true,
        status: 'TIMEOUT',
        uncertain: true,
        externalStatus: EXTERNAL_STATUS.unknown,
      });
    }

    if (caption.includes(MOCK_MARKERS.timeoutCaption) || startsWithMarker(ref, MOCK_MARKERS.timeoutRefPrefix)) {
      return this.reliableFailure(CHANNEL_ERROR_CODES.timeout, 'Mock publish timed out before the provider accepted the request', {
        retryable: true,
        status: 'TIMEOUT',
        uncertain: true,
        externalStatus: EXTERNAL_STATUS.pending,
      });
    }

    if (
      caption.includes(MOCK_MARKERS.rateLimitCaption) ||
      startsWithMarker(ref, MOCK_MARKERS.rateLimitRefPrefix)
    ) {
      return this.reliableFailure(CHANNEL_ERROR_CODES.rateLimited, 'Mock publish rate limited', {
        retryable: true,
        externalStatus: EXTERNAL_STATUS.failed,
      });
    }

    if (caption.includes(MOCK_MARKERS.failCaption) || startsWithMarker(ref, MOCK_MARKERS.failRefPrefix)) {
      return this.reliableFailure(CHANNEL_ERROR_CODES.publishFailed, 'Mock publish failed', {
        retryable: true,
        externalStatus: EXTERNAL_STATUS.failed,
      });
    }

    const record = this.register(key, request);
    return {
      status: 'SUCCEEDED',
      retryable: false,
      errorCode: null,
      errorMessage: null,
      platformPostRef: record.platformPostRef,
      result: record.payload,
      uncertain: false,
      externalRequestId: record.externalRequestId,
      externalStatus: EXTERNAL_STATUS.published,
      resultPayload: record.payload,
      duplicate: false,
    };
  }

  /**
   * Authoritative external lookup by provider idempotency key. This is the ONLY
   * way an UNKNOWN_RESULT row may be resolved automatically.
   */
  queryResult(input: QueryResultInput): ExternalPublishState {
    const known = this.published.get(input.providerIdempotencyKey);
    if (known) {
      return {
        found: true,
        state: EXTERNAL_STATUS.published,
        externalRequestId: known.externalRequestId,
        platformPostRef: known.platformPostRef,
        publishedAt: known.publishedAt,
        payload: known.payload,
        uncertain: false,
      };
    }
    if (this.indeterminate.has(input.providerIdempotencyKey)) {
      return {
        found: false,
        state: EXTERNAL_STATUS.unknown,
        externalRequestId: null,
        platformPostRef: null,
        publishedAt: null,
        payload: null,
        uncertain: true,
      };
    }
    return {
      found: false,
      state: EXTERNAL_STATUS.notFound,
      externalRequestId: null,
      platformPostRef: null,
      publishedAt: null,
      payload: null,
      uncertain: false,
    };
  }
}
