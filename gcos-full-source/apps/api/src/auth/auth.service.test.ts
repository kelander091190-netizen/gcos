import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { Pool } from 'pg';
import { AuthService } from './auth.service';
import { loadTestDbConfig } from '../db/test-db.config';

/**
 * Integration tests against a REAL PostgreSQL 16 database (gcos_test).
 * Covers PRD AUTH-001/003 and TEN-001/002/006 acceptance criteria.
 * DB is reset between tests so duplicate-email cases stay deterministic.
 */
const describeDb = process.env.RUN_DB_TESTS === '1' ? describe : describe.skip;

describeDb('AuthService integration (real PG, RLS enforced)', () => {
  let pool: Pool; // app role (gcos_app), RLS enforced — used by service
  let admin: Pool; // owner role (gcos) — used only for test setup/cleanup
  let service: AuthService;

  beforeAll(() => {
    const testDb = loadTestDbConfig();
    pool = new Pool({ connectionString: testDb.appConnectionString, max: 5 });
    admin = new Pool({ connectionString: testDb.adminConnectionString, max: 2 });
    service = new AuthService(pool);
  });

  afterAll(async () => {
    await pool.end();
    await admin.end();
  });

  beforeEach(async () => {
    await admin.query(
      `TRUNCATE merchant_profile, membership, tenant, app_session, app_user RESTART IDENTITY CASCADE`,
    );
  });

  const uniq = (tag: string) =>
    `${tag}-${Date.now()}-${Math.floor(Math.random() * 1e6)}@test.local`;

  it('registers a user and creates tenant + OWNER membership atomically', async () => {
    const email = uniq('reg');
    const { view, token } = await service.register(email, 'Passw0rd!1', '测试商户');
    expect(token).toBeTruthy();
    expect(view.role).toBe('MERCHANT_OWNER');
    expect(view.email).toBe(email.toLowerCase());

    const tenant = await admin.query(`SELECT id, name, owner_user_id FROM tenant WHERE id = $1`, [
      view.tenant_id,
    ]);
    expect(tenant.rowCount).toBe(1);
    expect(tenant.rows[0].name).toBe('测试商户');
    expect(tenant.rows[0].owner_user_id).toBe(view.user_id);

    const membership = await admin.query(
      `SELECT role FROM membership WHERE tenant_id = $1 AND user_id = $2`,
      [view.tenant_id, view.user_id],
    );
    expect(membership.rowCount).toBe(1);
    expect(membership.rows[0].role).toBe('MERCHANT_OWNER');

    const profile = await admin.query(
      `SELECT display_name FROM merchant_profile WHERE tenant_id = $1`,
      [view.tenant_id],
    );
    expect(profile.rows[0].display_name).toBe('测试商户');
  });

  it('rejects duplicate email registration without creating a second tenant', async () => {
    const email = uniq('dup');
    await service.register(email, 'Passw0rd!1', 'First');
    await expect(service.register(email, 'Passw0rd!1', 'Second')).rejects.toMatchObject({
      status: 409,
    });
    const users = await admin.query(`SELECT count(*)::int AS n FROM app_user WHERE email = $1`, [
      email,
    ]);
    const tenants = await admin.query(`SELECT count(*)::int AS n FROM tenant`);
    expect(users.rows[0].n).toBe(1);
    expect(tenants.rows[0].n).toBe(1);
  });

  it('logs in with correct password and rejects wrong password', async () => {
    const email = uniq('login');
    await service.register(email, 'Correct#123', 'Login商户');
    const ok = await service.login(email, 'Correct#123');
    expect(ok.view.email).toBe(email);
    expect(ok.token).toBeTruthy();
    await expect(service.login(email, 'WrongPassword')).rejects.toMatchObject({ status: 401 });
  });

  it('stores only token hash, never the raw token', async () => {
    const email = uniq('tok');
    const { token, view } = await service.register(email, 'Passw0rd!1', 'Token商户');
    const sessions = await pool.query(`SELECT token_hash FROM app_session WHERE user_id = $1`, [
      view.user_id,
    ]);
    expect(sessions.rowCount).toBe(1);
    expect(sessions.rows[0].token_hash).not.toBe(token);
    expect(sessions.rows[0].token_hash).toMatch(/^[0-9a-f]{64}$/);
  });

  it('logout revokes the session', async () => {
    const email = uniq('logout');
    const { view } = await service.register(email, 'Passw0rd!1', 'Logout商户');
    const before = await pool.query(
      `SELECT id FROM app_session WHERE user_id = $1 AND revoked_at IS NULL`,
      [view.user_id],
    );
    expect(before.rowCount).toBe(1);
    await service.logout(before.rows[0].id);
    const after = await pool.query(`SELECT revoked_at FROM app_session WHERE id = $1`, [
      before.rows[0].id,
    ]);
    expect(after.rows[0].revoked_at).not.toBeNull();
  });

  it('enforces tenant isolation via RLS: cannot read another tenant profile', async () => {
    const a = await service.register(uniq('isoA'), 'Passw0rd!1', 'A商户');
    const b = await service.register(uniq('isoB'), 'Passw0rd!1', 'B商户');

    // Simulate an attacker setting A's tenant context and querying B's tenant id.
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('SELECT set_config($1,$2,true)', ['app.tenant_id', a.view.tenant_id]);
      const leaked = await client.query(
        `SELECT display_name FROM merchant_profile WHERE tenant_id = $1`,
        [b.view.tenant_id],
      );
      expect(leaked.rowCount).toBe(0); // RLS hides B's row under A's context
      await client.query('COMMIT');
    } finally {
      client.release();
    }
  });

  it('fails closed: no tenant context means gcos_tenant_id() is NULL and no rows visible', async () => {
    // Defense in depth: if the app never SETs app.tenant_id, RLS exposes nothing.
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(`SELECT set_config('app.tenant_id', '', true)`);
      const id = await client.query(`SELECT gcos_tenant_id() AS tid`);
      expect(id.rows[0].tid).toBeNull();
      const rows = await client.query(`SELECT id FROM tenant`);
      expect(rows.rowCount).toBe(0);
      await client.query('COMMIT');
    } finally {
      client.release();
    }
  });
});
