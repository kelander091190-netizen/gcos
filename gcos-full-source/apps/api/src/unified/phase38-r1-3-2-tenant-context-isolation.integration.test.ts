/**
 * Phase38 R1.3.2 - tenant context isolation through the real `withTenant()`
 * helper against a real PG16 database with migration 0075 applied.
 *
 * Focus (per task book #118): connection-pool reuse, context init/cleanup,
 * transaction boundaries, exception paths that must not leak context, and
 * concurrent tenant A/B operations that must not cross-contaminate.
 *
 * `withTenant()` sets app.tenant_id / app.user_id / app.tenant_assertion via
 * `set_config(..., true)` (transaction-local). On COMMIT/ROLLBACK the GUCs
 * revert automatically, so a pooled connection cannot carry a stale tenant
 * context into the next borrower. This suite proves that behaviour with real
 * confirm() calls and final-state assertions, not by reading codes alone.
 *
 * Run gate: R1_3_2_DB_TESTS=1 (uses the isolated container credentials below).
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { Pool } from 'pg';
import { withTenant } from '../db/database.module';

const BASE =
  process.env.R1_3_2_PG16_BASE_URL ?? 'postgresql://migadmin@127.0.0.1:55436/gcos_r1_3_2_pg16_test';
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

const T = '01J00000000000000000000P61'; // tenant A
const B = '01J00000000000000000000P62'; // tenant B
const U = '01J00000000000000000000Q71';
const UB = '01J00000000000000000000Q72';

let seq = 0;
function rid(): string {
  seq += 1;
  return `01J${String(seq).padStart(23, '0')}`;
}
function char26(raw: string): string {
  return raw.slice(0, 26).padEnd(26, '0');
}

describe('Phase38 R1.3.2 tenant context isolation (real PG16, withTenant)', () => {
  let admin: Pool;
  let app: Pool; // gcos_app, max=1 to force aggressive connection reuse

  beforeAll(async () => {
    admin = new Pool({ connectionString: roleUrl('migadmin'), max: 4 });
    app = new Pool({ connectionString: roleUrl('gcos_app'), max: 1 });
    await admin.query(
      `INSERT INTO public.app_user (id,email,password_hash,failed_login_attempts,created_at)
       VALUES ($1,'r132i-a@example.invalid','x',0,now()),($2,'r132i-b@example.invalid','x',0,now())
       ON CONFLICT (id) DO NOTHING`,
      [U, UB],
    );
    for (const [id, owner] of [
      [T, U],
      [B, UB],
    ]) {
      await admin.query(
        `INSERT INTO public.tenant (id,owner_user_id,name,status,created_at)
         VALUES ($1,$2,'R132_ISO','active',now()) ON CONFLICT (id) DO NOTHING`,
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
    await Promise.all([admin.end(), app.end()]);
  });

  beforeEach(async () => {
    await admin.query('DELETE FROM public.usage_event WHERE tenant_id IN ($1,$2)', [T, B]);
    await admin.query('DELETE FROM public.quota_reservation WHERE tenant_id IN ($1,$2)', [T, B]);
  });

  async function seed(tenant: string): Promise<{ id: string }> {
    const id = char26(rid());
    await admin.query(
      `INSERT INTO public.quota_reservation
         (id,tenant_id,metric,billing_period,quantity,state,idempotency_key,business_ref,source,quota_limit,created_at)
       VALUES ($1,$2,'post_publish','2026-12',1,'RESERVED',$3,$4,'SERVER_AUTHORITATIVE',100,now())`,
      [id, tenant, `post_publish:${id}`, id],
    );
    return { id };
  }
  async function state(id: string): Promise<string> {
    const r = await admin.query('SELECT state FROM public.quota_reservation WHERE id=$1', [id]);
    return String(r.rows[0]?.state ?? 'MISSING');
  }
  async function usage(tenant: string): Promise<number> {
    const r = await admin.query(
      'SELECT count(*)::int AS n FROM public.usage_event WHERE tenant_id=$1',
      [tenant],
    );
    return Number(r.rows[0]?.n ?? 0);
  }

  it('01 withTenant sets a valid assertion and confirms only the matching tenant reservation', async () => {
    const a = await seed(T);
    const b = await seed(B);

    await withTenant(app, { tenantId: T, userId: U }, async (client) => {
      const r = await client.query('SELECT public.gcos_quota_confirm($1,$2) AS result', [T, a.id]);
      expect(r.rows[0].result).toMatchObject({ ok: true });
    });

    expect(await state(a.id)).toBe('CONFIRMED');
    expect(await state(b.id)).toBe('RESERVED');
    // Direct SQL confirm() only transitions reservation state; usage_event is
    // written by the business bridge, not this SQL function. Assert none leaked.
    expect(await usage(T)).toBe(0);
    expect(await usage(B)).toBe(0);
  });

  it('02 a pooled connection reused across tenants never carries a stale assertion', async () => {
    // max=1 forces the SAME physical connection for A then B. Transaction-local
    // GUCs must revert on COMMIT so B's call cannot succeed with A's assertion.
    const a = await seed(T);

    await withTenant(app, { tenantId: T, userId: U }, async (client) => {
      await client.query('SELECT public.gcos_quota_confirm($1,$2)', [T, a.id]);
    });

    // B's own withTenant issues B's assertion; but B trying to confirm A's
    // reservation must fail (RLS hides A's row + assertion binds B).
    await withTenant(app, { tenantId: B, userId: UB }, async (client) => {
      await expect(
        client.query('SELECT public.gcos_quota_confirm($1,$2)', [T, a.id]),
      ).rejects.toThrow();
    });

    expect(await state(a.id)).toBe('CONFIRMED');
    expect(await usage(T)).toBe(0); // no business-bridge metering in this SQL-level test
    expect(await usage(B)).toBe(0);
  });

  it('03 no assertion on a reused pooled connection fails closed', async () => {
    const a = await seed(T);
    // A raw call with the tenant GUC but no signed assertion must be rejected.
    const client = await app.connect();
    try {
      await client.query('BEGIN');
      await client.query('SELECT set_config($1,$2,true)', ['app.tenant_id', T]);
      await expect(
        client.query('SELECT public.gcos_quota_confirm($1,$2)', [T, a.id]),
      ).rejects.toThrow(/QUOTA_TENANT_ASSERTION_INVALID/);
      await client.query('ROLLBACK');
    } finally {
      client.release();
    }
    expect(await state(a.id)).toBe('RESERVED');
    expect(await usage(T)).toBe(0);
  });

  it('04 an exception inside withTenant rolls back and leaves no usable context behind', async () => {
    const a = await seed(T);
    await expect(
      withTenant(app, { tenantId: T, userId: U }, async (client) => {
        await client.query('SELECT public.gcos_quota_confirm($1,$2)', [T, a.id]);
        throw new Error('DELIBERATE_BUSINESS_FAILURE');
      }),
    ).rejects.toThrow('DELIBERATE_BUSINESS_FAILURE');

    // The confirm is inside the rolled-back transaction, so no side effect.
    expect(await state(a.id)).toBe('RESERVED');
    expect(await usage(T)).toBe(0);

    // The next borrower of the same connection must not see a stale assertion.
    const client = await app.connect();
    try {
      await client.query('BEGIN');
      const guc = await client.query(
        "SELECT current_setting('app.tenant_assertion', true) AS a, current_setting('app.tenant_id', true) AS t",
      );
      expect(guc.rows[0].a).toBe('');
      expect(guc.rows[0].t).toBe('');
      await client.query('ROLLBACK');
    } finally {
      client.release();
    }
  });

  it('05 concurrent tenant A/B confirmations on one pool never cross-contaminate', async () => {
    const a = await seed(T);
    const b = await seed(B);
    await Promise.all([
      withTenant(app, { tenantId: T, userId: U }, async (client) => {
        const r = await client.query('SELECT public.gcos_quota_confirm($1,$2) AS result', [T, a.id]);
        expect(r.rows[0].result).toMatchObject({ ok: true });
      }),
      withTenant(app, { tenantId: B, userId: UB }, async (client) => {
        const r = await client.query('SELECT public.gcos_quota_confirm($1,$2) AS result', [B, b.id]);
        expect(r.rows[0].result).toMatchObject({ ok: true });
      }),
    ]);

    expect(await state(a.id)).toBe('CONFIRMED');
    expect(await state(b.id)).toBe('CONFIRMED');
    expect(await usage(T)).toBe(0); // SQL-level isolation test, no bridge metering
    expect(await usage(B)).toBe(0);
  });

  it('06 a reused connection cannot confirm tenant B data using tenant A assertion', async () => {
    const a = await seed(T);
    const b = await seed(B);
    await withTenant(app, { tenantId: T, userId: U }, async (client) => {
      // Both reservations exist; RLS for tenant A hides B's row entirely.
      await expect(
        client.query('SELECT public.gcos_quota_confirm($1,$2)', [B, b.id]),
      ).rejects.toThrow(/assertion|QUOTA_|tenant/i);
    });
    expect(await state(a.id)).toBe('RESERVED');
    expect(await state(b.id)).toBe('RESERVED');
    expect(await usage(B)).toBe(0);
  });
});
