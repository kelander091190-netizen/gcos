import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Pool } from 'pg';
import { isUlid } from '@gcos/shared';
import { withTenant } from '../db/database.module';
import { PostgresFeeSnapshotAdapter } from './postgres-fee-snapshot.adapter';
import { FeeSnapshot } from './fee-policy.types';

/**
 * REAL PostgreSQL 16 integration suite for the opt-in FeeSnapshot PG adapter.
 *
 * This suite is gated and SKIPS BY DEFAULT. Enabling it requires:
 *   - FEE_SNAPSHOT_PERSISTENCE_MODE=postgres   (opt-in mode)
 *   - FEE_SNAPSHOT_PG_RUNTIME=1                (explicit runtime gate)
 *   - FEE_SNAPSHOT_PG_* credentials + APP_DB_PASSWORD
 *   - the 0052 `public.fee_snapshot` table present in the target isolated DB
 *
 * No Migration is executed by this suite. If the gate is not fully open, the
 * suite is describe.skip with an explicit reason — a SKIP is NEVER counted as a
 * PASS. When the gate IS open but a required env/table is missing, setup fails
 * closed (throws) instead of silently skipping.
 *
 * Every assertion below runs against the REAL `gcos_app` role (no bypassrls)
 * and the REAL 0052 FORCE ROW LEVEL SECURITY policy. Nothing is mocked: the
 * only non-real object is the scratch database itself, which is a throwaway.
 *
 * Hard boundary: fee snapshots remain INTERNAL_SIMULATION / OBSERVATION_ONLY.
 * This suite proves persistence + idempotency + tenant isolation ONLY; it never
 * charges, never moves money and never touches production or a real Provider.
 */

const MODE_ON = process.env.FEE_SNAPSHOT_PERSISTENCE_MODE === 'postgres';
const RUNTIME_ON = process.env.FEE_SNAPSHOT_PG_RUNTIME === '1';
const SKIP_REASON = !MODE_ON
  ? 'FEE_SNAPSHOT_PERSISTENCE_MODE != postgres (default memory; opt-in required)'
  : !RUNTIME_ON
    ? 'FEE_SNAPSHOT_PG_RUNTIME != 1 (isolated PG16 runtime gate closed)'
    : 'isolated PG16 fee_snapshot table not authorized/available in this run';

const describePg = MODE_ON && RUNTIME_ON ? describe : describe.skip;
const SUITE_TITLE =
  MODE_ON && RUNTIME_ON
    ? 'FeeSnapshot PG adapter against isolated PostgreSQL 16 (gate OPEN)'
    : `FeeSnapshot PG adapter against isolated PostgreSQL 16 — SKIPPED: ${SKIP_REASON}`;

const TARGET_DB = process.env.FEE_SNAPSHOT_PG_DATABASE ?? 'gcos_phase8_e2e_pg16_rt_001';
const HOST = process.env.FEE_SNAPSHOT_PG_HOST ?? '127.0.0.1';
const PORT = Number(process.env.FEE_SNAPSHOT_PG_PORT ?? '55432');
const FEE_TABLE = 'public.fee_snapshot';
const RUN_TAG = `p1rls-${Date.now()}`;

/** Fixed, legal 26-char Crockford ULIDs — asserted with isUlid() below. */
const USER_A = '01J0000000000000000000C003';
const USER_B = '01J0000000000000000000D004';
const TENANT_A = '01J0000000000000000000A001';
const TENANT_B = '01J0000000000000000000B002';
const UNKNOWN_TENANT = '01J0000000000000000000Z009';

function requireEnv(key: string): string {
  const value = process.env[key];
  if (!value || value.trim().length === 0) {
    throw new Error(`FEE_SNAPSHOT_PG_ENV_MISSING:${key}`);
  }
  return value;
}

function appPool(max = 4): Pool {
  return new Pool({
    host: HOST,
    port: PORT,
    database: TARGET_DB,
    user: 'gcos_app',
    password: requireEnv('APP_DB_PASSWORD'),
    max,
  });
}

