import { describe, it, expect, beforeEach } from 'vitest';
import { OnboardingService } from './onboarding.service';
import { CategoryPolicyService } from '../product/category-policy.service';

class FakePool {
  queries: { sql: string; params: unknown[] }[] = [];
  responses: { rowCount: number; rows: unknown[] }[] = [];
  async query(sql: string, params: unknown[] = []) {
    this.queries.push({ sql, params });
    // BEGIN/COMMIT/SET LOCAL are transaction plumbing — never consume fixtures.
    if (/^(BEGIN|COMMIT|ROLLBACK|SET LOCAL|RESET)/.test(sql.trim()) || sql.includes('set_config')) {
      return { rowCount: 0, rows: [] };
    }
    return this.responses.shift() ?? { rowCount: 0, rows: [] };
  }
  async connect() {
    return {
      query: (sql: string, params?: unknown[]) => this.query(sql, params ?? []),
      release: () => undefined,
    };
  }
}

/** Stateful double for the multi-step ONB-005 appeal → recheck → decision flow. */
class FlowPool {
  status = 'draft';
  version = 1;
  events: { from: string; to: string; actor: string; evidence: string | null }[] = [];

  async query(sql: string, params: unknown[] = []) {
    const s = sql.trim();
    if (/^(BEGIN|COMMIT|ROLLBACK|SET LOCAL|RESET)/.test(s) || s.includes('set_config')) {
      return { rowCount: 0, rows: [] };
    }
    if (s.includes('SELECT status, version FROM merchant_onboarding WHERE tenant_id')) {
      return { rowCount: 1, rows: [{ status: this.status, version: this.version }] };
    }
    if (s.includes('SELECT version FROM merchant_onboarding WHERE tenant_id')) {
      return { rowCount: 1, rows: [{ version: this.version }] };
    }
    if (
      s.includes('SELECT actor_id::text AS actor_id FROM merchant_onboarding_event') &&
      s.includes("to_status='rejected'")
    ) {
      const rejection = [...this.events].reverse().find((e) => e.to === 'rejected');
      return rejection
        ? { rowCount: 1, rows: [{ actor_id: rejection.actor }] }
        : { rowCount: 0, rows: [] };
    }
    if (s.startsWith('UPDATE merchant_onboarding SET status=')) {
      const inlineAppeal = s.includes("status='appeal'");
      const inlineRecheck = s.includes("status='recheck'");
      const inlineSubmitted = s.includes("status='submitted'");
      this.status = inlineAppeal
        ? 'appeal'
        : inlineRecheck
          ? 'recheck'
          : inlineSubmitted
            ? 'submitted'
            : String(params[1]);
      this.version = Number(
        inlineAppeal || inlineRecheck ? params[1] : inlineSubmitted ? params[3] : params[2],
      );
      return { rowCount: 1, rows: [] };
    }
    if (s.includes('INSERT INTO merchant_onboarding_event')) {
      let event: { from: string; to: string; actor: string; evidence: string | null };
      if (s.includes("'rejected','appeal'")) {
        event = {
          from: 'rejected',
          to: 'appeal',
          actor: String(params[2]),
          evidence: (params[4] as string | null | undefined) ?? null,
        };
      } else if (s.includes("'recheck'")) {
        event = {
          from: String(params[2]),
          to: 'recheck',
          actor: String(params[3]),
          evidence: (params[5] as string | null | undefined) ?? null,
        };
      } else {
        event = {
          from: String(params[2]),
          to: String(params[3]),
          actor: String(params[4]),
          evidence: (params[6] as string | null | undefined) ?? null,
        };
      }
      this.events.push(event);
      return { rowCount: 1, rows: [] };
    }
    return { rowCount: 0, rows: [] };
  }

  async connect() {
    return {
      query: (sql: string, params?: unknown[]) => this.query(sql, params ?? []),
      release: () => undefined,
    };
  }
}

