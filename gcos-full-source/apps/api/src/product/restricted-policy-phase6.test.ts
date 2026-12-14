import { describe, expect, it } from 'vitest';
import { CategoryPolicyService, restrictedPolicyOptionsFromEnv } from './category-policy.service';

class FakePool {
  constructor(private readonly status: string) {}
  async query() {
    return { rows: [{ status: this.status, policy_version: 'v2' }], rowCount: 1 };
  }
}

describe('Phase 6 D-7 restricted policy', () => {
  it('reads review deadline and kill switch from explicit configuration', () => {
    expect(
      restrictedPolicyOptionsFromEnv({
        RESTRICTED_REVIEW_BY: '2026-12-31',
        RESTRICTED_KILL_SWITCH: '1',
      }),
    ).toEqual({
      reviewBy: '2026-12-31',
      killSwitch: true,
    });
    expect(() => restrictedPolicyOptionsFromEnv({ RESTRICTED_KILL_SWITCH: 'yes' })).toThrow();
  });

  it('kill switch blocks new restricted checkout but preserves paid-order fulfillment', async () => {
    const svc = new CategoryPolicyService(new FakePool('restricted') as never, {
      reviewBy: null,
      killSwitch: true,
    });
    await expect(svc.check('supplements', 'checkout', 'r1')).rejects.toThrow();
    const paid = await svc.check('supplements', 'fulfill', 'r2', {
      paidAt: '2026-12-01T00:00:00.000Z',
      policyVersionAtOrder: 'v2',
    });
    expect(paid.status).toBe('restricted');
    expect(paid.restrictedAllowed).toBe(true);
  });

  it('review deadline blocks new restricted transactions when passed', async () => {
    const svc = new CategoryPolicyService(new FakePool('restricted') as never, {
      reviewBy: '2026-01-01',
      killSwitch: false,
    });
    await expect(svc.check('supplements', 'quote', 'r3')).rejects.toThrow();
    await expect(svc.check('supplements', 'public', 'r4')).rejects.toThrow();
  });

  it('still allows existing restricted listing when no kill switch or deadline applies', async () => {
    const svc = new CategoryPolicyService(new FakePool('restricted') as never, {
      reviewBy: null,
      killSwitch: false,
    });
    const result = await svc.check('supplements', 'checkout', 'r5');
    expect(result.decisionId).toBe('D-7');
    expect(result.restrictedAllowed).toBe(true);
  });
});
