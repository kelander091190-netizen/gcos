/**
 * Phase38 R1.3.3.2 - tenant-only service read compatibility under 0077.
 * A server-issued tenant assertion with an empty user is a tenant-scoped
 * SERVICE read, not a merchant identity. It must not reopen SEC-014.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { Pool, PoolClient } from 'pg';
import { createHmac, randomBytes } from 'node:crypto';

const BASE =
  process.env.R1_3_3_2_PG16_BASE_URL ??
  'postgresql://migadmin@127.0.0.1:55436/gcos_r1_3_3_2_pg16_test';
const SECRET_HEX =
  process.env.GCOS_TENANT_ASSERTION_SECRET ??
  'f81f460681c30c08b4c645e70b3f36a5998827f6d78dae8e7bd34046fa18ea21';
const KEY = Buffer.from(SECRET_HEX, 'hex');
const PW: Record<string, string> = {
  migadmin: 'lead_admin_pw_2026',
  gcos_app: 'lead_e2e_pw_2026',
};
function roleUrl(role: string): string {
  const u = new URL(BASE);
  u.username = role;
  u.password = PW[role] ?? '';
  return u.toString();
}
const T = '01J00000000000000000000T81';
const U = '01J00000000000000000000V81';
const UB = '01J00000000000000000000W81';
const P = '01J00000000000000000000P81';
const S = '01J00000000000000000000S81';

function token(tenant: string, user: string | ''): string {
  const p = `v1|${tenant}|${user}|${Date.now() + 300_000}|${randomBytes(16).toString('hex')}`;
  const sig = createHmac('sha256', KEY).update(p, 'utf8').digest('hex');
  return `${p}.${sig}`;
}

describe('R1.3.3.2 service tenant read - real PG16', () => {
  let admin: Pool;
  let app: Pool;
  beforeAll(async () => {
    admin = new Pool({ connectionString: roleUrl('migadmin'), max: 4 });
    app = new Pool({ connectionString: roleUrl('gcos_app'), max: 4 });
    await seed();
  });
  afterAll(async () => {
    if (!admin) return;
    await clean();
    await Promise.all([admin.end(), app.end()]);
  });
  beforeEach(async () => {
    await clean();
    await seed();
  });
  async function seed(): Promise<void> {
    await admin.query(
      `INSERT INTO public.app_user (id,email,password_hash,failed_login_attempts,created_at)
       VALUES ($1,'r1332s@e.invalid','x',0,now()),($2,'r1332sb@e.invalid','x',0,now())
       ON CONFLICT (id) DO NOTHING`, [U, UB]);
    await admin.query(
      `INSERT INTO public.tenant (id,owner_user_id,name,status,created_at)
       VALUES ($1,$2,'SVC','active',now()) ON CONFLICT (id) DO NOTHING`, [T, U]);
    await admin.query(
      `INSERT INTO public.membership (tenant_id,user_id,role,created_at)
       VALUES ($1,$2,'MERCHANT_OWNER',now()) ON CONFLICT (tenant_id,user_id) DO NOTHING`, [T, U]);
    await admin.query(
      `INSERT INTO public.store (id,tenant_id,name,slug,created_at)
       VALUES ($1,$2,'S','svc',now()) ON CONFLICT (id) DO NOTHING`, [S, T]);
    await admin.query(
      `INSERT INTO public.product (id,tenant_id,store_id,name,amount_minor,pricing_currency,status,created_at)
       VALUES ($1,$2,$3,'P',100,'CNY','active',now()) ON CONFLICT (id) DO NOTHING`, [P, T, S]);
  }
  async function clean(): Promise<void> {
    await admin.query('DELETE FROM public.product WHERE id=$1', [P]);
    await admin.query('DELETE FROM public.store WHERE id=$1', [S]);
    await admin.query('DELETE FROM public.membership WHERE tenant_id=$1', [T]);
    await admin.query('DELETE FROM public.tenant WHERE id=$1', [T]);
    await admin.query('DELETE FROM public.app_user WHERE id IN ($1,$2)', [U, UB]);
  }
  async function read(t: string, user: string | '', withAssertion: boolean): Promise<number> {
    const client: PoolClient = await app.connect();
    try {
      await client.query('BEGIN');
      await client.query(`SELECT set_config('app.tenant_id',$1,true)`, [t]);
      if (user) await client.query(`SELECT set_config('app.user_id',$1,true)`, [user]);
      if (withAssertion) {
        await client.query(`SELECT set_config('app.tenant_assertion',$1,true)`, [token(t, user)]);
      }
      const r = await client.query(`SELECT id FROM public.product WHERE id=$1`, [P]);
      await client.query('COMMIT');
      return r.rowCount ?? 0;
    } finally {
      client.release();
    }
  }

  it('SVC-001 tenant-only signed assertion reads its own row', async () => {
    expect(await read(T, '', true)).toBe(1);
  });
  it('SVC-002 raw tenant GUC without assertion reads zero rows', async () => {
    expect(await read(T, '', false)).toBe(0);
  });
  it('SVC-003 non-member user-bound assertion stays closed (SEC-014)', async () => {
    expect(await read(T, UB, true)).toBe(0);
  });
  it('SVC-004 member user-bound assertion still reads its row', async () => {
    expect(await read(T, U, true)).toBe(1);
  });
});
