import { describe, expect, it } from 'vitest';
import { MockChannelAdapter, mockFailure, resolveMockConnectStatus } from './channel-adapter/mock-channel.adapter';
import type {
  ChannelAccountRef,
  PublishRequest,
  PublishResult,
} from './channel-adapter/channel-adapter.port';
import { ChannelAdapterRegistry } from './channel-adapter/channel-adapter.registry';

const TENANT = '01J0000000000000000000000A';
const ACCOUNT_ID = '01J0000000000000000000C01';
const DIST_ID = '01J0000000000000000000D01';

const account = (over: Partial<ChannelAccountRef> = {}): ChannelAccountRef => ({
  id: ACCOUNT_ID,
  providerCode: 'mock_social_feed',
  externalAccountRef: 'acc-1',
  displayName: 'Mock account',
  status: 'CONNECTED',
  grantedScopes: ['publish'],
  authMode: 'MOCK',
  ...over,
});

const request = (over: Partial<PublishRequest> = {}): PublishRequest => ({
  distributionId: DIST_ID,
  tenantId: TENANT,
  attemptNo: 1,
  caption: 'hello world',
  asset: { id: '01J0000000000000000000A01', versionNo: 1, fileName: 'a.png', contentType: 'image/png' },
  channelAccountRef: account(),
  now: '2026-12-16T08:00:00.000Z',
  ...over,
});

const adapter = new MockChannelAdapter();

describe('MockChannelAdapter — connect()', () => {
  it('defaults to CONNECTED', () => {
    const result = adapter.connect({ accountId: ACCOUNT_ID, providerCode: 'mock_social_feed', externalAccountRef: 'acc-1', displayName: 'x', grantedScopes: [] });
    expect(result.status).toBe('CONNECTED');
    expect(result.error).toBeNull();
    expect(result.grantedScopes).toEqual([]);
    expect(result.tokenExpiresAt).toBeNull();
  });

  it('maps external_account_ref prefixes to initial states deterministically', () => {
    expect(resolveMockConnectStatus('mock-expired-1')).toBe('AUTH_EXPIRED');
    expect(resolveMockConnectStatus('mock-noscope')).toBe('INSUFFICIENT_SCOPE');
    expect(resolveMockConnectStatus('mock-paused')).toBe('PAUSED');
    expect(resolveMockConnectStatus('mock-disconnected')).toBe('DISCONNECTED');
    expect(resolveMockConnectStatus('mock-error')).toBe('ERROR');
    expect(resolveMockConnectStatus('brand-account')).toBe('CONNECTED');
    expect(resolveMockConnectStatus(null)).toBe('CONNECTED');
    const expired = adapter.connect({ accountId: ACCOUNT_ID, providerCode: 'mock_social_feed', externalAccountRef: 'mock-expired-01', displayName: 'x', grantedScopes: [] });
    expect(expired.status).toBe('AUTH_EXPIRED');
    expect(expired.error).toMatch(/expired/i);
    expect(expired.externalAccountRef).toBe('mock-expired-01');
  });

  it('is pure: identical input yields identical output', () => {
    const input = { accountId: ACCOUNT_ID, providerCode: 'mock_video_channel', externalAccountRef: 'mock-paused-2', displayName: 'v', grantedScopes: ['a'] };
    expect(adapter.connect(input)).toEqual(adapter.connect(input));
  });

  it('exposes adapter-default capabilities', () => {
    expect(adapter.capabilities()).toMatchObject({ text: true, image: false, video: false, schedulable: false });
  });
});