function adminPool(): Pool {
  return new Pool({
    host: HOST,
    port: PORT,
    database: TARGET_DB,
    user: requireEnv('FEE_SNAPSHOT_PG_ADMIN_USER'),
    password: requireEnv('FEE_SNAPSHOT_PG_ADMIN_PASSWORD'),
    max: 4,
  });
}

function sampleSnapshot(key: string): FeeSnapshot {
  return Object.freeze({
    mode: 'INTERNAL_SIMULATION' as const,
    factLabel: 'INTERNAL_SIMULATION_OBSERVATION_ONLY' as const,
    policyId: 'pg-fee-policy',
    ruleVersion: 'v1',
    originalAmountMinor: '10000',
    platformFeeMinor: '500',
    currency: 'CNY',
    region: 'CN',
    businessType: 'STOREFRONT',
    planId: 'pg-plan',
    approvalRef: 'PG_FEE_PROBE',
    basis: Object.freeze({
      ruleType: 'PERCENT' as const,
      feeBps: 500,
      fixedMinor: null,
      capMinor: null,
      rounding: 'HALF_UP_INTEGER_MINOR' as const,
    }),
    calculatedAt: new Date().toISOString(),
    snapshotKey: key,
  });
}

describePg(SUITE_TITLE, () => {
  let admin: Pool;
  let app: Pool;
  let single: Pool;
  const createdKeys: string[] = [];

  function key(suffix: string): string {
    const value = `${RUN_TAG}-${suffix}`;
    createdKeys.push(value);
    return value;
  }

  beforeAll(async () => {
    admin = adminPool();
    app = appPool();
    single = appPool(1);

    const identity = await admin.query<{ current_database: string }>(
      'SELECT current_database()',
    );
    expect(identity.rows[0].current_database).toBe(TARGET_DB);

    // Fail closed if the 0052 table is absent (no migration is executed here).
    const table = await admin.query<{ to_regclass: string | null }>(
      'SELECT to_regclass($1)::text AS to_regclass',
      [FEE_TABLE],
    );
    expect(table.rows[0].to_regclass).not.toBeNull();

    // Fixture: two synthetic tenants owned by two synthetic users.
    await admin.query(
      `INSERT INTO public.app_user (id, email, password_hash)
       VALUES ($1,$2,'x'), ($3,$4,'x')
       ON CONFLICT (id) DO NOTHING`,
      [USER_A, `${RUN_TAG}-a@example.invalid`, USER_B, `${RUN_TAG}-b@example.invalid`],
    );
    await admin.query(
      `INSERT INTO public.tenant (id, owner_user_id, name)
       VALUES ($1,$2,$3), ($4,$5,$6)
       ON CONFLICT (id) DO NOTHING`,
      [TENANT_A, USER_A, `${RUN_TAG}-tenant-a`, TENANT_B, USER_B, `${RUN_TAG}-tenant-b`],
    );
  });

  afterAll(async () => {
    if (admin) {
      if (createdKeys.length > 0) {
        await admin.query('DELETE FROM public.fee_snapshot WHERE snapshot_key = ANY($1::text[])', [
          createdKeys,
        ]);
      }
      await admin.query('DELETE FROM public.tenant WHERE id = ANY($1::text[])', [
        [TENANT_A, TENANT_B],
      ]);
      await admin.query('DELETE FROM public.app_user WHERE id = ANY($1::text[])', [
        [USER_A, USER_B],
      ]);
    }
    await single?.end();
    await app?.end();
    await admin?.end();
  });

  it('01 connects as gcos_app without bypassrls against a FORCE RLS policy', async () => {
    const who = await app.query<{ current_user: string; bypass: boolean }>(
      `SELECT current_user,
              (SELECT rolbypassrls FROM pg_roles WHERE rolname = current_user) AS bypass`,
    );
    expect(who.rows[0].current_user).toBe('gcos_app');
    expect(who.rows[0].bypass).toBe(false);

    const rls = await admin.query<{ relrowsecurity: boolean; relforcerowsecurity: boolean }>(
      `SELECT relrowsecurity, relforcerowsecurity FROM pg_class WHERE relname = 'fee_snapshot'`,
    );
    expect(rls.rows[0].relrowsecurity).toBe(true);
    expect(rls.rows[0].relforcerowsecurity).toBe(true);

    const policy = await admin.query<{ policyname: string }>(
      `SELECT policyname FROM pg_policies
        WHERE schemaname = 'public' AND tablename = 'fee_snapshot'`,
    );
    expect(policy.rows.map((row) => row.policyname)).toContain('fee_snapshot_scope_isolation');
  });

  it('02 fixture tenants are legal ULIDs and are owned by fixture users', async () => {
    expect(isUlid(TENANT_A)).toBe(true);
    expect(isUlid(TENANT_B)).toBe(true);
    expect(isUlid(UNKNOWN_TENANT)).toBe(true);

    const rows = await admin.query<{ id: string; owner_user_id: string }>(
      'SELECT id, owner_user_id FROM public.tenant WHERE id = ANY($1::text[]) ORDER BY id',
      [[TENANT_A, TENANT_B]],
    );
    expect(rows.rowCount).toBe(2);
    expect(rows.rows[0]).toEqual({ id: TENANT_A, owner_user_id: USER_A });
    expect(rows.rows[1]).toEqual({ id: TENANT_B, owner_user_id: USER_B });
  });

  it('03 saves a snapshot and reads it back with the INTERNAL_SIMULATION fact label', async () => {
    const adapter = new PostgresFeeSnapshotAdapter(app);
    const snapshotKey = key('read');
    const saved = await adapter.save({ tenantId: TENANT_A, snapshot: sampleSnapshot(snapshotKey) });
    expect(saved.duplicate).toBe(false);

    const stored = await adapter.getBySnapshotKey(snapshotKey, TENANT_A);
    expect(stored).not.toBeNull();
    expect(stored?.mode).toBe('INTERNAL_SIMULATION');
    expect(stored?.factLabel).toBe('INTERNAL_SIMULATION_OBSERVATION_ONLY');
    expect(stored?.originalAmountMinor).toBe('10000');
    expect(stored?.platformFeeMinor).toBe('500');
    expect(stored?.snapshotKey).toBe(snapshotKey);
  });

  it('04 replay of the same snapshotKey is idempotent (still exactly one row)', async () => {
    const adapter = new PostgresFeeSnapshotAdapter(app);
    const snapshotKey = key('idem');
    const snapshot = sampleSnapshot(snapshotKey);

    const first = await adapter.save({ tenantId: TENANT_A, snapshot });
    expect(first.duplicate).toBe(false);
    const replay = await adapter.save({ tenantId: TENANT_A, snapshot });
    expect(replay.duplicate).toBe(true);

    const rows = await admin.query<{ n: string }>(
      'SELECT count(*)::text AS n FROM public.fee_snapshot WHERE snapshot_key = $1',
      [snapshotKey],
    );
    expect(rows.rows[0].n).toBe('1');
  });

  it('05 read isolation: tenant A sees only its own rows, tenant B sees only its own', async () => {
    const adapter = new PostgresFeeSnapshotAdapter(app);
    const keyA = key('iso-a');
    const keyB = key('iso-b');
    await adapter.save({ tenantId: TENANT_A, snapshot: sampleSnapshot(keyA) });
    await adapter.save({ tenantId: TENANT_B, snapshot: sampleSnapshot(keyB) });

    const listA = await adapter.list({ tenantId: TENANT_A, orderId: null, currency: null, limit: 50 });
    const listB = await adapter.list({ tenantId: TENANT_B, orderId: null, currency: null, limit: 50 });

    expect(listA.map((s) => s.snapshotKey)).toContain(keyA);
    expect(listA.map((s) => s.snapshotKey)).not.toContain(keyB);
    expect(listB.map((s) => s.snapshotKey)).toContain(keyB);
    expect(listB.map((s) => s.snapshotKey)).not.toContain(keyA);
  });

  it('06 tenant B cannot fetch tenant A snapshot by key (RLS, not just a WHERE clause)', async () => {
    const adapter = new PostgresFeeSnapshotAdapter(app);
    const snapshotKey = key('cross-key');
    await adapter.save({ tenantId: TENANT_A, snapshot: sampleSnapshot(snapshotKey) });

    const leak = await adapter.getBySnapshotKey(snapshotKey, TENANT_B);
    expect(leak).toBeNull();

    // The row really exists — the null above is RLS, not a missing row.
    const real = await admin.query<{ n: string }>(
      'SELECT count(*)::text AS n FROM public.fee_snapshot WHERE snapshot_key = $1',
      [snapshotKey],
    );
    expect(real.rows[0].n).toBe('1');
  });

  it('07 forging another tenant_id on INSERT is rejected by RLS WITH CHECK (42501)', async () => {
    const snapshotKey = key('forge');
    await expect(
      withTenant(app, { tenantId: TENANT_A }, async (client) => {
        await client.query(
          `INSERT INTO public.fee_snapshot
             (snapshot_key, tenant_id, owner_scope, order_id, policy_id, rule_version, rule_type,
              region, business_type, plan_id, approval_ref, original_amount_minor,
              platform_fee_minor, currency, basis, fact_label, calculated_at)
           VALUES ($1,$2,'TENANT',NULL,'pg','v1','PERCENT','CN','STOREFRONT','pg','PG',10000,500,'CNY','{}'::jsonb,
                   'INTERNAL_SIMULATION_OBSERVATION_ONLY', now())`,
          [snapshotKey, TENANT_B],
        );
      }),
    ).rejects.toMatchObject({ code: '42501' });

    // The rejected transaction left nothing behind and the pool is still usable.
    const after = await admin.query<{ n: string }>(
      'SELECT count(*)::text AS n FROM public.fee_snapshot WHERE snapshot_key = $1',
      [snapshotKey],
    );
    expect(after.rows[0].n).toBe('0');
    const alive = await app.query<{ ok: number }>('SELECT 1 AS ok');
    expect(alive.rows[0].ok).toBe(1);
  });

  it('08 gcos_app has no UPDATE/DELETE on fee_snapshot (42501 permission denied)', async () => {
    const adapter = new PostgresFeeSnapshotAdapter(app);
    const snapshotKey = key('noupdate');
    await adapter.save({ tenantId: TENANT_A, snapshot: sampleSnapshot(snapshotKey) });

    await expect(
      withTenant(app, { tenantId: TENANT_A }, async (client) =>
        client.query('UPDATE public.fee_snapshot SET region = $2 WHERE snapshot_key = $1', [
          snapshotKey,
          'US',
        ]),
      ),
    ).rejects.toMatchObject({ code: '42501' });

    await expect(
      withTenant(app, { tenantId: TENANT_A }, async (client) =>
        client.query('DELETE FROM public.fee_snapshot WHERE snapshot_key = $1', [snapshotKey]),
      ),
    ).rejects.toMatchObject({ code: '42501' });

    const still = await admin.query<{ region: string }>(
      'SELECT region FROM public.fee_snapshot WHERE snapshot_key = $1',
      [snapshotKey],
    );
    expect(still.rows[0].region).toBe('CN');
  });

  it('09 fails closed without a tenant context (adapter rejects; raw read sees nothing)', async () => {
    const adapter = new PostgresFeeSnapshotAdapter(app);
    await expect(
      adapter.save({ tenantId: null, snapshot: sampleSnapshot(key('noctx')) }),
    ).rejects.toThrow('FEE_SNAPSHOT_TENANT_CONTEXT_REQUIRED');
    await expect(
      adapter.list({ tenantId: null, orderId: null, currency: null, limit: 10 }),
    ).rejects.toThrow('FEE_SNAPSHOT_TENANT_CONTEXT_REQUIRED');

    // Outside any tenant transaction the policy hides every row.
    const outside = await app.query<{ n: string }>(
      'SELECT count(*)::text AS n FROM public.fee_snapshot',
    );
    expect(outside.rows[0].n).toBe('0');
  });

  it('10 rejects malformed tenant ids before touching the database', async () => {
    const adapter = new PostgresFeeSnapshotAdapter(app);
    const snapshot = sampleSnapshot(key('badtenant'));
    for (const bad of ['', 'not-a-ulid', TENANT_A.slice(0, 25), `${TENANT_A}0`, 'T-1']) {
      await expect(adapter.save({ tenantId: bad, snapshot })).rejects.toThrow(
        'FEE_SNAPSHOT_TENANT_CONTEXT_REQUIRED',
      );
      await expect(adapter.getBySnapshotKey('any', bad)).rejects.toThrow(
        'FEE_SNAPSHOT_TENANT_CONTEXT_REQUIRED',
      );
      await expect(
        adapter.list({ tenantId: bad, orderId: null, currency: null, limit: 10 }),
      ).rejects.toThrow('FEE_SNAPSHOT_TENANT_CONTEXT_REQUIRED');
    }
    const rows = await admin.query<{ n: string }>(
      'SELECT count(*)::text AS n FROM public.fee_snapshot WHERE snapshot_key = $1',
      [snapshot.snapshotKey],
    );
    expect(rows.rows[0].n).toBe('0');
  });

  it('11 rolls back the whole transaction when the callback throws (0 rows remain)', async () => {
    const snapshotKey = key('rollback');
    await expect(
      withTenant(app, { tenantId: TENANT_A }, async (client) => {
        await client.query(
          `INSERT INTO public.fee_snapshot
             (snapshot_key, tenant_id, owner_scope, order_id, policy_id, rule_version, rule_type,
              region, business_type, plan_id, approval_ref, original_amount_minor,
              platform_fee_minor, currency, basis, fact_label, calculated_at)
           VALUES ($1,$2,'TENANT',NULL,'pg','v1','PERCENT','CN','STOREFRONT','pg','PG',10000,500,'CNY','{}'::jsonb,
                   'INTERNAL_SIMULATION_OBSERVATION_ONLY', now())`,
          [snapshotKey, TENANT_A],
        );
        throw new Error('DELIBERATE_FAILURE_AFTER_INSERT');
      }),
    ).rejects.toThrow('DELIBERATE_FAILURE_AFTER_INSERT');

    const rows = await admin.query<{ n: string }>(
      'SELECT count(*)::text AS n FROM public.fee_snapshot WHERE snapshot_key = $1',
      [snapshotKey],
    );
    expect(rows.rows[0].n).toBe('0');
  });

  it('12 a max:1 pool reuses one connection without leaking tenant context', async () => {
    const adapter = new PostgresFeeSnapshotAdapter(single);
    const keyA = key('pool-a');
    const keyB = key('pool-b');

    const [savedA, savedB] = await Promise.all([
      adapter.save({ tenantId: TENANT_A, snapshot: sampleSnapshot(keyA) }),
      adapter.save({ tenantId: TENANT_B, snapshot: sampleSnapshot(keyB) }),
    ]);
    expect(savedA.duplicate).toBe(false);
    expect(savedB.duplicate).toBe(false);

    const [listA, listB] = await Promise.all([
      adapter.list({ tenantId: TENANT_A, orderId: null, currency: null, limit: 50 }),
      adapter.list({ tenantId: TENANT_B, orderId: null, currency: null, limit: 50 }),
    ]);
    expect(listA.map((s) => s.snapshotKey)).toContain(keyA);
    expect(listA.map((s) => s.snapshotKey)).not.toContain(keyB);
    expect(listB.map((s) => s.snapshotKey)).toContain(keyB);
    expect(listB.map((s) => s.snapshotKey)).not.toContain(keyA);

    const stats = await admin.query<{ n: string }>(
      'SELECT count(*)::text AS n FROM public.fee_snapshot WHERE snapshot_key = ANY($1::text[])',
      [[keyA, keyB]],
    );
    expect(stats.rows[0].n).toBe('2');
  });
});
