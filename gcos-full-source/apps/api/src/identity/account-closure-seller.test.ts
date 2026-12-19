import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import type { Pool, PoolClient } from 'pg';
import { PostgresAccountLifecycleStore } from './postgres-account-lifecycle.store';

/**
 * SOURCE-LEVEL tests for account-closure prerequisites. A deterministic fake
 * Pool exercises the REAL PostgresAccountLifecycleStore code path (SQL text,
 * parameter binding, GUC setup in one transaction, error-code mapping) with
 * NO PostgreSQL connection and NO production data. See ACCOUNT_CLOSURE_PREREQ_HTTP.md
 * for the isolated-PG verification of the buyer-side branch.
 */

const STORE_SRC = readFileSync(join(__dirname, 'postgres-account-lifecycle.store.ts'), 'utf-8');
const TENANT = 'T'.repeat(26);
const USER = 'U'.repeat(26);
const OWNER = 'MERCHANT_OWNER';

interface QueryCall {
  sql: string;
  params: unknown[];
}

type Counts = Record<string, number>;

function makePool(handler: (call: QueryCall) => { rows: unknown[]; rowCount?: number }) {
  const calls: QueryCall[] = [];
  const commits: string[] = [];
  const rollbacks: string[] = [];
  const setConfigs: QueryCall[] = [];
  const connect = vi.fn(async () => client as unknown as PoolClient);
  const client = {
    query: vi.fn(async (sql: string, params?: unknown[]) => {
      const call: QueryCall = { sql, params: params ?? [] };
      calls.push(call);
      if (sql === 'BEGIN') return { rows: [], rowCount: 0 };
      if (sql === 'COMMIT') {
        commits.push('COMMIT');
        return { rows: [], rowCount: 0 };
      }
      if (sql === 'ROLLBACK') {
        rollbacks.push('ROLLBACK');
        return { rows: [], rowCount: 0 };
      }
      if (sql.includes('set_config')) {
        setConfigs.push(call);
        return { rows: [{}], rowCount: 1 };
      }
      return handler(call);
    }),
    release: vi.fn(),
  };
  return {
    pool: { connect } as unknown as Pool,
    connect,
    calls,
    commits,
    rollbacks,
    setConfigs,
    release: client.release,
  };
}

type PoolHarness = ReturnType<typeof makePool>;

function countsRow(counts: Counts) {
  const base: Counts = {
    orders: 0,
    disputes: 0,
    refunds: 0,
    seller_orders: 0,
    seller_refunds: 0,
    seller_disputes: 0,
    seller_fulfillment: 0,
    seller_settlements: 0,
    legal_hold: 0,
  };
  return { rows: [{ ...base, ...counts }], rowCount: 1 };
}

/** Only used on the all-clear path; supplies a materialized CLOSURE_REQUESTED row. */
function lifecycleHeadRow() {
  return {
    tenant_id: TENANT,
    user_id: USER,
    state: 'CLOSURE_REQUESTED',
    export_id: null,
    export_expires_at: null,
    export_token_hash: null,
    legal_hold: false,
    retention_basis: null,
    closure_requested_at: '2026-12-18T00:00:00.000Z',
    created_at: '2026-12-18T00:00:00.000Z',
    updated_at: '2026-12-18T00:00:00.000Z',
  };
}

function prerequisitesPool(counts: Counts) {
  return makePool((call) => {
    if (call.sql.includes('WITH me AS')) return countsRow(counts);
    // All-clear path: materialize() -> load() head + audit, then UPDATE/INSERT.
    if (call.sql.includes('FROM public.account_lifecycle WHERE')) {
      return { rows: [lifecycleHeadRow()], rowCount: 1 };
    }
    if (call.sql.includes('FROM public.account_lifecycle_audit')) {
      return { rows: [], rowCount: 0 };
    }
    if (call.sql.includes('INSERT INTO public.account_lifecycle')) {
      return { rows: [], rowCount: 1 };
    }
    if (call.sql.includes('UPDATE public.account_lifecycle')) {
      return { rows: [], rowCount: 1 };
    }
    return { rows: [], rowCount: 0 };
  });
}

function storeWith(harness: PoolHarness) {
  const mfa = { assertStepUp: vi.fn(async () => undefined) };
  const store = new PostgresAccountLifecycleStore(harness.pool, mfa as never);
  return { store, mfa };
}

function codeOf(err: unknown): string {
  try {
    const parsed = JSON.parse((err as Error).message);
    return String(parsed?.error?.code ?? '');
  } catch {
    return '';
  }
}