describe('MockChannelAdapter — publish() success path', () => {
  it('succeeds with the deterministic platform_post_ref mockpost_<distributionId>_<attemptNo>', () => {
    const result = adapter.publish(request({ attemptNo: 2 })) as PublishResult;
    expect(result.status).toBe('SUCCEEDED');
    expect(result.retryable).toBe(false);
    expect(result.errorCode).toBeNull();
    expect(result.platformPostRef).toBe(`mockpost_${DIST_ID}_2`);
  });

  it('stamps mock/simulated metadata and the injected clock', () => {
    const result = adapter.publish(request()) as PublishResult;
    expect(result.result).toMatchObject({
      mock: true,
      simulated: true,
      adapter: 'mock',
      provider_code: 'mock_social_feed',
      distribution_id: DIST_ID,
      attempt_no: 1,
      channel_account_id: ACCOUNT_ID,
      platform_post_ref: `mockpost_${DIST_ID}_1`,
      published_at: '2026-12-16T08:00:00.000Z',
    });
  });

  it('changes the post ref with the attempt number (same distribution)', () => {
    const first = adapter.publish(request({ attemptNo: 1 })) as PublishResult;
    const second = adapter.publish(request({ attemptNo: 2 })) as PublishResult;
    expect(first.platformPostRef).not.toBe(second.platformPostRef);
  });
});

describe('MockChannelAdapter — publish() simulated failures', () => {
  it('caption [mock:fail] -> retryable PUBLISH_FAILED', () => {
    const result = adapter.publish(request({ caption: 'oops [mock:fail]' })) as PublishResult;
    expect(result).toMatchObject({ status: 'FAILED', retryable: true, errorCode: 'PUBLISH_FAILED', platformPostRef: null });
  });

  it('external_account_ref prefix mock-fail- -> retryable PUBLISH_FAILED', () => {
    const result = adapter.publish(request({ channelAccountRef: account({ externalAccountRef: 'mock-fail-01' }) })) as PublishResult;
    expect(result).toMatchObject({ status: 'FAILED', retryable: true, errorCode: 'PUBLISH_FAILED' });
  });

  it('caption [mock:timeout] / ref mock-timeout- -> retryable TIMEOUT with status TIMEOUT', () => {
    const byCaption = adapter.publish(request({ caption: 'slow [mock:timeout]' })) as PublishResult;
    expect(byCaption).toMatchObject({ status: 'TIMEOUT', retryable: true, errorCode: 'TIMEOUT' });
    const byRef = adapter.publish(request({ channelAccountRef: account({ externalAccountRef: 'mock-timeout-a' }) })) as PublishResult;
    expect(byRef).toMatchObject({ status: 'TIMEOUT', retryable: true, errorCode: 'TIMEOUT' });
  });

  it('caption [mock:ratelimit] / ref mock-rate- -> retryable RATE_LIMITED', () => {
    const byCaption = adapter.publish(request({ caption: '[mock:ratelimit]' })) as PublishResult;
    expect(byCaption).toMatchObject({ status: 'FAILED', retryable: true, errorCode: 'RATE_LIMITED' });
    const byRef = adapter.publish(request({ channelAccountRef: account({ externalAccountRef: 'mock-rate-9' }) })) as PublishResult;
    expect(byRef.errorCode).toBe('RATE_LIMITED');
  });

  it('marker precedence is TIMEOUT > RATE_LIMITED > PUBLISH_FAILED', () => {
    const all = adapter.publish(request({ caption: '[mock:fail] [mock:ratelimit] [mock:timeout]' })) as PublishResult;
    expect(all.errorCode).toBe('TIMEOUT');
    const rateAndFail = adapter.publish(request({ caption: '[mock:fail] [mock:ratelimit]' })) as PublishResult;
    expect(rateAndFail.errorCode).toBe('RATE_LIMITED');
  });

  it.each([
    ['DISCONNECTED', 'NOT_CONNECTED'],
    ['AUTH_EXPIRED', 'AUTH_EXPIRED'],
    ['INSUFFICIENT_SCOPE', 'INSUFFICIENT_SCOPE'],
    ['PAUSED', 'CHANNEL_PAUSED'],
    ['ERROR', 'CHANNEL_ERROR'],
  ] as const)('account status %s -> non-retryable %s (even with retry markers)', (status, code) => {
    const result = adapter.publish(
      request({ caption: '[mock:ratelimit]', channelAccountRef: account({ status }) }),
    ) as PublishResult;
    expect(result.status).toBe('FAILED');
    expect(result.retryable).toBe(false);
    expect(result.errorCode).toBe(code);
    expect(result.platformPostRef).toBeNull();
  });

  it('an account state gate beats caption markers (non-retryable)', () => {
    const result = adapter.publish(
      request({ caption: 'fine', channelAccountRef: account({ status: 'AUTH_EXPIRED' }) }),
    ) as PublishResult;
    expect(result.retryable).toBe(false);
    expect(result.errorCode).toBe('AUTH_EXPIRED');
  });

  it('mockFailure builds a canonical failure object', () => {
    expect(mockFailure('X', 'boom', { retryable: false })).toEqual({
      status: 'FAILED', retryable: false, errorCode: 'X', errorMessage: 'boom', platformPostRef: null, result: null,
    });
  });
});

