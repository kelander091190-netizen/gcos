/**
 * Phase38 R1.3.3.3 / R1.3.3.4 (P1-01) - real NestJS TestingModule assembly of
 * PostgresOpsReadStore proving the two-pool trust boundary:
 *
 *   HTTP scope -> selected pool -> RLS context -> SQL
 *
 * Merchant (tenantId) and buyer (buyerRef) reads MUST select the ordinary
 * DATABASE_POOL (gcos_app) with a signed assertion. Only platform governance
 * reads select PLATFORM_DATABASE_POOL (gcos_platform_app). This is the code
 * fix for the audit finding that merchant reads used the platform pool.
 */
import { Test } from '@nestjs/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DATABASE_POOL } from '../../db/database.module';
import { PLATFORM_DATABASE_POOL } from '../../db/platform-database.module';
import {
  OPS_READ_STORE,
  PostgresOpsReadStore,
  type OpsReadStorePort,
} from './postgres-ops-read.store';
import { BUYER_ASSERTION_SECRET_ENV } from '../../db/buyer-assertion';

const BUYER = 'guest_01J00000000000000000000BA1';
const TENANT = '01J00000000000000000000T71';
const GOOD_HEX = '9c2f1d4e7a6b8035c1e9f7a2b4d608ef3a5c7d91e2b4f806a3c5d7e9f1b2a4c6';

interface Call {
  sql: string;
  params?: unknown[];
}
interface PoolDouble {
  calls: Call[];
  connects: number;
  pool: { query: ReturnType<typeof vi.fn>; connect: ReturnType<typeof vi.fn> };
}

function poolDouble(rowsByMarker: Record<string, unknown[]> = {}): PoolDouble {
  const calls: Call[] = [];
  const connects = { value: 0 };
  const query = vi.fn(async (sql: string, params?: unknown[]) => {
    calls.push({ sql, params });
    const marker = Object.keys(rowsByMarker).find((k) => sql.includes(k));
    return { rowCount: rowsByMarker[marker ?? '']?.length ?? 0, rows: rowsByMarker[marker ?? ''] ?? [] };
  });
  const client = { query, release: vi.fn() };
  const pool = {
    query,
    connect: vi.fn(async () => {
      connects.value += 1;
      return client;
    }),
  };
  return { calls, pool, get connects() { return connects.value; } };
}

async function assemble(appPool: unknown, platformPool: unknown): Promise<OpsReadStorePort> {
  const moduleRef = await Test.createTestingModule({
    providers: [
      PostgresOpsReadStore,
      { provide: DATABASE_POOL, useValue: appPool },
      { provide: PLATFORM_DATABASE_POOL, useValue: platformPool },
      { provide: OPS_READ_STORE, useExisting: PostgresOpsReadStore },
    ],
  }).compile();
  return moduleRef.get<OpsReadStorePort>(OPS_READ_STORE);
}

function guc(calls: Call[], name: string): boolean {
  return calls.some((c) => String(c.params?.[0] ?? '') === name || c.sql.includes(`set_config('${name}'`));
}