async function expectClosureCode(harness: PoolHarness, code: string) {
  const { store } = storeWith(harness);
  let caught: unknown;
  try {
    await store.verifyClosure(TENANT, USER, OWNER, 'req-1');
  } catch (err) {
    caught = err;
  }
  expect(caught, `expected closure to be rejected with ${code}`).toBeDefined();
  expect(codeOf(caught)).toBe(code);
}

describe('account closure prerequisites — buyer side (negative)', () => {
  it('rejects open buyer orders with the structured buyer code', async () => {
    await expectClosureCode(prerequisitesPool({ orders: 1 }), 'ACCOUNT_CLOSURE_OPEN_ORDERS');
  });

  it('rejects unresolved buyer disputes with the structured buyer code', async () => {
    await expectClosureCode(prerequisitesPool({ disputes: 1 }), 'ACCOUNT_CLOSURE_OPEN_DISPUTES');
  });

  it('rejects unfinished buyer refunds with the structured buyer code', async () => {
    await expectClosureCode(prerequisitesPool({ refunds: 1 }), 'ACCOUNT_CLOSURE_OPEN_REFUNDS');
  });
});

describe('account closure prerequisites — seller side (negative)', () => {
  it('rejects open seller orders', async () => {
    await expectClosureCode(prerequisitesPool({ seller_orders: 1 }), 'ACCOUNT_CLOSURE_SELLER_OPEN_ORDERS');
  });

  it('rejects unfinished seller refunds', async () => {
    await expectClosureCode(prerequisitesPool({ seller_refunds: 1 }), 'ACCOUNT_CLOSURE_SELLER_OPEN_REFUNDS');
  });

  it('rejects unresolved seller disputes', async () => {
    await expectClosureCode(prerequisitesPool({ seller_disputes: 1 }), 'ACCOUNT_CLOSURE_SELLER_OPEN_DISPUTES');
  });

  it('rejects unfinished seller fulfilment (service order or fulfilment bridge)', async () => {
    await expectClosureCode(
      prerequisitesPool({ seller_fulfillment: 1 }),
      'ACCOUNT_CLOSURE_SELLER_OPEN_FULFILLMENT',
    );
  });

  it('rejects unsettled seller settlement applications', async () => {
    await expectClosureCode(
      prerequisitesPool({ seller_settlements: 1 }),
      'ACCOUNT_CLOSURE_SELLER_OPEN_SETTLEMENTS',
    );
  });

  it('rejects an account under legal hold or retention basis', async () => {
    await expectClosureCode(prerequisitesPool({ legal_hold: 1 }), 'ACCOUNT_CLOSURE_LEGAL_HOLD');
  });
});

