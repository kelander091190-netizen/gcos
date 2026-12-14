import { describe, it, expect } from 'vitest';
import { HealthService } from './health.service';

describe('HealthService (M1-A.1)', () => {
  const svc = new HealthService('0.1.0-m1a1');

  it('liveness always reports live', () => {
    expect(svc.live('req-1')).toEqual({
      ok: true,
      status: 'live',
      version: '0.1.0-m1a1',
      request_id: 'req-1',
    });
  });

  it('readiness marks DB/Redis as skipped (no business migration in M1-A.1)', () => {
    const ready = svc.ready('req-2');
    expect(ready.ok).toBe(true);
    expect(ready.dependencies).toEqual({ database: 'skipped', redis: 'skipped' });
  });
});
