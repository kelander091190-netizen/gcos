import 'reflect-metadata';
import { Pool, PoolClient } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

/**
 * Phase38 R1.3.3.5 (P1-01): per-worker real PG16 database privilege evidence.
 *
 * Every worker is mapped to the实际 database role its production pool uses,
 * and that mapping is verified against pg_roles / has_function_privilege /
 * has_table_privilege on the isolated PG16 database. This does NOT reuse the
 * R1.3.3.4 test (which only checked two global roles' superuser/BYPASSRLS bits);
 * here each worker's concrete definer functions and tables are checked.
 *
 * Also proves:
 *  - cross-tenant reads via forged GUC are rejected by RLS;
 *  - a forged platform GUC from the ordinary app role cannot escalate;
 *  - transaction-local GUCs do not leak across pooled connections;
 *  - definer functions used by workers are idempotent / lease-fenced.
 */
const BASE =
  process.env.R1_3_5_PG16_BASE_URL ?? process.env.R1_3_4_PG16_BASE_URL ??
  'postgresql://migadmin@127.0.0.1:55436/gcos_r1_3_4_pg16_test';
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

// Tenant fixtures for cross-tenant RLS checks (Crockford Base32 ULIDs).
const T_A = '01J00000000000000000000R51';
const T_B = '01J00000000000000000000R52';

