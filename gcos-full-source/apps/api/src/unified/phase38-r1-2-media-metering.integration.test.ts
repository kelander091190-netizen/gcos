/**
 * Phase38 R1.2 — REAL BusinessMeteringBridge lifecycle on PG16.
 *
 * Every metering operation below goes through a REAL BusinessMeteringBridge
 * backed by a REAL DatabaseQuotaRepository / DbQuotaEnforcementService and the
 * real PG16 quota/metering functions. No test replaces the Bridge with a direct
 * SQL call. The cases mirror the exact hooks used by the media worker
 * (meterAndConfirmOnClient / releaseByKeyOnClient) and by merchant cancel /
 * file failure (onBusinessSuccessInTx / onBusinessFailureInTx).
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { Pool, type PoolClient } from 'pg';
import { BusinessMeteringBridge, type BusinessMeteringContext } from './business-metering.bridge';
import { DatabaseQuotaRepository } from './database-quota.repository';
import { DbQuotaEnforcementService } from './db-quota-enforcement.service';
import { PostgresSubscriptionRepository } from './postgres-unified.repository';
import { SubscriptionService } from './subscription.service';
import { ACTION_METRIC, type MeteredBusinessAction } from './trusted-usage-metering';
import { UnifiedDomainError } from './unified.errors';
import { withTenant } from '../db/database.module';

const URL = process.env.SUB_RENEW_PG16_TEST_URL;
const describePg = URL ? describe : describe.skip;

const T = '01J00000000000000000000R21';
const TB = '01J00000000000000000000R22';
const USER = '01J00000000000000000000V21';
const SUB = '01J00000000000000000000S21';

describePg('Phase38 R1.2 media/business metering bridge (PG16)', () => {
  let pool: Pool;
  let repo: DatabaseQuotaRepository;
  let bridge: BusinessMeteringBridge;
  let previousMode: string | undefined;

  beforeAll(async () => {
    previousMode = process.env.SUBSCRIPTION_PERSISTENCE_MODE;
    process.env.SUBSCRIPTION_PERSISTENCE_MODE = 'postgres';
    pool = new Pool({ connectionString: URL, max: 24 });
    await pool.query(
      `INSERT INTO public.app_user (id,email,password_hash,failed_login_attempts,created_at)
       VALUES ($1,'r12bridge@example.invalid','x',0,now()) ON CONFLICT (id) DO NOTHING`,
      [USER],
    );
    for (const [id, name] of [
      [T, 'R12_BRIDGE'],
      [TB, 'R12_BRIDGE_B'],
    ] as const) {
      await pool.query(
        `INSERT INTO public.tenant (id,owner_user_id,name,status,created_at)
         VALUES ($1,$2,$3,'active',now()) ON CONFLICT (id) DO NOTHING`,
        [id, USER, name],
      );
    }
    await pool.query(
      `INSERT INTO public.merchant_subscription
         (id,tenant_id,plan_id,plan_version,features,entitlements,usage_limits,
          allow_pause,allow_downgrade,state,effective_from)
       VALUES ($1,$2,'core','v1','[]'::jsonb,'[]'::jsonb,
               '{"video_publish":100,"post_publish":100,"file_storage_mb":100}'::jsonb,
               true,true,'ACTIVE',now()-interval '1 day')
       ON CONFLICT (tenant_id) DO NOTHING`,
      [SUB, T],
    );
    repo = new DatabaseQuotaRepository(pool);
    const subscriptions = new SubscriptionService(new PostgresSubscriptionRepository(pool));
    const quota = new DbQuotaEnforcementService(pool, subscriptions, repo);
    bridge = new BusinessMeteringBridge(pool, quota, repo);
    expect(bridge.isEnabled()).toBe(true);
  });

  afterAll(async () => {
    if (!pool) return;
    await pool.query('DELETE FROM public.usage_event WHERE tenant_id IN ($1,$2)', [T, TB]);
    await pool.query('DELETE FROM public.quota_reservation WHERE tenant_id IN ($1,$2)', [T, TB]);
    await pool.query('DELETE FROM public.merchant_subscription WHERE tenant_id IN ($1,$2)', [
      T,
      TB,
    ]);
    await pool.query('DELETE FROM public.tenant WHERE id IN ($1,$2)', [T, TB]);
    await pool.query('DELETE FROM public.app_user WHERE id=$1', [USER]);
    await pool.end();
    if (previousMode === undefined) delete process.env.SUBSCRIPTION_PERSISTENCE_MODE;
    else process.env.SUBSCRIPTION_PERSISTENCE_MODE = previousMode;
  });

  beforeEach(async () => {
    await pool.query('DELETE FROM public.usage_event WHERE tenant_id IN ($1,$2)', [T, TB]);
    await pool.query('DELETE FROM public.quota_reservation WHERE tenant_id IN ($1,$2)', [T, TB]);
  });

  function ctx(
    action: MeteredBusinessAction,
    businessRef: string,
    tenantId: string = T,
  ): BusinessMeteringContext {
    return {
      tenantId,
      userId: USER,
      action,
      businessRef,
      occurredAt: '2026-12-19T10:00:00.000Z',
      correlationId: businessRef,
    };
  }

  /** Reserve via the real Bridge in a tenant transaction. */
  async function reserve(action: MeteredBusinessAction, ref: string, tenantId = T): Promise<void> {
    await withTenant(pool, { tenantId, userId: USER }, async (client) => {
      const handle = await bridge.reserveInTx(client, ctx(action, ref, tenantId));
      expect(handle).not.toBeNull();
    });
  }

  async function usageCount(action: MeteredBusinessAction, _ref: string, tenantId = T) {
    // beforeEach clears usage for both tenants; the trusted eventId is a hash
    // that does not contain the businessRef, so count by tenant+metric instead.
    const metric = ACTION_METRIC[action];
    const r = await withTenant(pool, { tenantId, userId: USER }, async (client) =>
      client.query(
        `SELECT count(*)::int AS n FROM public.usage_event
          WHERE tenant_id=$1 AND metric=$2`,
        [tenantId, metric],
      ),
    );
    return Number(r.rows[0].n);
  }

  async function stateOf(action: MeteredBusinessAction, ref: string, tenantId = T) {
    const key = `${ACTION_METRIC[action]}:${ref}`;
    const r = await withTenant(pool, { tenantId, userId: USER }, async (client) =>
      client.query(`SELECT state FROM public.quota_reservation WHERE idempotency_key=$1`, [key]),
    );
    return r.rows[0]?.state as string | undefined;
  }

  async function forceState(action: MeteredBusinessAction, ref: string, state: string) {
    const key = `${ACTION_METRIC[action]}:${ref}`;
    await withTenant(pool, { tenantId: T, userId: USER }, async (client) =>
      client.query(`UPDATE public.quota_reservation SET state=$2 WHERE idempotency_key=$1`, [
        key,
        state,
      ]),
    );
  }

  it('01 full metric:businessRef key is matched exactly (POST ref cannot consume VIDEO reservation)', async () => {
    const ref = `KEY_${Date.now()}`;
    await reserve('VIDEO_PUBLISH', ref);
    const detailed = await withTenant(pool, { tenantId: T, userId: USER }, async (client) =>
      repo.findDetailedByKeyOn(client, T, `video_publish:${ref}`),
    );
    expect(detailed).toMatchObject({
      metric: 'video_publish',
      business_ref: ref,
      idempotency_key: `video_publish:${ref}`,
      state: 'RESERVED',
      tenant_id: T,
    });
    await expect(
      withTenant(pool, { tenantId: T, userId: USER }, async (client) =>
        bridge.onBusinessSuccessInTx(client, ctx('POST_PUBLISH', ref)),
      ),
    ).rejects.toBeInstanceOf(UnifiedDomainError);
    expect(await usageCount('VIDEO_PUBLISH', ref)).toBe(0);
  });

  it('02 video publish success confirms + meters exactly once via the real Bridge', async () => {
    const ref = `VIDEO_OK_${Date.now()}`;
    await reserve('VIDEO_PUBLISH', ref);
    const receipt = await withTenant(pool, { tenantId: T, userId: USER }, async (client) =>
      bridge.onBusinessSuccessInTx(client, ctx('VIDEO_PUBLISH', ref)),
    );
    expect(receipt?.usageAppended).toBe(true);
    expect(await stateOf('VIDEO_PUBLISH', ref)).toBe('CONFIRMED');
    expect(await usageCount('VIDEO_PUBLISH', ref)).toBe(1);
  });

  it('03 post publish success meters post_publish metric (not misclassified as video)', async () => {
    const ref = `POST_OK_${Date.now()}`;
    await reserve('POST_PUBLISH', ref);
    await withTenant(pool, { tenantId: T, userId: USER }, async (client) =>
      bridge.onBusinessSuccessInTx(client, ctx('POST_PUBLISH', ref)),
    );
    expect(await stateOf('POST_PUBLISH', ref)).toBe('CONFIRMED');
    expect(await usageCount('POST_PUBLISH', ref)).toBe(1);
    expect(await usageCount('VIDEO_PUBLISH', ref)).toBe(0);
  });

  it('04 repeated business success replay is idempotent (no second usage event)', async () => {
    const ref = `REPLAY_${Date.now()}`;
    await reserve('VIDEO_PUBLISH', ref);
    for (let i = 0; i < 3; i += 1) {
      await withTenant(pool, { tenantId: T, userId: USER }, async (client) =>
        bridge.onBusinessSuccessInTx(client, ctx('VIDEO_PUBLISH', ref)),
      );
    }
    expect(await usageCount('VIDEO_PUBLISH', ref)).toBe(1);
    expect(await stateOf('VIDEO_PUBLISH', ref)).toBe('CONFIRMED');
  });

  it('05 repeated worker meterAndConfirmOnClient / reconcile is idempotent', async () => {
    const ref = `WORKER_REPLAY_${Date.now()}`;
    await reserve('VIDEO_PUBLISH', ref);
    const first = await withTenant(pool, { tenantId: T, userId: USER }, async (client) =>
      bridge.meterAndConfirmOnClient(client, ctx('VIDEO_PUBLISH', ref)),
    );
    const second = await withTenant(pool, { tenantId: T, userId: USER }, async (client) =>
      bridge.meterAndConfirmOnClient(client, ctx('VIDEO_PUBLISH', ref)),
    );
    expect(first?.usageInserted).toBe(1);
    expect(second?.usageInserted).toBe(0);
    expect(second?.metric).toBe('video_publish');
    expect(await usageCount('VIDEO_PUBLISH', ref)).toBe(1);
  });

  it('06 missing reservation fails closed on success', async () => {
    const ref = `MISSING_${Date.now()}`;
    await expect(
      withTenant(pool, { tenantId: T, userId: USER }, async (client) =>
        bridge.onBusinessSuccessInTx(client, ctx('VIDEO_PUBLISH', ref)),
      ),
    ).rejects.toMatchObject({ code: 'USAGE_FORBIDDEN' });
    expect(await usageCount('VIDEO_PUBLISH', ref)).toBe(0);
  });

  it('07 tenant mismatch fails closed (reservation of T invisible to TB)', async () => {
    const ref = `TENANT_${Date.now()}`;
    await reserve('VIDEO_PUBLISH', ref, T);
    await expect(
      withTenant(pool, { tenantId: TB, userId: USER }, async (client) =>
        bridge.onBusinessSuccessInTx(client, ctx('VIDEO_PUBLISH', ref, TB)),
      ),
    ).rejects.toMatchObject({ code: 'USAGE_FORBIDDEN' });
    expect(await stateOf('VIDEO_PUBLISH', ref)).toBe('RESERVED');
    expect(await usageCount('VIDEO_PUBLISH', ref)).toBe(0);
  });

  it('08 businessRef mismatch fails closed', async () => {
    const ref = `REF_${Date.now()}`;
    await reserve('VIDEO_PUBLISH', ref);
    await expect(
      withTenant(pool, { tenantId: T, userId: USER }, async (client) =>
        bridge.onBusinessSuccessInTx(client, ctx('VIDEO_PUBLISH', `${ref}_OTHER`)),
      ),
    ).rejects.toMatchObject({ code: 'USAGE_FORBIDDEN' });
    expect(await usageCount('VIDEO_PUBLISH', ref)).toBe(0);
  });

  it('09 abnormal reservation states are fail-closed on success and no-op on failure', async () => {
    for (const state of ['EXPIRED', 'RELEASED']) {
      const ref = `${state}_${Date.now()}`;
      await reserve('VIDEO_PUBLISH', ref);
      await forceState('VIDEO_PUBLISH', ref, state);
      await expect(
        withTenant(pool, { tenantId: T, userId: USER }, async (client) =>
          bridge.onBusinessSuccessInTx(client, ctx('VIDEO_PUBLISH', ref)),
        ),
      ).rejects.toMatchObject({ code: 'USAGE_FORBIDDEN' });
      const released = await withTenant(pool, { tenantId: T, userId: USER }, async (client) =>
        bridge.onBusinessFailureInTx(client, ctx('VIDEO_PUBLISH', ref)),
      );
      expect(released).toBe('NONE');
      expect(await usageCount('VIDEO_PUBLISH', ref)).toBe(0);
    }
  });

  it('10 FAILED finalization releases the reservation via the platform Bridge hook', async () => {
    const ref = `FAILED_${Date.now()}`;
    await reserve('VIDEO_PUBLISH', ref);
    const code = await withTenant(pool, { tenantId: T, userId: USER }, async (client) =>
      bridge.releaseByKeyOnClient(client, ctx('VIDEO_PUBLISH', ref)),
    );
    expect(['RELEASED', 'ALREADY_RELEASED']).toContain(code);
    expect(await stateOf('VIDEO_PUBLISH', ref)).toBe('RELEASED');
    expect(await usageCount('VIDEO_PUBLISH', ref)).toBe(0);
  });

  it('11 CANCELLED (server content_type -> POST action) releases idempotently', async () => {
    const ref = `CANCEL_${Date.now()}`;
    await reserve('POST_PUBLISH', ref);
    const first = await withTenant(pool, { tenantId: T, userId: USER }, async (client) =>
      bridge.onBusinessFailureInTx(client, ctx('POST_PUBLISH', ref)),
    );
    const second = await withTenant(pool, { tenantId: T, userId: USER }, async (client) =>
      bridge.onBusinessFailureInTx(client, ctx('POST_PUBLISH', ref)),
    );
    expect(['RELEASED', 'ALREADY_RELEASED']).toContain(first);
    expect(second).toBe('NONE');
    expect(await stateOf('POST_PUBLISH', ref)).toBe('RELEASED');
  });

  it('12 UNKNOWN_RESULT / RETRY_WAIT keep the reservation (no release hook is invoked)', async () => {
    const ref = `UNKNOWN_${Date.now()}`;
    await reserve('VIDEO_PUBLISH', ref);
    // The worker deliberately does NOT call releaseByKeyOnClient for these
    // statuses; the reservation must stay RESERVED for retry / reconciliation.
    expect(await stateOf('VIDEO_PUBLISH', ref)).toBe('RESERVED');
    expect(await usageCount('VIDEO_PUBLISH', ref)).toBe(0);
    // Reconciliation can still meter later.
    await withTenant(pool, { tenantId: T, userId: USER }, async (client) =>
      bridge.meterAndConfirmOnClient(client, ctx('VIDEO_PUBLISH', ref)),
    );
    expect(await stateOf('VIDEO_PUBLISH', ref)).toBe('CONFIRMED');
    expect(await usageCount('VIDEO_PUBLISH', ref)).toBe(1);
  });

  it('13 CONFIRMED reservation can never be released by the failure hook', async () => {
    const ref = `CONFIRMED_RELEASE_${Date.now()}`;
    await reserve('VIDEO_PUBLISH', ref);
    await withTenant(pool, { tenantId: T, userId: USER }, async (client) =>
      bridge.onBusinessSuccessInTx(client, ctx('VIDEO_PUBLISH', ref)),
    );
    await expect(
      withTenant(pool, { tenantId: T, userId: USER }, async (client) =>
        bridge.onBusinessFailureInTx(client, ctx('VIDEO_PUBLISH', ref)),
      ),
    ).rejects.toMatchObject({ code: 'USAGE_FORBIDDEN' });
    expect(await stateOf('VIDEO_PUBLISH', ref)).toBe('CONFIRMED');
    expect(await usageCount('VIDEO_PUBLISH', ref)).toBe(1);
  });

  it('14 meterAndConfirmOnClient rejects a payload whose confirm did not succeed', async () => {
    const fakeClient = {
      query: async () => ({
        rows: [
          { jsonb: { ok: true, usage_inserted: 1, confirm: { ok: false, code: 'INVALID_STATE' } } },
        ],
        rowCount: 1,
      }),
    } as unknown as PoolClient;
    await expect(
      bridge.meterAndConfirmOnClient(fakeClient, ctx('VIDEO_PUBLISH', `BAD_CONFIRM_${Date.now()}`)),
    ).rejects.toMatchObject({ code: 'USAGE_INVALID' });
  });
});
