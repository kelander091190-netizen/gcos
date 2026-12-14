import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Pool } from 'pg';
import { PoolClient } from 'pg';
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

const TARGET_DB = process.env.FEE_SNAPSHOT_PG_DATABASE ?? 'gcos_phase8_e2e_pg16_rt_001';
const HOST = process.env.FEE_SNAPSHOT_PG_HOST ?? '127.0.0.1';
const PORT = Number(process.env.FEE_SNAPSHOT_PG_PORT ?? '55432');
const FEE_TABLE = 'public.fee_snapshot';

function requireEnv(key: string): string {
  const value = process.env[key];
  if (!value || value.trim().length === 0) {
    throw new Error(`FEE_SNAPSHOT_PG_ENV_MISSING:${key}`);
  }
  return value;
}

function appPool(): Pool {
  return new Pool({
    host: HOST,
    port: PORT,
    database: TARGET_DB,
    user: 'gcos_app',
    password: requireEnv('APP_DB_PASSWORD'),
    max: 4,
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

describePg(`FeeSnapshot PG adapter against isolated PostgreSQL 16 — SKIP: ${SKIP_REASON}`, () => {
  let admin: Pool;
  let app: Pool;
  let tenantA: string;
  const createdKeys: string[] = [];

  beforeAll(async () => {
    admin = adminPool();
    app = appPool();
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

    const tenants = await admin.query<{ id: string }>(
      'SELECT id FROM public.tenant WHERE deleted_at IS NULL ORDER BY created_at ASC LIMIT 1',
    );
    expect(tenants.rowCount).toBeGreaterThanOrEqual(1);
    tenantA = tenants.rows[0].id;
  });

  afterAll(async () => {
    if (admin && createdKeys.length > 0) {
      await admin.query('DELETE FROM public.fee_snapshot WHERE snapshot_key = ANY($1::text[])', [
        createdKeys,
      ]);
    }
    await app?.end();
    await admin?.end();
  });

  it('appends a snapshot and treats replay of the same key as duplicate (idempotent)', async () => {
    const adapter = new PostgresFeeSnapshotAdapter(app);
    const key = `pg-fee-${Date.now()}-idem`;
    createdKeys.push(key);
    const snapshot = sampleSnapshot(key);

    const first = await adapter.save({ tenantId: tenantA, snapshot });
    expect(first.duplicate).toBe(false);
    const replay = await adapter.save({ tenantId: tenantA, snapshot });
    expect(replay.duplicate).toBe(true);

    const rows = await admin.query<{ snapshot_key: string }>(
      'SELECT snapshot_key FROM public.fee_snapshot WHERE snapshot_key = $1',
      [key],
    );
    expect(rows.rowCount).toBe(1);
  });

  it('reads back a snapshot with INTERNAL_SIMULATION fact label (no monetary effect)', async () => {
    const adapter = new PostgresFeeSnapshotAdapter(app);
    const key = `pg-fee-${Date.now()}-read`;
    createdKeys.push(key);
    await adapter.save({ tenantId: tenantA, snapshot: sampleSnapshot(key) });

    const stored = await adapter.getBySnapshotKey(key, tenantA);
    expect(stored).not.toBeNull();
    expect(stored?.mode).toBe('INTERNAL_SIMULATION');
    expect(stored?.factLabel).toBe('INTERNAL_SIMULATION_OBSERVATION_ONLY');
  });

  it('enforces tenant isolation: another tenant cannot see the snapshot', async () => {
    const adapter = new PostgresFeeSnapshotAdapter(app);
    const key = `pg-fee-${Date.now()}-iso`;
    createdKeys.push(key);
    await adapter.save({ tenantId: tenantA, snapshot: sampleSnapshot(key) });

    // RLS under a different tenant must not expose tenant A's row.
    const client: PoolClient = await admin.connect();
    try {
      await client.query('BEGIN');
      await client.query("SELECT set_config('app.tenant_id', '01J00000000000000000000009', true)");
      const leak = await client.query('SELECT snapshot_key FROM public.fee_snapshot WHERE snapshot_key = $1', [key]);
      expect(leak.rowCount).toBe(0);
      await client.query('ROLLBACK');
    } finally {
      client.release();
    }
  });
});
