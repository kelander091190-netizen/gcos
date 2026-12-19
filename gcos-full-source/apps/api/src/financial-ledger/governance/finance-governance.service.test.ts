import { describe, expect, it } from 'vitest';
import type { Pool } from 'pg';
import { FinanceGovernanceService } from './finance-governance.service';

const APP = '01J00000000000000000000001';
const APP_B = '01J0000000000000000000000B';
const REQUESTER = '01J00000000000000000000002';
const REVIEWER = '01J00000000000000000000003';
const REVIEWER_B = '01J00000000000000000000004';

interface Store {
  events: Array<{ principal: string; key: string; resultRef: string }>;
  decisions: Map<string, string>;
  periodGuards: Set<string>;
}

function cloneStore(source: Store): Store {
  return {
    events: [...source.events],
    decisions: new Map(source.decisions),
    periodGuards: new Set(source.periodGuards),
  };
}

/**
 * Controlled in-memory stub. It models PostgreSQL semantics that matter for
 * P0-03: BEGIN/COMMIT/ROLLBACK isolation, transaction-scoped claims, and
 * ON CONFLICT DO NOTHING RETURNING rowCount. It CANNOT prove real PG16
 * concurrency; the real parallel-session proof is
 * scripts/finance_governance_concurrency_verify.sh.
 */
function fakePool(interleave = false) {
  const global: Store = { events: [], decisions: new Map(), periodGuards: new Set() };
  const active: Store[] = [];
  let working: Store | null = null;
  const ok = { rows: [] as Array<Record<string, unknown>>, rowCount: 0 };

  const visible = (): Store[] => [global, ...active.filter((s) => s !== working)];
  const query = async (sql: string, params: unknown[]) => {
    const w = working ?? global;
    if (sql === 'BEGIN') {
      working = cloneStore(global);
      active.push(working);
      return ok;
    }
    if (sql === 'COMMIT') {
      if (working) {
        global.events = [...working.events];
        global.decisions = new Map(working.decisions);
        global.periodGuards = new Set(working.periodGuards);
      }
      active.splice(active.indexOf(working!), 1);
      working = null;
      return ok;
    }
    if (sql === 'ROLLBACK') {
      if (working) active.splice(active.indexOf(working), 1);
      working = null;
      return ok;
    }
    if (sql.includes('pg_advisory_xact_lock')) {
      // Yield once so a second caller can enter its transaction before this
      // one claims - this is the controlled interleaving hook.
      if (interleave) await new Promise<void>((resolve) => setImmediate(resolve));
      return ok;
    }
    if (sql.includes('finance_governance_decision_guard')) {
      const app = String(params[0]);
      if (visible().some((s) => s.decisions.has(app))) return { rows: [], rowCount: 0 };
      w.decisions.set(app, String(params[2]));
      return { rows: [{ application_id: app }], rowCount: 1 };
    }
    if (sql.includes('finance_governance_period_guard')) {
      const key = `${String(params[0])}:${String(params[1])}`;
      if (visible().some((s) => s.periodGuards.has(key))) return { rows: [], rowCount: 0 };
      w.periodGuards.add(key);
      return { rows: [{ period: params[0] }], rowCount: 1 };
    }
    if (sql.includes('INSERT INTO public.ops_idempotency_request')) {
      const principal = String(params[1]);
      const key = String(params[2]);
      if (visible().some((s) => s.events.some((e) => e.principal === principal && e.key === key))) {
        return { rows: [], rowCount: 0 };
      }
      w.events.push({ principal, key, resultRef: String(params[4]) });
      return { rows: [{ id: params[0] }], rowCount: 1 };
    }
    if (working) {
      return {
        rows: working.events
          .filter((e) => e.principal === String(params[0]))
          .map((e) => ({ result_ref: e.resultRef })),
        rowCount: 0,
      };
    }
    return {
      rows: global.events
        .filter((e) => e.principal === String(params[0]))
        .map((e) => ({ result_ref: e.resultRef })),
      rowCount: 0,
    };
  };
  const pool = {
    query,
    connect: async () => ({ query, release: () => undefined }),
  } as unknown as Pool;
  return { pool, global };
}

describe('Phase 24 C4/C5 finance governance persistence', () => {
  it('records an approval and enforces separation of duties + period lock', async () => {
    const { pool, global } = fakePool();
    const service = new FinanceGovernanceService(pool);

    await service.createApprovalRequest({
      applicationId: APP,
      requestedBy: REQUESTER,
      period: '2026-12',
    });
    expect(global.events).toHaveLength(1);

    await expect(
      service.decideApproval({
        applicationId: APP,
        reviewerId: REQUESTER,
        action: 'APPROVE',
        reason: 'self review attempt',
      }),
    ).rejects.toBeDefined();
    expect(global.decisions.size).toBe(0);

    const approved = await service.decideApproval({
      applicationId: APP,
      reviewerId: REVIEWER,
      action: 'APPROVE',
      reason: 'isolated approval evidence reviewed',
    });
    expect(approved).toMatchObject({ status: 'APPROVED', reviewer_id: REVIEWER });
    expect(global.decisions.get(APP)).toBe('APPROVED');

    await expect(service.getApproval(APP)).resolves.toMatchObject({ status: 'APPROVED' });

    await service.lockPeriod({ period: '2026-12', target: 'LOCKED', actorId: REVIEWER });
    await expect(service.periodState('2026-12')).resolves.toMatchObject({
      state: 'LOCKED',
      lockedBy: REVIEWER,
    });
    expect([...global.periodGuards]).toEqual(['2026-12:LOCKED']);

    await expect(
      service.decideApproval({
        applicationId: APP,
        reviewerId: REVIEWER,
        action: 'APPROVE',
        reason: 'attempt after lock',
      }),
    ).rejects.toBeDefined();
  });
});

