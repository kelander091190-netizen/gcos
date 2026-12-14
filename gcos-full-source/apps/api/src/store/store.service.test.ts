import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { Pool } from 'pg';
import { StoreService } from './store.service';
import { AuthService } from '../auth/auth.service';
import { loadTestDbConfig } from '../db/test-db.config';

/**
 * Integration tests for store management against a REAL PostgreSQL 16 database
 * (gcos_test) with RLS ENFORCED under the gcos_app role.
 * Gated by RUN_DB_TESTS=1 (same as auth.service.test.ts).
 */
const describeDb = process.env.RUN_DB_TESTS === '1' ? describe : describe.skip;

describeDb('StoreService integration (real PG, RLS enforced)', () => {
  let pool: Pool; // gcos_app, RLS enforced — used by services
  let admin: Pool; // owner role — test setup/cleanup only
  let stores: StoreService;
  let auth: AuthService;

  beforeAll(() => {
    const testDb = loadTestDbConfig();
    pool = new Pool({ connectionString: testDb.appConnectionString, max: 5 });
    admin = new Pool({ connectionString: testDb.adminConnectionString, max: 2 });
    stores = new StoreService(pool);
    auth = new AuthService(pool);
  });

  afterAll(async () => {
    await pool.end();
    await admin.end();
  });

  beforeEach(async () => {
    await admin.query(
      `TRUNCATE store, merchant_profile, membership, tenant, app_session, app_user RESTART IDENTITY CASCADE`,
    );
  });

  const uniq = (t: string) => `${t}-${Date.now()}-${Math.floor(Math.random() * 1e6)}@test.local`;

  it('creates a store for the authenticated tenant and reads it back', async () => {
    const reg = await auth.register(uniq('s1'), 'Passw0rd!1', '商户A');
    const created = await stores.create(reg.view.user_id, reg.view.tenant_id, {
      name: '店铺A',
      slug: 'store-a-test',
      description: '描述',
      isPublic: true,
    });
    expect(created.slug).toBe('store-a-test');
    expect(created.is_public).toBe(true);
    const read = await stores.getMyStore(reg.view.user_id, reg.view.tenant_id);
    expect(read?.id).toBe(created.id);
    const rows = await admin.query(`SELECT tenant_id FROM store WHERE id=$1`, [created.id]);
    expect(rows.rows[0].tenant_id).toBe(reg.view.tenant_id);
  });

  it('rejects a second active store for the same tenant (STORE_LIMIT_REACHED)', async () => {
    const reg = await auth.register(uniq('s2'), 'Passw0rd!1', '商户B');
    await stores.create(reg.view.user_id, reg.view.tenant_id, { name: '一', slug: 'one-store-x' });
    await expect(
      stores.create(reg.view.user_id, reg.view.tenant_id, { name: '二', slug: 'two-store-x' }),
    ).rejects.toMatchObject({ status: 409 });
  });

  it('rejects reserved and malformed slugs', async () => {
    const reg = await auth.register(uniq('s3'), 'Passw0rd!1', '商户C');
    await expect(
      stores.create(reg.view.user_id, reg.view.tenant_id, { name: 'x', slug: 'admin' }),
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      stores.create(reg.view.user_id, reg.view.tenant_id, { name: 'x', slug: 'Bad Slug!' }),
    ).rejects.toMatchObject({ status: 400 });
  });

  it('enforces tenant isolation: tenant B cannot read or update tenant A store', async () => {
    const a = await auth.register(uniq('iso-a'), 'Passw0rd!1', '商户A');
    const b = await auth.register(uniq('iso-b'), 'Passw0rd!1', '商户B');
    const storeA = await stores.create(a.view.user_id, a.view.tenant_id, {
      name: 'A店铺',
      slug: 'iso-store-a',
    });
    // B's service uses B's tenant context; A's store must be invisible.
    const bView = await stores.getMyStore(b.view.user_id, b.view.tenant_id);
    expect(bView).toBeNull();
    await expect(
      stores.update(b.view.user_id, b.view.tenant_id, storeA.id, { name: 'hacked' }),
    ).rejects.toMatchObject({ status: 404 });
    const untouched = await admin.query(`SELECT name FROM store WHERE id=$1`, [storeA.id]);
    expect(untouched.rows[0].name).toBe('A店铺');
  });

  it('binds the store to the session-resolved tenant, never a client value', async () => {
    const reg = await auth.register(uniq('trust'), 'Passw0rd!1', '商户D');
    // The service signature accepts tenantId only from the authenticated context;
    // there is no code path that reads tenant_id from the request body/DTO.
    const created = await stores.create(reg.view.user_id, reg.view.tenant_id, {
      name: 'D店铺',
      slug: 'trust-store-d',
    });
    expect(created.tenant_id).toBe(reg.view.tenant_id);
    // FIXTURE-REPAIR (2026-12-10): the previous literal was 27 characters and
    // tripped withTenant()'s ULID guard (DB_TENANT_CONTEXT_INVALID) instead of
    // exercising the RLS "sees nothing" path this test is about.
    const forgedTenant = '01HZZZZZZZZZZZZZZZZZZZZZZZ';
    const bView = await stores.getMyStore(reg.view.user_id, forgedTenant);
    expect(bView).toBeNull(); // a forged tenant context sees no store under RLS
  });
});
