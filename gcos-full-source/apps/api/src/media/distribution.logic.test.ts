import { describe, expect, it } from 'vitest';
import {
  canCancelDistribution,
  canRetryDistribution,
  computeBackoffSeconds,
  computeNextAttemptAt,
  decideDistributionOutcome,
  evaluatePublishPreconditions,
  isActiveDistributionStatus,
  isWorkerEnabled,
  resolveWorkerBatchLimit,
  resolveWorkerId,
  workerPollIntervalMs,
} from './distribution.logic';
import type { PublishResult } from './channel-adapter/channel-adapter.port';

const NOW = new Date('2026-12-16T08:00:00.000Z');

const succeeded: PublishResult = {
  status: 'SUCCEEDED', retryable: false, errorCode: null, errorMessage: null,
  platformPostRef: 'mockpost_D_1', result: { mock: true },
};
const retryableFail: PublishResult = {
  status: 'FAILED', retryable: true, errorCode: 'PUBLISH_FAILED', errorMessage: 'Mock publish failed', platformPostRef: null, result: null,
};
const retryableTimeout: PublishResult = {
  status: 'TIMEOUT', retryable: true, errorCode: 'TIMEOUT', errorMessage: 'Mock publish timed out', platformPostRef: null, result: null,
};
const nonRetryable: PublishResult = {
  status: 'FAILED', retryable: false, errorCode: 'AUTH_EXPIRED', errorMessage: 'expired', platformPostRef: null, result: null,
};

describe('computeBackoffSeconds — 10s * 2^(attempt-1), capped at 300s', () => {
  it('doubles from 10s and caps at 300s', () => {
    expect(computeBackoffSeconds(1)).toBe(10);
    expect(computeBackoffSeconds(2)).toBe(20);
    expect(computeBackoffSeconds(3)).toBe(40);
    expect(computeBackoffSeconds(4)).toBe(80);
    expect(computeBackoffSeconds(5)).toBe(160);
    expect(computeBackoffSeconds(6)).toBe(300); // 320 -> capped
    expect(computeBackoffSeconds(10)).toBe(300);
    expect(computeBackoffSeconds(60)).toBe(300);
  });

  it('clamps invalid / sub-1 attempts to the first step', () => {
    expect(computeBackoffSeconds(0)).toBe(10);
    expect(computeBackoffSeconds(-3)).toBe(10);
    expect(computeBackoffSeconds(Number.NaN)).toBe(10);
    expect(computeBackoffSeconds(2.9)).toBe(20);
  });

  it('computeNextAttemptAt adds the backoff to now', () => {
    expect(computeNextAttemptAt(NOW, 40).toISOString()).toBe('2026-12-16T08:00:40.000Z');
  });
});

