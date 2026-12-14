import { describe, it, expect, beforeEach } from 'vitest';
import { OnboardingService } from './onboarding.service';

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

describe('OnboardingService (Phase-1 ONB, mock pool)', () => {
  let pool: FakePool;
  let svc: OnboardingService;

  beforeEach(() => {
    pool = new FakePool();
    svc = new OnboardingService(pool as never);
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
    pool.responses = [
      { rowCount: 0, rows: [] },
      { rowCount: 0, rows: [] },
    ];
    await expect(svc.assertCategoryAllowed('unknown-cat', 'publish')).rejects.toThrow();
    await expect(svc.assertCategoryAllowed('unknown-cat', 'checkout')).rejects.toThrow();
  });

  it('ONB-004 prohibited category never allowed', async () => {
    pool.responses = [{ rowCount: 1, rows: [{ status: 'prohibited', policy_version: 'v1' }] }];
    await expect(svc.assertCategoryAllowed('weapons', 'publish')).rejects.toThrow();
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
});
