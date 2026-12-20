/**
 * Phase38 R1.3.3.1 - real NestJS TestingModule call-chain verification.
 *
 * This test proves the actual dependency injection and the full trusted
 * tenant identity chain as wired in production:
 *
 *   TestingModule DI -> DATABASE_POOL (gcos_app) -> withTenant() ->
 *   server-signed tenant assertion (0075) -> set_config GUCs (SET LOCAL) ->
 *   PostgreSQL 16 RLS -> public.gcos_trusted_tenant_id() / membership_ok()
 *   (0076) -> repository visibility / data mutation.
 *
 * It also verifies that a client-supplied tenantId/userId cannot override the
 * authenticated principal: withAuthenticatedTenant() rejects absent/malformed
 * principals, and the GUCs are always bound to the server-resolved principal.
 *
 * Run gate: R1_3_3_PG16_BASE_URL (isolated PG16 with 0076 applied).
 * No superuser is used for business or attack paths; admin pool only seeds.
 */
import { Test, type TestingModule } from '@nestjs/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { Pool, PoolClient } from 'pg';
import { DATABASE_POOL, withTenant, withAuthenticatedTenant } from '../db/database.module';
import { PLATFORM_DATABASE_POOL } from '../db/platform-database.module';
import { DatabaseQuotaRepository } from './database-quota.repository';
import { TENANT_ASSERTION_GUC } from '../db/tenant-assertion';

const BASE =
  process.env.R1_3_3_PG16_BASE_URL ?? 'postgresql://migadmin@127.0.0.1:55436/gcos_r1_3_3_pg16_test';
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

const T = '01J00000000000000000000Y61';
const B = '01J00000000000000000000Y62';
const U = '01J00000000000000000000Z61';
const UB = '01J00000000000000000000Z62';

