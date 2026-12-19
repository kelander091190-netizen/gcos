import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DependencyCheckService, readDependencyCheckConfig } from './dependency-check.service';

const saved = { url: process.env.REDIS_URL, host: process.env.REDIS_HOST };

beforeEach(() => {
  delete process.env.REDIS_URL;
  delete process.env.REDIS_HOST;
});
afterEach(() => {
  if (saved.url === undefined) delete process.env.REDIS_URL;
  else process.env.REDIS_URL = saved.url;
  if (saved.host === undefined) delete process.env.REDIS_HOST;
  else process.env.REDIS_HOST = saved.host;
});

describe('OPS-001 real dependency checks', () => {
  it('reads config with bounded defaults', () => {
    const cfg = readDependencyCheckConfig({ DEPENDENCY_CHECK_TIMEOUT_MS: '0' });
    expect(cfg.timeoutMs).toBe(1500);
    expect(cfg.redisUrl).toBe('');
  });

  it('reports ready only when the database answers SELECT 1', async () => {
    const pool = { query: async () => ({ rows: [{ ok: 1 }] }) };
    const service = new DependencyCheckService(pool as never);
    const report = await service.check();
    expect(report).toMatchObject({ ok: true, status: 'ready' });
    expect(report.dependencies.database).toMatchObject({ status: 'ok', detail: 'SELECT 1' });
    expect(report.dependencies.redis.status).toBe('not_configured');
    const projection = await service.readyProjection('req-1');
    expect(projection).toMatchObject({
      ok: true,
      status: 'ready',
      request_id: 'req-1',
      dependencies: { database: 'ok', redis: 'skipped' },
    });
  });

  it('fails closed when the database is unavailable (no unconditional ready=true)', async () => {
    const pool = { query: async () => Promise.reject(new Error('DB_DOWN')) };
    const service = new DependencyCheckService(pool as never);
    const report = await service.check();
    expect(report.ok).toBe(false);
    expect(report.status).toBe('not_ready');
    expect(report.dependencies.database.detail).toContain('DB_DOWN');
    const projection = await service.readyProjection('req-2');
    expect(projection).toMatchObject({ ok: false, dependencies: { database: 'error' } });
  });

  it('fails closed when no pool is provided', async () => {
    const report = await new DependencyCheckService().check();
    expect(report.dependencies.database.detail).toBe('DATABASE_POOL_MISSING');
    expect(report.ok).toBe(false);
  });
});
