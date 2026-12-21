import { afterEach, describe, expect, it, vi } from 'vitest';

 afterEach(() => vi.unstubAllEnvs());
import { FileScanWorkerService } from './file-scan.worker';

describe('FileScanWorkerService dependency readiness', () => {
  it('fails closed when the tenant-scoped DATABASE_POOL is absent', async () => {
    const platformQuery = vi.fn(async () => ({ rows: [], rowCount: 0 }));
    const platformPool = { query: platformQuery } as never;
    const send = vi.fn();
    const s3 = { send } as never;

    // Constructor order: platform claim pool, S3 client, bucket, gcos_app pool.
    // The final dependency is intentionally absent to exercise the fail-closed
    // path without connecting to PostgreSQL, MinIO, or ClamAV.
    const worker = new FileScanWorkerService(platformPool, s3, 'test-bucket', undefined);

    const result = await worker.runOnce(10);

    expect(result).toMatchObject({
      claimed: 0,
      clean: 0,
      infected: 0,
      failed: 0,
      skipped: 0,
    });
    expect(platformQuery).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
    expect(worker.isRunning()).toBe(false);
    expect(worker.health()).toMatchObject({
      running: false,
      last_run_at: null,
      last_error: null,
    });
  });

  it('does not start its timer when the tenant-scoped DATABASE_POOL is absent', () => {
    vi.stubEnv('FILE_SCAN_WORKER_ENABLED', '1');
    const platformQuery = vi.fn();
    const send = vi.fn();
    const platformPool = { query: platformQuery } as never;
    const s3 = { send } as never;
    const worker = new FileScanWorkerService(platformPool, s3, 'test-bucket', undefined);

    worker.onModuleInit();

    expect(worker.isRunning()).toBe(false);
    expect(platformQuery).not.toHaveBeenCalled();
  });
});
