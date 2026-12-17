import { describe, expect, it } from 'vitest';
import type { Pool, PoolClient } from 'pg';
import {
  PLATFORM_DATABASE_URL_ENV_KEY,
  isPlatformPoolFallback,
  resolvePlatformPool,
  withPlatformContext,
} from './platform-database.module';

interface Call {
  sql: string;
  params?: readonly unknown[];
}

function makePool(): { pool: Pool; calls: Call[]; guc: Record<string, string>; state: { released: number } } {
  const calls: Call[] = [];
  const guc: Record<string, string> = {};
  const state = { released: 0 };
  const client = {
    query: async (sql: string, params?: readonly unknown[]) => {
      calls.push({ sql, params });
      const normalized = sql.replace(/\s+/g, ' ').trim();
      if (normalized === 'BEGIN') return { rows: [], rowCount: 0 };
      if (normalized === 'COMMIT' || normalized === 'ROLLBACK') {
        // SET LOCAL is transaction scoped: the server reverts every key here.
        for (const key of Object.keys(guc)) delete guc[key];
        return { rows: [], rowCount: 0 };
      }
      if (normalized.startsWith('SELECT set_config')) {
        const [key, value] =
          normalized === 'SELECT set_config($1, $2, true)'
            ? [String(params?.[0]), String(params?.[1])]
            : [normalized.match(/set_config\('([^']+)'/)?.[1] ?? '', String(params?.[0] ?? '1')];
        guc[key] = value;
        return { rows: [], rowCount: 1 };
      }
      return { rows: [], rowCount: 0 };
    },
    release: () => {
      state.released += 1;
    },
  } as unknown as PoolClient;
  const pool = { connect: async () => client } as unknown as Pool;
  return { pool, calls, guc, state };
}

describe('resolvePlatformPool', () => {
  const shared = {} as Pool;

  it('FAILS CLOSED when PLATFORM_DATABASE_URL is absent (no shared-pool fallback)', () => {
    expect(() => resolvePlatformPool({}, shared)).toThrow('PLATFORM_DATABASE_URL_REQUIRED');
  });

  it('FAILS CLOSED for a blank PLATFORM_DATABASE_URL', () => {
    expect(() =>
      resolvePlatformPool({ [PLATFORM_DATABASE_URL_ENV_KEY]: '   ' }, shared),
    ).toThrow('PLATFORM_DATABASE_URL_REQUIRED');
  });

  it('creates a dedicated pool for a valid gcos_platform_app URL', () => {
    const created = {} as Pool;
    const r = resolvePlatformPool(
      { [PLATFORM_DATABASE_URL_ENV_KEY]: 'postgresql://gcos_platform_app:pw@127.0.0.1:5432/gcos_test' },
      shared,
      () => created,
    );
    expect(r.pool).toBe(created);
    expect(r.pool).not.toBe(shared);
    expect(r.fallbackToSharedPool).toBe(false);
  });

  it('rejects the merchant role gcos_app on the platform pool', () => {
    expect(() =>
      resolvePlatformPool(
        { [PLATFORM_DATABASE_URL_ENV_KEY]: 'postgresql://gcos_app:pw@127.0.0.1:5432/gcos_test' },
        shared,
      ),
    ).toThrow('PLATFORM_DATABASE_URL_ROLE_FORBIDDEN');
  });

  it('rejects a non-postgres protocol', () => {
    expect(() =>
      resolvePlatformPool(
        { [PLATFORM_DATABASE_URL_ENV_KEY]: 'mysql://gcos_platform_app:pw@h/db' },
        shared,
      ),
    ).toThrow('PLATFORM_DATABASE_URL_INVALID');
  });

  it('rejects a malformed URL', () => {
    expect(() =>
      resolvePlatformPool({ [PLATFORM_DATABASE_URL_ENV_KEY]: 'not a url' }, shared),
    ).toThrow('PLATFORM_DATABASE_URL_INVALID');
  });

  it('never accepts a superuser role through configuration', () => {
    expect(() =>
      resolvePlatformPool(
        { [PLATFORM_DATABASE_URL_ENV_KEY]: 'postgresql://postgres:pw@127.0.0.1:5432/gcos_test' },
        shared,
      ),
    ).toThrow('PLATFORM_DATABASE_URL_PRIVILEGED_ROLE_FORBIDDEN');
  });

  it('never accepts a BYPASSRLS/superuser connection option', () => {
    expect(() =>
      resolvePlatformPool(
        {
          [PLATFORM_DATABASE_URL_ENV_KEY]:
            'postgresql://gcos_platform_app:pw@127.0.0.1:5432/gcos_test?options=-c%20bypassrls%3Don',
        },
        shared,
      ),
    ).toThrow('PLATFORM_DATABASE_URL_PRIVILEGED_ROLE_FORBIDDEN');
  });

  it('never returns the shared pool, even when one is supplied', () => {
    const created = {} as Pool;
    const r = resolvePlatformPool(
      { [PLATFORM_DATABASE_URL_ENV_KEY]: 'postgresql://gcos_platform_app:pw@127.0.0.1:5432/gcos_test' },
      shared,
      () => created,
    );
    expect(r.pool).toBe(created);
    expect(r.fallbackToSharedPool).toBe(false);
    expect(isPlatformPoolFallback()).toBe(false);
  });
});

describe('withPlatformContext GUC lifecycle', () => {
  it('sets both platform GUCs as transaction-local and commits', async () => {
    const { pool, calls, guc } = makePool();
    const seen = await withPlatformContext(pool, 'opsusr_1', async () => {
      expect(guc['app.platform_ops_scope']).toBe('1');
      expect(guc['app.platform_actor_id']).toBe('opsusr_1');
      return 'ok';
    });
    expect(seen).toBe('ok');
    expect(calls.map((c) => c.sql.replace(/\s+/g, ' ').trim())).toEqual([
      'BEGIN',
      "SELECT set_config('app.platform_ops_scope', '1', true)",
      'SELECT set_config($1, $2, true)',
      'COMMIT',
    ]);
    // Transaction-local: nothing survives the commit, so a pooled connection
    // cannot carry a previous request's platform context.
    expect(Object.keys(guc)).toHaveLength(0);
  });

  it('rolls back and clears the context when the callback throws', async () => {
    const { pool, calls, guc } = makePool();
    await expect(
      withPlatformContext(pool, 'opsusr_1', async () => {
        throw new Error('boom');
      }),
    ).rejects.toThrow('boom');
    expect(calls.some((c) => c.sql.replace(/\s+/g, ' ').trim() === 'ROLLBACK')).toBe(true);
    expect(Object.keys(guc)).toHaveLength(0);
  });

  it('always releases the connection', async () => {
    const { pool, state } = makePool();
    await withPlatformContext(pool, 'opsusr_1', async () => undefined);
    expect(state.released).toBe(1);
  });

  it('releases the connection even when the callback throws', async () => {
    const { pool, state } = makePool();
    await withPlatformContext(pool, 'opsusr_1', async () => {
      throw new Error('boom');
    }).catch(() => undefined);
    expect(state.released).toBe(1);
  });

  it('rejects an empty platform actor instead of writing a blank GUC', async () => {
    const { pool } = makePool();
    await expect(withPlatformContext(pool, '   ', async () => undefined)).rejects.toThrow(
      'PLATFORM_ACTOR_REQUIRED',
    );
  });

  it('does not inherit the previous transaction context on pool reuse', async () => {
    const { pool, guc } = makePool();
    await withPlatformContext(pool, 'opsusr_1', async () => undefined);
    await withPlatformContext(pool, 'opsusr_2', async () => {
      expect(guc['app.platform_actor_id']).toBe('opsusr_2');
    });
    expect(Object.keys(guc)).toHaveLength(0);
  });
});
