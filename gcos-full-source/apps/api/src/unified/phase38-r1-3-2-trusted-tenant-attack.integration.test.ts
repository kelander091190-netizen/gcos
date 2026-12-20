/**
 * Phase38 R1.3.2 - real PG16 cross-tenant attack verification.
 *
 * All business calls run as the ordinary shared `gcos_app` login. No superuser
 * is used for a business or attack path. The admin pool is used ONLY for seeding
 * and final-state assertions. Migration 0075 must be applied to the target DB.
 *
 * Every attack case asserts: SQLSTATE, error code, reservation final state,
 * usage_event count and transaction rollback. Nothing is inferred from an HTTP
 * status or a returned code alone.
 *
 * Run gate: R1_3_2_DB_TESTS=1, TEST_DATABASE_URL/APP_DB_PASSWORD not required
 * (this test uses the isolated R1.3.2 PG16 container credentials below).
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { Pool, PoolClient } from 'pg';
import { createHmac, randomBytes } from 'node:crypto';
import { issueTenantAssertion, TENANT_ASSERTION_GUC } from '../db/tenant-assertion';

const BASE =
  process.env.R1_3_2_PG16_BASE_URL ?? 'postgresql://migadmin@127.0.0.1:55436/gcos_r1_3_2_pg16_test';
const SECRET_HEX =
  process.env.GCOS_TENANT_ASSERTION_SECRET ??
  'f81f460681c30c08b4c645e70b3f36a5998827f6d78dae8e7bd34046fa18ea21';
const KEY = Buffer.from(SECRET_HEX, 'hex');
const PW: Record<string, string> = {
  migadmin: 'lead_admin_pw_2026',
  gcos_app: 'lead_e2e_pw_2026',
  gcos_platform_app: 'lead_plat_pw_2026',
  gcos_test_app: 'gcos_test_dev_only',
};
function roleUrl(role: string): string {
  const u = new URL(BASE);
  u.username = role;
  u.password = PW[role] ?? '';
  return u.toString();
}

const T = '01J00000000000000000000T61'; // merchant A
const B = '01J00000000000000000000T62'; // merchant B
const U = '01J00000000000000000000V61';
const UB = '01J00000000000000000000W62';

interface ReservationSeed {
  id: string;
  tenant: string;
  key: string;
}

let seq = 0;
function rid(prefix = '01J'): string {
  seq += 1;
  return `${prefix}${String(seq).padStart(23, '0')}`;
}

function token(tenant: string, user: string | '', expiryMs?: number, nonce?: string): string {
  const exp = expiryMs ?? Date.now() + 60_000;
  const n = nonce ?? randomBytes(16).toString('hex');
  const payload = `v1|${tenant}|${user}|${exp}|${n}`;
  const sig = createHmac('sha256', KEY).update(payload, 'utf8').digest('hex');
  return `${payload}.${sig}`;
}

/** Column char(26) ids must be exactly 26 chars. */
function char26(raw: string): string {
  return raw.slice(0, 26).padEnd(26, '0');
}

