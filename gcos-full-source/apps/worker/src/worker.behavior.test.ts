import { describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => {
  const close = vi.fn(async () => undefined);
  const instances: Array<{ name: string; options: unknown }> = [];
  return { close, instances };
});

vi.mock('bullmq', () => ({
  Worker: class {
    constructor(name: string, _processor: unknown, options: unknown) {
      mocks.instances.push({ name, options });
    }
    on(): this {
      return this;
    }
    close = mocks.close;
  },
  Queue: class {
    add = vi.fn(async () => undefined);
    close = vi.fn(async () => undefined);
  },
  Job: class {},
}));

vi.mock('./connections', () => ({
  createRedisConnection: () => ({ mockConnection: true }),
}));

vi.mock('./minio', () => ({
  createS3Client: () => ({ mockS3: true }),
  getBucket: () => 'mock-bucket',
}));

vi.mock('@gcos/scan-core', () => ({
  createDbPool: () => ({ mockPool: true }),
  processScanJob: async () => ({ status: 'MOCK' }),
}));

import { GcosWorker } from './worker';

describe('GcosWorker construction and shutdown (no Redis)', () => {
  it('constructs the three known queues and closes all of them', async () => {
    mocks.instances.length = 0;
    mocks.close.mockClear();
    const worker = new GcosWorker();
    expect(mocks.instances.map((item) => item.name)).toEqual([
      'm1a1-health',
      'gcos-file-scan',
      'gcos-notification-relay',
    ]);
    expect(worker.isRunning()).toBe(true);
    await worker.close();
    expect(mocks.close).toHaveBeenCalledTimes(3);
    expect(worker.isRunning()).toBe(false);
  });

  it('does not start any payment recovery queue', () => {
    mocks.instances.length = 0;
    new GcosWorker();
    for (const item of mocks.instances) {
      expect(item.name).not.toMatch(/payment|recovery|ledger/i);
    }
  });
});
