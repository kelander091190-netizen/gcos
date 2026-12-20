import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Pool, PoolClient } from 'pg';
import {
  TENANT_CONTEXT_SET_SQL,
  TENANT_CONTEXT_VERIFY_SQL,
  withVerifiedAuthenticatedTenant,
  withVerifiedTenant,
} from './tenant-context-boundary';
import { TENANT_ASSERTION_SECRET_ENV } from './tenant-assertion';

const TENANT = '01J0000000000000000000000A';
const USER = '01J0000000000000000000000V';

// R1.3.2: self-contained secret so withVerifiedTenant issues the 0075 assertion.
beforeEach(() => vi.stubEnv(TENANT_ASSERTION_SECRET_ENV, 'a'.repeat(64)));
afterEach(() => vi.unstubAllEnvs());

interface Call { sql: string; params?: readonly unknown[] }

function makePool(valid: boolean | 'throw'): { pool: Pool; calls: Call[] } {
  const calls: Call[] = [];
  const client = {
    query: async (sql: string, params?: readonly unknown[]) => {
      calls.push({ sql, params });
      if (sql === 'BEGIN' || sql === 'COMMIT' || sql === 'ROLLBACK') return { rows: [], rowCount: 0 };
      if (sql === TENANT_CONTEXT_SET_SQL) {
        if (valid === 'throw') throw new Error('INT_CLOSURE_0067_TENANT_NOT_FOUND');
        return { rows: [], rowCount: 1 };
      }
      if (sql === TENANT_CONTEXT_VERIFY_SQL) return { rows: [{ valid }] };
      return { rows: [], rowCount: 0 };
    },
    release: () => undefined,
  } as unknown as PoolClient;
  return { pool: { connect: async () => client } as unknown as Pool, calls };
}

describe('NEW_GAP-001 verified tenant context boundary', () => {
  it('calls the definer setter and verifies the seal before business SQL', async () => {
    const { pool, calls } = makePool(true);
    const result = await withVerifiedTenant(pool, { tenantId: TENANT, userId: USER }, async (client) => {
      await client.query('SELECT 1');
      return 'done';
    });
    expect(result).toBe('done');
    expect(calls[1]).toEqual({ sql: TENANT_CONTEXT_SET_SQL, params: [TENANT, USER] });
    expect(calls[2].sql).toBe(TENANT_CONTEXT_VERIFY_SQL);
    // R1.3.2: after the 0067 seal check, a signed assertion is issued via
    // transaction-local set_config, then business SQL runs.
    expect(calls[3].sql).toBe('SELECT set_config($1, $2, true)');
    expect(calls[3].params?.[0]).toBe('app.tenant_assertion');
    expect(calls[4].sql).toBe('SELECT 1');
    // The 0067 invariant still holds: no raw app.tenant_id set_config here.
    expect(calls.some((c) => c.sql.includes('set_config') && c.params?.[0] === 'app.tenant_id')).toBe(false);
  });

  it('aborts and rolls back when the verifier rejects the context', async () => {
    const { pool, calls } = makePool(false);
    await expect(withVerifiedTenant(pool, { tenantId: TENANT }, async () => 1)).rejects.toThrow('TENANT_CONTEXT_NOT_VERIFIED');
    expect(calls.map((c) => c.sql)).toContain('ROLLBACK');
    expect(calls.map((c) => c.sql)).not.toContain('COMMIT');
  });

  it('propagates definer validation errors without running business SQL', async () => {
    const { pool, calls } = makePool('throw');
    await expect(withVerifiedTenant(pool, { tenantId: TENANT }, async () => 1)).rejects.toThrow('INT_CLOSURE_0067_TENANT_NOT_FOUND');
    expect(calls.map((c) => c.sql)).not.toContain(TENANT_CONTEXT_VERIFY_SQL);
  });

  it('rejects malformed or absent principals before connecting', async () => {
    const { pool, calls } = makePool(true);
    await expect(withVerifiedTenant(pool, { tenantId: 'bad' }, async () => 1)).rejects.toThrow('DB_TENANT_CONTEXT_INVALID');
    await expect(withVerifiedAuthenticatedTenant(pool, null, async () => 1)).rejects.toThrow('AUTH_TENANT_CONTEXT_REQUIRED');
    expect(calls).toEqual([]);
  });

  it('accepts a server-resolved authenticated principal', async () => {
    const { pool } = makePool(true);
    await expect(
      withVerifiedAuthenticatedTenant(pool, { tenantId: TENANT, userId: USER }, async () => true),
    ).resolves.toBe(true);
  });
});