describe('decideDistributionOutcome — distribution state machine', () => {
  it('SUCCEEDED adapter result -> SUCCEEDED (terminal), regardless of counters', () => {
    const decision = decideDistributionOutcome({ publish: succeeded, attemptCount: 3, maxAttempts: 3, now: NOW });
    expect(decision).toMatchObject({
      status: 'SUCCEEDED', attemptStatus: 'SUCCEEDED', retryable: false, backoffSeconds: null, nextAttemptAt: null, errorCode: null,
    });
  });

  it('non-retryable failure -> FAILED immediately, even on the first attempt', () => {
    const decision = decideDistributionOutcome({ publish: nonRetryable, attemptCount: 1, maxAttempts: 3, now: NOW });
    expect(decision).toMatchObject({ status: 'FAILED', attemptStatus: 'FAILED', retryable: false, nextAttemptAt: null, errorCode: 'AUTH_EXPIRED' });
  });

  it('retryable failure before max attempts -> RETRY_WAIT with exponential next_attempt_at', () => {
    const first = decideDistributionOutcome({ publish: retryableFail, attemptCount: 1, maxAttempts: 3, now: NOW });
    expect(first).toMatchObject({ status: 'RETRY_WAIT', attemptStatus: 'FAILED', retryable: true, backoffSeconds: 10, errorCode: 'PUBLISH_FAILED' });
    expect(first.nextAttemptAt?.toISOString()).toBe('2026-12-16T08:00:10.000Z');

    const second = decideDistributionOutcome({ publish: retryableFail, attemptCount: 2, maxAttempts: 3, now: NOW });
    expect(second).toMatchObject({ status: 'RETRY_WAIT', backoffSeconds: 20 });
    expect(second.nextAttemptAt?.toISOString()).toBe('2026-12-16T08:00:20.000Z');
  });

  it('retryable failure on the final allowed attempt -> DEAD_LETTER', () => {
    const third = decideDistributionOutcome({ publish: retryableFail, attemptCount: 3, maxAttempts: 3, now: NOW });
    expect(third).toMatchObject({ status: 'DEAD_LETTER', attemptStatus: 'FAILED', nextAttemptAt: null, backoffSeconds: null, errorCode: 'PUBLISH_FAILED' });
  });

  it('attempt_count beyond max_attempts (manual retry after dead letter) -> DEAD_LETTER again', () => {
    const fourth = decideDistributionOutcome({ publish: retryableFail, attemptCount: 4, maxAttempts: 3, now: NOW });
    expect(fourth.status).toBe('DEAD_LETTER');
  });

  it('max_attempts = 1 dead-letters on the first retryable failure', () => {
    expect(decideDistributionOutcome({ publish: retryableFail, attemptCount: 1, maxAttempts: 1, now: NOW }).status).toBe('DEAD_LETTER');
  });

  it('retryable TIMEOUT -> RETRY_WAIT/DEAD_LETTER with attempt status TIMEOUT', () => {
    const wait = decideDistributionOutcome({ publish: retryableTimeout, attemptCount: 1, maxAttempts: 3, now: NOW });
    expect(wait).toMatchObject({ status: 'RETRY_WAIT', attemptStatus: 'TIMEOUT', errorCode: 'TIMEOUT' });
    const dead = decideDistributionOutcome({ publish: retryableTimeout, attemptCount: 3, maxAttempts: 3, now: NOW });
    expect(dead).toMatchObject({ status: 'DEAD_LETTER', attemptStatus: 'TIMEOUT' });
  });

  it('a non-retryable TIMEOUT goes straight to FAILED (not DEAD_LETTER)', () => {
    const timeout: PublishResult = { status: 'TIMEOUT', retryable: false, errorCode: 'TIMEOUT', errorMessage: 'x', platformPostRef: null, result: null };
    const decision = decideDistributionOutcome({ publish: timeout, attemptCount: 1, maxAttempts: 3, now: NOW });
    expect(decision).toMatchObject({ status: 'FAILED', attemptStatus: 'TIMEOUT' });
  });

  it('never produces DRAFT / QUEUED / PROCESSING / CANCELLED from an attempt', () => {
    const possible = new Set<string>();
    for (const publish of [succeeded, retryableFail, retryableTimeout, nonRetryable]) {
      for (const attemptCount of [1, 2, 3, 4]) {
        for (const maxAttempts of [1, 3, 5]) {
          possible.add(decideDistributionOutcome({ publish, attemptCount, maxAttempts, now: NOW }).status);
        }
      }
    }
    expect([...possible].sort()).toEqual(['DEAD_LETTER', 'FAILED', 'RETRY_WAIT', 'SUCCEEDED']);
  });

  it('falls back to PUBLISH_FAILED when a retryable failure carries no error code', () => {
    const bare: PublishResult = { status: 'FAILED', retryable: true, errorCode: null, errorMessage: null, platformPostRef: null, result: null };
    const decision = decideDistributionOutcome({ publish: bare, attemptCount: 1, maxAttempts: 3, now: NOW });
    expect(decision.errorCode).toBe('PUBLISH_FAILED');
    expect(decision.errorMessage).toBe('Publish failed');
  });
});

