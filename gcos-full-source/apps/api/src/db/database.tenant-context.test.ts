import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Pool, PoolClient } from 'pg';
import { withAuthenticatedTenant, withTenant } from './database.module';
import { TENANT_ASSERTION_SECRET_ENV } from './tenant-assertion';

const TENANT = '01J0000000000000000000000A';
const OTHER_TENANT = '01J0000000000000000000000B';
const USER = '01J0000000000000000000000V';

// R1.3.2: keep this mock test self-contained. A configured server secret makes
// withTenant issue a signed assertion (an extra transaction-local set_config).
beforeEach(() => vi.stubEnv(TENANT_ASSERTION_SECRET_ENV, 'a'.repeat(64)));
afterEach(() => vi.unstubAllEnvs());

interface Call {
  sql: string;
  params?: readonly unknown[];
}

function makePool(): {
  pool: Pool;
  calls: Call[];
  sessionGuc: Record<string, string>;
  localGuc: Record<string, string>;
} {
  const calls: Call[] = [];
  const sessionGuc: Record<string, string> = {};
  const localGuc: Record<string, string> = {};
  const client = {
    query: async (sql: string, params?: readonly unknown[]) => {
      calls.push({ sql, params });
      const normalized = sql.replace(/\s+/g, ' ').trim();
      if (normalized === 'BEGIN') return { rows: [], rowCount: 0 };
      if (normalized === 'COMMIT' || normalized === 'ROLLBACK') {
        for (const key of Object.keys(localGuc)) delete localGuc[key];
        return { rows: [], rowCount: 0 };
      }
      if (normalized === 'SELECT set_config($1, $2, true)') {
        localGuc[String(params?.[0])] = String(params?.[1]);
        return { rows: [], rowCount: 1 };
      }
      return { rows: [], rowCount: 0 };
    },
    release: () => undefined,
  } as unknown as PoolClient;
  return {
    pool: { connect: async () => client } as unknown as Pool,
    calls,
    sessionGuc,
    localGuc,
  };
}

describe('withTenant trusted context boundary', () => {
  it('binds tenant and user with transaction-local set_config only', async () => {
    const { pool, calls, localGuc, sessionGuc } = makePool();

    const seen = await withTenant(pool, { tenantId: TENANT, userId: USER }, async (client) => {
      await client.query('SELECT 1');
      return { tenant: localGuc['app.tenant_id'], user: localGuc['app.user_id'] };
    });

    expect(seen).toEqual({ tenant: TENANT, user: USER });
    const setConfig = calls.filter((call) => call.sql.includes('set_config'));
    // R1.3.2: tenant_id, user_id, plus a server-signed tenant assertion.
    expect(setConfig.map((call) => call.params?.[0])).toEqual([
      'app.tenant_id',
      'app.user_id',
      'app.tenant_assertion',
    ]);
    expect(setConfig[0].params).toEqual(['app.tenant_id', TENANT]);
    expect(setConfig[1].params).toEqual(['app.user_id', USER]);
    expect(String(setConfig[2].params?.[1])).toMatch(/^v1\|/);
    expect(setConfig.every((call) => call.sql === 'SELECT set_config($1, $2, true)')).toBe(true);
    expect(sessionGuc).toEqual({});
    expect(localGuc).toEqual({});
  });

  it('does not leak tenant context across pooled reuse after rollback', async () => {
    const { pool, localGuc } = makePool();

    await expect(
      withTenant(pool, { tenantId: TENANT }, async () => {
        expect(localGuc['app.tenant_id']).toBe(TENANT);
        throw new Error('FAILED');
      }),
    ).rejects.toThrow('FAILED');
    expect(localGuc).toEqual({});

    await withTenant(pool, { tenantId: OTHER_TENANT }, async () => {
      expect(localGuc['app.tenant_id']).toBe(OTHER_TENANT);
    });
    expect(localGuc).toEqual({});
  });

  it('rejects malformed tenant and user context before connecting', async () => {
    const { pool, calls } = makePool();

    await expect(withTenant(pool, { tenantId: 'not-a-ulid' }, async () => null)).rejects.toThrow(
      'DB_TENANT_CONTEXT_INVALID',
    );
    await expect(withTenant(pool, { userId: 'short' }, async () => null)).rejects.toThrow(
      'DB_USER_CONTEXT_INVALID',
    );
    expect(calls).toEqual([]);
  });

  it('requires a server-resolved principal on authenticated merchant paths', async () => {
    const { pool, calls } = makePool();

    await expect(withAuthenticatedTenant(pool, null, async () => null)).rejects.toThrow(
      'AUTH_TENANT_CONTEXT_REQUIRED',
    );
    await expect(
      withAuthenticatedTenant(pool, { tenantId: 'bad' }, async () => null),
    ).rejects.toThrow('AUTH_TENANT_CONTEXT_REQUIRED');
    await expect(
      withAuthenticatedTenant(pool, { tenantId: TENANT, userId: 'bad' }, async () => null),
    ).rejects.toThrow('AUTH_USER_CONTEXT_INVALID');
    expect(calls).toEqual([]);

    const seen = await withAuthenticatedTenant(
      pool,
      { tenantId: TENANT, userId: USER },
      async (client) => {
        await client.query('SELECT 1');
        return true;
      },
    );
    expect(seen).toBe(true);
  });
});