describe('account closure prerequisites — positive / fail-closed / invariants', () => {
  it('allows verification when every buyer and seller count is zero', async () => {
    const pool = prerequisitesPool({});
    const { store } = storeWith(pool);
    const view = await store.verifyClosure(TENANT, USER, OWNER, 'req-ok');
    expect(view.state).toBe('VERIFIED');
    expect(view.permanentDeleteAllowed).toBe(false);
    expect(pool.commits).toHaveLength(2); // prerequisites tx + transition tx
    expect(pool.rollbacks).toHaveLength(0);
  });

  it('fails closed on an incomplete caller scope before touching the DB', async () => {
    const pool = prerequisitesPool({});
    const { store } = storeWith(pool);
    for (const [t, u] of [
      ['', USER],
      [TENANT, ''],
    ]) {
      let caught: unknown;
      try {
        await store.verifyClosure(t, u, OWNER, 'req-scope');
      } catch (err) {
        caught = err;
      }
      expect(codeOf(caught)).toBe('ACCOUNT_CLOSURE_SCOPE_INVALID');
    }
    // Neither call reached connect(): fail-closed occurred before any query.
    expect(pool.connect.mock.calls).toHaveLength(0);
  });

  it('enforces the owner-only role gate before any DB read', async () => {
    const pool = prerequisitesPool({});
    const { store } = storeWith(pool);
    let caught: unknown;
    try {
      await store.verifyClosure(TENANT, USER, 'MERCHANT_FINANCE', 'req-role');
    } catch (err) {
      caught = err;
    }
    expect(codeOf(caught)).toBe('LIFECYCLE_OWNER_REQUIRED');
    expect(pool.connect.mock.calls).toHaveLength(0);
  });

  it('binds the caller to $1/$2, sets both GUCs in one tx, and scopes every seller read to the tenant', async () => {
    const pool = prerequisitesPool({});
    const { store } = storeWith(pool);
    await store.verifyClosure(TENANT, USER, OWNER, 'req-sql');

    const prereq = pool.calls.find((c) => c.sql.includes('WITH me AS'));
    expect(prereq).toBeDefined();
    // Caller identity is bound as parameters, never interpolated into SQL text.
    expect(prereq!.params).toEqual([TENANT, USER]);
    expect(prereq!.sql).not.toContain(TENANT);
    expect(prereq!.sql).not.toContain(USER);

    // Same-transaction dual GUC, set for both tenant and user.
    const cfgParams = pool.setConfigs.map((c) => c.params[1]);
    expect(cfgParams).toContain(TENANT);
    expect(cfgParams).toContain(USER);

    // Every seller-side subquery is tenant-scoped; refunds use the DEFINER
    // functions (gcos_app has no SELECT on refund_request).
    expect(prereq!.sql).toContain('public.gcos_refund_list_by_buyer($1, $2)');
    expect(prereq!.sql).toContain('public.gcos_refund_list_by_tenant($1)');
    expect(prereq!.sql).toContain('public.service_order s');
    expect(prereq!.sql).toContain('public.order_fulfillment_bridge b');
    expect(prereq!.sql).toContain('public.settlement_application sa');
    expect(prereq!.sql).toContain('l.user_id = $2');
  });

  it('AUDIT-5.2: closeUnretained re-checks ALL obligations inside the closing transaction', () => {
    // The close transition must pass a same-transaction preCommit guard that
    // re-runs the full obligation check, so an obligation created after verify
    // cannot be closed. Guard is executed before the CLOSED state write.
    expect(STORE_SRC).toContain('assertClosurePrerequisitesOnClient(client, tenantId, userId, requestId)');
    const closeBlock = STORE_SRC.slice(
      STORE_SRC.indexOf('async closeUnretained'),
      STORE_SRC.indexOf('async applyLegalHold'),
    );
    expect(closeBlock).toContain('(client) => this.assertClosurePrerequisitesOnClient');
    // applyTransition invokes preCommit BEFORE the state UPDATE (race closure).
    const transBlock = STORE_SRC.slice(
      STORE_SRC.indexOf('private async applyTransition'),
      STORE_SRC.indexOf('async getCurrent'),
    );
    const preCommitIdx = transBlock.indexOf('if (preCommit) await preCommit(client)');
    const updateIdx = transBlock.indexOf('UPDATE public.account_lifecycle');
    expect(preCommitIdx).toBeGreaterThan(-1);
    expect(updateIdx).toBeGreaterThan(preCommitIdx);
  });

  it('AUDIT-5.2: an obligation appearing at close time aborts the close transaction', async () => {
    // Fake lifecycle at GRACE so the transition guard itself passes (CLOSED is
    // only reachable from GRACE); the obligation check (WITH me AS) returns
    // seller_orders=1, which must fail closed via the preCommit guard INSIDE
    // the same transaction, rolling it back and never reaching the CLOSED write.
    const h = makePool((call) => {
      if (call.sql.includes('WITH me AS')) return countsRow({ seller_orders: 1 });
      if (call.sql.includes('FROM public.account_lifecycle WHERE')) {
        return { rows: [{ ...lifecycleHeadRow(), state: 'GRACE' }], rowCount: 1 };
      }
      return { rows: [], rowCount: 0 };
    });
    const { store } = storeWith(h);
    let caught: unknown;
    try {
      await store.closeUnretained(TENANT, USER, OWNER, 'req-race');
    } catch (err) {
      caught = err;
    }
    expect(codeOf(caught)).toBe('ACCOUNT_CLOSURE_SELLER_OPEN_ORDERS');
    expect(h.rollbacks.length).toBeGreaterThan(0);
    // No CLOSED state write occurred.
    expect(h.calls.some((c) => c.sql.includes('UPDATE public.account_lifecycle') && c.params[2] === 'CLOSED')).toBe(false);
  });

  it('keeps the never-delete safety semantics and never emits NOT_SUPPORTED', () => {
    expect(STORE_SRC).toContain('permanentDeleteAllowed: false');
    expect(STORE_SRC).not.toMatch(/DELETE\s+FROM/gi);
    expect(STORE_SRC).not.toMatch(/TRUNCATE/gi);
    expect(STORE_SRC).not.toContain("'NOT_SUPPORTED'");
    // account-lifecycle.ts safety contract is untouched by this work.
    const lifecycleSrc = readFileSync(join(__dirname, 'account-lifecycle.ts'), 'utf-8');
    expect(lifecycleSrc).toContain('permanentDeleteAllowed: false');
  });
});
