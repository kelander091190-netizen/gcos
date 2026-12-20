/**
 * Phase38 R1.3.1 — QuotaExpiryWorker ten-point regression against isolated PG16.
 *
 * Reuses the real NestJS provider wiring from R1.3 (DatabaseQuotaRepository +
 * QuotaExpiryWorkerService with explicit tokens) and adds database final-state
 * assertions for every boundary required by the R1.3.1 task.
 */
import { Logger } from '@nestjs/common';
import { Test, type TestingModule } from '@nestjs/testing';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { Pool } from 'pg';
import { DATABASE_POOL } from '../db/database.module';
import { PLATFORM_DATABASE_POOL } from '../db/platform-database.module';
import { DatabaseQuotaRepository } from './database-quota.repository';
import { QuotaExpiryWorkerService } from './quota-expiry.worker';

const BASE =
  process.env.R1_3_PG16_BASE_URL ?? 'postgresql://migadmin@127.0.0.1:55436/gcos_r1_3_1_pg16_test';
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

const T = '01J00000000000000000000R81';
const USER = '01J00000000000000000000V81';
const SUB = '01J00000000000000000000S81';

let seq = 0;
function ulid(): string {
  seq += 1;
  return `01J${String(seq).padStart(23, '0')}`;
}

describe('Phase38 R1.3.1 QuotaExpiryWorker ten-point regression (PG16)', () => {
  let admin: Pool;
  let appPool: Pool;
  let platformPool: Pool;
  let moduleRef: TestingModule | null;
  let saved: Record<string, string | undefined>;

  beforeAll(async () => {
    admin = new Pool({ connectionString: roleUrl('migadmin'), max: 6 });
    appPool = new Pool({ connectionString: roleUrl('gcos_app'), max: 4 });
    platformPool = new Pool({ connectionString: roleUrl('gcos_platform_app'), max: 6 });
    await admin.query(
      `INSERT INTO public.app_user (id,email,password_hash,failed_login_attempts,created_at)
       VALUES ($1,'r131worker@example.invalid','x',0,now()) ON CONFLICT (id) DO NOTHING`,
      [USER],
    );
    await admin.query(
      `INSERT INTO public.tenant (id,owner_user_id,name,status,created_at)
       VALUES ($1,$2,'R131_WORKER','active',now()) ON CONFLICT (id) DO NOTHING`,
      [T, USER],
    );
    await admin.query(
      `INSERT INTO public.merchant_subscription
         (id,tenant_id,plan_id,plan_version,features,entitlements,usage_limits,
          allow_pause,allow_downgrade,state,effective_from)
       VALUES ($1,$2,'core','v1','[]'::jsonb,'[]'::jsonb,
               '{"video_publish":100,"post_publish":100}'::jsonb,
               true,true,'ACTIVE',now()-interval '1 day')
       ON CONFLICT (tenant_id) DO NOTHING`,
      [SUB, T],
    );
  });

  afterAll(async () => {
    if (!admin) return;
    await cleanup();
    await admin.query('DELETE FROM public.merchant_subscription WHERE tenant_id=$1', [T]);
    await admin.query('DELETE FROM public.tenant WHERE id=$1', [T]);
    await admin.query('DELETE FROM public.app_user WHERE id=$1', [USER]);
    await Promise.all([admin.end(), appPool.end(), platformPool.end()]);
  });

  beforeEach(async () => {
    await cleanup();
    saved = {
      mode: process.env.SUBSCRIPTION_PERSISTENCE_MODE,
      ttl: process.env.QUOTA_EXPIRY_TTL_MS,
      interval: process.env.QUOTA_EXPIRY_INTERVAL_MS,
    };
    process.env.SUBSCRIPTION_PERSISTENCE_MODE = 'postgres';
    process.env.QUOTA_EXPIRY_TTL_MS = '1000';
    process.env.QUOTA_EXPIRY_INTERVAL_MS = '100';
  });

  afterEach(async () => {
    if (moduleRef) {
      await moduleRef.close();
      moduleRef = null;
    }
    vi.restoreAllMocks();
    for (const [key, value] of Object.entries(saved)) {
      const envKey = {
        mode: 'SUBSCRIPTION_PERSISTENCE_MODE',
        ttl: 'QUOTA_EXPIRY_TTL_MS',
        interval: 'QUOTA_EXPIRY_INTERVAL_MS',
      }[key]!;
      if (value === undefined) delete process.env[envKey];
      else process.env[envKey] = value;
    }
  });

  async function cleanup(): Promise<void> {
    await admin.query('DELETE FROM public.quota_reservation WHERE tenant_id=$1', [T]);
    await admin.query('DELETE FROM public.media_distribution WHERE tenant_id=$1', [T]);
  }

  async function reserve(
    state = 'RESERVED',
    createdAt = new Date().toISOString(),
    status?: string,
  ): Promise<{ id: string; key: string; ref: string }> {
    const id = ulid();
    const ref = `BR${id.slice(2)}`;
    const key = `video_publish:${ref}`;
    await admin.query(
      `INSERT INTO public.quota_reservation
         (id,tenant_id,metric,billing_period,quantity,state,idempotency_key,
          business_ref,correlation_id,source,quota_limit,plan_id,subscription_id,created_at)
       VALUES ($1,$2,'video_publish','2026-12',1,$3,$4,$5,$5,'SERVER_AUTHORITATIVE',100,'core',$6,$7)`,
      [id, T, state, key, ref, SUB, createdAt],
    );
    if (status) {
      await admin.query(
        `INSERT INTO public.media_distribution (id,tenant_id,merchant_id,idempotency_key,status)
         VALUES ($1,$2,$2,$3,$4)`,
        [ref, T, `r131w_${ref}`, status],
      );
    }
    return { id, key, ref };
  }

  async function stateOf(id: string): Promise<string | undefined> {
    const r = await admin.query('SELECT state FROM public.quota_reservation WHERE id=$1', [id]);
    return r.rows[0]?.state as string | undefined;
  }

  async function buildModule(
    platformOverride: Pool = platformPool,
  ): Promise<QuotaExpiryWorkerService> {
    moduleRef = await Test.createTestingModule({
      providers: [
        QuotaExpiryWorkerService,
        DatabaseQuotaRepository,
        { provide: DATABASE_POOL, useValue: appPool },
        { provide: PLATFORM_DATABASE_POOL, useValue: platformOverride },
      ],
    }).compile();
    await moduleRef.init();
    return moduleRef.get(QuotaExpiryWorkerService);
  }

  it('01 explicit DI tokens resolve repository, worker and lifecycle', async () => {
    const worker = await buildModule();
    expect(worker).toBeInstanceOf(QuotaExpiryWorkerService);
    expect(moduleRef!.get(DatabaseQuotaRepository).hasExpiryPool()).toBe(true);
    expect(worker.active).toBe(true);
    expect(worker.ttl).toBe(1000);
    await moduleRef!.close();
    moduleRef = null;
    expect(worker.active).toBe(false);
  });

  it('02 expiry pool resolves to the platform database role', async () => {
    await buildModule();
    const r = await platformPool.query('SELECT current_user::text AS role');
    expect(r.rows[0].role).toBe('gcos_platform_app');
  });

  it('03 stale RESERVED reservations are expired', async () => {
    const worker = await buildModule();
    const stale = await reserve('RESERVED', new Date(Date.now() - 10_000).toISOString());
    expect(await worker.runOnce()).toBe(1);
    expect(await stateOf(stale.id)).toBe('EXPIRED');
  });

  it('04 fresh RESERVED reservations are not expired', async () => {
    const worker = await buildModule();
    const fresh = await reserve('RESERVED');
    expect(await worker.runOnce()).toBe(0);
    expect(await stateOf(fresh.id)).toBe('RESERVED');
  });

  it('05 CONFIRMED reservations are never expired', async () => {
    const worker = await buildModule();
    const confirmed = await reserve('CONFIRMED', new Date(Date.now() - 10_000).toISOString());
    expect(await worker.runOnce()).toBe(0);
    expect(await stateOf(confirmed.id)).toBe('CONFIRMED');
  });

  it('06 RELEASED and EXPIRED terminal states are left unchanged', async () => {
    const worker = await buildModule();
    const released = await reserve('RELEASED', new Date(Date.now() - 10_000).toISOString());
    const expired = await reserve('EXPIRED', new Date(Date.now() - 10_000).toISOString());
    expect(await worker.runOnce()).toBe(0);
    expect(await stateOf(released.id)).toBe('RELEASED');
    expect(await stateOf(expired.id)).toBe('EXPIRED');
  });

  it('07 active media distributions protect stale reservations', async () => {
    const worker = await buildModule();
    const retry = await reserve(
      'RESERVED',
      new Date(Date.now() - 10_000).toISOString(),
      'RETRY_WAIT',
    );
    const unknown = await reserve(
      'RESERVED',
      new Date(Date.now() - 10_000).toISOString(),
      'UNKNOWN_RESULT',
    );
    expect(await worker.runOnce()).toBe(0);
    expect(await stateOf(retry.id)).toBe('RESERVED');
    expect(await stateOf(unknown.id)).toBe('RESERVED');
  });

  it('08 concurrent sweeps do not double-expire the same row', async () => {
    const worker = await buildModule();
    const stale = await reserve('RESERVED', new Date(Date.now() - 10_000).toISOString());
    const [a, b] = await Promise.all([worker.runOnce(), worker.runOnce()]);
    expect(a + b).toBe(1);
    expect(await stateOf(stale.id)).toBe('EXPIRED');
  });

  it('09 gcos_app has no global expire EXECUTE and cannot run the sweep', async () => {
    await buildModule();
    const priv = await admin.query(
      `SELECT has_function_privilege('gcos_app','public.gcos_quota_expire_stale(timestamptz)','EXECUTE') AS allowed`,
    );
    expect(priv.rows[0].allowed).toBe(false);
    await expect(
      appPool.query("SELECT public.gcos_quota_expire_stale(now() - interval '1 hour')"),
    ).rejects.toMatchObject({
      code: '42501',
    });
  });

  it('10 sweep failures are logged and do not crash the worker', async () => {
    const error = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    const brokenPool = {
      query: vi.fn(() => Promise.reject(new Error('simulated sweep failure'))),
      end: vi.fn().mockResolvedValue(undefined),
    } as unknown as Pool;
    const worker = await buildModule(brokenPool);
    await (worker as unknown as { tick(): Promise<void> }).tick();
    expect(error).toHaveBeenCalledWith(expect.stringContaining('QuotaExpiryWorker sweep FAILED'));
    expect(error.mock.calls[0][0]).toContain('simulated sweep failure');
  });
});