describe('MockChannelAdapter — health, query, retry, disconnect, normalizeError', () => {
  it('healthCheck echoes the account status', () => {
    expect(adapter.healthCheck(account({ status: 'CONNECTED' })).status).toBe('CONNECTED');
    expect(adapter.healthCheck(account({ status: 'AUTH_EXPIRED' })).status).toBe('AUTH_EXPIRED');
    expect(adapter.healthCheck(account({ status: 'PAUSED' })).status).toBe('PAUSED');
    expect(adapter.healthCheck(account({ status: 'BOGUS' as never })).status).toBe('ERROR');
  });

  it('queryPublish recognizes only mockpost_ refs', () => {
    expect(adapter.queryPublish({ distributionId: DIST_ID, attemptNo: 1, platformPostRef: `mockpost_${DIST_ID}_1` })).toEqual({
      found: true, state: 'PUBLISHED', platformPostRef: `mockpost_${DIST_ID}_1`,
    });
    expect(adapter.queryPublish({ distributionId: DIST_ID, attemptNo: 1, platformPostRef: 'real_123' })).toEqual({
      found: false, state: 'UNKNOWN', platformPostRef: null,
    });
    expect(adapter.queryPublish({ distributionId: DIST_ID, attemptNo: 1, platformPostRef: null }).found).toBe(false);
  });

  it('retry() is a deterministic re-publish that uses the new attempt number', () => {
    const result = adapter.retry(request({ attemptNo: 3, caption: '[mock:fail]' })) as PublishResult;
    expect(result).toMatchObject({ status: 'FAILED', errorCode: 'PUBLISH_FAILED', retryable: true });
    const ok = adapter.retry(request({ attemptNo: 3 })) as PublishResult;
    expect(ok.platformPostRef).toBe(`mockpost_${DIST_ID}_3`);
  });

  it('disconnect() returns DISCONNECTED', () => {
    expect(adapter.disconnect(account())).toMatchObject({ status: 'DISCONNECTED' });
  });

  it('normalizeError maps structured errors, Error instances and unknown values', () => {
    expect(adapter.normalizeError({ code: 'RATE_LIMITED', message: 'slow down', retryable: true })).toEqual({
      code: 'RATE_LIMITED', message: 'slow down', retryable: true,
    });
    expect(adapter.normalizeError({ code: 'TIMEOUT', message: 'late' })).toEqual({
      code: 'TIMEOUT', message: 'late', retryable: true,
    });
    expect(adapter.normalizeError({ code: 'AUTH_EXPIRED', message: 'expired' })).toEqual({
      code: 'AUTH_EXPIRED', message: 'expired', retryable: false,
    });
    expect(adapter.normalizeError(new Error('socket hang up'))).toEqual({
      code: 'ADAPTER_ERROR', message: 'socket hang up', retryable: true,
    });
    expect(adapter.normalizeError('boom')).toEqual({
      code: 'ADAPTER_ERROR', message: 'Unexpected mock adapter error', retryable: true,
    });
    expect(adapter.normalizeError(null).code).toBe('ADAPTER_ERROR');
  });
});

describe('ChannelAdapterRegistry', () => {
  it('resolves only mock_* provider codes to the mock adapter', () => {
    const registry = new ChannelAdapterRegistry(adapter);
    expect(registry.get('mock_social_feed')).toBe(adapter);
    expect(registry.get('mock_video_channel')).toBe(adapter);
    expect(registry.get('mock_shop_broadcast')).toBe(adapter);
    expect(registry.get('real_provider')).toBeNull();
    expect(registry.get('')).toBeNull();
    expect(registry.describe().adapters[0].code).toBe('mock');
  });
});