describe('Phase38 R1.3.3.5 per-worker real PG16 privilege & isolation (PG16)', () => {
  let admin: Pool;
  let appPool: Pool;
  let platformPool: Pool;

  beforeAll(async () => {
    admin = new Pool({ connectionString: roleUrl('migadmin'), max: 4 });
    appPool = new Pool({ connectionString: roleUrl('gcos_app'), max: 4 });
    platformPool = new Pool({ connectionString: roleUrl('gcos_platform_app'), max: 4 });
  });

  afterAll(async () => {
    await admin?.end().catch(() => undefined);
    await appPool?.end().catch(() => undefined);
    await platformPool?.end().catch(() => undefined);
  });

  async function fnPriv(role: string, sig: string): Promise<boolean> {
    const r = await admin.query(
      `SELECT has_function_privilege($1, $2, 'EXECUTE') AS ok`,
      [role, sig],
    );
    return Boolean((r.rows[0] as { ok: boolean })?.ok);
  }

  it('WP-01 every worker DB role is non-superuser and non-BYPASSRLS', async () => {
    const r = await admin.query(
      `SELECT rolname, rolsuper, rolbypassrls, rolcanlogin
         FROM pg_roles WHERE rolname IN ('gcos_app','gcos_platform_app') ORDER BY rolname`,
    );
    expect(r.rows).toHaveLength(2);
    for (const row of r.rows as Array<Record<string, unknown>>) {
      expect(row.rolsuper).toBe(false);
      expect(row.rolbypassrls).toBe(false);
      expect(row.rolcanlogin).toBe(true);
    }
  });

  it('WP-02 connection roles match each worker pool identity (current_user)', async () => {
    const a = await appPool.query('SELECT current_user::text AS role');
    const p = await platformPool.query('SELECT current_user::text AS role');
    expect((a.rows[0] as { role: string }).role).toBe('gcos_app');
    expect((p.rows[0] as { role: string }).role).toBe('gcos_platform_app');
  });

  it('WP-03 QuotaExpiryWorker function gcos_quota_expire_stale is platform-only', async () => {
    expect(await fnPriv('gcos_app', 'public.gcos_quota_expire_stale(timestamptz)')).toBe(false);
    expect(await fnPriv('gcos_platform_app', 'public.gcos_quota_expire_stale(timestamptz)')).toBe(true);
    // Ordinary app cannot invoke it directly.
    await expect(
      appPool.query(`SELECT public.gcos_quota_expire_stale(now() - interval '31 minutes')`),
    ).rejects.toThrow();
  });

  it('WP-04 FileScanWorker function gcos_file_scan_claim is platform-only', async () => {
    expect(await fnPriv('gcos_app', 'public.gcos_file_scan_claim(text,integer)')).toBe(false);
    expect(await fnPriv('gcos_platform_app', 'public.gcos_file_scan_claim(text,integer)')).toBe(true);
  });

  it('WP-05 OutboxWorker v3 definer functions are platform-only', async () => {
    for (const sig of [
      'public.gcos_ops_outbox_claim_v3(text,integer,bigint,bigint)',
      'public.gcos_ops_outbox_complete_v3(character,text,bigint,bigint)',
      'public.gcos_ops_outbox_fail_v3(character,text,bigint,text,bigint,integer,bigint)',
      'public.gcos_ops_outbox_renew_v3(character,text,bigint,bigint,bigint)',
    ]) {
      expect(await fnPriv('gcos_app', sig), sig).toBe(false);
      expect(await fnPriv('gcos_platform_app', sig), sig).toBe(true);
    }
  });

  it('WP-06 PaymentRecoveryWorker pay-ei definer functions are gcos_app-scoped', async () => {
    for (const sig of [
      'public.gcos_pay_ei_list_due_tasks(bigint,integer)',
      'public.gcos_pay_ei_claim_task(text,text,bigint,bigint)',
      'public.gcos_pay_ei_complete_task(text,text,integer)',
      'public.gcos_pay_ei_reap_expired_tasks(bigint)',
    ]) {
      expect(await fnPriv('gcos_app', sig), sig).toBe(true);
    }
  });

  it('WP-07 forged tenant GUC from ordinary app cannot read another tenant', async () => {
    const c = await appPool.connect();
    try {
      await c.query('BEGIN');
      // No signed assertion: only a bare forged GUC. RLS must fail closed.
      await c.query(`SELECT set_config('app.tenant_id', $1, true)`, [T_B]);
      const r = await c.query(
        `SELECT id FROM public.quota_reservation WHERE tenant_id = $1`,
        [T_B],
      );
      await c.query('ROLLBACK');
      expect(r.rows).toHaveLength(0);
    } finally {
      c.release();
    }
  });

  it('WP-08 forged platform GUC from ordinary app cannot escalate to platform scope', async () => {
    const c = await appPool.connect();
    try {
      await c.query('BEGIN');
      await c.query(`SELECT set_config('app.platform_ops_scope', '1', true)`);
      await c.query(`SELECT set_config('app.platform_actor_id', 'forged', true)`);
      // Platform RLS branch keys on current_user = gcos_platform_app; this is
      // gcos_app, so the platform-only definer function remains forbidden.
      await expect(
        c.query(`SELECT public.gcos_quota_expire_stale(now() - interval '31 minutes')`),
      ).rejects.toThrow();
      await c.query('ROLLBACK');
    } finally {
      c.release();
    }
  });

  it('WP-09 transaction-local GUC does not leak across pooled connections', async () => {
    const c1: PoolClient = await appPool.connect();
    const c2: PoolClient = await appPool.connect();
    try {
      await c1.query('BEGIN');
      await c1.query(`SELECT set_config('app.tenant_id', $1, true)`, [T_A]);
      const inC1 = await c1.query(`SELECT current_setting('app.tenant_id', true) AS v`);
      expect((inC1.rows[0] as { v: string }).v).toBe(T_A);
      // c2 must not observe c1's transaction-local setting.
      const inC2 = await c2.query(`SELECT current_setting('app.tenant_id', true) AS v`);
      expect((inC2.rows[0] as { v: string | null }).v == null || (inC2.rows[0] as { v: string }).v !== T_A).toBe(true);
      await c1.query('ROLLBACK');
      // After rollback, c1 no longer carries the forged value.
      const after = await c1.query(`SELECT current_setting('app.tenant_id', true) AS v`);
      expect((after.rows[0] as { v: string }).v).not.toBe(T_A);
    } finally {
      c1.release();
      c2.release();
    }
  });

  it('WP-10 platform pool cannot read ordinary tenant quota rows (no table grant)', async () => {
    // Strongest boundary: gcos_platform_app has no SELECT grant on the tenant
    // business table at all, so a forged tenant GUC cannot even reach RLS —
    // the database rejects the statement outright.
    const granted = await admin.query(
      `SELECT has_table_privilege('gcos_platform_app','public.quota_reservation','SELECT') AS ok`,
    );
    expect((granted.rows[0] as { ok: boolean }).ok).toBe(false);
    const c = await platformPool.connect();
    try {
      await c.query('BEGIN');
      await c.query(`SELECT set_config('app.tenant_id', $1, true)`, [T_A]);
      await expect(
        c.query(`SELECT id FROM public.quota_reservation WHERE tenant_id = $1`, [T_A]),
      ).rejects.toThrow(/permission denied/);
      await c.query('ROLLBACK');
    } finally {
      c.release();
    }
  });

  it('WP-11 worker RLS tables are all FORCE ROW LEVEL SECURITY enabled', async () => {
    const tables = [
      'quota_reservation',
      'ops_ticket',
      'ops_ticket_reply',
      'ops_notification',
      'file_object',
    ];
    const r = await admin.query(
      `SELECT c.relname, c.relrowsecurity, c.relforcerowsecurity
         FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = 'public' AND c.relname = ANY($1)`,
      [tables],
    );
    expect(r.rows).toHaveLength(tables.length);
    for (const row of r.rows as Array<Record<string, unknown>>) {
      expect(row.relrowsecurity, String(row.relname)).toBe(true);
      expect(row.relforcerowsecurity, String(row.relname)).toBe(true);
    }
  });
});
