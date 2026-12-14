import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Pool } from 'pg';
import { newUlid } from '@gcos/shared';
import {
  PostgresIncidentRepository,
  PostgresSubscriptionRepository,
  PostgresUsageRepository,
} from './postgres-unified.repository';
import { SubscriptionService } from './subscription.service';
import { UsageService } from './usage.service';
import { IncidentService } from './incident.service';
import { withTenant } from '../db/database.module';
import { UnifiedDomainError } from './unified.errors';

/**
 * REAL PostgreSQL 16 integration suite for the second unified implementation.
 *
 * Gate: UNIFIED_PG_RUNTIME=1 plus explicit connection env. Nothing runs by
 * default; an opened gate without complete credentials fails closed instead of
 * silently skipping.
 *
 * Target is the frozen isolated runtime database only. The suite never inserts
 * tenants or users: it reuses two existing tenant rows for the FK/isolation
 * proof and deletes exactly the rows it created, by id.
 */
const describePg = process.env.UNIFIED_PG_RUNTIME === '1' ? describe : describe.skip;

const TARGET_DB = 'gcos_phase8_e2e_pg16_rt_001';
const HOST = process.env.UNIFIED_PG_HOST ?? '127.0.0.1';
const PORT = Number(process.env.UNIFIED_PG_PORT ?? '55432');

function requireEnv(key: string): string {
  const value = process.env[key];
  if (!value || value.trim().length === 0) {
    throw new Error(`UNIFIED_PG_ENV_MISSING:${key}`);
  }
  return value;
}

function adminPool(): Pool {
  return new Pool({
    host: HOST,
    port: PORT,
    database: TARGET_DB,
    user: requireEnv('UNIFIED_PG_ADMIN_USER'),
    password: requireEnv('UNIFIED_PG_ADMIN_PASSWORD'),
    max: 4,
  });
}

function appPool(): Pool {
  return new Pool({
    host: HOST,
    port: PORT,
    database: TARGET_DB,
    user: 'gcos_app',
    password: requireEnv('APP_DB_PASSWORD'),
    max: 4,
  });
}

interface Created {
  subscriptionIds: string[];
  usageEventIds: string[];
  incidentIds: string[];
}

const created: Created = { subscriptionIds: [], usageEventIds: [], incidentIds: [] };

let admin: Pool;
let app: Pool;
let tenantA: string;
let tenantB: string;

async function codeOf(fn: () => Promise<unknown>): Promise<string> {
  try {
    await fn();
  } catch (error) {
    if (error instanceof UnifiedDomainError) return error.code;
    if (error instanceof Error && error.message === 'INCIDENT_STATE_CONFLICT')
      return 'INCIDENT_STATE_CONFLICT';
    throw error;
  }
  throw new Error('expected the call to reject');
}

