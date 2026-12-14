import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { newUlid } from '@gcos/shared';
import { InMemorySubscriptionRepository } from './subscription.repository';
import { SubscriptionService } from './subscription.service';
import { UsageService } from './usage.service';
import { InMemoryUsageRepository } from './usage-metering';
import { InMemoryIncidentRepository } from './incident.repository';
import { IncidentService } from './incident.service';
import { readUnifiedPersistenceMode } from './unified-persistence-mode';
import { UnifiedDomainError } from './unified.errors';

const NOW = '2026-12-10T00:00:00.000Z';
const ROOT = join(__dirname, '..', '..', '..', '..');

function subscriptionService() {
  const repository = new InMemorySubscriptionRepository();
  return { repository, service: new SubscriptionService(repository) };
}

const trialDto = {
  planId: 'starter',
  planVersion: 'v1',
  features: ['storefront', 'analytics'],
  entitlements: ['export_csv'],
  usageLimits: { api_calls: 1000 },
  allowPause: true,
  allowDowngrade: false,
  trialDays: 14,
};

async function codeOf(fn: () => Promise<unknown>): Promise<string> {
  try {
    await fn();
  } catch (error) {
    if (error instanceof UnifiedDomainError) return error.code;
    throw error;
  }
  throw new Error('expected the call to reject');
}

describe('subscription persistence slice', () => {
  it('creates a TRIALING aggregate with an append-only CREATE audit row', async () => {
    const { repository, service } = subscriptionService();
    const tenantId = newUlid();
    const actor = newUlid();

    const view = await service.createTrial(tenantId, actor, trialDto, NOW);

    expect(view.subscription.state).toBe('TRIALING');
    expect(view.subscription.effectiveFrom).toBe(NOW);
    expect(view.subscription.expiresAt).toBe('2026-12-24T00:00:00.000Z');
    expect(view.subscription.history).toEqual([]);
    expect(view.simulation).toEqual({
      mode: 'INTERNAL_SIMULATION',
      chargeStatus: 'NOT_PRICED',
      monetaryEffect: 'NONE',
    });

    const events = await repository.listEvents(tenantId);
    expect(events).toHaveLength(1);
    expect(events[0].event).toBe('CREATE');
    expect(events[0].fromState).toBeNull();
    expect(events[0].toState).toBe('TRIALING');
  });

  it('rejects a second aggregate for the same tenant with a 409 conflict', async () => {
    const { service } = subscriptionService();
    const tenantId = newUlid();
    await service.createTrial(tenantId, newUlid(), trialDto, NOW);

    const code = await codeOf(() => service.createTrial(tenantId, newUlid(), trialDto, NOW));
    expect(code).toBe('SUBSCRIPTION_STATE_CONFLICT');
  });

  it('applies ACTIVATE and records the transition in history and the audit log', async () => {
    const { repository, service } = subscriptionService();
    const tenantId = newUlid();
    await service.createTrial(tenantId, newUlid(), trialDto, NOW);

    const view = await service.transition(tenantId, newUlid(), { event: 'ACTIVATE' }, NOW);
    expect(view.subscription.state).toBe('ACTIVE');
    expect(view.subscription.history).toEqual([
      { at: NOW, event: 'ACTIVATE', from: 'TRIALING', to: 'ACTIVE' },
    ]);

    const events = await repository.listEvents(tenantId);
    expect(events.map((event) => event.event)).toEqual(['CREATE', 'ACTIVATE']);
  });

  it('refuses a transition the domain state machine does not allow', async () => {
    const { service } = subscriptionService();
    const tenantId = newUlid();
    await service.createTrial(tenantId, newUlid(), trialDto, NOW);

    const code = await codeOf(() =>
      service.transition(tenantId, newUlid(), { event: 'RESUME' }, NOW),
    );
    expect(code).toBe('SUBSCRIPTION_STATE_CONFLICT');
  });

  it('reports a missing aggregate as 404 rather than synthesising one', async () => {
    const { service } = subscriptionService();
    expect(await codeOf(() => service.get(newUlid()))).toBe('SUBSCRIPTION_NOT_FOUND');
  });

  it('evaluates entitlement against plan snapshot and expiry window', async () => {
    const { service } = subscriptionService();
    const tenantId = newUlid();
    await service.createTrial(tenantId, newUlid(), trialDto, NOW);

    const allowed = await service.entitlement(tenantId, 'storefront', NOW);
    expect(allowed.decision.allowed).toBe(true);
    expect(allowed.decision.code).toBe('ALLOWED');
    expect(allowed.decision.mode).toBe('INTERNAL_SIMULATION');

    const missing = await service.entitlement(tenantId, 'sso', NOW);
    expect(missing.decision.allowed).toBe(false);
    expect(missing.decision.code).toBe('NOT_ENTITLED');

    const expired = await service.entitlement(tenantId, 'storefront', '2026-12-25T00:00:00.000Z');
    expect(expired.decision.code).toBe('EXPIRED_SUBSCRIPTION');
  });

  it('previews a downgrade that the plan forbids without mutating state', async () => {
    const { service } = subscriptionService();
    const tenantId = newUlid();
    await service.createTrial(tenantId, newUlid(), trialDto, NOW);

    const result = await service.preview(tenantId, {
      targetPlanId: 'starter',
      targetVersion: 'v0',
      features: ['storefront'],
      entitlements: [],
      direction: 'DOWNGRADE',
    });

    expect(result.preview.allowed).toBe(false);
    expect(result.preview.code).toBe('DOWNGRADE_NOT_ALLOWED');
    expect((await service.get(tenantId)).subscription.state).toBe('TRIALING');
  });
});