describe('OnboardingService (Phase-1 ONB, mock pool)', () => {
  let pool: FakePool;
  let policyPool: FakePool;
  let categoryPolicy: CategoryPolicyService;
  let svc: OnboardingService;

  beforeEach(() => {
    pool = new FakePool();
    policyPool = new FakePool();
    categoryPolicy = new CategoryPolicyService(policyPool as never, {});
    svc = new OnboardingService(pool as never, categoryPolicy);
  });

  it('ONB-001 rejects submission without legalName and countryCode', async () => {
    await expect(
      svc.submit({
        userId: '01H00000000000000000000001',
        tenantId: '01H00000000000000000000000',
        legalName: '',
        countryCode: '',
      }),
    ).rejects.toThrow();
  });

  it('ONB-002 review requires a non-empty reason', async () => {
    await expect(
      svc.review({
        actorId: '01H00000000000000000000002',
        tenantId: '01H00000000000000000000000',
        toStatus: 'approved',
        reason: '  ',
      }),
    ).rejects.toThrow();
  });

  it('ONB-002 review rejects unknown status', async () => {
    await expect(
      svc.review({
        actorId: '01H00000000000000000000002',
        tenantId: '01H00000000000000000000000',
        toStatus: 'bogus',
        reason: 'x',
      }),
    ).rejects.toThrow();
  });

  it('ONB-003 capability gate FAILS CLOSED with no onboarding/provider records', async () => {
    pool.responses = [
      { rowCount: 0, rows: [] },
      { rowCount: 0, rows: [] },
    ];
    const gate = await svc.assertCommercialCapability(
      '01H00000000000000000000000',
      '01H00000000000000000000001',
    );
    expect(gate.allowed).toBe(false);
    expect(gate.gcosStatus).toBe('draft');
    expect(gate.providerStatus).toBe('not_started');
  });

  it('ONB-003 capability gate still fails when ONLY gcos approved (no provider enabled)', async () => {
    pool.responses = [
      { rowCount: 1, rows: [{ status: 'approved' }] },
      { rowCount: 1, rows: [{ status: 'in_progress' }] },
    ];
    const gate = await svc.assertCommercialCapability(
      '01H00000000000000000000000',
      '01H00000000000000000000001',
    );
    expect(gate.allowed).toBe(false);
  });

  it('ONB-003 capability gate allows only when BOTH approved and enabled', async () => {
    pool.responses = [
      { rowCount: 1, rows: [{ status: 'approved' }] },
      { rowCount: 1, rows: [{ status: 'enabled' }] },
    ];
    const gate = await svc.assertCommercialCapability(
      '01H00000000000000000000000',
      '01H00000000000000000000001',
    );
    expect(gate.allowed).toBe(true);
  });

  it('ONB-004 unknown category fails closed for publish and checkout', async () => {
    policyPool.responses = [
      { rowCount: 0, rows: [] },
      { rowCount: 0, rows: [] },
    ];
    await expect(svc.assertCategoryAllowed('unknown-cat', 'publish')).rejects.toThrow();
    await expect(svc.assertCategoryAllowed('unknown-cat', 'checkout')).rejects.toThrow();
  });

  it('ONB-004 prohibited category never allowed', async () => {
    policyPool.responses = [{ rowCount: 1, rows: [{ status: 'prohibited', policy_version: 'v1' }] }];
    await expect(svc.assertCategoryAllowed('weapons', 'publish')).rejects.toThrow();
  });

  it('ONB-004 allowed category permits publish and checkout with policy version', async () => {
    policyPool.responses = [
      { rowCount: 1, rows: [{ status: 'allowed', policy_version: 'P26-DEFAULT-1' }] },
      { rowCount: 1, rows: [{ status: 'allowed', policy_version: 'P26-DEFAULT-1' }] },
    ];
    const publish = await svc.assertCategoryAllowed('digital', 'publish');
    const checkout = await svc.assertCategoryAllowed('digital', 'checkout');
    expect(publish).toMatchObject({ allowed: true, status: 'allowed', policyVersion: 'P26-DEFAULT-1' });
    expect(checkout.allowed).toBe(true);
  });

  it('ONB-004 restricted category permits checkout but never publish', async () => {
    policyPool.responses = [
      { rowCount: 1, rows: [{ status: 'restricted', policy_version: 'v2' }] },
      { rowCount: 1, rows: [{ status: 'restricted', policy_version: 'v2' }] },
    ];
    const checkout = await svc.assertCategoryAllowed('restricted', 'checkout');
    expect(checkout).toMatchObject({ allowed: true, status: 'restricted' });
    await expect(svc.assertCategoryAllowed('restricted', 'publish')).rejects.toThrow();
  });

  it('ONB-004 review_required category fails closed for both operations', async () => {
    policyPool.responses = [
      { rowCount: 1, rows: [{ status: 'review_required', policy_version: 'v1' }] },
      { rowCount: 1, rows: [{ status: 'review_required', policy_version: 'v1' }] },
    ];
    await expect(svc.assertCategoryAllowed('physical', 'publish')).rejects.toThrow();
    await expect(svc.assertCategoryAllowed('physical', 'checkout')).rejects.toThrow();
  });

  it('ONB-004 submit records an allowed-category admission decision as evidence', async () => {
    policyPool.responses = [
      { rowCount: 1, rows: [{ status: 'allowed', policy_version: 'P26-DEFAULT-1' }] },
    ];
    pool.responses = [
      { rowCount: 1, rows: [{ status: 'draft', version: 1 }] },
      { rowCount: 1, rows: [] },
      { rowCount: 1, rows: [] },
    ];
    const result = await svc.submit({
      userId: '01H00000000000000000000001',
      tenantId: '01H00000000000000000000000',
      legalName: 'Legal Co',
      countryCode: 'HK',
      categoryCode: 'digital-art',
      requestId: 'req-onb-004-allowed',
    });
    expect(result.status).toBe('submitted');
    expect(result.admissionPolicy).toMatchObject({
      decision: 'admitted',
      policyStatus: 'allowed',
      policyVersion: 'P26-DEFAULT-1',
      decisionId: 'D-7',
      category: 'digital-art',
    });
    expect(policyPool.queries[0].params).toEqual(['digital-art']);
    const event = pool.queries.find((q) => q.sql.includes('INSERT INTO merchant_onboarding_event'));
    expect(String(event?.params[5])).toContain('"decision":"admitted"');
  });

  it('ONB-004 submit maps a restricted category to review_required (audit-tracked)', async () => {
    policyPool.responses = [{ rowCount: 1, rows: [{ status: 'restricted', policy_version: 'v2' }] }];
    pool.responses = [
      { rowCount: 1, rows: [{ status: 'draft', version: 1 }] },
      { rowCount: 1, rows: [] },
      { rowCount: 1, rows: [] },
    ];
    const result = await svc.submit({
      userId: '01H00000000000000000000001',
      tenantId: '01H00000000000000000000000',
      legalName: 'Legal Co',
      countryCode: 'HK',
      categoryCode: 'supplements',
    });
    expect(result.admissionPolicy.decision).toBe('review_required');
    expect(result.admissionPolicy.policyStatus).toBe('restricted');
    const event = pool.queries.find((q) => q.sql.includes('INSERT INTO merchant_onboarding_event'));
    expect(String(event?.params[5])).toContain('"decision":"review_required"');
  });

  it('ONB-004 submit fails closed and audits a denied category without changing state', async () => {
    policyPool.responses = [{ rowCount: 1, rows: [{ status: 'prohibited', policy_version: 'v1' }] }];
    pool.responses = [
      { rowCount: 1, rows: [{ status: 'draft', version: 1 }] },
      { rowCount: 1, rows: [] },
    ];
    await expect(
      svc.submit({
        userId: '01H00000000000000000000001',
        tenantId: '01H00000000000000000000000',
        legalName: 'Legal Co',
        countryCode: 'HK',
        categoryCode: 'weapons',
      }),
    ).rejects.toThrow();
    expect(pool.queries.some((q) => q.sql.includes('UPDATE merchant_onboarding SET'))).toBe(false);
    const event = pool.queries.find((q) => q.sql.includes('INSERT INTO merchant_onboarding_event'));
    expect(String(event?.params[5])).toContain('"decision":"denied"');
  });

  it('ONB-004 submit fails closed and audits a missing category (UI bypass)', async () => {
    pool.responses = [
      { rowCount: 1, rows: [{ status: 'draft', version: 1 }] },
      { rowCount: 1, rows: [] },
    ];
    await expect(
      svc.submit({
        userId: '01H00000000000000000000001',
        tenantId: '01H00000000000000000000000',
        legalName: 'Legal Co',
        countryCode: 'HK',
      }),
    ).rejects.toThrow();
    expect(policyPool.queries).toHaveLength(0);
    const event = pool.queries.find((q) => q.sql.includes('INSERT INTO merchant_onboarding_event'));
    expect(String(event?.params[5])).toContain('"decision":"denied"');
  });

  it('ONB-005 appeal forbids self-review using server-derived original reviewer', async () => {
    // The latest rejection was decided by the SAME actor now appealing.
    pool.responses = [
      { rowCount: 1, rows: [{ actor_id: '01H00000000000000000000001' }] },
    ];
    await expect(
      svc.appeal({
        tenantId: '01H00000000000000000000000',
        actorId: '01H00000000000000000000001',
        reason: 'new evidence',
      }),
    ).rejects.toThrow();
  });

  it('ONB-005 appeal with a different (session-derived) reviewer proceeds', async () => {
    // First query resolves the original rejection reviewer from the event log;
    // second query reads the current onboarding version.
    pool.responses = [
      { rowCount: 1, rows: [{ actor_id: '01H00000000000000000000009' }] },
      { rowCount: 1, rows: [{ version: 3 }] },
    ];
    const r = await svc.appeal({
      tenantId: '01H00000000000000000000000',
      actorId: '01H00000000000000000000001',
      reason: 'new evidence',
    });
    expect(r.status).toBe('appeal');
    expect(r.version).toBe(4);
  });

  it('ONB-005 appeal fails closed when no rejection decision is recorded', async () => {
    pool.responses = [{ rowCount: 0, rows: [] }];
    await expect(
      svc.appeal({
        tenantId: '01H00000000000000000000000',
        actorId: '01H00000000000000000000001',
        reason: 'new evidence',
      }),
    ).rejects.toThrow();
  });

  it('ONB-005 recheck rejects the original rejection reviewer', async () => {
    pool.responses = [
      { rowCount: 1, rows: [{ status: 'appeal', version: 3 }] },
      { rowCount: 1, rows: [{ actor_id: '01H00000000000000000000009' }] },
    ];
    await expect(
      svc.recheck({
        tenantId: '01H00000000000000000000000',
        actorId: '01H00000000000000000000009',
        reason: 'recheck evidence',
      }),
    ).rejects.toThrow();
  });

  it('ONB-005 recheck only accepts an appealed onboarding', async () => {
    pool.responses = [{ rowCount: 1, rows: [{ status: 'submitted', version: 1 }] }];
    await expect(
      svc.recheck({
        tenantId: '01H00000000000000000000000',
        actorId: '01H00000000000000000000002',
        reason: 'recheck evidence',
      }),
    ).rejects.toThrow();
  });

  it('ONB-005 review cannot approve an appeal without the recheck step', async () => {
    pool.responses = [{ rowCount: 1, rows: [{ status: 'appeal', version: 3 }] }];
    await expect(
      svc.review({
        actorId: '01H00000000000000000000002',
        tenantId: '01H00000000000000000000000',
        toStatus: 'approved',
        reason: 'skip recheck',
      }),
    ).rejects.toThrow();
  });

  it('ONB-005 appeal → recheck → approved is a complete auditable flow', async () => {
    const flow = new FlowPool();
    const flowSvc = new OnboardingService(flow as never, new CategoryPolicyService(new FakePool() as never, {}));
    const tenantId = '01H00000000000000000000000';
    const reviewer = '01H00000000000000000000009';
    const appellant = '01H00000000000000000000002';
    const rechecker = '01H00000000000000000000003';

    await flowSvc.review({
      actorId: reviewer,
      tenantId,
      toStatus: 'rejected',
      reason: 'insufficient evidence',
    });
    await flowSvc.appeal({ tenantId, actorId: appellant, reason: 'new evidence submitted' });
    await flowSvc.recheck({
      tenantId,
      actorId: rechecker,
      reason: 'rechecked new evidence',
      evidenceRef: 'appeal:case-1',
    });
    await flowSvc.review({
      actorId: rechecker,
      tenantId,
      toStatus: 'approved',
      reason: 'evidence verified',
    });

    expect(flow.status).toBe('approved');
    expect(flow.version).toBe(5);
    expect(flow.events.map((e) => e.to)).toEqual(['rejected', 'appeal', 'recheck', 'approved']);
    expect(flow.events[2]).toMatchObject({ from: 'appeal', to: 'recheck', actor: rechecker });
    expect(flow.events[3]).toMatchObject({ from: 'recheck', to: 'approved' });
  });

  it('ONB-001 getSubmission links form fields to the latest platform review state', async () => {
    // 1st fixture: merchant_onboarding row; 2nd: latest non-self review event.
    pool.responses = [
      {
        rowCount: 1,
        rows: [
          {
            status: 'more_info',
            version: 4,
            legal_name: 'Legal Co',
            business_type: 'SERVICE',
            country_code: 'HK',
            public_profile: { website: 'https://example.test' },
            submitted_at: new Date('2026-01-01T00:00:00Z'),
            updated_at: new Date('2026-01-02T00:00:00Z'),
          },
        ],
      },
      {
        rowCount: 1,
        rows: [
          {
            to_status: 'more_info',
            reason: 'supplement address',
            actor_id: '01H00000000000000000000009',
            created_at: new Date('2026-01-02T00:00:00Z'),
          },
        ],
      },
    ];
    const view = await svc.getSubmission(
      '01H00000000000000000000000',
      '01H00000000000000000000001',
    );
    expect(view.status).toBe('more_info');
    expect(view.legal_name).toBe('Legal Co');
    expect(view.public_profile).toEqual({ website: 'https://example.test' });
    expect(view.latest_review).toMatchObject({ to_status: 'more_info', reason: 'supplement address' });
  });

  it('ONB-001 getSubmission returns a safe draft when no record exists', async () => {
    pool.responses = [{ rowCount: 0, rows: [] }];
    const view = await svc.getSubmission(
      '01H00000000000000000000000',
      '01H00000000000000000000001',
    );
    expect(view.status).toBe('draft');
    expect(view.version).toBe(0);
    expect(view.latest_review).toBeNull();
  });
});
