import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Pool } from 'pg';
import { newUlid } from '@gcos/shared';
import {
  PostgresSubscriptionRepository,
  PostgresUsageRepository,
} from './postgres-unified.repository';
import { SubscriptionService } from './subscription.service';
import { UsageService } from './usage.service';
import { QuotaEnforcementService } from './quota-enforcement.service';
import { QuotaReservationLedger } from './authoritative-quota';

const URL = process.env.SUB_RENEW_PG16_TEST_URL;
const describePg = URL ? describe : describe.skip;

const TENANT = '01J00000000000000000000021';
const OWNER = '01J00000000000000000000022';
let pool: Pool;

beforeAll(async () => {
  if (!URL) return;
  pool = new Pool({ connectionString: URL, max: 6 });
  await pool.query(
    `INSERT INTO public.app_user (id,email,password_hash,failed_login_attempts,created_at)
     VALUES ($1,$2,'x',0,now()) ON CONFLICT (id) DO NOTHING`,
    [OWNER, `r1-${TENANT}@example.invalid`],
  );
  await pool.query(
    `INSERT INTO public.tenant (id,owner_user_id,name,status,created_at)
     VALUES ($1,$2,'R1-PG16-Tenant','active',now()) ON CONFLICT (id) DO NOTHING`,
    [TENANT, OWNER],
  );
});

afterAll(async () => {
  if (!pool) return;
  await pool.query('DELETE FROM public.usage_event WHERE tenant_id=$1', [TENANT]);
  await pool.query('DELETE FROM public.merchant_subscription_event WHERE tenant_id=$1', [TENANT]);
  await pool.query('DELETE FROM public.merchant_subscription WHERE tenant_id=$1', [TENANT]);
  await pool.query('DELETE FROM public.tenant WHERE id=$1', [TENANT]);
  await pool.query('DELETE FROM public.app_user WHERE id=$1', [OWNER]);
  await pool.end();
});

describePg('Phase38 R1 — real PG16 persistence and rollback', () => {
  it('survives repository re-instantiation (simulated process restart)', async () => {
    const actor = newUlid();
    const firstSubs = new SubscriptionService(new PostgresSubscriptionRepository(pool));
    const created = await firstSubs.createTrial(TENANT, actor, {
      planId: 'core',
      planVersion: 'v1',
      trialDays: 30,
    });
    expect(created.subscription.plan.planId).toBe('core');

    await firstSubs.transition(TENANT, actor, { event: 'ACTIVATE' });
    await firstSubs.transition(TENANT, actor, { event: 'RENEW_START' });
    const eventKey = `R1_PG_${newUlid()}`;
    const renewed = await firstSubs.renewFromTrustedEvent(TENANT, actor, {
      tenantId: TENANT,
      event: 'RENEW_SUCCEEDED',
      source: 'INTERNAL_SIMULATION',
      factMode: 'INTERNAL_SIMULATION',
      eventKey,
      billingPeriodKey: '2027-05',
      nextExpiresAt: '2027-06-30T23:59:59.000Z',
    });
    expect(renewed.result.status).toBe('APPLIED');

    const firstRepo = new PostgresUsageRepository(pool);
    const freshSubs = new SubscriptionService(new PostgresSubscriptionRepository(pool));
    const freshUsage = new UsageService(firstRepo, freshSubs);
    const metering = await freshUsage.recordBusinessAction(
      TENANT,
      'FILE_STORED',
      'R1_PG_FILE_1',
      '2027-05-15T00:00:00.000Z',
      2 * 1024 * 1024,
    );
    expect(metering.status).toBe('RECORDED');

    // Fresh heap objects: only the database can supply these facts.
    const restartedSubs = new SubscriptionService(new PostgresSubscriptionRepository(pool));
    const restartedUsage = new UsageService(new PostgresUsageRepository(pool), restartedSubs);
    const reread = await restartedSubs.get(TENANT);
    expect(reread.subscription.billingPeriodKey).toBe('2027-05');
    expect(reread.subscription.appliedRenewalKeys).toContain(eventKey);
    const quota = await new QuotaEnforcementService(
      restartedUsage,
      new QuotaReservationLedger(),
    ).check(TENANT, 'file_storage_mb');
    expect(quota.quota?.used).toBe(2);
    expect(quota.quota?.quotaLimit).toBe(100);
  });

  it('rolls back a failed service transition without a partial audit row', async () => {
    const repo = new PostgresSubscriptionRepository(pool);
    const service = new SubscriptionService(repo);
    const before = (await service.events(TENANT)).length;
    await expect(
      service.transition(TENANT, 'ACTOR_BAD', { event: 'RESUME_FROM_GRACE' }),
    ).rejects.toThrow();
    const after = (await service.events(TENANT)).length;
    expect(after).toBe(before);
    const state = (await service.get(TENANT)).subscription.state;
    expect(state).toBe('ACTIVE');
  });
});
