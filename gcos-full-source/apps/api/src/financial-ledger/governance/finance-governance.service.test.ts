import { describe, expect, it } from 'vitest';
import type { Pool } from 'pg';
import { FinanceGovernanceService } from './finance-governance.service';

const APP = '01J00000000000000000000001';
const REQUESTER = '01J00000000000000000000002';
const REVIEWER = '01J00000000000000000000003';

function fakePool() {
  const events: Array<{ principal: string; resultRef: string }> = [];
  const query = async (sql: string, params: unknown[]) => {
    if (sql.includes('INSERT INTO public.ops_idempotency_request')) {
      events.push({ principal: String(params[1]), resultRef: String(params[4]) });
      return { rows: [], rowCount: 1 };
    }
    const principal = String(params[0]);
    return {
      rows: events
        .filter((event) => event.principal === principal)
        .map((event) => ({ result_ref: event.resultRef })),
      rowCount: 0,
    };
  };
  return { pool: { query } as unknown as Pool, events };
}

describe('Phase 24 C4/C5 finance governance persistence', () => {
  it('records an approval and enforces separation of duties + period lock', async () => {
    const { pool, events } = fakePool();
    const service = new FinanceGovernanceService(pool);

    await service.createApprovalRequest({
      applicationId: APP,
      requestedBy: REQUESTER,
      period: '2026-12',
    });
    expect(events).toHaveLength(1);

    await expect(
      service.decideApproval({
        applicationId: APP,
        reviewerId: REQUESTER,
        action: 'APPROVE',
        reason: 'self review attempt',
      }),
    ).rejects.toBeDefined();
    expect(events).toHaveLength(1);

    const approved = await service.decideApproval({
      applicationId: APP,
      reviewerId: REVIEWER,
      action: 'APPROVE',
      reason: 'isolated approval evidence reviewed',
    });
    expect(approved).toMatchObject({ status: 'APPROVED', reviewer_id: REVIEWER });

    await expect(service.getApproval(APP)).resolves.toMatchObject({ status: 'APPROVED' });

    await service.lockPeriod({ period: '2026-12', target: 'LOCKED', actorId: REVIEWER });
    await expect(service.periodState('2026-12')).resolves.toMatchObject({
      state: 'LOCKED',
      lockedBy: REVIEWER,
    });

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
