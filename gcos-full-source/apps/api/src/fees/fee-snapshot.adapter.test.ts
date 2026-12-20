import 'reflect-metadata';
import { Test } from '@nestjs/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TENANT_ASSERTION_SECRET_ENV } from '../db/tenant-assertion';
import { computeFee } from './fee-policy';
import type { FeePolicy } from './fee-policy.types';
import { FeeSnapshotService } from './fee-snapshot.service';
import { InMemoryFeeSnapshotAdapter } from './in-memory-fee-snapshot.adapter';
import { PostgresFeeSnapshotAdapter } from './postgres-fee-snapshot.adapter';
import { FEE_SNAPSHOT_REPOSITORY_PORT } from './fee-snapshot.port';

const POLICY: FeePolicy = {
  policyId: 'POLICY-1',
  version: 'v1',
  ruleType: 'PERCENT',
  feeBps: 200,
  currency: 'USD',
  region: 'US',
  businessType: 'PHYSICAL_GOODS',
  planId: 'PLAN-A',
  approvalRef: 'APPROVAL-001',
  effectiveFrom: '2026-01-01T00:00:00.000Z',
  effectiveUntil: null,
};

const INPUT = {
  orderAmountMinor: 100_000,
  currency: 'USD',
  region: 'US',
  businessType: 'PHYSICAL_GOODS',
  planId: 'PLAN-A',
  calculatedAt: '2026-12-13T10:00:00.000Z',
};

/** Legal 26-char Crockford ULIDs (tenant ids must pass isUlid()). */
const TENANT_A = '01J00000000000000000000A01';
const TENANT_B = '01J00000000000000000000B02';

function makeSnapshot(overrides: Record<string, unknown> = {}) {
  const result = computeFee(POLICY, { ...INPUT, ...overrides });
  if (!result.ok) throw new Error('test fixture must compute');
  return result.snapshot;
}

const TXN_CONTROL_RE = /^\s*(BEGIN|COMMIT|ROLLBACK)\b/i;
const SET_CONFIG_RE = /set_config/i;

// These mock tests assert the exact withTenant() call sequence (BEGIN +
// tenant_id set_config + business SQL + COMMIT). Unset the R1.3.2 assertion
// secret so withTenant does not append a signed-assertion set_config here;
// assertion issuance is covered by the dedicated R1.3.2 integration tests.
beforeEach(() => vi.stubEnv(TENANT_ASSERTION_SECRET_ENV, ''));
afterEach(() => vi.unstubAllEnvs());

class FakeClient {
  calls: { sql: string; params?: unknown[] }[] = [];
  rows: Record<string, unknown>[] = [];
  rowCount = 1;
  fail = false;
  released = 0;

  async query(sql: string, params?: unknown[]) {
    this.calls.push({ sql, params });
    // Transaction control and GUC binding must keep working even when the
    // business statement fails, otherwise ROLLBACK could not be observed.
    if (TXN_CONTROL_RE.test(sql) || SET_CONFIG_RE.test(sql)) {
      return { rows: [], rowCount: 0 };
    }
    if (this.fail) throw new Error('DB_UNAVAILABLE');
    return { rows: this.rows, rowCount: this.rowCount };
  }

  release(): void {
    this.released += 1;
  }
}

class FakePool {
  clients: FakeClient[] = [];
  rows: Record<string, unknown>[] = [];
  rowCount = 1;
  fail = false;
  connectCount = 0;

  async connect(): Promise<FakeClient> {
    this.connectCount += 1;
    const client = new FakeClient();
    client.rows = this.rows;
    client.rowCount = this.rowCount;
    client.fail = this.fail;
    this.clients.push(client);
    return client;
  }

  /** The adapter must never use a pool-level query. */
  async query(): Promise<never> {
    throw new Error('POOL_LEVEL_QUERY_FORBIDDEN');
  }

  get calls(): { sql: string; params?: unknown[] }[] {
    return this.clients.flatMap((client) => client.calls);
  }

  get lastClient(): FakeClient {
    return this.clients[this.clients.length - 1];
  }
}