describe('merchant-facing distribution transition guards', () => {
  it('retry is allowed only from FAILED / DEAD_LETTER / CANCELLED', () => {
    expect(canRetryDistribution('FAILED')).toBe(true);
    expect(canRetryDistribution('DEAD_LETTER')).toBe(true);
    expect(canRetryDistribution('CANCELLED')).toBe(true);
    for (const s of ['DRAFT', 'QUEUED', 'PROCESSING', 'RETRY_WAIT', 'SUCCEEDED'] as const) {
      expect(canRetryDistribution(s)).toBe(false);
    }
  });

  it('cancel is allowed only from DRAFT / QUEUED / RETRY_WAIT (never PROCESSING)', () => {
    expect(canCancelDistribution('DRAFT')).toBe(true);
    expect(canCancelDistribution('QUEUED')).toBe(true);
    expect(canCancelDistribution('RETRY_WAIT')).toBe(true);
    expect(canCancelDistribution('PROCESSING')).toBe(false);
    expect(canCancelDistribution('SUCCEEDED')).toBe(false);
    expect(canCancelDistribution('FAILED')).toBe(false);
    expect(canCancelDistribution('CANCELLED')).toBe(false);
  });

  it('active statuses (which block asset archive/delete) are DRAFT/QUEUED/PROCESSING/RETRY_WAIT', () => {
    const active = (['DRAFT', 'QUEUED', 'PROCESSING', 'RETRY_WAIT', 'SUCCEEDED', 'FAILED', 'CANCELLED', 'DEAD_LETTER'] as const).filter(isActiveDistributionStatus);
    expect(active).toEqual(['DRAFT', 'QUEUED', 'PROCESSING', 'RETRY_WAIT']);
  });
});

describe('evaluatePublishPreconditions — pre-adapter gates', () => {
  const asset = { id: 'A1', status: 'ACTIVE', deleted: false };
  const channel = { id: 'C1', deleted: false };

  it('passes when asset is ACTIVE + CLEAN and channel + adapter exist', () => {
    expect(evaluatePublishPreconditions({ asset, assetScanStatus: 'CLEAN', channelAccount: channel, adapterAvailable: true })).toBeNull();
  });

  it('missing / deleted / archived asset -> ASSET_UNAVAILABLE (non-retryable)', () => {
    expect(evaluatePublishPreconditions({ asset: null, assetScanStatus: 'CLEAN', channelAccount: channel, adapterAvailable: true })?.code).toBe('ASSET_UNAVAILABLE');
    expect(evaluatePublishPreconditions({ asset: { ...asset, deleted: true }, assetScanStatus: 'CLEAN', channelAccount: channel, adapterAvailable: true })?.code).toBe('ASSET_UNAVAILABLE');
    expect(evaluatePublishPreconditions({ asset: { ...asset, status: 'ARCHIVED' }, assetScanStatus: 'CLEAN', channelAccount: channel, adapterAvailable: true })?.code).toBe('ASSET_UNAVAILABLE');
    expect(evaluatePublishPreconditions({ asset: { ...asset, status: 'DELETED' }, assetScanStatus: 'CLEAN', channelAccount: channel, adapterAvailable: true })?.code).toBe('ASSET_UNAVAILABLE');
  });

  it.each(['UPLOADED', 'PENDING_SCAN', 'SCANNING', 'INFECTED', 'SCAN_FAILED', 'QUARANTINED', null])('scan status %s -> ASSET_NOT_CLEAN (non-retryable)', (scan) => {
    const failure = evaluatePublishPreconditions({ asset, assetScanStatus: scan, channelAccount: channel, adapterAvailable: true });
    expect(failure).toMatchObject({ code: 'ASSET_NOT_CLEAN', retryable: false });
  });

  it('DRAFT asset with a CLEAN current version is publishable (status is not the gate, scan is)', () => {
    expect(evaluatePublishPreconditions({ asset: { ...asset, status: 'DRAFT' }, assetScanStatus: 'CLEAN', channelAccount: channel, adapterAvailable: true })).toBeNull();
  });

  it('missing channel account -> CHANNEL_ACCOUNT_UNAVAILABLE; missing adapter -> PROVIDER_UNSUPPORTED', () => {
    expect(evaluatePublishPreconditions({ asset, assetScanStatus: 'CLEAN', channelAccount: null, adapterAvailable: true })?.code).toBe('CHANNEL_ACCOUNT_UNAVAILABLE');
    expect(evaluatePublishPreconditions({ asset, assetScanStatus: 'CLEAN', channelAccount: { id: 'C1', deleted: true }, adapterAvailable: true })?.code).toBe('CHANNEL_ACCOUNT_UNAVAILABLE');
    expect(evaluatePublishPreconditions({ asset, assetScanStatus: 'CLEAN', channelAccount: channel, adapterAvailable: false })?.code).toBe('PROVIDER_UNSUPPORTED');
  });

  it('scan gate is evaluated before the channel gate', () => {
    expect(evaluatePublishPreconditions({ asset, assetScanStatus: 'PENDING_SCAN', channelAccount: null, adapterAvailable: false })?.code).toBe('ASSET_NOT_CLEAN');
  });
});

