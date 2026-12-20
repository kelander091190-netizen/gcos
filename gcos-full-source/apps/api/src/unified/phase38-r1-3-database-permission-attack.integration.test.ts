/**
 * Phase38 R1.3 - REAL PG16 permission-boundary attack tests.
 *
 * These tests use real PostgreSQL login roles against the isolated PG16
 * instance. They assert SQLSTATE, returned payload, reservation state,
 * usage_event count and RLS visibility. No HTTP 403 substitute and no mocked
 * database role is used.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { Pool, type PoolClient } from 'pg';
import { withTenant } from '../db/database.module';

const BASE =
  process.env.R1_3_PG16_BASE_URL ?? 'postgresql://migadmin@127.0.0.1:55434/gcos_r1_pg16_test';

const ROLE_PASSWORDS: Record<string, string> = {
  migadmin: 'lead_admin_pw_2026',
  gcos_app: 'lead_e2e_pw_2026',
  gcos_platform_app: 'lead_plat_pw_2026',
  gcos_test_app: 'gcos_test_dev_only',
};

function roleUrl(role: string): string {
  const u = new URL(BASE);
  u.username = role;
  u.password = ROLE_PASSWORDS[role] ?? '';
  return u.toString();
}

const TA = '01J00000000000000000000R31';
const TB = '01J00000000000000000000R32';
const USER = '01J00000000000000000000V31';
const SUB = '01J00000000000000000000S31';

let seq = 0;
function ulid(): string {
  seq += 1;
  return `01J${String(seq).padStart(23, '0')}`;
}

describe('Phase38 R1.3 quota SECURITY DEFINER permission attacks (PG16)', () => {
  let admin: Pool;
  let app: Pool;
  let platform: Pool;

  beforeAll(async () => {
    admin = new Pool({ connectionString: roleUrl('migadmin'), max: 6 });
    app = new Pool({ connectionString: roleUrl('gcos_app'), max: 6 });
    platform = new Pool({ connectionString: roleUrl('gcos_platform_app'), max: 6 });

    await admin.query(`
      DO $r$
      BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='gcos_test_app') THEN
          CREATE ROLE gcos_test_app LOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE;
        END IF;
      END
      $r$;
    `);
    await admin.query(
      `INSERT INTO public.app_user (id,email,password_hash,failed_login_attempts,created_at)
       VALUES ($1,'r13perm@example.invalid','x',0,now()) ON CONFLICT (id) DO NOTHING`,
      [USER],
    );
    for (const [id, name] of [
      [TA, 'R13_PERM_A'],
      [TB, 'R13_PERM_B'],
    ] as const) {
      await admin.query(
        `INSERT INTO public.tenant (id,owner_user_id,name,status,created_at)
         VALUES ($1,$2,$3,'active',now()) ON CONFLICT (id) DO NOTHING`,
        [id, USER, name],
      );
    }
    await admin.query(
      `INSERT INTO public.merchant_subscription
         (id,tenant_id,plan_id,plan_version,features,entitlements,usage_limits,
          allow_pause,allow_downgrade,state,effective_from)
       VALUES ($1,$2,'core','v1','[]'::jsonb,'[]'::jsonb,
               '{"video_publish":100,"post_publish":100,"file_storage_mb":100}'::jsonb,
               true,true,'ACTIVE',now()-interval '1 day')
       ON CONFLICT (tenant_id) DO NOTHING`,
      [SUB, TA],
    );
  });

  afterAll(async () => {
    if (!admin) return;
    await cleanup();
    await admin.query('DELETE FROM public.merchant_subscription WHERE tenant_id IN ($1,$2)', [
      TA,
      TB,
    ]);
    await admin.query('DELETE FROM public.tenant WHERE id IN ($1,$2)', [TA, TB]);
    await admin.query('DELETE FROM public.app_user WHERE id=$1', [USER]);
    await Promise.all([admin.end(), app.end(), platform.end()]);
  });

  beforeEach(async () => {
    await cleanup();
  });

  async function cleanup(): Promise<void> {
    await admin.query('DELETE FROM public.usage_event WHERE tenant_id IN ($1,$2)', [TA, TB]);
    await admin.query('DELETE FROM public.quota_reservation WHERE tenant_id IN ($1,$2)', [TA, TB]);
    await admin.query('DELETE FROM public.media_distribution WHERE tenant_id IN ($1,$2)', [TA, TB]);
  }

  async function reserve(
    tenantId: string,
    metric = 'video_publish',
    state = 'RESERVED',
    createdAt = new Date().toISOString(),
    businessRef: string | null = null,
  ): Promise<{ id: string; key: string; businessRef: string }> {
    const id = ulid();
    const ref = businessRef ?? `BR${id.slice(2)}`;
    const key = `${metric}:${ref}`;
    await admin.query(
      `INSERT INTO public.quota_reservation
         (id,tenant_id,metric,billing_period,quantity,state,idempotency_key,
          business_ref,correlation_id,source,quota_limit,plan_id,subscription_id,created_at)
       VALUES ($1,$2,$3,'2026-12',1,$4,$5,$6,$7,'SERVER_AUTHORITATIVE',100,'core',$8,$9)`,
      [id, tenantId, metric, state, key, ref, ref, SUB, createdAt],
    );
    return { id, key, businessRef: ref };
  }

  async function media(tenantId: string, id: string, status: string): Promise<void> {
    await admin.query(
      `INSERT INTO public.media_distribution
         (id,tenant_id,merchant_id,idempotency_key,status)
       VALUES ($1,$2,$3,$4,$5)`,
      [id, tenantId, tenantId, `r13_media_${id}`, status],
    );
  }

  async function stateOf(id: string): Promise<string | undefined> {
    const r = await admin.query('SELECT state FROM public.quota_reservation WHERE id=$1', [id]);
    return r.rows[0]?.state as string | undefined;
  }

  async function usageCount(tenantId: string): Promise<number> {
    const r = await admin.query(
      'SELECT count(*)::int AS n FROM public.usage_event WHERE tenant_id=$1',
      [tenantId],
    );
    return Number(r.rows[0].n);
  }

  async function asApp(
    tenantId: string,
    fn: (client: PoolClient) => Promise<unknown>,
    extraGucs: Record<string, string> = {},
  ): Promise<void> {
    const client = await app.connect();
    try {
      await client.query('BEGIN');
      await client.query("SELECT set_config('app.tenant_id',$1,true)", [tenantId]);
      for (const [k, v] of Object.entries(extraGucs)) {
        await client.query('SELECT set_config($1,$2,true)', [k, v]);
      }
      await fn(client);
      await client.query('COMMIT');
    } catch (e) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw e;
    } finally {
      client.release();
    }
  }

  it('01 definer owner and EXECUTE boundary are hardened in the database', async () => {
    const r = await admin.query(
      `SELECT p.proowner::regrole::text AS owner,
              r.rolsuper, r.rolbypassrls, r.rolcanlogin
         FROM pg_proc p JOIN pg_roles r ON r.oid=p.proowner
        WHERE p.oid='public.gcos_quota_expire_stale(timestamptz)'::regprocedure`,
    );
    expect(r.rows[0]).toMatchObject({
      owner: 'gcos_quota_definer_owner',
      rolsuper: false,
      rolbypassrls: false,
      rolcanlogin: false,
    });
    const priv = await admin.query(
      `SELECT has_function_privilege('gcos_app','public.gcos_quota_expire_stale(timestamptz)','EXECUTE') AS app,
              has_function_privilege('gcos_platform_app','public.gcos_quota_expire_stale(timestamptz)','EXECUTE') AS platform`,
    );
    expect(priv.rows[0]).toMatchObject({ app: false, platform: true });
    const policies = await admin.query(
      `SELECT count(*)::int AS n FROM pg_policies
        WHERE schemaname='public'
          AND tablename IN ('quota_reservation','usage_event','media_distribution')
          AND (coalesce(qual,'') ~ 'platform_ops_scope|platform_actor_id'
               OR coalesce(with_check,'') ~ 'platform_ops_scope|platform_actor_id')`,
    );
    expect(Number(policies.rows[0].n)).toBe(0);
  });

  it('02 gcos_app cannot meter another tenant: SQLSTATE 42501, no usage inserted', async () => {
    const r = await reserve(TB);
    await expect(
      asApp(TA, (c) =>
        c.query('SELECT public.gcos_meter_and_confirm($1,$2,$3,now())', [TB, r.key, `evt_${r.id}`]),
      ),
    ).rejects.toMatchObject({
      code: '42501',
      // R1.3.2 hardening: gcos_app no longer has EXECUTE on the global
      // meter-and-confirm function, so the cross-tenant attack is rejected even
      // earlier (permission denied). Accept the old tenant-mismatch code too.
      message: expect.stringMatching(
        /QUOTA_TENANT_CONTEXT_MISMATCH|QUOTA_TENANT_ASSERTION_INVALID|permission denied/,
      ),
    });
    expect(await stateOf(r.id)).toBe('RESERVED');
    expect(await usageCount(TB)).toBe(0);
  });

  it('03 gcos_app forging platform GUCs still cannot run global expiry', async () => {
    const r = await reserve(
      TA,
      'video_publish',
      'RESERVED',
      new Date(Date.now() - 3_600_000).toISOString(),
    );
    await expect(
      asApp(
        TA,
        (c) => c.query("SELECT public.gcos_quota_expire_stale(now() - interval '1 hour')"),
        { 'app.platform_ops_scope': '1', 'app.platform_actor_id': 'forged:gcos_app' },
      ),
    ).rejects.toMatchObject({
      code: '42501',
      message: expect.stringContaining('permission denied'),
    });
    expect(await stateOf(r.id)).toBe('RESERVED');
  });

  it('04 gcos_app tenant A cannot see tenant B reservation under FORCE RLS', async () => {
    const r = await reserve(TB);
    let rows = 0;
    await asApp(TA, async (c) => {
      const q = await c.query('SELECT id FROM public.quota_reservation WHERE id=$1', [r.id]);
      rows = q.rowCount ?? 0;
    });
    expect(rows).toBe(0);
  });

  it('05 gcos_app has no direct UPDATE privilege on quota_reservation', async () => {
    const r = await reserve(TA);
    await expect(
      asApp(TA, (c) =>
        c.query("UPDATE public.quota_reservation SET state='EXPIRED' WHERE id=$1", [r.id]),
      ),
    ).rejects.toMatchObject({ code: '42501' });
    expect(await stateOf(r.id)).toBe('RESERVED');
  });

  it('06 gcos_app can release its own tenant reservation with matching context', async () => {
    const r = await reserve(TA);
    let payload: Record<string, unknown> | undefined;
    // R1.3.2: the legitimate merchant path must present a server-signed
    // assertion. Use the real withTenant() helper (which issues it) rather than
    // a raw tenant GUC, matching how the application actually calls 0075.
    await withTenant(app, { tenantId: TA, userId: USER }, async (c) => {
      const q = await c.query('SELECT public.gcos_quota_release_by_key($1,$2) AS result', [
        TA,
        r.key,
      ]);
      payload = q.rows[0].result as Record<string, unknown>;
    });
    expect(payload).toMatchObject({ ok: true, code: 'RELEASED' });
    expect(await stateOf(r.id)).toBe('RELEASED');
  });

  it('07 gcos_app cannot release with mismatched tenant context', async () => {
    const r = await reserve(TA);
    await expect(
      asApp(TB, (c) => c.query('SELECT public.gcos_quota_release_by_key($1,$2)', [TA, r.key])),
    ).rejects.toMatchObject({
      code: '42501',
      // R1.3.2: missing mismatched assertion is rejected as an invalid
      // assertion. Accept the old tenant-mismatch code too; both are 42501.
      message: expect.stringMatching(
        /QUOTA_TENANT_CONTEXT_MISMATCH|QUOTA_TENANT_ASSERTION_INVALID/,
      ),
    });
    expect(await stateOf(r.id)).toBe('RESERVED');
  });

  it('08 gcos_platform_app can expire stale RESERVED rows and only those', async () => {
    const stale = await reserve(
      TA,
      'video_publish',
      'RESERVED',
      new Date(Date.now() - 3_600_000).toISOString(),
    );
    await media(TA, stale.businessRef, 'SUCCEEDED');
    const fresh = await reserve(TA);
    const r = await platform.query(
      "SELECT public.gcos_quota_expire_stale(now() - interval '1 hour') AS expired",
    );
    expect(Number(r.rows[0].expired)).toBeGreaterThanOrEqual(1);
    expect(await stateOf(stale.id)).toBe('EXPIRED');
    expect(await stateOf(fresh.id)).toBe('RESERVED');
  });

  it('09 CONFIRMED reservations are never expired', async () => {
    const r = await reserve(
      TA,
      'video_publish',
      'CONFIRMED',
      new Date(Date.now() - 3_600_000).toISOString(),
    );
    await platform.query("SELECT public.gcos_quota_expire_stale(now() - interval '1 hour')");
    expect(await stateOf(r.id)).toBe('CONFIRMED');
  });

  it('10 UNKNOWN_RESULT active media keeps its stale reservation', async () => {
    const r = await reserve(
      TA,
      'video_publish',
      'RESERVED',
      new Date(Date.now() - 3_600_000).toISOString(),
    );
    await media(TA, r.businessRef, 'UNKNOWN_RESULT');
    const sweep = await platform.query(
      "SELECT public.gcos_quota_expire_stale(now() - interval '1 hour') AS expired",
    );
    expect(Number(sweep.rows[0].expired)).toBe(0);
    expect(await stateOf(r.id)).toBe('RESERVED');
  });

  it('11 gcos_platform_app meters cross-tenant exactly once', async () => {
    const r = await reserve(TB);
    const first = await platform.query(
      'SELECT public.gcos_meter_and_confirm($1,$2,$3,now()) AS result',
      [TB, r.key, `evt_${r.id}`],
    );
    expect(first.rows[0].result).toMatchObject({ ok: true, code: 'CONFIRMED', usage_inserted: 1 });
    const second = await platform.query(
      'SELECT public.gcos_meter_and_confirm($1,$2,$3,now()) AS result',
      [TB, r.key, `evt_${r.id}`],
    );
    expect(second.rows[0].result).toMatchObject({
      ok: true,
      code: 'ALREADY_CONFIRMED',
      usage_inserted: 0,
    });
    expect(await stateOf(r.id)).toBe('CONFIRMED');
    expect(await usageCount(TB)).toBe(1);
  });

  it('12 gcos_app cannot SET ROLE to a privileged identity', async () => {
    const client = await app.connect();
    try {
      await expect(client.query('SET ROLE gcos_quota_definer_owner')).rejects.toMatchObject({
        code: '42501',
      });
      await expect(client.query('SET ROLE gcos_platform_app')).rejects.toMatchObject({
        code: '42501',
      });
    } finally {
      client.release();
    }
  });

  it('13 unexpected login roles are rejected by the definer functions', async () => {
    const guest = new Pool({ connectionString: roleUrl('gcos_test_app'), max: 2 });
    try {
      const r = await reserve(TA);
      const grant = await admin.query(
        `SELECT has_function_privilege('gcos_test_app','public.gcos_meter_and_confirm(character,text,text,timestamptz)','EXECUTE') AS can_exec`,
      );
      if (grant.rows[0].can_exec) {
        await expect(
          guest.query('SELECT public.gcos_meter_and_confirm($1,$2,$3,now())', [
            TA,
            r.key,
            `guest_${r.id}`,
          ]),
        ).rejects.toMatchObject({ code: '42501' });
      } else {
        await expect(
          guest.query('SELECT public.gcos_meter_and_confirm($1,$2,$3,now())', [
            TA,
            r.key,
            `guest_${r.id}`,
          ]),
        ).rejects.toMatchObject({ code: '42501' });
      }
      expect(await stateOf(r.id)).toBe('RESERVED');
    } finally {
      await guest.end();
    }
  });
});