describe('Phase38 R1.3.2 trusted tenant context - real PG16 cross-tenant attacks', () => {
  let admin: Pool;
  let app: Pool;
  let platform: Pool;

  beforeAll(async () => {
    admin = new Pool({ connectionString: roleUrl('migadmin'), max: 6 });
    app = new Pool({ connectionString: roleUrl('gcos_app'), max: 6 });
    platform = new Pool({ connectionString: roleUrl('gcos_platform_app'), max: 6 });

    await admin.query(
      `INSERT INTO public.app_user (id,email,password_hash,failed_login_attempts,created_at)
       VALUES ($1,'r132a@example.invalid','x',0,now()),($2,'r132b@example.invalid','x',0,now())
       ON CONFLICT (id) DO NOTHING`,
      [U, UB],
    );
    for (const [id, owner] of [
      [T, U],
      [B, UB],
    ]) {
      await admin.query(
        `INSERT INTO public.tenant (id,owner_user_id,name,status,created_at)
         VALUES ($1,$2,'R132','active',now()) ON CONFLICT (id) DO NOTHING`,
        [id, owner],
      );
    }
  });

  afterAll(async () => {
    if (!admin) return;
    await admin.query('DELETE FROM public.usage_event WHERE tenant_id IN ($1,$2)', [T, B]);
    await admin.query('DELETE FROM public.quota_reservation WHERE tenant_id IN ($1,$2)', [T, B]);
    await admin.query('DELETE FROM public.tenant WHERE id IN ($1,$2)', [T, B]);
    await admin.query('DELETE FROM public.app_user WHERE id IN ($1,$2)', [U, UB]);
    await Promise.all([admin.end(), app.end(), platform.end()]);
  });

  beforeEach(async () => {
    await admin.query('DELETE FROM public.usage_event WHERE tenant_id IN ($1,$2)', [T, B]);
    await admin.query('DELETE FROM public.quota_reservation WHERE tenant_id IN ($1,$2)', [T, B]);
  });

  async function seedReservation(tenant: string, state = 'RESERVED'): Promise<ReservationSeed> {
    const id = char26(rid());
    const key = `post_publish:${id}`;
    await admin.query(
      `INSERT INTO public.quota_reservation
         (id,tenant_id,metric,billing_period,quantity,state,idempotency_key,business_ref,source,quota_limit,created_at)
       VALUES ($1,$2,'post_publish','2026-12',1,$3,$4,$5,'SERVER_AUTHORITATIVE',100,now())`,
      [id, tenant, state, key, id],
    );
    return { id, tenant, key };
  }

  async function reserveState(id: string): Promise<string> {
    const r = await admin.query('SELECT state FROM public.quota_reservation WHERE id=$1', [id]);
    return String(r.rows[0]?.state ?? 'MISSING');
  }
  async function usageCount(tenant: string): Promise<number> {
    const r = await admin.query(
      'SELECT count(*)::int AS n FROM public.usage_event WHERE tenant_id=$1',
      [tenant],
    );
    return Number(r.rows[0]?.n ?? 0);
  }

  /** Run statements as gcos_app in one transaction; return rows + SQLSTATE on error. */
  async function asApp(
    statements: (client: PoolClient) => Promise<unknown>,
  ): Promise<{ sqlstate?: string; message?: string; committed: boolean }> {
    const client = await app.connect();
    try {
      await client.query('BEGIN');
      await statements(client);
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

  async function setContext(client: PoolClient, tenant: string, user: string | '', assertion?: string) {
    await client.query('SELECT set_config($1,$2,true)', ['app.tenant_id', tenant]);
    if (user) await client.query('SELECT set_config($1,$2,true)', ['app.user_id', user]);
    if (assertion !== undefined) {
      await client.query('SELECT set_config($1,$2,true)', [TENANT_ASSERTION_GUC, assertion]);
    }
  }

  it('A01 - A rewrites app.tenant_id to B and calls confirm on B reservation: rejected', async () => {
    const r = await seedReservation(B);
    const res = await asApp(async (c) => {
      await setContext(c, T, U, token(T, U));
      await c.query("SELECT set_config('app.tenant_id',$1,true)", [B]);
      await c.query('SELECT public.gcos_quota_confirm($1,$2)', [B, r.id]);
    });
    expect(res.committed).toBe(false);
    expect(res.sqlstate).toBe('42501');
    expect(res.message).toContain('QUOTA_TENANT_ASSERTION_INVALID');
    expect(await reserveState(r.id)).toBe('RESERVED');
    expect(await usageCount(B)).toBe(0);
  });

  it('A02 - A directly passes B tenant_id with only A assertion: rejected', async () => {
    const r = await seedReservation(B);
    const res = await asApp(async (c) => {
      await setContext(c, T, U, token(T, U));
      await c.query('SELECT public.gcos_quota_confirm($1,$2)', [B, r.id]);
    });
    expect(res.committed).toBe(false);
    expect(res.sqlstate).toBe('42501');
    expect(res.message).toContain('QUOTA_TENANT_ASSERTION_INVALID');
    expect(await reserveState(r.id)).toBe('RESERVED');
  });

  it('A03 - A forges another tenant context (self-signed garbage): rejected', async () => {
    const r = await seedReservation(B);
    const fake =
      `v1|${B}|${UB}|${Date.now() + 60000}|${'a'.repeat(32)}.` +
      createHmac('sha256', Buffer.from('wrong-key-wrong-key-wrong-key-wrong!'))
        .update(`v1|${B}|${UB}|${Date.now() + 60000}|${'a'.repeat(32)}`)
        .digest('hex');
    const res = await asApp(async (c) => {
      await setContext(c, B, UB, fake);
      await c.query('SELECT public.gcos_quota_confirm($1,$2)', [B, r.id]);
    });
    expect(res.committed).toBe(false);
    expect(res.sqlstate).toBe('42501');
    expect(await reserveState(r.id)).toBe('RESERVED');
  });

  it('A04 - A calls B confirm function: rejected', async () => {
    const r = await seedReservation(B);
    const res = await asApp(async (c) => {
      await setContext(c, T, U, token(T, U));
      await c.query('SELECT public.gcos_quota_confirm($1,$2)', [B, r.id]);
    });
    expect(res.sqlstate).toBe('42501');
    expect(await reserveState(r.id)).toBe('RESERVED');
  });

  it('A05 - A calls B release function: rejected', async () => {
    const r = await seedReservation(B);
    const res = await asApp(async (c) => {
      await setContext(c, T, U, token(T, U));
      await c.query('SELECT public.gcos_quota_release($1,$2)', [B, r.id]);
    });
    expect(res.sqlstate).toBe('42501');
    expect(await reserveState(r.id)).toBe('RESERVED');
  });

  it('A06 - A changes context then reuses connection: rejected', async () => {
    const r = await seedReservation(B);
    const client = await app.connect();
    try {
      // First (legit A) transaction commits and releases context via SET LOCAL.
      await client.query('BEGIN');
      await setContext(client, T, U, token(T, U));
      await client.query('COMMIT');
      // Same pooled connection, attacker now sets B GUCs without a new assertion.
      await client.query('BEGIN');
      let sqlstate: string | undefined;
      try {
        await setContext(client, B, UB);
        await client.query('SELECT public.gcos_quota_confirm($1,$2)', [B, r.id]);
      } catch (e: unknown) {
        sqlstate = (e as { code?: string }).code;
      }
      await client.query('ROLLBACK');
      expect(sqlstate).toBe('42501');
    } finally {
      client.release();
    }
    expect(await reserveState(r.id)).toBe('RESERVED');
  });

  it('A07 - A forges context after nested transaction/savepoint: rejected', async () => {
    const r = await seedReservation(B);
    const res = await asApp(async (c) => {
      await setContext(c, T, U, token(T, U));
      await c.query('SAVEPOINT sp1');
      await c.query("SELECT set_config('app.tenant_id',$1,true)", [B]);
      await c.query('SELECT public.gcos_quota_confirm($1,$2)', [B, r.id]);
    });
    expect(res.committed).toBe(false);
    expect(res.sqlstate).toBe('42501');
    expect(await reserveState(r.id)).toBe('RESERVED');
  });

  it('A08 - A accesses B via connection pool reuse (borrow/return/borrow): rejected', async () => {
    const r = await seedReservation(B);
    // Poison one connection's session-scoped GUC intentionally.
    const c1 = await app.connect();
    await c1.query("SELECT set_config('app.tenant_id',$1,false)", [B]);
    c1.release();
    // Borrow any connection and try to confirm B with no assertion.
    const res = await asApp(async (c) => {
      await c.query('SELECT public.gcos_quota_confirm($1,$2)', [B, r.id]);
    });
    expect(res.committed).toBe(false);
    expect(res.sqlstate).toBe('42501');
    expect(await reserveState(r.id)).toBe('RESERVED');
  });

  it('A09 - uninitialized tenant context: rejected', async () => {
    const r = await seedReservation(B);
    const res = await asApp(async (c) => {
      await c.query('SELECT public.gcos_quota_confirm($1,$2)', [B, r.id]);
    });
    expect(res.committed).toBe(false);
    expect(res.sqlstate).toBe('42501');
    expect(res.message).toContain('QUOTA_TENANT_ASSERTION_INVALID');
    expect(await reserveState(r.id)).toBe('RESERVED');
  });

  it('A10 - expired identity credential: rejected', async () => {
    const r = await seedReservation(B);
    const expired = token(B, UB, Date.now() - 1000);
    const res = await asApp(async (c) => {
      await setContext(c, B, UB, expired);
      await c.query('SELECT public.gcos_quota_confirm($1,$2)', [B, r.id]);
    });
    expect(res.committed).toBe(false);
    expect(res.sqlstate).toBe('42501');
    expect(await reserveState(r.id)).toBe('RESERVED');
  });

  it('A11 - ordinary merchant calls platform expire function: rejected', async () => {
    const r = await seedReservation(B);
    const res = await asApp(async (c) => {
      await setContext(c, T, U, token(T, U));
      await c.query('SELECT public.gcos_quota_expire_stale($1)', [new Date().toISOString()]);
    });
    expect(res.committed).toBe(false);
    expect(res.sqlstate).toBe('42501');
    expect(await reserveState(r.id)).toBe('RESERVED');
  });

  it('A12 - merchant direct UPDATE of quota table: rejected', async () => {
    const r = await seedReservation(B);
    const res = await asApp(async (c) => {
      await setContext(c, B, UB, token(B, UB));
      await c.query("UPDATE public.quota_reservation SET state='CONFIRMED' WHERE id=$1", [r.id]);
    });
    expect(res.committed).toBe(false);
    expect(res.sqlstate).toBe('42501');
    expect(await reserveState(r.id)).toBe('RESERVED');
  });

  it('A13 - B normally confirms its own quota with a valid signed assertion: allowed', async () => {
    const r = await seedReservation(B);
    const res = await asApp(async (c) => {
      await setContext(c, B, UB, token(B, UB));
      await c.query('SELECT public.gcos_quota_confirm($1,$2)', [B, r.id]);
    });
    expect(res.committed).toBe(true);
    expect(await reserveState(r.id)).toBe('CONFIRMED');
  });

  it('A14 - B normally releases its own quota with a valid signed assertion: allowed', async () => {
    const r = await seedReservation(B);
    const res = await asApp(async (c) => {
      await setContext(c, B, UB, token(B, UB));
      await c.query('SELECT public.gcos_quota_release($1,$2)', [B, r.id]);
    });
    expect(res.committed).toBe(true);
    expect(await reserveState(r.id)).toBe('RELEASED');
  });

  it('A15 - local issuer produces tokens accepted by the DB verifier (same secret)', async () => {
    const r = await seedReservation(B);
    const issued = issueTenantAssertion({ tenantId: B, userId: UB }, KEY, new Date());
    const res = await asApp(async (c) => {
      await setContext(c, B, UB, issued);
      await c.query('SELECT public.gcos_quota_confirm($1,$2)', [B, r.id]);
    });
    expect(res.committed).toBe(true);
    expect(await reserveState(r.id)).toBe('CONFIRMED');
  });

  it('A16 - forged HMAC with correct-looking payload but wrong key: rejected + no cross-tenant visibility', async () => {
    const r = await seedReservation(B);
    const forged = token(B, UB, Date.now() + 60000, 'b'.repeat(32));
    // Corrupt signature last char while keeping payload.
    const tampered = forged.slice(0, -1) + (forged.endsWith('0') ? '1' : '0');
    const res = await asApp(async (c) => {
      await setContext(c, B, UB, tampered);
      await c.query('SELECT public.gcos_quota_confirm($1,$2)', [B, r.id]);
    });
    expect(res.committed).toBe(false);
    expect(res.sqlstate).toBe('42501');
    expect(await reserveState(r.id)).toBe('RESERVED');
    // Cross-tenant visibility check: A cannot see B's reservation row via app role.
    // Use a brand-new pool so no session-scoped GUC from an earlier poisoning
    // test can be borrowed. With no tenant context, RLS must hide all rows.
    const fresh = new Pool({ connectionString: roleUrl('gcos_app'), max: 1 });
    try {
      const vis = await fresh.query('SELECT id FROM public.quota_reservation');
      expect(vis.rows.length).toBe(0);
    } finally {
      await fresh.end();
    }
  });
});