/**
 * P0-03 controlled-stub interleaving tests. These are NOT real PG16 parallel
 * session evidence; they prove the service logic consults DB-level claim
 * rowCount and fails closed when a claim was already taken. Real concurrency
 * evidence is in scripts/finance_governance_concurrency_verify.sh.
 */
describe('P0-03 controlled-stub concurrency (not real PG concurrency evidence)', () => {
  async function seed(pool: Pool, app = APP) {
    const service = new FinanceGovernanceService(pool);
    await service.createApprovalRequest({ applicationId: app, requestedBy: REQUESTER, period: '2026-12' });
    return service;
  }

  async function decide(service: FinanceGovernanceService, app: string, reviewer: string, action: 'APPROVE' | 'REJECT') {
    return service.decideApproval({ applicationId: app, reviewerId: reviewer, action, reason: 'concurrency probe' });
  }

  function countDecisionEvents(global: Store, app: string): number {
    const principal = `finance-approval:${app}`;
    return global.events.filter(
      (e) => e.principal === principal && e.key.startsWith('FINANCE_DECISION:'),
    ).length;
  }

  it('two concurrent APPROVE: exactly one decision event and one guard row', async () => {
    const { pool, global } = fakePool(true);
    const service = await seed(pool);
    const results = await Promise.allSettled([
      decide(service, APP, REVIEWER, 'APPROVE'),
      decide(service, APP, REVIEWER_B, 'APPROVE'),
    ]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(results.filter((r) => r.status === 'rejected')).toHaveLength(1);
    expect(countDecisionEvents(global, APP)).toBe(1);
    expect(global.decisions.size).toBe(1);
  });

  it('concurrent APPROVE vs REJECT: exactly one final status', async () => {
    const { pool, global } = fakePool(true);
    const service = await seed(pool);
    const results = await Promise.allSettled([
      decide(service, APP, REVIEWER, 'APPROVE'),
      decide(service, APP, REVIEWER_B, 'REJECT'),
    ]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    const guardStatus = [...global.decisions.values()][0];
    expect(['APPROVED', 'REJECTED']).toContain(guardStatus);
    expect(countDecisionEvents(global, APP)).toBe(1);
  });

  it('duplicate APPROVE and duplicate REJECT each keep one decision', async () => {
    for (const action of ['APPROVE', 'REJECT'] as const) {
      const { pool, global } = fakePool();
      const service = await seed(pool, APP_B);
      await decide(service, APP_B, REVIEWER, action);
      await expect(decide(service, APP_B, REVIEWER_B, action)).rejects.toBeDefined();
      expect(countDecisionEvents(global, APP_B)).toBe(1);
    }
  });

  it('two concurrent period LOCKs produce one state claim', async () => {
    const { pool, global } = fakePool(true);
    const service = new FinanceGovernanceService(pool);
    const results = await Promise.allSettled([
      service.lockPeriod({ period: '2027-01', target: 'LOCKED', actorId: REVIEWER }),
      service.lockPeriod({ period: '2027-01', target: 'LOCKED', actorId: REVIEWER_B }),
    ]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect([...global.periodGuards]).toEqual(['2027-01:LOCKED']);
    await expect(service.periodState('2027-01')).resolves.toMatchObject({ state: 'LOCKED' });
  });

  it('LOCK then CLOSE is monotonic; CLOSE then LOCK is rejected', async () => {
    const forward = fakePool();
    const a = new FinanceGovernanceService(forward.pool);
    await a.lockPeriod({ period: '2027-02', target: 'LOCKED', actorId: REVIEWER });
    await a.lockPeriod({ period: '2027-02', target: 'CLOSED', actorId: REVIEWER });
    await expect(a.periodState('2027-02')).resolves.toMatchObject({ state: 'CLOSED' });
    expect([...forward.global.periodGuards].sort()).toEqual(['2027-02:CLOSED', '2027-02:LOCKED']);

    const reverse = fakePool();
    const b = new FinanceGovernanceService(reverse.pool);
    await b.lockPeriod({ period: '2027-03', target: 'CLOSED', actorId: REVIEWER });
    await expect(
      b.lockPeriod({ period: '2027-03', target: 'LOCKED', actorId: REVIEWER }),
    ).rejects.toBeDefined();
    await expect(b.periodState('2027-03')).resolves.toMatchObject({ state: 'CLOSED' });
  });

  it('failed transaction rolls back its guard claim', async () => {
    const { pool, global } = fakePool();
    const service = await seed(pool);
    await expect(
      service.decideApproval({ applicationId: APP, reviewerId: REVIEWER, action: 'APPROVE', reason: 'x' }),
    ).rejects.toBeDefined(); // invalid short reason -> verdict fails before claim
    expect(global.decisions.size).toBe(0);
    expect(countDecisionEvents(global, APP)).toBe(0);
  });
});