describe('R1.3.3.4 platform/app pool authorization (NestJS TestingModule)', () => {
  const original = process.env[BUYER_ASSERTION_SECRET_ENV];
  afterEach(() => {
    if (original === undefined) delete process.env[BUYER_ASSERTION_SECRET_ENV];
    else process.env[BUYER_ASSERTION_SECRET_ENV] = original;
  });

  it('PP-01 store resolves through real DI on both pool tokens', async () => {
    const app = poolDouble();
    const plat = poolDouble();
    const store = await assemble(app.pool, plat.pool);
    expect(store).toBeInstanceOf(PostgresOpsReadStore);
    expect(store.mode).toBe('postgres');
  });

  it('PP-02 buyer read uses the APP pool with a signed buyer assertion', async () => {
    process.env[BUYER_ASSERTION_SECRET_ENV] = GOOD_HEX;
    const app = poolDouble({ 'FROM public.ops_dispute': [] });
    const plat = poolDouble({ 'FROM public.ops_dispute': [] });
    const store = await assemble(app.pool, plat.pool);
    await store.findDispute('d1', { buyerRef: BUYER });
    expect(app.connects).toBe(1);
    expect(plat.connects).toBe(0);
    expect(guc(app.calls, 'app.buyer_assertion')).toBe(true);
    expect(guc(app.calls, 'app.buyer_ref')).toBe(true);
    const assertion = app.calls.find((c) => String(c.params?.[0] ?? '').includes('app.buyer_assertion'));
    expect(String(assertion?.params?.[1])).toMatch(/^v1\|guest_[0-9A-HJKMNP-TV-Z]{26}\|ops\|/);
  });

  it('PP-03 platform governance read uses the PLATFORM pool with platform actor GUC', async () => {
    const app = poolDouble({ 'FROM public.ops_dispute': [] });
    const plat = poolDouble({ 'FROM public.ops_dispute': [] });
    const store = await assemble(app.pool, plat.pool);
    await store.findDispute('d1'); // no tenant/buyer filter -> platform read
    expect(plat.connects).toBe(1);
    expect(app.connects).toBe(0);
    expect(guc(plat.calls, 'app.platform_ops_scope')).toBe(true);
    expect(guc(plat.calls, 'app.platform_actor_id')).toBe(true);
    expect(guc(plat.calls, 'app.buyer_assertion')).toBe(false);
  });

  it('PP-04 buyer read fails closed without secret; no transport GUC is written', async () => {
    delete process.env[BUYER_ASSERTION_SECRET_ENV];
    const app = poolDouble({ 'FROM public.ops_dispute': [] });
    const plat = poolDouble({ 'FROM public.ops_dispute': [] });
    const store = await assemble(app.pool, plat.pool);
    await expect(store.findDispute('d1', { buyerRef: BUYER })).rejects.toThrow('BUYER_ASSERTION_SECRET_INVALID');
    expect(app.calls.filter((c) => c.sql.includes('set_config')).length).toBe(0);
    expect(plat.connects).toBe(0);
  });

  it('PP-05 merchant read uses the APP pool with a signed tenant assertion, never platform/buyer identity', async () => {
    const app = poolDouble({ 'FROM public.ops_dispute': [] });
    const plat = poolDouble({ 'FROM public.ops_dispute': [] });
    const store = await assemble(app.pool, plat.pool);
    await store.findDispute('d1', { tenantId: TENANT });
    expect(app.connects).toBe(1);
    expect(plat.connects).toBe(0);
    expect(guc(app.calls, 'app.tenant_id')).toBe(true);
    expect(guc(app.calls, 'app.tenant_assertion')).toBe(true);
    expect(guc(app.calls, 'app.platform_ops_scope')).toBe(false);
    expect(guc(app.calls, 'app.buyer_assertion')).toBe(false);
  });

  it('PP-06 merchant ticket list selects the APP pool (P1-01 core regression)', async () => {
    const app = poolDouble({ 'FROM public.ops_ticket': [] });
    const plat = poolDouble({ 'FROM public.ops_ticket': [] });
    const store = await assemble(app.pool, plat.pool);
    await store.listTickets({ ownerScope: 'MERCHANT', ownerId: TENANT, tenantId: TENANT });
    expect(app.connects).toBeGreaterThan(0);
    expect(plat.connects).toBe(0);
    expect(guc(app.calls, 'app.tenant_assertion')).toBe(true);
  });

  it('PP-07 buyer ticket list selects the APP pool with a signed buyer assertion', async () => {
    process.env[BUYER_ASSERTION_SECRET_ENV] = GOOD_HEX;
    const app = poolDouble({ 'FROM public.ops_ticket': [] });
    const plat = poolDouble({ 'FROM public.ops_ticket': [] });
    const store = await assemble(app.pool, plat.pool);
    await store.listTickets({ ownerScope: 'BUYER', ownerId: BUYER });
    expect(app.connects).toBeGreaterThan(0);
    expect(plat.connects).toBe(0);
    expect(guc(app.calls, 'app.buyer_assertion')).toBe(true);
  });
});