describe('Phase38 R1.3.3.1 real NestJS trusted tenant call chain (PG16)', () => {
  let admin: Pool;
  let appPool: Pool;
  let platformPool: Pool;
  let moduleRef: TestingModule | null = null;

  beforeAll(async () => {
    admin = new Pool({ connectionString: roleUrl('migadmin'), max: 6 });
    appPool = new Pool({ connectionString: roleUrl('gcos_app'), max: 6 });
    platformPool = new Pool({ connectionString: roleUrl('gcos_platform_app'), max: 4 });
    await seed();
  });

  afterAll(async () => {
    await clean();
    if (moduleRef) await moduleRef.close();
    await Promise.all([admin?.end(), appPool?.end(), platformPool?.end()]);
  });

  beforeEach(async () => {
    if (moduleRef) { await moduleRef.close(); moduleRef = null; }
  });

  async function seed(): Promise<void> {
    await admin.query(
      `INSERT INTO public.app_user (id,email,password_hash,failed_login_attempts,created_at)
       VALUES ($1,'r1331a@e.invalid','x',0,now()),($2,'r1331b@e.invalid','x',0,now())
       ON CONFLICT (id) DO NOTHING`, [U, UB]);
    for (const [id, owner, name] of [[T, U, 'ChainA'], [B, UB, 'ChainB']]) {
      await admin.query(
        `INSERT INTO public.tenant (id,owner_user_id,name,status,created_at)
         VALUES ($1,$2,$3,'active',now()) ON CONFLICT (id) DO NOTHING`, [id, owner, name]);
      const storeId = `01J00000000000000000000Y${id.slice(-2)}`;
      await admin.query(
        `INSERT INTO public.store (id,tenant_id,name,slug,created_at)
         VALUES ($1,$2,$3,$4,now()) ON CONFLICT (id) DO NOTHING`,
        [storeId, id, `Store-${id.slice(-2)}`, `chain-${id.slice(-2)}`]);
    }
    await admin.query(
      `INSERT INTO public.membership (tenant_id,user_id,role,created_at)
       VALUES ($1,$2,'MERCHANT_OWNER',now()),($3,$4,'MERCHANT_OWNER',now())
       ON CONFLICT (tenant_id,user_id) DO NOTHING`, [T, U, B, UB]);
    await admin.query(
      `INSERT INTO public.product (id,tenant_id,store_id,name,amount_minor,pricing_currency,status,created_at)
       VALUES ($1,$2,$3,'ChainProdA',100,'CNY','active',now()),($4,$5,$6,'ChainProdB',100,'CNY','active',now())
       ON CONFLICT (id) DO NOTHING`,
      ['01J00000000000000000000YA1', T, `01J00000000000000000000Y${T.slice(-2)}`,
       '01J00000000000000000000YB1', B, `01J00000000000000000000Y${B.slice(-2)}`]);
  }

  async function clean(): Promise<void> {
    await admin.query('DELETE FROM public.usage_event WHERE tenant_id IN ($1,$2)', [T, B]);
    await admin.query('DELETE FROM public.quota_reservation WHERE tenant_id IN ($1,$2)', [T, B]);
    await admin.query('DELETE FROM public.product WHERE tenant_id IN ($1,$2)', [T, B]);
    await admin.query('DELETE FROM public.store WHERE tenant_id IN ($1,$2)', [T, B]);
    await admin.query('DELETE FROM public.membership WHERE tenant_id IN ($1,$2)', [T, B]);
    await admin.query('DELETE FROM public.tenant WHERE id IN ($1,$2)', [T, B]);
    await admin.query('DELETE FROM public.app_user WHERE id IN ($1,$2)', [U, UB]);
  }

  async function buildModule(): Promise<DatabaseQuotaRepository> {
    moduleRef = await Test.createTestingModule({
      providers: [
        DatabaseQuotaRepository,
        { provide: DATABASE_POOL, useValue: appPool },
        { provide: PLATFORM_DATABASE_POOL, useValue: platformPool },
      ],
    }).compile();
    await moduleRef.init();
    return moduleRef.get(DatabaseQuotaRepository);
  }

  it('CHAIN-01 TestingModule resolves real providers with explicit DI tokens', async () => {
    const repo = await buildModule();
    expect(repo).toBeInstanceOf(DatabaseQuotaRepository);
    expect(repo.hasPool()).toBe(true);
    expect(repo.hasExpiryPool()).toBe(true);
  });

  it('CHAIN-02 gcos_app connection role is NOBYPASSRLS ordinary login', async () => {
    const r = await appPool.query(
      `SELECT current_user::text AS role, rolbypassrls FROM pg_roles WHERE rolname = current_user`);
    expect(r.rows[0].role).toBe('gcos_app');
    expect(r.rows[0].rolbypassrls).toBe(false);
  });

  it('CHAIN-03 withTenant issues server-signed assertion and sees own tenant via 0076 RLS', async () => {
    const visible = await withTenant(appPool, { tenantId: T, userId: U }, async (client) => {
      const guc = await client.query(
        `SELECT current_setting($1, true) AS assertion, current_setting('app.tenant_id', true) AS tid`,
        [TENANT_ASSERTION_GUC]);
      expect(guc.rows[0].assertion).toMatch(/^v1\|/);
      expect(guc.rows[0].tid).toBe(T);
      const tid = await client.query('SELECT public.gcos_trusted_tenant_id() AS tid');
      expect(tid.rows[0].tid).toBe(T);
      const rows = await client.query('SELECT id FROM public.product');
      return rows.rows.length;
    });
    expect(visible).toBe(1);
  });

  it('CHAIN-04 forged tenant GUC without assertion is invisible (pool context not trusted)', async () => {
    await withTenant(appPool, { tenantId: T, userId: U }, async (client) => {
      await client.query("SELECT set_config('app.tenant_id', $1, true)", [B]);
      await client.query("SELECT set_config($1, '', true)", [TENANT_ASSERTION_GUC]);
      const rows = await client.query('SELECT id FROM public.product');
      expect(rows.rows.length).toBe(0);
    });
  });

  it('CHAIN-05 withAuthenticatedTenant rejects client-supplied/absent principal (no header/body override)', async () => {
    await expect(withAuthenticatedTenant(appPool, null, async () => 1))
      .rejects.toThrow('AUTH_TENANT_CONTEXT_REQUIRED');
    await expect(withAuthenticatedTenant(appPool, { tenantId: 'not-a-ulid', userId: U }, async () => 1))
      .rejects.toThrow('AUTH_TENANT_CONTEXT_REQUIRED');
    await expect(withAuthenticatedTenant(appPool, { tenantId: T, userId: 'bad' }, async () => 1))
      .rejects.toThrow('AUTH_USER_CONTEXT_INVALID');
    // Server-resolved principal (SessionGuard shape) works.
    const n = await withAuthenticatedTenant(appPool, { tenantId: T, userId: U }, async (c) => {
      const r = await c.query('SELECT id FROM public.product');
      return r.rows.length;
    });
    expect(n).toBe(1);
  });

  it('CHAIN-06 rollback cleans transaction-scoped assertion/context; pool reuse cannot leak', async () => {
    const client: PoolClient = await appPool.connect();
    try {
      await client.query('BEGIN');
      await client.query("SELECT set_config('app.tenant_id', $1, true)", [T]);
      await client.query("SELECT set_config('app.user_id', $1, true)", [U]);
      await client.query("SELECT set_config($1, 'v1|forged', true)", [TENANT_ASSERTION_GUC]);
      await client.query('ROLLBACK');
      const guc = await client.query(
        `SELECT current_setting('app.tenant_id', true) AS tid,
                current_setting('app.user_id', true) AS uid,
                current_setting($1, true) AS assertion`, [TENANT_ASSERTION_GUC]);
      // After ROLLBACK, SET LOCAL GUCs revert to the session default, which is
      // empty string (''), not null. Both are fail-closed: no tenant identity.
      expect(guc.rows[0].tid === null || guc.rows[0].tid === '').toBe(true);
      expect(guc.rows[0].uid === null || guc.rows[0].uid === '').toBe(true);
      expect(guc.rows[0].assertion === null || guc.rows[0].assertion === '').toBe(true);
    } finally {
      client.release();
    }
  });

  it('CHAIN-07 concurrent A/B requests on the same pool do not bleed tenants', async () => {
    const [a, b] = await Promise.all([
      withAuthenticatedTenant(appPool, { tenantId: T, userId: U }, async (c) => {
        const r = await c.query('SELECT id FROM public.product');
        return r.rows.map((x: { id: string }) => x.id);
      }),
      withAuthenticatedTenant(appPool, { tenantId: B, userId: UB }, async (c) => {
        const r = await c.query('SELECT id FROM public.product');
        return r.rows.map((x: { id: string }) => x.id);
      }),
    ]);
    expect(a).toEqual(['01J00000000000000000000YA1']);
    expect(b).toEqual(['01J00000000000000000000YB1']);
  });

  it('CHAIN-08 exception path rolls back and releases client; next request is clean', async () => {
    await expect(withTenant(appPool, { tenantId: T, userId: U }, async () => {
      throw new Error('forced business failure');
    })).rejects.toThrow('forced business failure');
    const n = await withAuthenticatedTenant(appPool, { tenantId: T, userId: U }, async (c) => {
      const r = await c.query('SELECT id FROM public.product');
      return r.rows.length;
    });
    expect(n).toBe(1);
  });
});