describe('usage metering persistence slice', () => {
  const range = {
    metric: 'api_calls',
    from: '2026-12-01T00:00:00.000Z',
    to: '2026-12-31T00:00:00.000Z',
  };

  it('records once and ignores an idempotent replay', async () => {
    const service = new UsageService(new InMemoryUsageRepository());
    const tenantId = newUlid();
    const dto = {
      eventId: 'evt-1',
      metric: 'api_calls',
      quantity: 10,
      occurredAt: '2026-12-10T00:00:00.000Z',
    };

    expect((await service.record(tenantId, dto)).status).toBe('RECORDED');
    expect((await service.record(tenantId, dto)).status).toBe('DUPLICATE_IGNORED');
  });

  it('computes WARNING then EXCEEDED quota states from stored units', async () => {
    const service = new UsageService(new InMemoryUsageRepository());
    const tenantId = newUlid();
    await service.record(tenantId, {
      eventId: 'evt-1',
      metric: 'api_calls',
      quantity: 85,
      occurredAt: '2026-12-10T00:00:00.000Z',
    });

    const warning = await service.quota(tenantId, { ...range, limit: '100' });
    expect(warning.state).toBe('WARNING');
    expect(warning.used).toBe(85);

    const exceeded = await service.quota(tenantId, { ...range, limit: '80' });
    expect(exceeded.state).toBe('EXCEEDED');
  });

  it('never prices a usage statement', async () => {
    const service = new UsageService(new InMemoryUsageRepository());
    const tenantId = newUlid();
    await service.record(tenantId, {
      eventId: 'evt-1',
      metric: 'api_calls',
      quantity: 3,
      occurredAt: '2026-12-10T00:00:00.000Z',
    });

    const bill = await service.bill(tenantId, { ...range, metrics: 'api_calls,storage_mb' });
    expect(bill.unitsByMetric).toEqual({ api_calls: 3, storage_mb: 0 });
    expect(bill.chargeStatus).toBe('NOT_PRICED');
    expect(bill.monetaryEffect).toBe('NONE');
    expect(bill.mode).toBe('INTERNAL_SIMULATION');
  });

  it('rejects a reversed window and a missing quota limit', async () => {
    const service = new UsageService(new InMemoryUsageRepository());
    const tenantId = newUlid();
    expect(
      await codeOf(() =>
        service.quota(tenantId, {
          metric: 'api_calls',
          from: '2026-12-31T00:00:00.000Z',
          to: '2026-12-01T00:00:00.000Z',
          limit: '10',
        }),
      ),
    ).toBe('USAGE_INVALID');

    expect(await codeOf(() => service.quota(tenantId, range))).toBe('USAGE_INVALID');
  });
});

describe('incident and SLA persistence slice', () => {
  function incidentService() {
    const repository = new InMemoryIncidentRepository();
    return { repository, service: new IncidentService(repository) };
  }

  it('creates a DETECTED incident with a single detection event', async () => {
    const { repository, service } = incidentService();
    const actor = newUlid();
    const view = await service.create(
      actor,
      { title: 'Ledger worker stall', severity: 'SEV1' },
      NOW,
    );

    expect(view.incident.state).toBe('DETECTED');
    expect(view.incident.ownerId).toBeNull();
    expect(view.sla?.state).toBe('WITHIN_TARGET');
    expect((await repository.listEvents(view.incident.id)).map((event) => event.toState)).toEqual([
      'DETECTED',
    ]);
  });

  it('assigns an owner on acknowledgement and keeps the event log append-only', async () => {
    const { repository, service } = incidentService();
    const actor = newUlid();
    const created = await service.create(actor, { title: 'Webhook lag', severity: 'SEV2' }, NOW);

    const acked = await service.transition(
      created.incident.id,
      actor,
      { to: 'ACKNOWLEDGED', reason: 'PAGER_ACK' },
      '2026-12-10T00:10:00.000Z',
    );
    expect(acked.incident.state).toBe('ACKNOWLEDGED');
    expect(acked.incident.ownerId).toBe(actor);
    expect(acked.sla?.state).toBe('WITHIN_TARGET');

    const events = await repository.listEvents(created.incident.id);
    expect(events.map((event) => event.toState)).toEqual(['DETECTED', 'ACKNOWLEDGED']);
  });

  it('escalates an unacknowledged SEV1 past its response target', async () => {
    const { service } = incidentService();
    const created = await service.create(
      newUlid(),
      { title: 'Checkout outage', severity: 'SEV1', detectedAt: '2026-12-09T18:00:00.000Z' },
      NOW,
    );

    expect(created.sla?.state).toBe('RESOLUTION_BREACHED');
    expect(created.escalation).toBe('L2_RESOLUTION');
  });

  it('refuses an incident state jump and a missing incident', async () => {
    const { service } = incidentService();
    const created = await service.create(
      newUlid(),
      { title: 'Payment drift', severity: 'SEV3' },
      NOW,
    );

    expect(
      await codeOf(() =>
        service.transition(created.incident.id, newUlid(), { to: 'RESOLVED', reason: 'SKIP' }, NOW),
      ),
    ).toBe('INCIDENT_STATE_CONFLICT');

    expect(await codeOf(() => service.get(newUlid()))).toBe('INCIDENT_NOT_FOUND');
  });
});

