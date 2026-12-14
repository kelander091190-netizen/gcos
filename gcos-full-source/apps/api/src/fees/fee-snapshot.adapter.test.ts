import 'reflect-metadata';
import { Test } from '@nestjs/testing';
import { describe, expect, it } from 'vitest';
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

function makeSnapshot(overrides: Record<string, unknown> = {}) {
  const result = computeFee(POLICY, { ...INPUT, ...overrides });
  if (!result.ok) throw new Error('test fixture must compute');
  return result.snapshot;
}

class FakePool {
  calls: { sql: string; params?: unknown[] }[] = [];
  rows: Record<string, unknown>[] = [];
  rowCount = 1;
  fail = false;
  async query(sql: string, params?: unknown[]) {
    this.calls.push({ sql, params });
    if (this.fail) throw new Error('DB_UNAVAILABLE');
    return { rows: this.rows, rowCount: this.rowCount };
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

  it('Postgres adapter appends with ON CONFLICT DO NOTHING and no UPDATE/DELETE', async () => {
    const pool = new FakePool();
    pool.rowCount = 1;
    const adapter = new PostgresFeeSnapshotAdapter(pool as never);
    const result = await adapter.save({ tenantId: 'T-1', snapshot: makeSnapshot() });
    expect(result.duplicate).toBe(false);
    expect(pool.calls[0].sql).toMatch(/INSERT INTO public\.fee_snapshot/);
    expect(pool.calls[0].sql).toContain('ON CONFLICT (snapshot_key) DO NOTHING');
    expect(pool.calls[0].sql).not.toMatch(/UPDATE|DELETE/);
    expect(pool.calls[0].params?.[2]).toBe('TENANT');
    expect(pool.calls[0].params?.[12]).toBe('2000');
    pool.rowCount = 0;
    const replay = await adapter.save({ tenantId: 'T-1', snapshot: makeSnapshot() });
    expect(replay.duplicate).toBe(true);
  });

  it('Postgres read adapters keep minor values as strings and fail closed', async () => {
    const pool = new FakePool();
    pool.rows = [
      {
        snapshot_key: 'key-1',
        tenant_id: 'T-1',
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
    const found = await adapter.getBySnapshotKey('key-1', 'T-1');
    expect(found?.originalAmountMinor).toBe('10000000000000000000');
    expect(found?.platformFeeMinor).toBe('200000000000000000');
    expect(found?.factLabel).toBe('INTERNAL_SIMULATION_OBSERVATION_ONLY');
    expect(pool.calls[0].sql).toContain('tenant_id IS NOT DISTINCT FROM $2');
    pool.fail = true;
    await expect(
      adapter.list({ tenantId: 'T-1', orderId: null, currency: null, limit: 10 }),
    ).rejects.toThrow();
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