describe('worker configuration helpers', () => {
  it('polling is enabled ONLY when MEDIA_WORKER_ENABLED === "1"', () => {
    expect(isWorkerEnabled({ MEDIA_WORKER_ENABLED: '1' } as NodeJS.ProcessEnv)).toBe(true);
    expect(isWorkerEnabled({ MEDIA_WORKER_ENABLED: '0' } as NodeJS.ProcessEnv)).toBe(false);
    expect(isWorkerEnabled({ MEDIA_WORKER_ENABLED: 'true' } as NodeJS.ProcessEnv)).toBe(false);
    expect(isWorkerEnabled({ NODE_ENV: 'production' } as NodeJS.ProcessEnv)).toBe(false);
    expect(isWorkerEnabled({} as NodeJS.ProcessEnv)).toBe(false);
  });

  it('poll interval is clamped to 200..60000 ms with a 2000 ms default', () => {
    expect(workerPollIntervalMs({} as NodeJS.ProcessEnv)).toBe(2000);
    expect(workerPollIntervalMs({ MEDIA_WORKER_INTERVAL_MS: '50' } as NodeJS.ProcessEnv)).toBe(2000);
    expect(workerPollIntervalMs({ MEDIA_WORKER_INTERVAL_MS: 'abc' } as NodeJS.ProcessEnv)).toBe(2000);
    expect(workerPollIntervalMs({ MEDIA_WORKER_INTERVAL_MS: '500' } as NodeJS.ProcessEnv)).toBe(500);
    expect(workerPollIntervalMs({ MEDIA_WORKER_INTERVAL_MS: '999999' } as NodeJS.ProcessEnv)).toBe(2000);
  });

  it('worker id uses MEDIA_WORKER_ID when provided, else the pid-scoped default', () => {
    expect(resolveWorkerId({ MEDIA_WORKER_ID: 'worker-a' } as NodeJS.ProcessEnv)).toBe('worker-a');
    expect(resolveWorkerId({} as NodeJS.ProcessEnv)).toBe(`media-worker:${process.pid}`);
  });

  it('batch limit defaults to 10 and is clamped to 1..50', () => {
    expect(resolveWorkerBatchLimit(undefined)).toBe(10);
    expect(resolveWorkerBatchLimit(0)).toBe(1);
    expect(resolveWorkerBatchLimit(999)).toBe(50);
    expect(resolveWorkerBatchLimit(7)).toBe(7);
    expect(resolveWorkerBatchLimit(Number.NaN)).toBe(10);
  });
});
