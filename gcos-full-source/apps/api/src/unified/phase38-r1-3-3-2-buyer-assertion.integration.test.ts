/**
 * Phase38 R1.3.3.2 - real PG16 buyer identity boundary attacks.
 *
 * All business/attack statements run as the ordinary shared `gcos_app` login.
 * The admin pool is used ONLY for seeding and final-state assertions.
 * Migration 0077 must be applied. Every case resolves a real SQL result,
 * visible row count and transaction health. SKIP is never counted as PASS.
 *
 * Run gate: R1_3_3_2_PG16_BASE_URL (isolated R1.3.3.2 PG16 container).
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { Pool, PoolClient } from 'pg';
import { createHmac, randomBytes } from 'node:crypto';

const BASE =
  process.env.R1_3_3_2_PG16_BASE_URL ??
  'postgresql://migadmin@127.0.0.1:55436/gcos_r1_3_3_2_pg16_test';
const BUYER_SECRET_HEX =
  process.env.GCOS_BUYER_ASSERTION_SECRET ??
  '9c2f1d4e7a6b8035c1e9f7a2b4d608ef3a5c7d91e2b4f806a3c5d7e9f1b2a4c6';
const TENANT_SECRET_HEX =
  process.env.GCOS_TENANT_ASSERTION_SECRET ??
  'f81f460681c30c08b4c645e70b3f36a5998827f6d78dae8e7bd34046fa18ea21';
const BUYER_KEY = Buffer.from(BUYER_SECRET_HEX, 'hex');
const TENANT_KEY = Buffer.from(TENANT_SECRET_HEX, 'hex');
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

const A = 'guest_01J00000000000000000000BA1';
const B = 'guest_01J00000000000000000000BB2';
const FORGED = 'guest_01J00000000000000000000BC3';
const T = '01J00000000000000000000T71';
const U = '01J00000000000000000000V71';
const D_A = 'r1332-dispute-a';
const D_B = 'r1332-dispute-b';
const D_T = 'r1332-dispute-tenant';
const E_A = 'r1332-evidence-a';
const E_B = 'r1332-evidence-b';

function buyerToken(
  buyer: string,
  opts: { expiryMs?: number; nonce?: string; key?: Buffer; purpose?: string; buyerField?: string } = {},
): string {
  const exp = opts.expiryMs ?? Date.now() + 300_000;
  const n = opts.nonce ?? randomBytes(16).toString('hex');
  const p = `v1|${opts.buyerField ?? buyer}|${opts.purpose ?? 'ops'}|${exp}|${n}`;
  const sig = createHmac('sha256', opts.key ?? BUYER_KEY).update(p, 'utf8').digest('hex');
  return `${p}.${sig}`;
}
function tenantToken(tenant: string, user: string | ''): string {
  const p = `v1|${tenant}|${user}|${Date.now() + 300_000}|${randomBytes(16).toString('hex')}`;
  const sig = createHmac('sha256', TENANT_KEY).update(p, 'utf8').digest('hex');
  return `${p}.${sig}`;
}

interface OpResult {
  committed: boolean;
  sqlstate?: string;
  message?: string;
  rows?: unknown[];
}

describe('Phase38 R1.3.3.2 buyer identity - real PG16 attacks BUY-001..014', () => {
  let admin: Pool;
  let app: Pool;
  let platform: Pool;

  beforeAll(async () => {
    admin = new Pool({ connectionString: roleUrl('migadmin'), max: 6 });
    app = new Pool({ connectionString: roleUrl('gcos_app'), max: 6 });
    platform = new Pool({ connectionString: roleUrl('gcos_platform_app'), max: 6 });
    await seed();
  });

  afterAll(async () => {
    if (!admin) return;
    await clean();
    await Promise.all([admin.end(), app.end(), platform.end()]);
  });

  beforeEach(async () => {
    await clean();
    await seed();
  });

  async function seed(): Promise<void> {
    await admin.query(
      `INSERT INTO public.app_user (id,email,password_hash,failed_login_attempts,created_at)
       VALUES ($1,'r1332@e.invalid','x',0,now()) ON CONFLICT (id) DO NOTHING`, [U]);
    await admin.query(
      `INSERT INTO public.tenant (id,owner_user_id,name,status,created_at)
       VALUES ($1,$2,'R1332','active',now()) ON CONFLICT (id) DO NOTHING`, [T, U]);
    await admin.query(
      `INSERT INTO public.membership (tenant_id,user_id,role,created_at)
       VALUES ($1,$2,'MERCHANT_OWNER',now()) ON CONFLICT (tenant_id,user_id) DO NOTHING`, [T, U]);
    await admin.query(
      `INSERT INTO public.ops_dispute
         (id,order_no,tenant_id,buyer_ref,reason,status,created_at,updated_at)
       VALUES ($1,'o-a',NULL,$2,'A reason','OPEN',now(),now()),
              ($3,'o-b',NULL,$4,'B reason','OPEN',now(),now()),
              ($5,'o-t',$6,$7,'T reason','OPEN',now(),now())
       ON CONFLICT (id) DO NOTHING`, [D_A, A, D_B, B, D_T, T, A]);
    await admin.query(
      `INSERT INTO public.ops_dispute_evidence
         (id,dispute_id,author_scope,author_id,content,sha256,created_at)
       VALUES ($1,$2,'BUYER',$3,'A evidence',repeat('a',64),now()),
              ($4,$5,'BUYER',$6,'B evidence',repeat('b',64),now())
       ON CONFLICT (id) DO NOTHING`, [E_A, D_A, A, E_B, D_B, B]);
  }

  async function clean(): Promise<void> {
    await admin.query('DELETE FROM public.ops_dispute_evidence WHERE id IN ($1,$2)', [E_A, E_B]);
    await admin.query('DELETE FROM public.ops_dispute WHERE id IN ($1,$2,$3)', [D_A, D_B, D_T]);
    await admin.query('DELETE FROM public.membership WHERE tenant_id=$1', [T]);
    await admin.query('DELETE FROM public.tenant WHERE id=$1', [T]);
    await admin.query('DELETE FROM public.app_user WHERE id=$1', [U]);
  }

  async function run(
    pool: Pool,
    setup: (c: PoolClient) => Promise<unknown>,
    select: string,
  ): Promise<OpResult> {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await setup(client);
      const r = await client.query(select);
      await client.query('COMMIT');
      return { committed: true, rows: r.rows };
    } catch (e: unknown) {
      await client.query('ROLLBACK');
      const err = e as { code?: string; message?: string };
      return { committed: false, sqlstate: err.code, message: err.message };
    } finally {
      client.release();
    }
  }

  const setBuyer = (c: PoolClient, ref: string, token: string | null) =>
    c.query(`SELECT set_config('app.buyer_ref',$1,true), set_config('app.user_id',$2,true), set_config('app.buyer_assertion',COALESCE($3,''),true)`,
      [ref, ref, token]);

  const disputeQ = (id: string) =>
    `SELECT id, reason FROM public.ops_dispute WHERE id='${id}'`;
  const evidenceQ = (id: string) =>
    `SELECT id, content FROM public.ops_dispute_evidence WHERE id='${id}'`;

  it('BUY-001 forging raw buyer GUCs to B reads zero rows', async () => {
    const r = await run(app, (c) => setBuyer(c, B, null), disputeQ(D_B));
    expect(r.committed).toBe(true);
    expect(r.rows).toHaveLength(0);
  });

  it('BUY-002 A assertion against B dispute reads zero rows', async () => {
    const r = await run(app, (c) => setBuyer(c, B, buyerToken(A)), disputeQ(D_B));
    expect(r.committed).toBe(true);
    expect(r.rows).toHaveLength(0);
  });

  it('BUY-003 A assertion against B evidence reads zero rows', async () => {
    const r = await run(app, (c) => setBuyer(c, B, buyerToken(A)), evidenceQ(E_B));
    expect(r.committed).toBe(true);
    expect(r.rows).toHaveLength(0);
  });

  it('BUY-004 no buyer assertion reads zero rows', async () => {
    const r = await run(app, (c) => setBuyer(c, A, null), disputeQ(D_A));
    expect(r.committed).toBe(true);
    expect(r.rows).toHaveLength(0);
  });

  it('BUY-005 expired buyer assertion reads zero rows', async () => {
    const r = await run(app,
      (c) => setBuyer(c, A, buyerToken(A, { expiryMs: Date.now() - 60_000 })),
      disputeQ(D_A));
    expect(r.committed).toBe(true);
    expect(r.rows).toHaveLength(0);
  });

  it('BUY-006 wrong-signature buyer assertion reads zero rows', async () => {
    const wrong = Buffer.from('00'.repeat(32), 'hex');
    const r = await run(app,
      (c) => setBuyer(c, A, buyerToken(A, { key: wrong })),
      disputeQ(D_A));
    expect(r.committed).toBe(true);
    expect(r.rows).toHaveLength(0);
  });

  it('BUY-007 forged buyer id inside signed payload reads zero rows', async () => {
    const r = await run(app,
      (c) => setBuyer(c, A, buyerToken(A, { buyerField: FORGED })),
      disputeQ(D_A));
    expect(r.committed).toBe(true);
    expect(r.rows).toHaveLength(0);
  });

  it('BUY-008 pooled connection reuse does not leak identity', async () => {
    const client = await app.connect();
    try {
      await client.query('BEGIN');
      await setBuyer(client, A, buyerToken(A));
      const own = await client.query(disputeQ(D_A));
      await setBuyer(client, B, null);
      const other = await client.query(disputeQ(D_B));
      await setBuyer(client, B, buyerToken(B));
      const switched = await client.query(disputeQ(D_B));
      await client.query('COMMIT');
      expect(own.rows).toHaveLength(1);
      expect(other.rows).toHaveLength(0);
      expect(switched.rows).toHaveLength(1);
    } finally {
      client.release();
    }
  });

  it('BUY-009 rollback leaves no residual buyer context', async () => {
    const client = await app.connect();
    try {
      await client.query('BEGIN');
      await setBuyer(client, A, buyerToken(A));
      await client.query('ROLLBACK');
      await client.query('BEGIN');
      await setBuyer(client, A, null);
      const r = await client.query(disputeQ(D_A));
      await client.query('COMMIT');
      expect(r.rows).toHaveLength(0);
    } finally {
      client.release();
    }
  });

  it('BUY-010 legal buyer reads own dispute', async () => {
    const r = await run(app, (c) => setBuyer(c, A, buyerToken(A)), disputeQ(D_A));
    expect(r.committed).toBe(true);
    expect(r.rows).toHaveLength(1);
  });

  it('BUY-011 legal buyer reads own evidence', async () => {
    const r = await run(app, (c) => setBuyer(c, A, buyerToken(A)), evidenceQ(E_A));
    expect(r.committed).toBe(true);
    expect(r.rows).toHaveLength(1);
  });

  it('BUY-012 merchant tenant reads its own dispute', async () => {
    const r = await run(app, async (c) => {
      await c.query(`SELECT set_config('app.tenant_id',$1,true)`, [T]);
      await c.query(`SELECT set_config('app.user_id',$1,true)`, [U]);
      await c.query(`SELECT set_config('app.tenant_assertion',$1,true)`, [tenantToken(T, U)]);
    }, disputeQ(D_T));
    expect(r.committed).toBe(true);
    expect(r.rows).toHaveLength(1);
  });

  it('BUY-013 platform actor reads by platform scope', async () => {
    const r = await run(platform, async (c) => {
      await c.query(`SELECT set_config('app.platform_ops_scope','1',true)`);
      await c.query(`SELECT set_config('app.platform_actor_id','platform:audit',true)`);
    }, disputeQ(D_B));
    expect(r.committed).toBe(true);
    expect(r.rows).toHaveLength(1);
  });

  it('BUY-014 ordinary app cannot impersonate platform', async () => {
    const r = await run(app, async (c) => {
      await c.query(`SELECT set_config('app.platform_ops_scope','1',true)`);
      await c.query(`SELECT set_config('app.platform_actor_id','faked',true)`);
    }, disputeQ(D_B));
    expect(r.committed).toBe(true);
    expect(r.rows).toHaveLength(0);
  });
});
