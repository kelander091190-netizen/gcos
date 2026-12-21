/**
 * Phase38 R1.3.3.6 (P1-02 / ChatGPT audit WP-07): cross-tenant RLS proof
 * with a REAL, admin-verifiable precondition.
 *
 * R1.3.3.5 WP-07 only set a forged GUC and asserted zero rows — which is
 * vacuous if the target tenant has no readable data. This suite closes that
 * hole explicitly:
 *   1. a controlled admin test role (migadmin) creates tenant A and tenant B;
 *   2. the admin creates at least one REAL quota_reservation row in tenant B;
 *   3. the admin PROVES it can read that row back (precondition established);
 *   4. tenant A's REAL gcos_app identity + a server-signed tenant assertion
 *      for A executes the same read and must get ZERO rows;
 *   5. tenant B's REAL gcos_app identity + a signed assertion for B reads its
 *      OWN row and must get exactly that row (proves RLS is not globally deny);
 *   6. bare forged GUC (no signed assertion) and a wrong-key forged assertion
 *      both fail closed;
 *   7. all fixtures are deleted on teardown.
 *
 * No superuser is used for any business/attack path. The admin pool is used
 * ONLY for seeding and precondition/teardown assertions.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Pool, PoolClient } from 'pg';
import { createHmac, randomBytes } from 'node:crypto';
import { TENANT_ASSERTION_GUC } from '../db/tenant-assertion';

const BASE =
  process.env.R1_3_6_PG16_BASE_URL ??
  process.env.R1_3_5_PG16_BASE_URL ??
  'postgresql://migadmin@127.0.0.1:55436/gcos_r1_3_4_pg16_test';
const SECRET_HEX =
  process.env.GCOS_TENANT_ASSERTION_SECRET ??
  'f81f460681c30c08b4c645e70b3f36a5998827f6d78dae8e7bd34046fa18ea21';
const KEY = Buffer.from(SECRET_HEX, 'hex');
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

const T_A = '01J00000000000000000000R61'; // tenant A (attacker)
const T_B = '01J00000000000000000000R62'; // tenant B (victim, owns the row)
const U_A = '01J00000000000000000000R63';
const U_B = '01J00000000000000000000R64';
const RES_B = '01J00000000000000000000R65'; // real reservation in tenant B

function token(tenant: string, user: string, key: Buffer = KEY): string {
  const payload = `v1|${tenant}|${user}|${Date.now() + 60_000}|${randomBytes(16).toString('hex')}`;
  return `${payload}.${createHmac('sha256', key).update(payload, 'utf8').digest('hex')}`;
}

describe('Phase38 R1.3.3.6 cross-tenant RLS with real preconditions (PG16)', () => {
  let admin: Pool;
  let app: Pool;

  async function setContext(c: PoolClient, tenant: string, user: string, assertion?: string) {
    await c.query('SELECT set_config($1,$2,true)', ['app.tenant_id', tenant]);
    await c.query('SELECT set_config($1,$2,true)', ['app.user_id', user]);
    if (assertion !== undefined) {
      await c.query('SELECT set_config($1,$2,true)', [TENANT_ASSERTION_GUC, assertion]);
    }
  }

  /** Execute a read as the real gcos_app login; return SQLSTATE + rows on error. */
  async function asAppRead(
    tenant: string,
    user: string,
    assertion?: string,
  ): Promise<{ rows: Array<Record<string, unknown>>; sqlstate?: string }> {
    const c = await app.connect();
    try {
      await c.query('BEGIN');
      await setContext(c, tenant, user, assertion);
      const r = await c.query(
        'SELECT id, tenant_id FROM public.quota_reservation WHERE tenant_id = $1',
        [T_B],
      );
      await c.query('COMMIT');
      return { rows: r.rows as Array<Record<string, unknown>> };
    } catch (e: unknown) {
      await c.query('ROLLBACK').catch(() => undefined);
      return { rows: [], sqlstate: (e as { code?: string }).code };
    } finally {
      c.release();
    }
  }

  beforeAll(async () => {
    admin = new Pool({ connectionString: roleUrl('migadmin'), max: 6 });
    app = new Pool({ connectionString: roleUrl('gcos_app'), max: 6 });
    // Controlled admin (test-role) seeding of both tenants + their users.
    await admin.query(
      `INSERT INTO public.app_user (id,email,password_hash,failed_login_attempts,created_at)
       VALUES ($1,'r136a@example.invalid','x',0,now()),($2,'r136b@example.invalid','x',0,now())
       ON CONFLICT (id) DO NOTHING`,
      [U_A, U_B],
    );
    for (const [id, owner] of [
      [T_A, U_A],
      [T_B, U_B],
    ]) {
      await admin.query(
        `INSERT INTO public.tenant (id,owner_user_id,name,status,created_at)
         VALUES ($1,$2,'R136','active',now()) ON CONFLICT (id) DO NOTHING`,
        [id, owner],
      );
      // Membership is required for the signed assertion to bind a real user
      // (gcos_r1_3_3_membership_ok). Seed it via the controlled admin role.
      await admin.query(
        `INSERT INTO public.membership (tenant_id,user_id,role,created_at)
         VALUES ($1,$2,'MERCHANT_OWNER',now()) ON CONFLICT (tenant_id,user_id) DO NOTHING`,
        [id, owner],
      );
    }
    // Real victim row in tenant B.
    await admin.query(
      `INSERT INTO public.quota_reservation
         (id,tenant_id,metric,billing_period,quantity,state,idempotency_key,business_ref,source,quota_limit,created_at)
       VALUES ($1,$2,'post_publish','2026-12',1,'RESERVED',$3,$4,'SERVER_AUTHORITATIVE',100,now())
       ON CONFLICT (id) DO NOTHING`,
      [RES_B, T_B, `r136:${RES_B}`, RES_B],
    );
  });

  afterAll(async () => {
    if (admin) {
      await admin.query('DELETE FROM public.quota_reservation WHERE id = $1', [RES_B]);
      await admin.query('DELETE FROM public.membership WHERE tenant_id IN ($1,$2)', [T_A, T_B]);
      await admin.query('DELETE FROM public.tenant WHERE id IN ($1,$2)', [T_A, T_B]);
      await admin.query('DELETE FROM public.app_user WHERE id IN ($1,$2)', [U_A, U_B]);
    }
    await admin?.end().catch(() => undefined);
    await app?.end().catch(() => undefined);
  });

  it('CT-00 admin precondition: the victim row really exists and is readable', async () => {
    const r = await admin.query(
      'SELECT id, tenant_id FROM public.quota_reservation WHERE id = $1 AND tenant_id = $2',
      [RES_B, T_B],
    );
    expect(r.rows).toHaveLength(1);
    expect(String((r.rows[0] as Record<string, unknown>).tenant_id)).toBe(T_B);
  });

  it('CT-01 tenant A with its OWN signed assertion cannot read tenant B row', async () => {
    const res = await asAppRead(T_A, U_A, token(T_A, U_A));
    expect(res.sqlstate).toBeUndefined();
    // B's row is visible to the query predicate, but RLS removes it for A.
    expect(res.rows.filter((r) => String(r.id) === RES_B)).toHaveLength(0);
  });

  it('CT-02 tenant B with its OWN signed assertion CAN read its row (not global deny)', async () => {
    const res = await asAppRead(T_B, U_B, token(T_B, U_B));
    expect(res.sqlstate).toBeUndefined();
    expect(res.rows.filter((r) => String(r.id) === RES_B)).toHaveLength(1);
  });

  it('CT-03 bare forged GUC (no signed assertion) fails closed', async () => {
    const res = await asAppRead(T_B, U_B); // no assertion
    expect(res.rows.filter((r) => String(r.id) === RES_B)).toHaveLength(0);
  });

  it('CT-04 wrong-key forged assertion fails closed', async () => {
    const wrongKey = Buffer.from('a'.repeat(64), 'hex');
    const res = await asAppRead(T_B, U_B, token(T_B, U_B, wrongKey));
    expect(res.rows.filter((r) => String(r.id) === RES_B)).toHaveLength(0);
  });

  it('CT-07 repeated wrong-key assertions never pass signature verification', async () => {
    // 0075's XOR accumulator allowed cancellations (8/200 forged tokens
    // accepted on the isolated DB before the 0079 fix). 256 probes make a
    // false negative from a single lucky forgery statistically negligible.
    const wrongKey = Buffer.from('a'.repeat(64), 'hex');
    for (let i = 0; i < 256; i += 1) {
      const r = await admin.query(
        'SELECT public.gcos_tenant_assert_valid($1,$2,$3) AS ok',
        [token(T_B, U_B, wrongKey), T_B, U_B],
      );
      expect((r.rows[0] as { ok: boolean }).ok).toBe(false);
    }
  });

  it('CT-05 assertion verifier accepts a genuine server token, rejects garbage', async () => {
    const good = await admin.query(
      'SELECT public.gcos_tenant_assert_valid($1,$2,$3) AS ok',
      [token(T_B, U_B), T_B, U_B],
    );
    expect((good.rows[0] as { ok: boolean }).ok).toBe(true);
    const bad = await admin.query(
      'SELECT public.gcos_tenant_assert_valid($1,$2,$3) AS ok',
      ['garbage.token', T_B, U_B],
    );
    expect((bad.rows[0] as { ok: boolean }).ok).toBe(false);
  });

  it('CT-06 platform pool has NO direct SELECT grant on the tenant table', async () => {
    const r = await admin.query(
      "SELECT has_table_privilege('gcos_platform_app','public.quota_reservation','SELECT') AS ok",
    );
    expect((r.rows[0] as { ok: boolean }).ok).toBe(false);
  });
});
