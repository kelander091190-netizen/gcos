import { describe, expect, it } from 'vitest';
import { readOpsOutboxMode, isPersistentOpsOutboxMode } from '../outbox-mode';
import { buildOpsHarness } from '../tests/ops-test-harness';

const INTENT = {
  dedupeKey: 'phase6-mode-routing-1',
  scope: 'PLATFORM' as const,
  principalId: 'PLATFORM_SUPPORT',
  type: 'MODE_ROUTE',
  title: 'mode route',
  body: 'phase6 mode routing proof',
};

describe('Phase 6 D-6 Outbox mode routing', () => {
  it('maps env to memory/shadow/postgres and fails closed on invalid value', () => {
    expect(readOpsOutboxMode({})).toBe('memory');
    expect(readOpsOutboxMode({ OPS_OUTBOX_MODE: 'shadow' })).toBe('shadow');
    expect(readOpsOutboxMode({ OPS_OUTBOX_MODE: 'POSTGRES' })).toBe('postgres');
    expect(isPersistentOpsOutboxMode('shadow')).toBe(true);
    expect(isPersistentOpsOutboxMode('postgres')).toBe(true);
    expect(isPersistentOpsOutboxMode('memory')).toBe(false);
    expect(() => readOpsOutboxMode({ OPS_OUTBOX_MODE: 'bogus' })).toThrow(
      'OPS_OUTBOX_MODE_INVALID',
    );
  });

  it('getOutboxMetrics reports mode and memory enqueue counts', () => {
    const { notifications } = buildOpsHarness();
    const metrics = notifications.getOutboxMetrics();
    expect(metrics.mode).toBe('memory');
    expect(metrics.enqueueAttempts).toBe(0);
    notifications.enqueue(INTENT);
    expect(notifications.getOutboxMetrics().enqueueAttempts).toBe(1);
    expect(notifications.getOutboxMetrics().memoryEnqueues).toBe(1);
  });

  it('memory mode has no transaction path (fail closed)', async () => {
    const { notifications } = buildOpsHarness();
    await expect(
      notifications.enqueueWithBusinessTransaction({}, async () => 'ok', INTENT),
    ).rejects.toThrow('OPS_OUTBOX_TRANSACTION_UNAVAILABLE');
  });
});
