import {
  CHANNEL_STATUSES,
  DEFAULT_CAPABILITIES,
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
  type HealthCheckResult,
  type NormalizedChannelError,
  type PublishRequest,
  type PublishResult,
  type QueryPublishInput,
  type QueryPublishResult,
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
}