describe('Phase33 C fee snapshot adapters (observation only)', () => {
  it('in-memory adapter is idempotent by snapshotKey and never mutates history', async () => {
    const adapter = new InMemoryFeeSnapshotAdapter();
    const snapshot = makeSnapshot();
    const first = await adapter.save({ tenantId: 'T-1', snapshot });
    const replay = await adapter.save({ tenantId: 'T-1', snapshot });
    expect(first.duplicate).toBe(false);
    expect(replay.duplicate).toBe(true);
    expect(adapter.size()).toBe(1);
    expect(Object.isFrozen(first.snapshot)).toBe(true);
    expect(snapshot.platformFeeMinor).toBe('2000');
  });

  it('in-memory list filters by server tenant and currency, with bounded limit', async () => {
    const adapter = new InMemoryFeeSnapshotAdapter();
    await adapter.save({ tenantId: 'T-1', snapshot: makeSnapshot() });
    await adapter.save({ tenantId: 'T-2', snapshot: makeSnapshot() });
    expect(
      await adapter.list({ tenantId: 'T-1', orderId: null, currency: 'USD', limit: 10 }),
    ).toHaveLength(1);
    expect(
      await adapter.list({ tenantId: 'T-1', orderId: null, currency: 'EUR', limit: 10 }),
    ).toHaveLength(0);
    expect(
      await adapter.list({ tenantId: 'T-X', orderId: null, currency: null, limit: 10 }),
    ).toHaveLength(0);
  });

  it('Postgres adapter appends inside withTenant: BEGIN + set_config + INSERT + COMMIT + release', async () => {
    const pool = new FakePool();
    pool.rowCount = 1;
    const adapter = new PostgresFeeSnapshotAdapter(pool as never);
    const result = await adapter.save({ tenantId: TENANT_A, snapshot: makeSnapshot() });
    expect(result.duplicate).toBe(false);

    const client = pool.lastClient;
    expect(pool.connectCount).toBe(1);
    expect(client.calls.map((call) => call.sql.trim())).toEqual([
      'BEGIN',
      'SELECT set_config($1, $2, true)',
      expect.stringMatching(/^INSERT INTO public\.fee_snapshot/),
      'COMMIT',
    ]);
    // GUC is bound parameterised, never interpolated into SQL.
    expect(client.calls[1].params).toEqual(['app.tenant_id', TENANT_A]);
    expect(client.calls[1].sql).not.toContain(TENANT_A);
    expect(client.calls[2].sql).toContain('ON CONFLICT (snapshot_key) DO NOTHING');
    expect(client.calls[2].sql).not.toMatch(/UPDATE|DELETE/);
    expect(client.calls[2].sql).not.toMatch(/set_config/i);
    expect(client.calls[2].params?.[2]).toBe('TENANT');
    expect(client.calls[2].params?.[12]).toBe('2000');
    expect(client.released).toBe(1);

    pool.rowCount = 0;
    const replay = await adapter.save({ tenantId: TENANT_A, snapshot: makeSnapshot() });
    expect(replay.duplicate).toBe(true);
  });

  it('Postgres read adapters keep minor values as strings and fail closed', async () => {
    const pool = new FakePool();
    pool.rows = [
      {
        snapshot_key: 'key-1',
        tenant_id: TENANT_A,
        order_id: null,
        policy_id: 'POLICY-1',
        rule_version: 'v1',
        rule_type: 'PERCENT',
        region: 'US',
        business_type: 'PHYSICAL_GOODS',
        plan_id: 'PLAN-A',
        approval_ref: 'APPROVAL-001',
        original_amount_minor: '10000000000000000000',
        platform_fee_minor: '200000000000000000',
        currency: 'USD',
        basis: {
          ruleType: 'PERCENT',
          feeBps: 200,
          fixedMinor: null,
          capMinor: null,
          rounding: 'HALF_UP_INTEGER_MINOR',
        },
        fact_label: 'INTERNAL_SIMULATION_OBSERVATION_ONLY',
        calculated_at: new Date('2026-12-13T10:00:00.000Z'),
      },
    ];
    const adapter = new PostgresFeeSnapshotAdapter(pool as never);
    const found = await adapter.getBySnapshotKey('key-1', TENANT_A);
    expect(found?.originalAmountMinor).toBe('10000000000000000000');
    expect(found?.platformFeeMinor).toBe('200000000000000000');
    expect(found?.factLabel).toBe('INTERNAL_SIMULATION_OBSERVATION_ONLY');

    const client = pool.lastClient;
    expect(client.calls[0].sql.trim()).toBe('BEGIN');
    expect(client.calls[1].params).toEqual(['app.tenant_id', TENANT_A]);
    expect(client.calls[2].sql).toContain('tenant_id IS NOT DISTINCT FROM $2');
    expect(client.calls[3].sql.trim()).toBe('COMMIT');
    expect(client.released).toBe(1);

    pool.fail = true;
    await expect(
      adapter.list({ tenantId: TENANT_A, orderId: null, currency: null, limit: 10 }),
    ).rejects.toThrow();
  });

  it('Postgres adapter rolls back and releases the connection when a statement fails', async () => {
    const pool = new FakePool();
    pool.fail = true;
    const adapter = new PostgresFeeSnapshotAdapter(pool as never);
    await expect(adapter.save({ tenantId: TENANT_A, snapshot: makeSnapshot() })).rejects.toThrow(
      'DB_UNAVAILABLE',
    );
    const client = pool.lastClient;
    expect(client.calls.map((call) => call.sql.trim())).toEqual([
      'BEGIN',
      'SELECT set_config($1, $2, true)',
      expect.stringMatching(/^INSERT INTO public\.fee_snapshot/),
      'ROLLBACK',
    ]);
    expect(client.released).toBe(1);
  });

  it('Postgres adapter rejects a missing or malformed tenant id without connecting', async () => {
    const pool = new FakePool();
    const adapter = new PostgresFeeSnapshotAdapter(pool as never);
    const snapshot = makeSnapshot();
    const query = { orderId: null, currency: null, limit: 10 };

    for (const bad of [null, '', 'not-a-ulid', 'T-1', '01J00000000000000000000A0']) {
      await expect(adapter.save({ tenantId: bad as never, snapshot })).rejects.toThrow(
        'FEE_SNAPSHOT_TENANT_CONTEXT_REQUIRED',
      );
      await expect(adapter.getBySnapshotKey('key-1', bad as never)).rejects.toThrow(
        'FEE_SNAPSHOT_TENANT_CONTEXT_REQUIRED',
      );
      await expect(adapter.list({ tenantId: bad as never, ...query })).rejects.toThrow(
        'FEE_SNAPSHOT_TENANT_CONTEXT_REQUIRED',
      );
    }
    expect(pool.connectCount).toBe(0);
  });

  it('Postgres adapter binds a distinct tenant context per call (no pool-level query)', async () => {
    const pool = new FakePool();
    const adapter = new PostgresFeeSnapshotAdapter(pool as never);
    await adapter.list({ tenantId: TENANT_A, orderId: null, currency: null, limit: 10 });
    await adapter.list({ tenantId: TENANT_B, orderId: null, currency: null, limit: 10 });

    expect(pool.connectCount).toBe(2);
    expect(pool.clients[0].calls[1].params).toEqual(['app.tenant_id', TENANT_A]);
    expect(pool.clients[1].calls[1].params).toEqual(['app.tenant_id', TENANT_B]);
    expect(pool.clients[0].released).toBe(1);
    expect(pool.clients[1].released).toBe(1);
  });

  it('service skips persistence when the simulation fails', async () => {
    const adapter = new InMemoryFeeSnapshotAdapter();
    const service = new FeeSnapshotService(adapter);
    const failed = await service.computeAndRecord(POLICY, { ...INPUT, currency: 'EUR' }, 'T-1');
    expect(failed).toMatchObject({ ok: false, code: 'CURRENCY_MISMATCH' });
    expect(adapter.size()).toBe(0);
    const ok = await service.computeAndRecord(POLICY, INPUT, 'T-1');
    expect(ok.ok).toBe(true);
    expect(adapter.size()).toBe(1);
  });

  it('DI resolves the repository through the exported port token', async () => {
    const adapter = new InMemoryFeeSnapshotAdapter();
    const moduleRef = await Test.createTestingModule({
      providers: [FeeSnapshotService, { provide: FEE_SNAPSHOT_REPOSITORY_PORT, useValue: adapter }],
    }).compile();
    const service = moduleRef.get(FeeSnapshotService);
    const result = await service.computeAndRecord(POLICY, INPUT, 'T-1');
    expect(result.ok).toBe(true);
    expect(
      await service.getBySnapshotKey(result.ok ? result.snapshot.snapshotKey : '', 'T-1'),
    ).not.toBeNull();
    await moduleRef.close();
  });
});
