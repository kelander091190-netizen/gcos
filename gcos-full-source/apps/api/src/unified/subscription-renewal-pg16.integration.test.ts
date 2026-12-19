import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Pool } from 'pg';
import { newUlid } from '@gcos/shared';
import { PostgresSubscriptionRepository } from './postgres-unified.repository';
import { SubscriptionService } from './subscription.service';
import type { PlanSnapshot } from './subscription';

/**
 * Gated REAL-PG16 integration proof for SUB-003/SUB-004 renewal idempotency
 * durability. Migration 0053 added billing_period_key, applied_renewal_keys and
 * UNIQUE(tenant_id,event_key) on the audit table. This suite proves the
 * PostgresSubscriptionRepository actually persists + restores that state across
 * a fresh connection, and that a repeated renewal event is a no-op.
 *
 * Gate: SUB_RENEW_PG16_TEST_URL=postgresql://<role>:<pw>@127.0.0.1:<port>/<scratch>
 * Nothing runs without the explicit URL. Target MUST be an isolated scratch DB.
 */
const describePg = process.env.SUB_RENEW_PG16_TEST_URL ? describe : describe.skip;

const TENANT = '01J00000000000000000000001';
const OWNER = '01J00000000000000000000020';
const plan: PlanSnapshot = {
  planId: 'core',
  version: 'v1',
  features: ['STORE_BUILDER'],
  entitlements: ['W3_PUBLISH'],
  usageLimits: { API_CALLS: 1000 },
  allowPause: true,
  allowDowngrade: true,
};

let pool: Pool;

beforeAll(async () => {
  const url = process.env.SUB_RENEW_PG16_TEST_URL;
  if (!url) return;
  pool = new Pool({ connectionString: url, max: 6 });
  // Self-contained fixture: make this suite independent of test ordering and
  // of other suites cleaning up the same shared scratch tenant.
  await pool.query(
    `INSERT INTO public.app_user (id,email,password_hash,failed_login_attempts,created_at)
     VALUES ($1,$2,'x',0,now()) ON CONFLICT (id) DO NOTHING`,
    [OWNER, `renew-r1-${TENANT}@example.invalid`],
  );
  await pool.query(
    `INSERT INTO public.tenant (id,owner_user_id,name,status,created_at)
     VALUES ($1,$2,'SUB-RENEW-R1-Tenant','active',now()) ON CONFLICT (id) DO NOTHING`,
    [TENANT, OWNER],
  );
});

afterAll(async () => {
  if (pool) await pool.end();
  // Clean exactly the rows this suite created (admin role is a throwaway superuser).
  const url = process.env.SUB_RENEW_PG16_TEST_URL;
  if (!url) return;
  const admin = new Pool({ connectionString: url, max: 1 });
  try {
    await admin.query('DELETE FROM public.merchant_subscription_event WHERE tenant_id = $1', [
      TENANT,
    ]);
    await admin.query('DELETE FROM public.merchant_subscription WHERE tenant_id = $1', [TENANT]);
    await admin.query('DELETE FROM public.tenant WHERE id = $1', [TENANT]);
    await admin.query('DELETE FROM public.app_user WHERE id = $1', [OWNER]);
  } finally {
    await admin.end();
  }
});

describePg('SUB renewal idempotency durability on real PG16', () => {
  it('persists renewal guard columns and ignores a repeated event across a fresh repo', async () => {
    const actor = newUlid();
    const svc = new SubscriptionService(new PostgresSubscriptionRepository(pool));

    const created = await svc.createTrial(TENANT, actor, {
      planId: plan.planId,
      planVersion: plan.version,
      features: [...plan.features],
      entitlements: [...plan.entitlements],
      usageLimits: { ...plan.usageLimits },
      trialDays: 30,
    });
    expect(created.subscription.state).toBe('TRIALING');

    const activated = await svc.transition(TENANT, actor, { event: 'ACTIVATE' });
    expect(activated.subscription.state).toBe('ACTIVE');

    // RENEW_SUCCEEDED is only legal from RENEWING: follow the documented state machine.
    const renewing = await svc.transition(TENANT, actor, { event: 'RENEW_START' });
    expect(renewing.subscription.state).toBe('RENEWING');

    const eventKey = `RENEW_${newUlid()}`;
    const first = await svc.renew(TENANT, actor, {
      event: 'RENEW_SUCCEEDED',
      eventKey,
      billingPeriodKey: '2027-01',
      nextExpiresAt: '2027-02-28T23:59:59.000Z',
    });
    expect(first.result.status).toBe('APPLIED');
    expect(first.result.subscription.billingPeriodKey).toBe('2027-01');
    expect(first.result.subscription.appliedRenewalKeys).toContain(eventKey);

    // Fresh repository instance == fresh process heap: the DB row is the only authority.
    const fresh = new SubscriptionService(new PostgresSubscriptionRepository(pool));
    const replay = await fresh.renew(TENANT, actor, {
      event: 'RENEW_SUCCEEDED',
      eventKey,
      billingPeriodKey: '2027-01',
      nextExpiresAt: '2027-02-28T23:59:59.000Z',
    });
    expect(replay.result.status).toBe('DUPLICATE_IGNORED');
    expect(replay.result.code).toBe('DUPLICATE_EVENT');
    expect(replay.result.subscription.billingPeriodKey).toBe('2027-01');

    const reread = await fresh.get(TENANT);
    expect(reread.subscription.billingPeriodKey).toBe('2027-01');
    expect(reread.subscription.appliedRenewalKeys).toContain(eventKey);

    // DB-level guard: exactly one audit row carries this event_key.
    const rows = await pool.query<{ n: string }>(
      'SELECT count(*)::text AS n FROM public.merchant_subscription_event WHERE tenant_id=$1 AND event_key=$2',
      [TENANT, eventKey],
    );
    expect(Number(rows.rows[0].n)).toBe(1);
  });
});
