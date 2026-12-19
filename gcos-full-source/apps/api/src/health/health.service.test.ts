import { describe, it, expect } from 'vitest';
import type { DependencyCheckService } from '../ops/health/dependency-check.service';
import { HealthService } from './health.service';

function fakeChecker(status: 'ready' | 'not_ready'): DependencyCheckService {
  const ok = status === 'ready';
  return {
    check: async () => ({
      ok,
      status,
      checkedAt: '2026-12-19T00:00:00.000Z',
      version: 'test-version',
      dependencies: {
        database: { status: ok ? 'ok' : 'unavailable', detail: ok ? 'SELECT 1' : 'DOWN', latencyMs: 1 },
        redis: { status: 'not_configured', detail: 'NOT_SET', latencyMs: null },
      },
    }),
  } as unknown as DependencyCheckService;
}

describe('HealthService', () => {
  it('liveness always reports live', () => {
    const svc = new HealthService('0.1.0-m1a1');
    expect(svc.live('req-1')).toEqual({
      ok: true,
      status: 'live',
      version: '0.1.0-m1a1',
      request_id: 'req-1',
    });
  });

  it('readiness fails closed when no dependency checker is wired', async () => {
    const svc = new HealthService('0.1.0-m1a1');
    const ready = await svc.ready('req-2');
    expect(ready.ok).toBe(false);
    expect(ready.status).toBe('degraded');
    expect(ready.dependencies).toEqual({ database: 'down', redis: 'down' });
  });

  it('readiness maps a real dependency report to the health contract', async () => {
    const svc = new HealthService('0.1.0-m1a1', fakeChecker('ready'));
    const ready = await svc.ready('req-3');
    expect(ready).toEqual({
      ok: true,
      status: 'ready',
      version: 'test-version',
      request_id: 'req-3',
      dependencies: { database: 'up', redis: 'skipped' },
    });
  });

  it('readiness reports degraded when dependencies are unavailable', async () => {
    const svc = new HealthService('0.1.0-m1a1', fakeChecker('not_ready'));
    const ready = await svc.ready('req-4');
    expect(ready.ok).toBe(false);
    expect(ready.status).toBe('degraded');
    expect(ready.dependencies).toEqual({ database: 'down', redis: 'skipped' });
  });
});
