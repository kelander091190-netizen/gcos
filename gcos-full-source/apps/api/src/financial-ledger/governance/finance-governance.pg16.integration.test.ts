/**
 * GCOS-AUDIT-EVIDENCE-CLOSURE-001 / real application Service concurrency proof.
 *
 * This is a REAL NestJS FinanceGovernanceService + real pg.Pool (connection
 * pool) concurrency test against an ISOLATED PG16 scratch database with
 * migration 0071 applied. It is NOT a stub: the service's own
 * withQueueLock -> advisory xact lock -> guard claim -> audit append path is
 * exercised by concurrent callers through a real connection pool.
 *
 * GATED: only runs when FINANCE_GOV_PG16_TEST_URL is set by the isolated
 * verify runner. In the normal full suite it is reported as skipped and never
 * contacts a database. The URL always points to a disposable scratch DB.
 *
 * The SQL-level raw psql proof (scripts/finance_governance_concurrency_verify.sh)
 * is a DIFFERENT test class and does not instantiate this service.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Pool } from 'pg';
import { FinanceGovernanceService } from './finance-governance.service';

const TEST_URL = process.env.FINANCE_GOV_PG16_TEST_URL;
const describeIntegration = TEST_URL ? describe : describe.skip;

const REQUESTER = '01J00000000000000000000002';
const REVIEWER_A = '01J00000000000000000000003';
const REVIEWER_B = '01J00000000000000000000004';
const PERIOD = '2026-12';
const APP_S2 = '01J00000000000000000000001';

describeIntegration('FinanceGovernanceService real PG16 connection-pool concurrency', () => {
  let pool: Pool;
  let service: FinanceGovernanceService;

  beforeAll(() => {
    // max>1 forces distinct pooled clients so the advisory lock is contended
    // across real concurrent sessions, not a single serial connection.
    pool = new Pool({ connectionString: TEST_URL, max: 6, connectionTimeoutMillis: 8000 });
    service = new FinanceGovernanceService(pool);
  });

  afterAll(async () => {
    await pool.end();
  });

  async function guardRow(applicationId: string) {
    const r = await pool.query(
      'SELECT application_id, decision_event_id, status FROM public.finance_governance_decision_guard WHERE application_id=$1',
      [applicationId],
    );
    return r.rows[0];
  }

  async function auditDecision(applicationId: string) {
    const r = await pool.query(
      `SELECT id, result_ref::jsonb->>'status' AS status
         FROM public.ops_idempotency_request
        WHERE principal_id=$1 AND idempotency_key=$2`,
      [`finance-approval:${applicationId}`, `FINANCE_DECISION:${applicationId}`],
    );
    return r.rows;
  }

  it('S2 real Service: exactly one of concurrent APPROVE/REJECT wins and guard+audit agree', async () => {
    await service.createApprovalRequest({
      applicationId: APP_S2,
      requestedBy: REQUESTER,
      period: PERIOD,
    });
    const settled = await Promise.allSettled([
      service.decideApproval({
        applicationId: APP_S2,
        reviewerId: REVIEWER_A,
        action: 'APPROVE',
        reason: 'real pool approve',
      }),
      service.decideApproval({
        applicationId: APP_S2,
        reviewerId: REVIEWER_B,
        action: 'REJECT',
        reason: 'real pool reject',
      }),
    ]);
    const fulfilled = settled.filter((s) => s.status === 'fulfilled');
    const rejected = settled.filter((s) => s.status === 'rejected');
    console.log(
      `S2_SERVICE result fulfilled=${fulfilled.length} rejected=${rejected.length} ` +
        `reject_reasons=${rejected
          .map((s) => (s as PromiseRejectedResult).reason?.message ?? 'unknown')
          .join('|')}`,
    );
    expect(fulfilled.length).toBe(1);
    expect(rejected.length).toBe(1);

    const guard = await guardRow(APP_S2);
    const audits = await auditDecision(APP_S2);
    const winnerStatus = (fulfilled[0] as PromiseFulfilledResult<Record<string, unknown>>).value
      .status;
    console.log(
      `S2_SERVICE winner_status=${winnerStatus} guard_status=${guard?.status} ` +
        `guard_event=${guard?.decision_event_id} audit_rows=${audits.length} ` +
        `audit_status=${audits[0]?.status} audit_id=${audits[0]?.id}`,
    );
    expect(guard).toBeTruthy();
    expect(guard.status).toBe(winnerStatus);
    expect(audits.length).toBe(1);
    expect(audits[0].status).toBe(winnerStatus);
    expect(guard.decision_event_id).toBe(audits[0].id);
  });

  it('S5 real Service: concurrent period LOCK claims yield a single guard/state', async () => {
    const settled = await Promise.allSettled([
      service.lockPeriod({ period: '2027-04', target: 'LOCKED', actorId: REVIEWER_A }),
      service.lockPeriod({ period: '2027-04', target: 'LOCKED', actorId: REVIEWER_B }),
    ]);
    const fulfilled = settled.filter((s) => s.status === 'fulfilled');
    const rejected = settled.filter((s) => s.status === 'rejected');
    console.log(`S5_SERVICE result fulfilled=${fulfilled.length} rejected=${rejected.length}`);
    expect(fulfilled.length).toBe(1);
    expect(rejected.length).toBe(1);
    const guards = await pool.query(
      "SELECT period,state FROM public.finance_governance_period_guard WHERE period='2027-04'",
    );
    const events = await pool.query(
      "SELECT id FROM public.ops_idempotency_request WHERE principal_id='finance-period:2027-04' AND operation='TICKET_STATUS'",
    );
    console.log(
      `S5_SERVICE guard_rows=${guards.rows.length} guard_state=${guards.rows[0]?.state} audit_rows=${events.rows.length}`,
    );
    expect(guards.rows.length).toBe(1);
    expect(guards.rows[0].state).toBe('LOCKED');
    expect(events.rows.length).toBe(1);
  });
});
