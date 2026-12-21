import { afterEach, describe, expect, it, vi } from 'vitest';
import { createFileScanner, FileScanWorkerService } from './file-scan.worker';

afterEach(() => vi.unstubAllEnvs());

describe('FileScanWorkerService dependency readiness', () => {
  it('requires an explicit real scanner in production', () => {
    expect(() => createFileScanner({ NODE_ENV: 'production' } as NodeJS.ProcessEnv))
      .toThrow('FILE_SCANNER_MODE_REQUIRED');
    expect(() => createFileScanner({ NODE_ENV: 'production', FILE_SCANNER_MODE: 'mock' } as NodeJS.ProcessEnv))
      .toThrow('MOCK_FILE_SCANNER_FORBIDDEN_IN_PRODUCTION');
    expect(() => createFileScanner({ NODE_ENV: 'production', FILE_SCANNER_MODE: 'clamav' } as NodeJS.ProcessEnv))
      .not.toThrow();
  });

  it('does not silently accept an unknown scanner mode', () => {
    expect(() => createFileScanner({ NODE_ENV: 'test', FILE_SCANNER_MODE: 'clamv' } as NodeJS.ProcessEnv))
      .toThrow('FILE_SCANNER_MODE_INVALID');
  });

  it('keeps Mock scanner available only when explicitly selected outside production', () => {
    expect(createFileScanner({ NODE_ENV: 'test', FILE_SCANNER_MODE: 'mock' } as NodeJS.ProcessEnv).name)
      .toBe('mock-scanner-1');
  });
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