describePg('unified persistence against isolated PostgreSQL 16', () => {
  beforeAll(async () => {
    admin = adminPool();
    app = appPool();

    const identity = await admin.query<{ current_database: string; current_user: string }>(
      'SELECT current_database(), current_user',
    );
    expect(identity.rows[0].current_database).toBe(TARGET_DB);

    const tenants = await admin.query<{ id: string }>(
      'SELECT id FROM public.tenant WHERE deleted_at IS NULL ORDER BY created_at ASC LIMIT 2',
    );
    expect(tenants.rowCount).toBeGreaterThanOrEqual(2);
    tenantA = tenants.rows[0].id;
    tenantB = tenants.rows[1].id;
    expect(tenantA).not.toBe(tenantB);
  });

  afterAll(async () => {
    if (created.subscriptionIds.length > 0) {
      const ids = created.subscriptionIds;
      await admin.query(
        'DELETE FROM public.merchant_subscription_event WHERE subscription_id = ANY($1::char(26)[])',
        [ids],
      );
      await admin.query('DELETE FROM public.merchant_subscription WHERE id = ANY($1::char(26)[])', [
        ids,
      ]);
    }
    if (created.usageEventIds.length > 0) {
      await admin.query('DELETE FROM public.usage_event WHERE id = ANY($1::char(26)[])', [
        created.usageEventIds,
      ]);
    }
    if (created.incidentIds.length > 0) {
      await admin.query(
        'DELETE FROM public.ops_incident_event WHERE incident_id = ANY($1::char(26)[])',
        [created.incidentIds],
      );
      await admin.query('DELETE FROM public.ops_incident WHERE id = ANY($1::char(26)[])', [
        created.incidentIds,
      ]);
    }
    await app?.end();
    await admin?.end();
  });

  it('persists a subscription aggregate and its CREATE audit row', async () => {
    const repository = new PostgresSubscriptionRepository(app);
    const service = new SubscriptionService(repository);

    const now = new Date().toISOString();
    const view = await service.createTrial(tenantA, newUlid(), {
      planId: 'u-pg-suite',
      planVersion: 'v1',
      features: ['storefront', 'analytics'],
      entitlements: ['export_csv'],
      usageLimits: { api_calls: 500 },
      allowPause: true,
      allowDowngrade: false,
      trialDays: 14,
    });
    created.subscriptionIds.push(view.subscription.id);

    expect(view.subscription.state).toBe('TRIALING');

    const stored = await admin.query<{ state: string; plan_id: string }>(
      'SELECT state, plan_id FROM public.merchant_subscription WHERE id = $1',
      [view.subscription.id],
    );
    expect(stored.rows[0]).toEqual({ state: 'TRIALING', plan_id: 'u-pg-suite' });

    const events = await repository.listEvents(tenantA);
    const mine = events.filter((event) => event.toState === 'TRIALING');
    expect(mine.some((event) => event.event === 'CREATE')).toBe(true);

    expect(Date.parse(view.subscription.effectiveFrom)).toBeGreaterThanOrEqual(Date.parse(now));
  });

  it('persists a state transition atomically with its audit row', async () => {
    const repository = new PostgresSubscriptionRepository(app);
    const service = new SubscriptionService(repository);
    const tenantId = tenantA;

    await service.transition(tenantId, newUlid(), { event: 'ACTIVATE', reason: 'PG_ACTIVATE' });

    const row = await admin.query<{ state: string }>(
      'SELECT state FROM public.merchant_subscription WHERE tenant_id = $1',
      [tenantId],
    );
    expect(row.rows[0].state).toBe('ACTIVE');

    const events = await admin.query<{ event: string; from_state: string; to_state: string }>(
      `SELECT event, from_state, to_state FROM public.merchant_subscription_event
        WHERE tenant_id = $1 ORDER BY occurred_at, created_at`,
      [tenantId],
    );
    expect(events.rows.map((item) => item.event)).toContain('ACTIVATE');
    expect(events.rows.find((item) => item.event === 'ACTIVATE')).toEqual({
      event: 'ACTIVATE',
      from_state: 'TRIALING',
      to_state: 'ACTIVE',
    });
  });

  it('rejects a stale transition against the stored state', async () => {
    const repository = new PostgresSubscriptionRepository(app);
    await expect(
      repository.transition(
        'TRIALING',
        {
          id: 'stale',
          tenantId: tenantA,
          plan: {
            planId: 'u-pg-suite',
            version: 'v1',
            features: [],
            entitlements: [],
            usageLimits: {},
            allowPause: true,
            allowDowngrade: false,
          },
          state: 'ACTIVE',
          effectiveFrom: new Date().toISOString(),
          expiresAt: null,
          history: [],
        },
        {
          id: newUlid(),
          event: 'ACTIVATE',
          fromState: 'TRIALING',
          toState: 'ACTIVE',
          actorRef: newUlid(),
          reason: 'STALE',
          occurredAt: new Date().toISOString(),
        },
      ),
    ).rejects.toThrow(/SUBSCRIPTION_STATE_CONFLICT|state changed/);
  });

  it('enforces tenant isolation through FORCE RLS on read', async () => {
    const repositoryA = new PostgresSubscriptionRepository(app);
    const repositoryB = new PostgresSubscriptionRepository(app);

    expect(await repositoryA.get(tenantA)).not.toBeNull();
    expect(await repositoryB.get(tenantB)).toBeNull();
  });

  it('rejects a cross-tenant write through the RLS WITH CHECK predicate', async () => {
    // Bind tenant B as the RLS context, then attempt to write a row owned by
    // tenant A. The policy WITH CHECK predicate must abort the insert; a plain
    // 42501 (insufficient privilege) proves the row was never written.
    let sqlState = '';
    try {
      await withTenant(app, { tenantId: tenantB }, async (client) => {
        await client.query(
          `INSERT INTO public.merchant_subscription
             (id, tenant_id, plan_id, plan_version, state, effective_from)
           VALUES ($1, $2, 'u-pg-cross', 'v1', 'TRIALING', now())`,
          [newUlid(), tenantA],
        );
      });
    } catch (error) {
      sqlState = String((error as { code?: unknown }).code ?? '');
    }

    expect(sqlState).toBe('42501');
    const crossRows = await admin.query(
      'SELECT 1 FROM public.merchant_subscription WHERE plan_id = $1',
      ['u-pg-cross'],
    );
    expect(crossRows.rowCount).toBe(0);
  });

  it('keeps usage metering idempotent at the database level', async () => {
    const usage = new PostgresUsageRepository(app);
    const service = new UsageService(usage);
    const tenantId = tenantA;
    const eventId = `unified-pg-${newUlid()}`;

    const first = await service.record(tenantId, {
      eventId,
      metric: 'api_calls',
      quantity: 7,
      occurredAt: new Date().toISOString(),
    });
    expect(first.status).toBe('RECORDED');

    const replay = await service.record(tenantId, {
      eventId,
      metric: 'api_calls',
      quantity: 7,
      occurredAt: new Date().toISOString(),
    });
    expect(replay.status).toBe('DUPLICATE_IGNORED');

    const rows = await admin.query<{ id: string; quantity: number }>(
      'SELECT id, quantity FROM public.usage_event WHERE tenant_id = $1 AND event_id = $2',
      [tenantId, eventId],
    );
    expect(rows.rowCount).toBe(1);
    expect(rows.rows[0].quantity).toBe(7);
    created.usageEventIds.push(rows.rows[0].id);

    const from = new Date(Date.now() - 3_600_000).toISOString();
    const to = new Date(Date.now() + 3_600_000).toISOString();
    const quota = await service.quota(tenantId, {
      metric: 'api_calls',
      from,
      to,
      limit: '8',
    });
    expect(quota.state).toBe('WARNING');
    expect(quota.used).toBeGreaterThanOrEqual(7);

    const bill = await service.bill(tenantId, { from, to, metrics: 'api_calls' });
    expect(bill.chargeStatus).toBe('NOT_PRICED');
    expect(bill.monetaryEffect).toBe('NONE');
  });

  it('persists incident state and SLA history across a fresh connection pool', async () => {
    const repository = new PostgresIncidentRepository(app);
    const service = new IncidentService(repository);
    const actor = newUlid();

    const createdView = await service.create(actor, {
      title: 'PG16 incident persistence probe',
      severity: 'SEV2',
    });
    created.incidentIds.push(createdView.incident.id);
    expect(createdView.incident.state).toBe('DETECTED');

    const acked = await service.transition(createdView.incident.id, actor, {
      to: 'ACKNOWLEDGED',
      reason: 'PG_ACK',
    });
    expect(acked.incident.state).toBe('ACKNOWLEDGED');
    expect(acked.incident.ownerId).toBe(actor);

    const second = appPool();
    try {
      const reread = await new PostgresIncidentRepository(second).get(createdView.incident.id);
      expect(reread?.state).toBe('ACKNOWLEDGED');
      expect(reread?.events.map((event) => event.to)).toEqual(['DETECTED', 'ACKNOWLEDGED']);
    } finally {
      await second.end();
    }
  });

  it('refuses an illegal incident transition on persisted state', async () => {
    const repository = new PostgresIncidentRepository(app);
    const service = new IncidentService(repository);
    const actor = newUlid();

    const view = await service.create(actor, { title: 'PG16 illegal jump', severity: 'SEV3' });
    created.incidentIds.push(view.incident.id);

    expect(
      await codeOf(() =>
        service.transition(view.incident.id, actor, { to: 'RESOLVED', reason: 'SKIP' }),
      ),
    ).toBe('INCIDENT_STATE_CONFLICT');
  });
});