describe('unified persistence wiring', () => {
  it('defaults to memory and fails closed on an unknown mode', () => {
    expect(readUnifiedPersistenceMode({})).toBe('memory');
    expect(readUnifiedPersistenceMode({ SUBSCRIPTION_PERSISTENCE_MODE: 'postgres' })).toBe(
      'postgres',
    );
    expect(() => readUnifiedPersistenceMode({ SUBSCRIPTION_PERSISTENCE_MODE: 'shadow' })).toThrow(
      'SUBSCRIPTION_PERSISTENCE_MODE_INVALID',
    );
  });

  it('is registered in the application module', () => {
    const source = readFileSync(join(ROOT, 'apps/api/src/app.module.ts'), 'utf8');
    expect(source).toContain("import { UnifiedModule } from './unified/unified.module';");
    expect(source).toContain('UnifiedModule,');
  });

  it('selects exactly one adapter per token (no dual write)', () => {
    const source = readFileSync(join(ROOT, 'apps/api/src/unified/unified.module.ts'), 'utf8');
    expect(source.match(/provide: SUBSCRIPTION_REPOSITORY/g)).toHaveLength(1);
    expect(source.match(/provide: USAGE_REPOSITORY/g)).toHaveLength(1);
    expect(source.match(/provide: INCIDENT_REPOSITORY/g)).toHaveLength(1);
    expect(source).toContain('SUBSCRIPTION_PERSISTENCE_MODE');
    expect(source).not.toContain('OPS_PERSISTENCE_MODE');
  });

  it('guards every merchant route with session, role and CSRF as appropriate', () => {
    const merchant = readFileSync(
      join(ROOT, 'apps/api/src/unified/subscription.controller.ts'),
      'utf8',
    );
    expect(merchant).toContain('@UseGuards(SessionGuard)');
    expect(merchant).toContain('@RequireMerchantPermission(MerchantPermission.SETTINGS_MANAGE)');
    expect(merchant).toContain('@MerchantOwnerOnly()');
    expect(merchant).toContain('@UseGuards(CsrfGuard, MerchantRoleGuard)');

    const platform = readFileSync(
      join(ROOT, 'apps/api/src/unified/incident.controller.ts'),
      'utf8',
    );
    expect(platform).toContain('@UseGuards(PlatformGuard)');
    expect(platform).toContain("@RequirePlatform('platform:audit:read')");
    expect(platform).toContain('INCIDENT_WRITE_ROLES');
  });

  it('ships a 0044 migration with FORCE RLS and least-privilege grants', () => {
    const up = readFileSync(
      join(ROOT, 'infrastructure/db/0044_subscription_usage_and_incident.sql'),
      'utf8',
    );
    for (const table of [
      'merchant_subscription',
      'merchant_subscription_event',
      'usage_event',
      'ops_incident',
      'ops_incident_event',
    ]) {
      expect(up).toContain(`public.${table}`);
    }
    expect(up.match(/FORCE ROW LEVEL SECURITY;/g)).toHaveLength(3);
    expect(up).toContain('REVOKE ALL ON public.merchant_subscription');
    expect(up).not.toContain('DROP TABLE public.tenant');
    expect(up).not.toContain('0043_phase20');
    expect(up).not.toContain('0028_');

    const down = readFileSync(
      join(ROOT, 'infrastructure/db/0044_subscription_usage_and_incident.down.sql'),
      'utf8',
    );
    const upOrder = ['merchant_subscription', 'merchant_subscription_event', 'usage_event'].filter(
      (table) => up.includes(`public.${table}`),
    );
    expect(upOrder.length).toBe(3);
    expect(down).toContain('DROP TABLE IF EXISTS public.ops_incident_event;');
  });
});
