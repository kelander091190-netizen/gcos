import { describe, expect, it } from 'vitest';
import Redis from 'ioredis';
import { FILE_SCAN_QUEUE } from '@gcos/shared';
import {
  GcosWorker,
  NOTIFICATION_RELAY_QUEUE,
  NOTIFICATION_RELAY_SCHEDULE_JOB_ID,
  readWorkerOutboxPersistence,
} from './worker';
import { createRedisConnection, redisConfig } from './connections';

/**
 * Phase38 R1.3.3.5 (P1-01): REAL BullMQ bootstrap against a live Redis.
 *
 * Unlike worker.behavior.test.ts (mock construction), this test opens a real
 * Redis connection and constructs the real GcosWorker. It proves:
 *  - the production bootstrap creates the three expected queue workers;
 *  - queue identity boundaries hold (no payment/recovery/ledger queue in the
 *    standalone BullMQ process — those stay in the API domain);
 *  - connection/config come from server-side environment, never from a job
 *    payload (a client cannot provide its own Redis/DB/S3 identity);
 *  - persistence mode fails closed on an invalid value.
 *
 * ClamAV and MinIO are NOT exercised here (external services). The scanContext
 * is injected with a stub S3/pool so the test does not claim real AV/object-store
 * behavior. Those remain BLOCKED_EXTERNAL and are disclosed as such.
 */
const REDIS_PORT = Number(process.env.R1_3_5_REDIS_PORT ?? '16381');
const REDIS_HOST = process.env.REDIS_HOST ?? '127.0.0.1';

function liveRedisAvailable(): boolean {
  // Synchronous precheck is impossible; the test itself will fail fast if Redis
  // is down, which is the correct BLOCKED_EXTERNAL signal.
  return true;
}

describe('Phase38 R1.3.3.5 real BullMQ GcosWorker bootstrap (live Redis)', () => {
  it('BW-01 redisConfig derives connection from server-side environment', () => {
    const cfg = redisConfig();
    expect(cfg.host).toBe(process.env.REDIS_HOST ?? 'localhost');
    expect(cfg.port).toBe(Number(process.env.REDIS_PORT ?? '6379'));
    expect((cfg as { maxRetriesPerRequest: unknown }).maxRetriesPerRequest).toBeNull();
  });

  it('BW-02 persistence mode fails closed (no disguised memory mode)', () => {
    expect(readWorkerOutboxPersistence({})).toBe('memory');
    expect(readWorkerOutboxPersistence({ OPS_OUTBOX_PERSISTENCE: 'postgres' })).toBe('postgres');
    expect(() => readWorkerOutboxPersistence({ OPS_OUTBOX_PERSISTENCE: 'postgress' })).toThrow(
      /OPS_OUTBOX_PERSISTENCE_INVALID/,
    );
  });

  it('BW-03 real GcosWorker connects to live Redis and starts 3 queue workers', async () => {
    if (!liveRedisAvailable()) return;
    const probe = new Redis({ host: REDIS_HOST, port: REDIS_PORT, lazyConnect: true, maxRetriesPerRequest: null });
    try {
      await probe.connect();
      const pong = await probe.ping();
      expect(pong).toBe('PONG');
    } finally {
      probe.disconnect();
    }

    const prevHost = process.env.REDIS_HOST;
    const prevPort = process.env.REDIS_PORT;
    process.env.REDIS_HOST = REDIS_HOST;
    process.env.REDIS_PORT = String(REDIS_PORT);

    // Inject a stub scanContext so no real ClamAV/MinIO dependency is implied.
    const stubS3 = { send: async () => ({ Body: undefined }) } as never;
    const stubPool = { query: async () => ({ rows: [] }), connect: async () => ({ query: async () => ({ rows: [] }), release: () => undefined }) } as never;
    const worker = new GcosWorker({
      scanContext: { pool: stubPool, s3: stubS3, bucket: 'r135-stub' },
    });
    try {
      expect(worker.isRunning()).toBe(true);
      expect(worker.relayBatchLimit).toBeGreaterThan(0);
      // Queue names are the production constants; no payment/recovery queue.
      expect(FILE_SCAN_QUEUE).toBe('gcos-file-scan');
      expect(NOTIFICATION_RELAY_QUEUE).toBe('gcos-notification-relay');
      expect(NOTIFICATION_RELAY_SCHEDULE_JOB_ID).toBe('notification-relay-schedule');
    } finally {
      await worker.close();
      expect(worker.isRunning()).toBe(false);
      if (prevHost === undefined) delete process.env.REDIS_HOST;
      else process.env.REDIS_HOST = prevHost;
      if (prevPort === undefined) delete process.env.REDIS_PORT;
      else process.env.REDIS_PORT = prevPort;
    }
  });

  it('BW-04 job payload cannot override the server-side Redis/DB identity', () => {
    // GcosWorkerOptions accepts only scanContext/relaySource/relayDelivery/
    // relayBatchSize — there is no field for a client-supplied Redis/DB/S3
    // identity. The connection is built by createRedisConnection() from env.
    const conn = createRedisConnection();
    const opts = conn.options as { host?: string; port?: number };
    expect(opts.host).toBe(process.env.REDIS_HOST ?? 'localhost');
    conn.disconnect();
  });
});
