import type { Pool } from 'pg';
import { describe, it, expect } from 'vitest';
import {
  cleanupFixtures,
  detectFixtureResidual,
  fixtureStoreIndexTargets,
  newFixtureIds,
} from './cart.postgres.integration.harness';

/**
 * PURE / MOCKED harness tests. No PostgreSQL connection is opened. Every
 * query is captured by a fake Pool, so these tests verify SQL shape, bind
 * values and ordering without touching the isolated database.
 */
type QueryCall = { sql: string; values?: unknown[] };
type QueryResult = { rows: Record<string, unknown>[]; rowCount?: number | null };

function fakePool(handler: (call: QueryCall) => Promise<QueryResult>): Pool {
  const query = async (sql: string, values?: unknown[]): Promise<QueryResult> =>
    handler({ sql, values });
  return {
    query,
    connect: async () => ({ query, release: () => undefined }),
  } as unknown as Pool;
}

function exactParams(ids: ReturnType<typeof newFixtureIds>): string[] {
  return fixtureStoreIndexTargets(ids).flatMap((target) => [
    target.slug,
    target.tenantId,
    target.storeId,
  ]);
}

describe('fixtureStoreIndexTargets — exact run-scoped triples', () => {
  it('derives the same three slugs used by seedFixtures from the validated run ULID', () => {
    const ids = newFixtureIds();
    const targets = fixtureStoreIndexTargets(ids);
    const suffix = ids.runId.slice(-12).toLowerCase();

    expect(targets.map((target) => target.slug)).toEqual([
      `store-${suffix}-a`,
      `store-${suffix}-o`,
      `store-${suffix}-b`,
    ]);
    expect(targets.map((target) => target.tenantId)).toEqual([
      ids.tenantA,
      ids.tenantA,
      ids.tenantB,
    ]);
    expect(targets.map((target) => target.storeId)).toEqual([
      ids.storeA,
      ids.storeOther,
      ids.storeB,
    ]);
    expect(
      new Set(targets.map((target) => `${target.slug}|${target.tenantId}|${target.storeId}`)).size,
    ).toBe(3);
  });
});

describe('cleanupFixtures — public_store_index exact cleanup', () => {
  it('deletes the exact triples before store rows, inside one transaction, repeat-safely', async () => {
    const ids = newFixtureIds();
    const calls: QueryCall[] = [];
    const pool = fakePool(async (call) => {
      calls.push(call);
      return { rows: [], rowCount: 0 };
    });

    await cleanupFixtures(pool, ids, false);
    await cleanupFixtures(pool, ids, false);

    const publicIndexCalls = calls.filter((call) =>
      call.sql.includes('DELETE FROM public_store_index'),
    );
    expect(publicIndexCalls).toHaveLength(2);

    for (const call of publicIndexCalls) {
      expect(call.values).toEqual(exactParams(ids));
      expect(call.sql).toContain('slug = $1 AND tenant_id = $2 AND store_id = $3');
      expect(call.sql).toContain('slug = $4 AND tenant_id = $5 AND store_id = $6');
      expect(call.sql).toContain('slug = $7 AND tenant_id = $8 AND store_id = $9');
      expect(call.sql).not.toMatch(/TRUNCATE|LIKE|ANY\(/i);
    }

    const firstCommit = calls.findIndex((call) => call.sql.includes('COMMIT'));
    expect(firstCommit).toBeGreaterThan(-1);
    const firstCleanup = calls.slice(0, firstCommit + 1);
    const publicIndexPosition = firstCleanup.findIndex((call) =>
      call.sql.includes('DELETE FROM public_store_index'),
    );
    const storePosition = firstCleanup.findIndex((call) => call.sql.includes('DELETE FROM store'));
    expect(publicIndexPosition).toBeGreaterThan(-1);
    expect(storePosition).toBeGreaterThan(publicIndexPosition);
    expect(
      firstCleanup.some((call) =>
        call.sql.includes("SET LOCAL session_replication_role = 'replica'"),
      ),
    ).toBe(true);
    expect(firstCleanup.some((call) => call.sql.includes('BEGIN'))).toBe(true);
  });
});

describe('detectFixtureResidual — public_store_index probe', () => {
  it('includes the exact public_store_index_by_this_run count with exact bind triples', async () => {
    const ids = newFixtureIds();
    let probe: QueryCall | undefined;
    const pool = fakePool(async (call) => {
      if (call.sql.startsWith('SELECT')) {
        probe = call;
        return {
          rows: [
            {
              app_user: 0,
              tenant: 0,
              store: 0,
              product: 0,
              quote: 0,
              cart: 0,
              cart_item: 0,
              currency_by_this_run: 0,
              public_store_index_by_this_run: 0,
            },
          ],
          rowCount: 1,
        };
      }
      return { rows: [], rowCount: 0 };
    });

    const residual = await detectFixtureResidual(pool, ids);
    expect(residual).toHaveProperty('public_store_index_by_this_run', 0);
    expect(probe).toBeDefined();

    const call = probe as QueryCall;
    expect(call.values).toEqual([
      [ids.userA, ids.userB],
      [ids.tenantA, ids.tenantB],
      [ids.storeA, ids.storeOther, ids.storeB],
      [ids.productA, ids.productOtherStore, ids.productB],
      [ids.quoteA, ids.quoteB, ids.quoteConsumed, ids.quoteExpired, ids.quoteCancelled],
      [ids.cartA],
      ids.userA,
      ...exactParams(ids),
    ]);
    expect(call.sql).toContain('public_store_index_by_this_run');
    expect(call.sql).toContain('slug = $8 AND tenant_id = $9 AND store_id = $10');
    expect(call.sql).toContain('slug = $11 AND tenant_id = $12 AND store_id = $13');
    expect(call.sql).toContain('slug = $14 AND tenant_id = $15 AND store_id = $16');
    expect(call.sql).not.toMatch(/TRUNCATE/i);
  });
});
