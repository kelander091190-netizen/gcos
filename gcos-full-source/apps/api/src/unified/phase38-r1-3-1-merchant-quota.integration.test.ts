/**
 * Phase38 R1.3.1 — real merchant-role quota confirm/release integration.
 *
 * Every confirm/release call in this file runs through the ordinary `gcos_app`
 * login role with transaction-local app.tenant_id context. No superuser
 * connection is used for the business path, and gcos_app is never granted
 * direct UPDATE on quota_reservation. The admin pool is used only for seeding
 * and final-state assertions.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { Pool } from 'pg';
import { withTenant } from '../db/database.module';
import { BusinessMeteringBridge, type BusinessMeteringContext } from './business-metering.bridge';
import { DatabaseQuotaRepository } from './database-quota.repository';
import { DbQuotaEnforcementService } from './db-quota-enforcement.service';
import { PostgresSubscriptionRepository } from './postgres-unified.repository';
import { SubscriptionService } from './subscription.service';
import {
  ACTION_METRIC,
  serverQuantityFor,
  type MeteredBusinessAction,
} from './trusted-usage-metering';

const BASE =
  process.env.R1_3_1_PG16_BASE_URL ?? 'postgresql://migadmin@127.0.0.1:55436/gcos_r1_3_1_pg16_test';
const PW: Record<string, string> = {
  migadmin: 'lead_admin_pw_2026',
  gcos_app: 'lead_e2e_pw_2026',
  gcos_platform_app: 'lead_plat_pw_2026',
};
function roleUrl(role: string): string {
  const u = new URL(BASE);
  u.username = role;
  u.password = PW[role] ?? '';
  return u.toString();
}

const T = '01J00000000000000000000R61';
const OTHER = '01J00000000000000000000R62';
const USER = '01J00000000000000000000V61';
const SUB = '01J00000000000000000000S61';
const OCCURRED = '2026-12-20T11:00:00.000Z';

let seq = 0;
function ref(_prefix: string): string {
  seq += 1;
  return `01J${String(seq).padStart(23, '0')}`;
}

describe('Phase38 R1.3.1 merchant quota confirm/release (real PG16, gcos_app)', () => {
  let admin: Pool;
  let appPool: Pool;
  let platformPool: Pool;
  let bridge: BusinessMeteringBridge;
  let quota: DbQuotaEnforcementService;
  let savedMode: string | undefined;

  beforeAll(async () => {
    savedMode = process.env.SUBSCRIPTION_PERSISTENCE_MODE;
    process.env.SUBSCRIPTION_PERSISTENCE_MODE = 'postgres';
    admin = new Pool({ connectionString: roleUrl('migadmin'), max: 8 });
    appPool = new Pool({ connectionString: roleUrl('gcos_app'), max: 8 });
    platformPool = new Pool({ connectionString: roleUrl('gcos_platform_app'), max: 8 });

    await admin.query(
      `INSERT INTO public.app_user (id,email,password_hash,failed_login_attempts,created_at)
       VALUES ($1,'r131quota@example.invalid','x',0,now()) ON CONFLICT (id) DO NOTHING`,
      [USER],
    );
    for (const id of [T, OTHER]) {
      await admin.query(
        `INSERT INTO public.tenant (id,owner_user_id,name,status,created_at)
         VALUES ($1,$2,'R131_QUOTA','active',now()) ON CONFLICT (id) DO NOTHING`,
        [id, USER],
      );
      await admin.query(
        `INSERT INTO public.membership (tenant_id,user_id,role,created_at)
         VALUES ($1,$2,'MERCHANT_OWNER',now())
         ON CONFLICT (tenant_id,user_id) DO NOTHING`,
        [id, USER],
      );
    }
    await admin.query(
      `INSERT INTO public.merchant_subscription
         (id,tenant_id,plan_id,plan_version,features,entitlements,usage_limits,
          allow_pause,allow_downgrade,state,effective_from)
       VALUES ($1,$2,'core','v1','[]'::jsonb,'[]'::jsonb,
               '{"video_publish":100,"post_publish":100,"file_storage_mb":100}'::jsonb,
               true,true,'ACTIVE',now()-interval '1 day')
       ON CONFLICT (tenant_id) DO NOTHING`,
      [SUB, T],
    );

    const repo = new DatabaseQuotaRepository(appPool, platformPool);
    const subscriptions = new SubscriptionService(new PostgresSubscriptionRepository(appPool));
    quota = new DbQuotaEnforcementService(appPool, subscriptions, repo);
    bridge = new BusinessMeteringBridge(appPool, quota, repo);
    expect(bridge.isEnabled()).toBe(true);
  });

  afterAll(async () => {
    if (!admin) return;
    await cleanup();
    await admin.query('DELETE FROM public.merchant_subscription WHERE tenant_id=$1', [T]);
    await admin.query('DELETE FROM public.membership WHERE tenant_id IN ($1,$2)', [T, OTHER]);
    await admin.query('DELETE FROM public.tenant WHERE id IN ($1,$2)', [T, OTHER]);
    await admin.query('DELETE FROM public.app_user WHERE id=$1', [USER]);
    await Promise.all([admin.end(), appPool.end(), platformPool.end()]);
    if (savedMode === undefined) delete process.env.SUBSCRIPTION_PERSISTENCE_MODE;
    else process.env.SUBSCRIPTION_PERSISTENCE_MODE = savedMode;
  });

  beforeEach(async () => {
    await cleanup();
  });

  async function cleanup(): Promise<void> {
    await admin.query('DELETE FROM public.usage_event WHERE tenant_id IN ($1,$2)', [T, OTHER]);
    await admin.query('DELETE FROM public.quota_reservation WHERE tenant_id IN ($1,$2)', [
      T,
      OTHER,
    ]);
  }

  async function reserve(action: MeteredBusinessAction, businessRef: string, sizeBytes?: number) {
    const quantity = sizeBytes === undefined ? 1 : serverQuantityFor(action, sizeBytes);
    return quota.reserve(T, USER, action, businessRef, quantity, 'r131-merchant');
  }

  function context(
    action: MeteredBusinessAction,
    businessRef: string,
    sizeBytes?: number,
  ): BusinessMeteringContext {
    return {
      tenantId: T,
      userId: USER,
      action,
      businessRef,
      correlationId: 'r131-merchant',
      occurredAt: OCCURRED,
      sizeBytes,
    };
  }

  async function succeed(ctx: BusinessMeteringContext, _reservationId?: string) {
    return withTenant(appPool, { tenantId: T, userId: USER }, async (client) =>
      bridge.onBusinessSuccessInTx(client, ctx),
    );
  }

  async function fail(ctx: BusinessMeteringContext) {
    return withTenant(appPool, { tenantId: T, userId: USER }, async (client) =>
      bridge.onBusinessFailureInTx(client, ctx),
    );
  }

  async function stateOf(reservationId: string): Promise<string> {
    const r = await admin.query(
      'SELECT state FROM public.quota_reservation WHERE tenant_id=$1 AND id=$2',
      [T, reservationId],
    );
    return String(r.rows[0]?.state ?? 'MISSING');
  }

  async function usageCount(metric: string): Promise<number> {
    const r = await admin.query(
      'SELECT count(*)::int AS n, COALESCE(SUM(quantity),0)::int AS q FROM public.usage_event WHERE tenant_id=$1 AND metric=$2',
      [T, metric],
    );
    return Number(r.rows[0]?.n ?? 0);
  }

  async function usageQuantity(metric: string): Promise<number> {
    const r = await admin.query(
      'SELECT COALESCE(SUM(quantity),0)::int AS q FROM public.usage_event WHERE tenant_id=$1 AND metric=$2',
      [T, metric],
    );
    return Number(r.rows[0]?.q ?? 0);
  }

  it('01 confirms a file upload success through the real gcos_app role', async () => {
    const businessRef = ref('F');
    const sizeBytes = 2 * 1024 * 1024 + 1;
    const reservation = await reserve('FILE_STORED', businessRef, sizeBytes);
    const result = await succeed(
      context('FILE_STORED', businessRef, sizeBytes),
      reservation.reservationId,
    );
    expect(result?.usageAppended).toBe(true);
    expect(await stateOf(reservation.reservationId)).toBe('CONFIRMED');
    expect(await usageCount(ACTION_METRIC.FILE_STORED)).toBe(1);
    expect(await usageQuantity(ACTION_METRIC.FILE_STORED)).toBe(3);
  });

  it('02 releases a failed file upload with no usage event', async () => {
    const businessRef = ref('F');
    const reservation = await reserve('FILE_STORED', businessRef, 1024 * 1024);
    expect(await fail(context('FILE_STORED', businessRef, 1024 * 1024))).toBe('RELEASED');
    expect(await stateOf(reservation.reservationId)).toBe('RELEASED');
    expect(await usageCount(ACTION_METRIC.FILE_STORED)).toBe(0);
  });

  it('03 confirms a successful media publish with the derived metric', async () => {
    const businessRef = ref('V');
    const reservation = await reserve('VIDEO_PUBLISH', businessRef);
    const result = await succeed(context('VIDEO_PUBLISH', businessRef), reservation.reservationId);
    expect(result?.usageAppended).toBe(true);
    expect(await stateOf(reservation.reservationId)).toBe('CONFIRMED');
    expect(await usageCount(ACTION_METRIC.VIDEO_PUBLISH)).toBe(1);
    expect(await usageQuantity(ACTION_METRIC.VIDEO_PUBLISH)).toBe(1);
  });

  it('04 releases a terminal media publish failure with no usage event', async () => {
    const businessRef = ref('P');
    const reservation = await reserve('POST_PUBLISH', businessRef);
    expect(await fail(context('POST_PUBLISH', businessRef))).toBe('RELEASED');
    expect(await stateOf(reservation.reservationId)).toBe('RELEASED');
    expect(await usageCount(ACTION_METRIC.POST_PUBLISH)).toBe(0);
  });

  it('05 keeps duplicate confirm idempotent with a single usage event', async () => {
    const businessRef = ref('V');
    const reservation = await reserve('VIDEO_PUBLISH', businessRef);
    const ctx = context('VIDEO_PUBLISH', businessRef);
    await succeed(ctx, reservation.reservationId);
    await succeed(ctx, reservation.reservationId);
    expect(await stateOf(reservation.reservationId)).toBe('CONFIRMED');
    expect(await usageCount(ACTION_METRIC.VIDEO_PUBLISH)).toBe(1);
  });

  it('06 keeps duplicate release idempotent', async () => {
    const businessRef = ref('P');
    const reservation = await reserve('POST_PUBLISH', businessRef);
    const ctx = context('POST_PUBLISH', businessRef);
    expect(await fail(ctx)).toBe('RELEASED');
    expect(await fail(ctx)).toBe('NONE');
    expect(await stateOf(reservation.reservationId)).toBe('RELEASED');
    expect(await usageCount(ACTION_METRIC.POST_PUBLISH)).toBe(0);
  });

  it('07 refuses to release an already confirmed reservation', async () => {
    const businessRef = ref('V');
    const reservation = await reserve('VIDEO_PUBLISH', businessRef);
    const ctx = context('VIDEO_PUBLISH', businessRef);
    await succeed(ctx, reservation.reservationId);
    await expect(fail(ctx)).rejects.toThrow(/already CONFIRMED/);
    expect(await stateOf(reservation.reservationId)).toBe('CONFIRMED');
    expect(await usageCount(ACTION_METRIC.VIDEO_PUBLISH)).toBe(1);
  });

  it('08 refuses to confirm an already released reservation', async () => {
    const businessRef = ref('P');
    const reservation = await reserve('POST_PUBLISH', businessRef);
    const ctx = context('POST_PUBLISH', businessRef);
    await fail(ctx);
    await expect(succeed(ctx, reservation.reservationId)).rejects.toThrow(/invalid state/i);
    expect(await stateOf(reservation.reservationId)).toBe('RELEASED');
    expect(await usageCount(ACTION_METRIC.POST_PUBLISH)).toBe(0);
  });

  it('09 fails closed when a success has no reservation', async () => {
    const businessRef = ref('V');
    const ctx = context('VIDEO_PUBLISH', businessRef);
    await expect(succeed(ctx, '01J00000000000000000000M999')).rejects.toThrow(
      /Quota reservation missing/,
    );
    expect(await usageCount(ACTION_METRIC.VIDEO_PUBLISH)).toBe(0);
  });

  it('10 rejects a tenant that tries to confirm another tenant reservation', async () => {
    const businessRef = ref('V');
    const reservation = await reserve('VIDEO_PUBLISH', businessRef);
    await expect(
      withTenant(appPool, { tenantId: OTHER, userId: USER }, async (client) =>
        client.query('SELECT public.gcos_quota_confirm($1,$2)', [T, reservation.reservationId]),
      ),
    ).rejects.toThrow(/QUOTA_TENANT_CONTEXT_MISMATCH|QUOTA_TENANT_ASSERTION_INVALID/);
    expect(await stateOf(reservation.reservationId)).toBe('RESERVED');
  });

  it('11 rejects a tenant that tries to release another tenant reservation', async () => {
    const businessRef = ref('P');
    const reservation = await reserve('POST_PUBLISH', businessRef);
    await expect(
      withTenant(appPool, { tenantId: OTHER, userId: USER }, async (client) =>
        client.query('SELECT public.gcos_quota_release($1,$2)', [T, reservation.reservationId]),
      ),
    ).rejects.toThrow(/QUOTA_TENANT_CONTEXT_MISMATCH|QUOTA_TENANT_ASSERTION_INVALID/);
    expect(await stateOf(reservation.reservationId)).toBe('RESERVED');
  });

  it('12 rejects missing tenant context before touching a reservation', async () => {
    const businessRef = ref('V');
    const reservation = await reserve('VIDEO_PUBLISH', businessRef);
    await expect(
      appPool.query('SELECT public.gcos_quota_confirm($1,$2)', [T, reservation.reservationId]),
    ).rejects.toThrow(/QUOTA_TENANT_CONTEXT_MISMATCH|QUOTA_TENANT_ASSERTION_INVALID/);
    expect(await stateOf(reservation.reservationId)).toBe('RESERVED');
  });

  it('13 denies direct table UPDATE while function EXECUTE remains available', async () => {
    const businessRef = ref('P');
    const reservation = await reserve('POST_PUBLISH', businessRef);
    await expect(
      withTenant(appPool, { tenantId: T, userId: USER }, async (client) =>
        client.query(
          "UPDATE public.quota_reservation SET state='RELEASED' WHERE tenant_id=$1 AND id=$2",
          [T, reservation.reservationId],
        ),
      ),
    ).rejects.toThrow(/permission denied/i);
    expect(await stateOf(reservation.reservationId)).toBe('RESERVED');
    expect(await fail(context('POST_PUBLISH', businessRef))).toBe('RELEASED');
    expect(await stateOf(reservation.reservationId)).toBe('RELEASED');
  });

  it('14 allows the platform role to confirm through role-based authorization', async () => {
    const businessRef = ref('V');
    const reservation = await reserve('VIDEO_PUBLISH', businessRef);
    const r = await platformPool.query('SELECT public.gcos_quota_confirm($1,$2) AS result', [
      T,
      reservation.reservationId,
    ]);
    expect(r.rows[0]?.result).toMatchObject({ ok: true, code: 'CONFIRMED' });
    expect(await stateOf(reservation.reservationId)).toBe('CONFIRMED');
  });

  it('15 does not grant gcos_app the global expiry function', async () => {
    const r = await admin.query(
      `SELECT has_function_privilege('gcos_app','public.gcos_quota_expire_stale(timestamptz)','EXECUTE') AS allowed,
              has_table_privilege('gcos_app','public.quota_reservation','UPDATE') AS update_allowed`,
    );
    expect(r.rows[0]?.allowed).toBe(false);
    expect(r.rows[0]?.update_allowed).toBe(false);
  });
});
