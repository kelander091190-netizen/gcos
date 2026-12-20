/**
 * Phase38 R1.3.3.3 - real NestJS TestingModule assembly for the ops read
 * store's platform-pool authorization boundary (task section 4).
 *
 * We assemble PostgresOpsReadStore through DI (not `new`) with a controlled
 * pool double injected on the PLATFORM_DATABASE_POOL token, then assert the
 * exact RLS context each read path writes and that the buyer path fails closed
 * without a server secret. Pool internals are observed, not trusted.
 */
import { Test } from '@nestjs/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PLATFORM_DATABASE_POOL } from '../../db/platform-database.module';
import {
  OPS_READ_STORE,
  PostgresOpsReadStore,
  type OpsReadStorePort,
} from './postgres-ops-read.store';
import { BUYER_ASSERTION_SECRET_ENV } from '../../db/buyer-assertion';

const BUYER = 'guest_01J00000000000000000000BA1';
const GOOD_HEX = '9c2f1d4e7a6b8035c1e9f7a2b4d608ef3a5c7d91e2b4f806a3c5d7e9f1b2a4c6';

interface Call { sql: string; params?: unknown[] }
function poolDouble(rowsByMarker: Record<string, unknown[]> = {}) {
  const calls: Call[] = [];
  const query = vi.fn(async (sql: string, params?: unknown[]) => {
    calls.push({ sql, params });
    const marker = Object.keys(rowsByMarker).find((k) => sql.includes(k));
    return { rowCount: rowsByMarker[marker ?? '']?.length ?? 0, rows: rowsByMarker[marker ?? ''] ?? [] };
  });
  const client = { query, release: vi.fn() };
  return { calls, pool: { query, connect: vi.fn(async () => client) } };
}

async function assemble(pool: unknown): Promise<OpsReadStorePort> {
  const moduleRef = await Test.createTestingModule({
    providers: [
      PostgresOpsReadStore,
      { provide: PLATFORM_DATABASE_POOL, useValue: pool },
      { provide: OPS_READ_STORE, useExisting: PostgresOpsReadStore },
    ],
  }).compile();
  return moduleRef.get<OpsReadStorePort>(OPS_READ_STORE);
}

describe('R1.3.3.3 platform-pool authorization (NestJS TestingModule)', () => {
  const original = process.env[BUYER_ASSERTION_SECRET_ENV];
  afterEach(() => {
    if (original === undefined) delete process.env[BUYER_ASSERTION_SECRET_ENV];
    else process.env[BUYER_ASSERTION_SECRET_ENV] = original;
  });

  it('PP-01 store is resolved through real DI on the platform pool token', async () => {
    const { pool } = poolDouble();
    const store = await assemble(pool);
    expect(store).toBeInstanceOf(PostgresOpsReadStore);
    expect(store.mode).toBe('postgres');
  });

  it('PP-02 buyer read path writes a signed buyer assertion via the platform pool', async () => {
    process.env[BUYER_ASSERTION_SECRET_ENV] = GOOD_HEX;
    const { calls, pool } = poolDouble({ 'FROM public.ops_dispute': [] });
    const store = await assemble(pool);
    await store.findDispute('d1', { buyerRef: BUYER });
    const gucNames = calls.map((c) => String(c.params?.[0] ?? ''));
    expect(gucNames.some((g) => g.includes('app.buyer_assertion'))).toBe(true);
    expect(gucNames.some((g) => g.includes('app.buyer_ref'))).toBe(true);
    const assertion = calls.find((c) => String(c.params?.[0] ?? '').includes('app.buyer_assertion'));
    expect(String(assertion?.params?.[1])).toMatch(/^v1\|guest_[0-9A-HJKMNP-TV-Z]{26}\|ops\|/);
  });

  it('PP-03 platform governance read writes platform actor GUC, not a buyer assertion', async () => {
    const { calls, pool } = poolDouble({ 'FROM public.ops_dispute': [] });
    const store = await assemble(pool);
    await store.findDispute('d1'); // no tenant/buyer filter -> platform read
    const gucNames = calls.map((c) => String(c.params?.[0] ?? '') + ' ' + c.sql);
    expect(gucNames.some((g) => g.includes('app.platform_ops_scope'))).toBe(true);
    expect(gucNames.some((g) => g.includes('app.platform_actor_id'))).toBe(true);
    expect(gucNames.some((g) => g.includes('app.buyer_assertion'))).toBe(false);
  });

  it('PP-04 buyer read fails closed without secret; no transport GUC is written', async () => {
    delete process.env[BUYER_ASSERTION_SECRET_ENV];
    const { calls, pool } = poolDouble({ 'FROM public.ops_dispute': [] });
    const store = await assemble(pool);
    await expect(store.findDispute('d1', { buyerRef: BUYER })).rejects.toThrow('BUYER_ASSERTION_SECRET_INVALID');
    expect(calls.filter((c) => c.sql.includes('set_config')).length).toBe(0);
  });

  it('PP-05 merchant read writes tenant_id and never a platform/buyer identity', async () => {
    const { calls, pool } = poolDouble({ 'FROM public.ops_dispute': [] });
    const store = await assemble(pool);
    await store.findDispute('d1', { tenantId: '01J00000000000000000000T71' });
    const gucNames = calls.map((c) => String(c.params?.[0] ?? '') + ' ' + c.sql);
    expect(gucNames.some((g) => g.includes('app.tenant_id'))).toBe(true);
    expect(gucNames.some((g) => g.includes('app.platform_ops_scope'))).toBe(false);
    expect(gucNames.some((g) => g.includes('app.buyer_assertion'))).toBe(false);
  });
});
