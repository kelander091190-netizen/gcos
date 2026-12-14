import { describe, expect, it, vi } from 'vitest';
import {
  clampRelayBatch,
  LocalNoopRelay,
  PostgresNoopDelivery,
  NOTIFICATION_RELAY_MAX_BATCH,
  NOTIFICATION_RELAY_QUEUE,
  relayPendingBatch,
  type NotificationDeliveryPort,
  type PendingOutboxSource,
  type RelayableEntry,
  type RelayableStatus,
} from './notification-relay';

const entry = (id: string): RelayableEntry => ({ id, status: 'PENDING', attempts: 0 });

function ports(entries: RelayableEntry[], deliver: (e: RelayableEntry) => RelayableStatus) {
  const source: PendingOutboxSource = { listPending: () => entries };
  const delivery: NotificationDeliveryPort = { deliver };
  return {
    source,
    delivery,
    newId: () => 'batch-fixed',
    now: () => new Date('2026-12-06T00:00:00.000Z'),
  };
}

describe('notification relay dispatcher (LOCAL_ONLY / NOOP)', () => {
  it('marks a PostgreSQL outbox entry as SENT without external delivery', () => {
    expect(new PostgresNoopDelivery().deliver(entry('pg-outbox-entry'))).toBe('SENT');
  });

  it('relays only a bounded batch and returns a structured result', async () => {
    const entries = Array.from({ length: 5 }, (_, i) => entry(`p${i}`));
    const result = await relayPendingBatch(
      ports(entries, () => 'SENT'),
      {
        limit: 2,
        trigger: 'MANUAL',
      },
    );
    expect(result).toEqual({
      batchId: 'batch-fixed',
      trigger: 'MANUAL',
      requestedLimit: 2,
      batchSize: 2,
      attempted: 2,
      sent: 2,
      pending: 0,
      deadLettered: 0,
      sink: 'NOOP',
      finishedAt: '2026-12-06T00:00:00.000Z',
    });
  });

  it('clamps illegal limits instead of trusting the job payload', async () => {
    expect(clampRelayBatch(NOTIFICATION_RELAY_MAX_BATCH + 999)).toBe(NOTIFICATION_RELAY_MAX_BATCH);
    expect(clampRelayBatch(0)).toBe(1);
    expect(clampRelayBatch(Number.NaN)).toBe(1);
    const result = await relayPendingBatch(
      ports([entry('p1')], () => 'SENT'),
      {
        limit: -5,
        trigger: 'SCHEDULED',
      },
    );
    expect(result.batchSize).toBe(1);
    expect(result.attempted).toBe(1);
  });

  it('classifies retryable and terminal delivery outcomes without a real sink', async () => {
    const entries = [entry('p1'), entry('p2'), entry('p3')];
    const result = await relayPendingBatch(
      ports(entries, (e) => (e.id === 'p2' ? 'PENDING' : e.id === 'p3' ? 'DEAD_LETTER' : 'SENT')),
      { limit: 3, trigger: 'SCHEDULED' },
    );
    expect(result).toMatchObject({ sent: 1, pending: 1, deadLettered: 1, sink: 'NOOP' });
  });

  it('moves local PENDING entries to SENT with the in-process NOOP sink', async () => {
    const local = new LocalNoopRelay();
    local.enqueue('local-1');
    local.enqueue('local-2');
    const result = await relayPendingBatch(
      { source: local, delivery: local },
      { limit: 10, trigger: 'MANUAL' },
    );
    expect(result).toMatchObject({ attempted: 2, sent: 2, pending: 0, sink: 'NOOP' });
    expect(local.listPending()).toEqual([]);
    expect(local.snapshot().map((e) => e.status)).toEqual(['SENT', 'SENT']);
  });

  it('uses a dedicated relay queue name and never a payment/recovery queue', () => {
    expect(NOTIFICATION_RELAY_QUEUE).toBe('gcos-notification-relay');
    expect(NOTIFICATION_RELAY_QUEUE).not.toMatch(/payment|recovery|ledger/i);
  });

  it('manual worker call emits one structured result line', async () => {
    const consoleSpy = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    // Import lazily to reuse the existing bullmq mocks in worker.behavior.test.ts.
    vi.doMock('bullmq', () => ({
      Worker: class {
        on(): this {
          return this;
        }
        close = vi.fn(async () => undefined);
      },
      Queue: class {
        add = vi.fn(async () => undefined);
        close = vi.fn(async () => undefined);
      },
      Job: class {},
    }));
    vi.doMock('./connections', () => ({ createRedisConnection: () => ({ mock: true }) }));
    vi.doMock('@gcos/scan-core', () => ({
      createDbPool: () => ({}),
      processScanJob: async () => ({}),
    }));
    vi.doMock('./minio', () => ({ createS3Client: () => ({}), getBucket: () => 'mock' }));
    const { GcosWorker } = await import('./worker');
    const worker = new GcosWorker({ relayBatchSize: 3 });
    const result = await worker.runNotificationRelayOnce('MANUAL');
    expect(result).toMatchObject({ trigger: 'MANUAL', batchSize: 3, sink: 'NOOP' });
    expect(worker.relayBatchLimit).toBe(3);
    const line = consoleSpy.mock.calls.find((call) =>
      String(call[0]).includes('"event":"notification_relay"'),
    );
    expect(line).toBeDefined();
    await worker.close();
    consoleSpy.mockRestore();
  });
});
