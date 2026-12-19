import { describe, expect, it } from 'vitest';
import {
  InMemoryUsageRepository,
  createUsageMeteringService,
  type UsageEvent,
} from './usage-metering';

/**
 * P1 audit — subscription/quota (4.5).
 *
 * The in-memory usage adapter must enforce the SAME idempotency scope as the
 * production adapter. PostgresUsageRepository uses
 * `UNIQUE (tenant_id, event_id) + ON CONFLICT DO NOTHING`, so the dedupe key is
 * (tenantId, eventId). The memory adapter previously deduped on eventId alone;
 * because eventId is client-supplied and tenantId is session-derived, a tenant
 * could silently suppress another tenant's usage record that reused an eventId.
 */
function event(tenantId: string, eventId: string, quantity = 5): UsageEvent {
  return {
    eventId,
    tenantId,
    metric: 'API_CALLS',
    quantity,
    occurredAt: '2026-12-09T10:00:00.000Z',
  };
}

describe('usage metering — tenant-scoped idempotency', () => {
  it('reuses the same eventId across tenants without suppressing either record', async () => {
    const repo = new InMemoryUsageRepository();
    const service = createUsageMeteringService(repo);

    expect((await service.record(event('TENANT_A', 'EVT_SHARED', 5))).status).toBe('RECORDED');
    expect((await service.record(event('TENANT_B', 'EVT_SHARED', 7))).status).toBe('RECORDED');

    const a = await repo.list('TENANT_A', 'API_CALLS', '2026-12-01T00:00:00.000Z', '2027-01-01T00:00:00.000Z');
    const b = await repo.list('TENANT_B', 'API_CALLS', '2026-12-01T00:00:00.000Z', '2027-01-01T00:00:00.000Z');
    expect(a).toHaveLength(1);
    expect(b).toHaveLength(1);
    expect(a[0].quantity).toBe(5);
    expect(b[0].quantity).toBe(7);
  });

  it('stays idempotent for a replayed eventId within the same tenant', async () => {
    const repo = new InMemoryUsageRepository();
    const service = createUsageMeteringService(repo);

    expect((await service.record(event('TENANT_A', 'EVT_1', 5))).status).toBe('RECORDED');
    expect((await service.record(event('TENANT_A', 'EVT_1', 5))).status).toBe('DUPLICATE_IGNORED');

    const a = await repo.list('TENANT_A', 'API_CALLS', '2026-12-01T00:00:00.000Z', '2027-01-01T00:00:00.000Z');
    expect(a).toHaveLength(1);
  });

  it('keeps quota aggregation isolated per tenant', async () => {
    const repo = new InMemoryUsageRepository();
    const service = createUsageMeteringService(repo);

    await service.record(event('TENANT_A', 'EVT_A', 5));
    await service.record(event('TENANT_B', 'EVT_A', 9)); // same eventId, different tenant

    const quotaA = await service.quota('TENANT_A', 'API_CALLS', '2026-12-01T00:00:00.000Z', '2027-01-01T00:00:00.000Z', 10);
    const quotaB = await service.quota('TENANT_B', 'API_CALLS', '2026-12-01T00:00:00.000Z', '2027-01-01T00:00:00.000Z', 10);
    expect(quotaA.used).toBe(5);
    expect(quotaB.used).toBe(9);
    // default warning threshold is 0.8: 5/10 -> OK, 9/10 -> WARNING
    expect(quotaA.state).toBe('OK');
    expect(quotaB.state).toBe('WARNING');
  });
});
