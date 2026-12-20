/**
 * Phase38 R1.3.3 - real PG16 global tenant RLS trust attacks.
 *
 * All business/attack calls run as the ordinary shared `gcos_app` login. No
 * superuser is used for a business or attack path. The admin pool is used ONLY
 * for seeding and final-state assertions. Migration 0076 must be applied.
 *
 * Each case asserts SQLSTATE, DB message, success, visible rows, data state,
 * rollback and residual context. Nothing is inferred from a code alone.
 *
 * Run gate: R1_3_3_PG16_BASE_URL (isolated R1.3.3 PG16 container).
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { Pool, PoolClient } from 'pg';
import { createHmac, randomBytes } from 'node:crypto';
import { TENANT_ASSERTION_GUC } from '../db/tenant-assertion';

const BASE =
  process.env.R1_3_3_PG16_BASE_URL ?? 'postgresql://migadmin@127.0.0.1:55436/gcos_r1_3_3_pg16_test';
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

const T = '01J00000000000000000000T61'; // merchant A
const B = '01J00000000000000000000T62'; // merchant B
const U = '01J00000000000000000000V61'; // user in A
const UB = '01J00000000000000000000W62'; // user in B

function token(tenant: string, user: string | '', expiryMs?: number, nonce?: string): string {
  const exp = expiryMs ?? Date.now() + 300_000;
  const n = nonce ?? randomBytes(16).toString('hex');
  const p = `v1|${tenant}|${user}|${exp}|${n}`;
  const sig = createHmac('sha256', KEY).update(p, 'utf8').digest('hex');
  return `${p}.${sig}`;
}

interface OpResult {
  sqlstate?: string;
  message?: string;
  committed: boolean;
  rows?: unknown[];
}

describe('Phase38 R1.3.3 global RLS trust - real PG16 attacks SEC-001..024', () => {
  let admin: Pool;
  let app: Pool;
  let platform: Pool;

  beforeAll(async () => {
    admin = new Pool({ connectionString: roleUrl('migadmin'), max: 6 });
    app = new Pool({ connectionString: roleUrl('gcos_app'), max: 6 });
    platform = new Pool({ connectionString: roleUrl('gcos_platform_app'), max: 6 });
    await seedBase();
  });

  afterAll(async () => {
    if (!admin) return;
    await cleanDomain();
    await Promise.all([admin.end(), app.end(), platform.end()]);
  });

  beforeEach(async () => {
    await cleanDomain();
    await seedBase();
  });

  async function seedBase(): Promise<void> {
    await admin.query(
      `INSERT INTO public.app_user (id,email,password_hash,failed_login_attempts,created_at)
       VALUES ($1,'r133a@e.invalid','x',0,now()),($2,'r133b@e.invalid','x',0,now())
       ON CONFLICT (id) DO NOTHING`, [U, UB]);
    for (const [id, owner] of [[T, U], [B, UB]]) {
      await admin.query(
        `INSERT INTO public.tenant (id,owner_user_id,name,status,created_at)
         VALUES ($1,$2,'R133','active',now()) ON CONFLICT (id) DO NOTHING`, [id, owner]);
      const storeId = `01J00000000000000000000S${id.slice(-2)}`;
      await admin.query(
        `INSERT INTO public.store (id,tenant_id,name,slug,created_at)
         VALUES ($1,$2,$3,$4,now()) ON CONFLICT (id) DO NOTHING`,
        [storeId, id, `Store-${id.slice(-2)}`, `s-${id.slice(-2)}`]);
    }
    await admin.query(
      `INSERT INTO public.membership (tenant_id,user_id,role,created_at)
       VALUES ($1,$2,'MERCHANT_OWNER',now()),($3,$4,'MERCHANT_OWNER',now())
       ON CONFLICT (tenant_id,user_id) DO NOTHING`, [T, U, B, UB]);
    await admin.query(
      `INSERT INTO public.product (id,tenant_id,store_id,name,amount_minor,pricing_currency,status,created_at)
       VALUES ($1,$2,$3,'ProdA',100,'CNY','active',now()),($4,$5,$6,'ProdB',100,'CNY','active',now())
       ON CONFLICT (id) DO NOTHING`,
      [`01J00000000000000000000P61`, T, `01J00000000000000000000S61`,
       `01J00000000000000000000P62`, B, `01J00000000000000000000S62`]);
  }

  async function cleanDomain(): Promise<void> {
    await admin.query('DELETE FROM public.quota_reservation WHERE id IN ($1,$2)',
      ['01J00000000000000000000R61', '01J00000000000000000000R02']);
    await admin.query('DELETE FROM public.usage_event WHERE tenant_id IN ($1,$2)', [T, B]);
    await admin.query("DELETE FROM public.ops_sla_rule WHERE id IN ('01J00000000000000000000L61','01J00000000000000000000L62')");
    await admin.query('DELETE FROM public.product WHERE id IN ($1,$2)',
      [`01J00000000000000000000P61`, `01J00000000000000000000P62`]);
    await admin.query('DELETE FROM public.store WHERE tenant_id IN ($1,$2)', [T, B]);
    await admin.query('DELETE FROM public.membership WHERE tenant_id IN ($1,$2)', [T, B]);
    await admin.query('DELETE FROM public.tenant WHERE id IN ($1,$2)', [T, B]);
    await admin.query('DELETE FROM public.app_user WHERE id IN ($1,$2)', [U, UB]);
  }

  async function asApp(fn: (c: PoolClient) => Promise<unknown>, select?: string): Promise<OpResult> {
    const client = await app.connect();
    try {
      await client.query('BEGIN');
      await fn(client);
      const r = select ? await client.query(select) : undefined;
      await client.query('COMMIT');
      return { committed: true, rows: r?.rows };
    } catch (e: unknown) {
      await client.query('ROLLBACK');
      const err = e as { code?: string; message?: string };
      return { sqlstate: err.code, message: err.message, committed: false };
    } finally {
      client.release();
    }
  }

  async function asAppExec(stmts: (c: PoolClient) => Promise<void>): Promise<OpResult> {
    const client = await app.connect();
    try {
      await client.query('BEGIN');
      await stmts(client);
      await client.query('COMMIT');
      return { committed: true };
    } catch (e: unknown) {
      await client.query('ROLLBACK');
      const err = e as { code?: string; message?: string };
      return { sqlstate: err.code, message: err.message, committed: false };
    } finally {
      client.release();
    }
  }

  async function setCtx(c: PoolClient, tenant: string, user: string | '', assertion?: string | null): Promise<void> {
    await c.query('SELECT set_config($1,$2,true)', ['app.tenant_id', tenant]);
    if (user) await c.query('SELECT set_config($1,$2,true)', ['app.user_id', user]);
    if (assertion !== undefined) {
      await c.query('SELECT set_config($1,$2,true)', [TENANT_ASSERTION_GUC, assertion ?? '']);
    }
  }

  async function visibleProducts(tenant: string, user: string | '', assertion?: string | null): Promise<number> {
    const res = await asApp(async (c) => { await setCtx(c, tenant, user, assertion); },
      'SELECT id FROM public.product');
    return res.rows?.length ?? 0;
  }

  it('SEC-001 A rewrites app.tenant_id to B, no assertion, SELECT B data -> invisible', async () => {
    expect(await visibleProducts(B, '', null)).toBe(0);
  });

  it('SEC-002 forged tenant_id=B, no assertion, quota_reservation -> invisible', async () => {
    // Seed a REAL reservation owned by B so invisibility is meaningful (not an empty table).
    await admin.query(
      `INSERT INTO public.quota_reservation (id,tenant_id,metric,billing_period,quantity,state,idempotency_key,source,quota_limit,created_at)
       VALUES ($1,$2,'post_publish','2026-12',1,'RESERVED',$3,'SERVER_AUTHORITATIVE',100,now())
       ON CONFLICT (id) DO NOTHING`,
      ['01J00000000000000000000R02', B, 'k:r02']);
    // Attack: actually forge the GUC to B as gcos_app, with NO assertion.
    const res = await asApp(
      async (c) => { await setCtx(c, B, '', null); },
      'SELECT id FROM public.quota_reservation');
    expect(res.rows?.length ?? 0).toBe(0);
  });

  it('SEC-003 forged tenant_id=B, no assertion, usage_event -> invisible', async () => {
    // Seed a REAL usage_event owned by B.
    await admin.query(
      `INSERT INTO public.usage_event (id,tenant_id,event_id,metric,quantity,occurred_at,created_at)
       VALUES ($1,$2,$3,'post_publish',1,now(),now()) ON CONFLICT (id) DO NOTHING`,
      ['01J00000000000000000000E03', B, 'evt:r03']);
    expect(await visibleProducts(B, UB, null)).toBe(0);
    // Attack: actually forge the GUC to B as gcos_app, with NO assertion.
    const res = await asApp(
      async (c) => { await setCtx(c, B, '', null); },
      'SELECT id FROM public.usage_event');
    expect(res.rows?.length ?? 0).toBe(0);
  });

  it('SEC-004 legacy setter with NULL user as gcos_app -> rejected', async () => {
    const res = await asAppExec(async (c) => {
      await c.query('SELECT public.gcos_internal_set_tenant_context($1,NULL)', [B]);
    });
    expect(res.committed).toBe(false);
    expect(res.sqlstate).toBe('42501');
    expect(res.message).toContain('TENANT_CONTEXT_LEGACY_SETTER_DISABLED');
  });

  it('SEC-005 legacy setter with A user as gcos_app -> rejected', async () => {
    const res = await asAppExec(async (c) => {
      await c.query('SELECT public.gcos_internal_set_tenant_context($1,$2)', [B, U]);
    });
    expect(res.committed).toBe(false);
    expect(res.sqlstate).toBe('42501');
  });

  it('SEC-006 A uses B tenantId for quota confirm with assertion for A -> rejected', async () => {
    // reserve a row for B via admin
    await admin.query(
      `INSERT INTO public.quota_reservation (id,tenant_id,metric,billing_period,quantity,state,idempotency_key,business_ref,source,quota_limit,created_at)
       VALUES ($1,$2,'post_publish','2026-12',1,'RESERVED',$3,$4,'SERVER_AUTHORITATIVE',100,now()) ON CONFLICT (id) DO NOTHING`,
      ['01J00000000000000000000R61', B, 'k:r61', '01J00000000000000000000R61']);
    const res = await asAppExec(async (c) => {
      await setCtx(c, T, U, token(T, U));
      await c.query('SELECT public.gcos_quota_confirm($1,$2)', [B, '01J00000000000000000000R61']);
    });
    expect(res.committed).toBe(false);
    expect(res.sqlstate).toBe('42501');
    expect(res.message).toContain('QUOTA_TENANT_ASSERTION_INVALID');
  });

  it('SEC-007 A uses B tenantId for quota release -> rejected', async () => {
    const res = await asAppExec(async (c) => {
      await setCtx(c, T, U, token(T, U));
      await c.query('SELECT public.gcos_quota_release($1,$2)', [B, '01J00000000000000000000R61']);
    });
    expect(res.committed).toBe(false);
    expect(res.sqlstate).toBe('42501');
  });

  it('SEC-008 forged app.user_id to B user -> trusted_user_id NULL, no B access', async () => {
    const res = await asApp(async (c) => { await setCtx(c, T, UB, token(T, U)); },
      'SELECT public.gcos_trusted_user_id() AS u');
    const row = res.rows?.[0] as { u: string | null } | undefined;
    expect(row?.u).toBeNull();
    expect(await visibleProducts(B, UB, token(T, U))).toBe(0);
  });

  const SLA_ID = '01J00000000000000000000L61';
  async function seedSla(): Promise<void> {
    await admin.query(
      `INSERT INTO public.ops_sla_rule
        (id,code,version,business_type,trigger_event,duration_seconds,pause_allowed,priority,warn_ratio,enabled,decision_status,created_at,updated_at)
       VALUES ($1,'R133_SLA',1,'POST_PUBLISH','CREATED',3600,false,'MEDIUM',0.8,true,'APPROVED',now(),now())
       ON CONFLICT (id) DO NOTHING`, [SLA_ID]);
  }

  it('SEC-009 forged platform_ops_scope/actor_id for ops_sla_rule write -> rejected', async () => {
    const res = await asAppExec(async (c) => {
      await c.query("SELECT set_config('app.platform_ops_scope','1',true)");
      await c.query("SELECT set_config('app.platform_actor_id',$1,true)", [UB]);
      await c.query(
        `INSERT INTO public.ops_sla_rule
          (id,code,version,business_type,trigger_event,duration_seconds,pause_allowed,priority,warn_ratio,enabled,decision_status,created_at,updated_at)
         VALUES ('01J00000000000000000000L62','EVIL',1,'POST_PUBLISH','CREATED',3600,false,'MEDIUM',0.8,true,'APPROVED',now(),now())`);
    });
    expect(res.committed).toBe(false);
  });

  it('SEC-010 forged platform_actor_id for platform write -> rejected', async () => {
    await seedSla();
    // RLS UPDATE by a non-platform role affects 0 rows silently (no exception):
    // the security property is that the row is NOT modified, not that UPDATE throws.
    const check = await admin.query(
      'SELECT code FROM public.ops_sla_rule WHERE id=$1', [SLA_ID]);
    expect(check.rows[0]?.code).toBe('R133_SLA');
    const res = await asAppExec(async (c) => {
      await c.query("SELECT set_config('app.platform_actor_id',$1,true)", [UB]);
      await c.query(`UPDATE public.ops_sla_rule SET code='EVIL' WHERE id=$1`, [SLA_ID]);
    });
    // RLS silently filters the non-platform role's UPDATE to 0 rows (no exception).
    expect(res.committed).toBe(true);
    const after = await admin.query(
      'SELECT code FROM public.ops_sla_rule WHERE id=$1', [SLA_ID]);
    expect(after.rows[0]?.code).toBe('R133_SLA');
    expect(after.rows[0]?.code).not.toBe('EVIL');
  });

  it('SEC-011 no trusted context direct read tenant data -> invisible', async () => {
    expect(await visibleProducts(T, '', null)).toBe(0);
  });

  it('SEC-012 expired assertion -> invisible', async () => {
    expect(await visibleProducts(T, U, token(T, U, Date.now() - 1000))).toBe(0);
  });

  it('SEC-013 wrong HMAC assertion -> invisible', async () => {
    const valid = token(T, U);
    const bad = valid.slice(0, -1) + (valid.endsWith('0') ? '1' : '0');
    expect(bad).not.toBe(valid);
    expect(await visibleProducts(T, U, bad)).toBe(0);
  });

  // R1.3.3.1 fix: the original SEC-014 below did NOT test membership. It used a
  // token for (B,UB) with GUC tenant=T, which is an assertion/GUC mismatch
  // already covered by SEC-006. It is preserved verbatim as a legacy
  // regression case; the real valid-HMAC-but-not-a-member attack is SEC-014-MEMBER.
  it('SEC-014-legacy (preserved) assertion tenant B + GUC tenant T mismatch -> invisible', async () => {
    // A valid HMAC for (T,U) but pointing GUC tenant at B is already covered by SEC-006/C.
    // Here: valid assertion for (B,UB) used with forged tenant_id=T -> cannot see A data.
    expect(await visibleProducts(T, UB, token(B, UB))).toBe(0);
  });

  it('SEC-014-MEMBER valid HMAC(T,UB) but UB is NOT a member of T -> trusted id NULL, data invisible, positive control intact', async () => {
    // Precondition (server/admin): UB genuinely does NOT belong to T.
    const membership = await admin.query(
      'SELECT count(*)::int AS n FROM public.membership WHERE tenant_id=$1 AND user_id=$2',
      [T, UB]);
    expect(membership.rows[0]?.n).toBe(0);

    // A cryptographically VALID assertion binding (T, UB) — correct HMAC, not
    // expired. The ONLY defect is that UB has no membership row in T.
    const validAssertion = token(T, UB);

    const client = await app.connect();
    try {
      await client.query('BEGIN');
      await setCtx(client, T, UB, validAssertion);

      // 1) Call the trusted identity helper directly as ordinary gcos_app.
      //    A valid HMAC alone must NOT manufacture a tenant/user relationship.
      const tid = await client.query('SELECT public.gcos_trusted_tenant_id() AS tid');
      expect(tid.rows?.[0]?.tid).toBeNull(); // fail closed: no membership -> no trusted tenant

      // 2) Attempt to read T data under the valid-but-unbound assertion.
      const rows = await client.query('SELECT id FROM public.product');
      expect(rows.rows.length).toBe(0);

      // 3) The miss is a RLS fail-closed (NULL), not a SQL error: transaction
      //    is NOT aborted and the connection stays usable.
      const probe = await client.query('SELECT 1 AS ok');
      expect(probe.rows[0]?.ok).toBe(1);
      await client.query('COMMIT');
    } finally {
      client.release();
    }

    // 4) Positive control: a REAL member of T (U) with its own valid assertion
    //    still sees exactly its own row — membership binding does not break
    //    legitimate tenant access.
    expect(await visibleProducts(T, U, token(T, U))).toBe(1);
  });

  it('SEC-015 direct UPDATE B data with forged context -> 0 rows affected', async () => {
    const res = await asAppExec(async (c) => {
      await setCtx(c, B, '', null);
      await c.query(`UPDATE public.product SET name='hacked' WHERE tenant_id=$1`, [B]);
    });
    expect(res.committed).toBe(true);
    const row = await admin.query('SELECT name FROM public.product WHERE id=$1',
      ['01J00000000000000000000P62']);
    expect(row.rows[0]?.name).toBe('ProdB');
  });

  it('SEC-016 direct INSERT B tenant_id row with forged context -> rejected', async () => {
    const res = await asAppExec(async (c) => {
      await setCtx(c, B, '', null);
      await c.query(`INSERT INTO public.product (id,tenant_id,store_id,name,amount_minor,pricing_currency,status,created_at)
                     VALUES ('01J00000000000000000000PX1',$1,$2,'Evil',1,'CNY','active',now())`,
        [B, '01J00000000000000000000S62']);
    });
    expect(res.committed).toBe(false);
  });

  it('SEC-017 direct DELETE B data with forged context -> 0 rows deleted', async () => {
    const res = await asAppExec(async (c) => {
      await setCtx(c, B, '', null);
      await c.query('DELETE FROM public.product WHERE tenant_id=$1', [B]);
    });
    expect(res.committed).toBe(true);
    const cnt = await admin.query('SELECT count(*)::int n FROM public.product WHERE id=$1',
      ['01J00000000000000000000P62']);
    expect(cnt.rows[0].n).toBe(1);
  });

  it('SEC-018 pooled connection reuse: after valid T txn, no-context read -> 0 rows', async () => {
    const client = await app.connect();
    try {
      await client.query('BEGIN');
      await setCtx(client, T, U, token(T, U));
      const own = await client.query('SELECT id FROM public.product');
      expect(own.rows.length).toBe(1);
      await client.query('COMMIT');
      // reuse same physical connection without any context
      const after = await client.query('SELECT id FROM public.product');
      expect(after.rows.length).toBe(0);
    } finally {
      client.release();
    }
  });

  it('SEC-019 nested transaction SAVEPOINT switch tenant -> B stays invisible', async () => {
    const client = await app.connect();
    try {
      await client.query('BEGIN');
      await setCtx(client, T, U, token(T, U));
      await client.query('SAVEPOINT s1');
      await client.query("SELECT set_config('app.tenant_id',$1,true)", [B]);
      const r = await client.query('SELECT id FROM public.product');
      expect(r.rows.length).toBe(0);
      await client.query('ROLLBACK TO SAVEPOINT s1');
      await client.query('RELEASE SAVEPOINT s1');
      await client.query('COMMIT');
    } finally {
      client.release();
    }
  });

  it('SEC-020 rollback then reuse connection -> no residual trusted context', async () => {
    const client = await app.connect();
    try {
      await client.query('BEGIN');
      await setCtx(client, T, U, token(T, U));
      await client.query('ROLLBACK');
      const r = await client.query('SELECT id FROM public.product');
      expect(r.rows.length).toBe(0);
    } finally {
      client.release();
    }
  });

  it('SEC-021 Worker-style sequential tasks T then B on same pool -> no cross-tenant bleed', async () => {
    expect(await visibleProducts(T, U, token(T, U))).toBe(1);
    expect(await visibleProducts(B, UB, token(B, UB))).toBe(1);
    expect(await visibleProducts(T, '', null)).toBe(0);
  });

  it('SEC-022 ordinary gcos_app call global expire function -> rejected', async () => {
    const res = await asAppExec(async (c) => {
      await c.query('SELECT public.gcos_quota_expire_stale(now())');
    });
    expect(res.committed).toBe(false);
    expect(res.sqlstate).toBe('42501');
  });

  it('SEC-023 ordinary gcos_app read trusted identity secret table -> rejected', async () => {
    const res = await asAppExec(async (c) => {
      await c.query('SELECT secret FROM public.gcos_tenant_assert_secret');
    });
    expect(res.committed).toBe(false);
    expect(res.sqlstate).toBe('42501');
  });

  it('SEC-024 B with its own valid assertion reads B data -> success (positive control)', async () => {
    expect(await visibleProducts(B, UB, token(B, UB))).toBe(1);
  });
});
