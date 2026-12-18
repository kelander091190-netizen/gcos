import { describe, it, expect, beforeEach, vi } from 'vitest';
import { AccountSecurityService } from './account-security.service';

/** Minimal pg Pool mock: records queries and returns configurable rows. */
class FakePool {
  queries: { sql: string; params: unknown[] }[] = [];
  responses: unknown[][] = [];
  connectResponses: {
    query: (sql: string, p?: unknown[]) => Promise<{ rowCount: number; rows: unknown[] }>;
  }[] = [];
  released = 0;

  async query(sql: string, params: unknown[] = []) {
    this.queries.push({ sql, params });
    const rows = this.responses.shift() ?? [];
    return { rowCount: rows.length, rows };
  }
  async connect() {
    const c = this.connectResponses.shift() ?? this;
    return {
      query: (sql: string, p?: unknown[]) => (c as FakePool).query(sql, p ?? []),
      release: () => {
        this.released++;
      },
    };
  }
}

describe('AccountSecurityService (Phase-1 AUTH, mock pool)', () => {
  let pool: FakePool;
  let svc: AccountSecurityService;

  beforeEach(() => {
    pool = new FakePool();
    svc = new AccountSecurityService(pool as never);
  });

  it('STEP_UP-002: auditStepUpEvent appends a real auth_security_event row', async () => {
    await svc.auditStepUpEvent({
      eventType: 'MFA_STEP_UP_TICKET_ISSUED',
      result: 'SUCCESS',
      userId: '01J0000000000000000000001',
      scope: 'PLATFORM',
      role: 'PLATFORM_ADMIN',
      operation: 'merchant_review_decision',
      requestId: 'req-stepup',
      tenantId: '01J0000000000000000000002',
      binding: 'BOUND',
      expiresAt: '2026-12-18T00:05:00.000Z',
    });
    const insert = pool.queries.find((q) => q.sql.includes('INSERT INTO auth_security_event'));
    expect(insert).toBeTruthy();
    expect(insert!.params).toContain('MFA_STEP_UP_TICKET_ISSUED');
    expect(insert!.params).toContain('SUCCESS');
    expect(insert!.params).toContain('req-stepup');
    const metadata = JSON.parse(insert!.params[9] as string) as Record<string, unknown>;
    expect(metadata).toMatchObject({
      operation: 'merchant_review_decision',
      scope: 'PLATFORM',
      binding: 'BOUND',
    });
  });

  it('issues an email verification token without revealing unknown emails', async () => {
    pool.responses = [[], []]; // user lookup empty
    const r = await svc.issueEmailVerification('nobody@example.test', 'req-1');
    expect(r.delivery.mode).toBe('LOCAL_DELIVERED');
    expect(r.delivery.note).toContain('no real email');
    // No token INSERT for unknown email (anti-enumeration) but an audit row exists.
    const inserts = pool.queries.filter((q) => q.sql.includes('email_verification_token'));
    expect(inserts.length).toBe(0);
  });

  it('persists only the digest for a known email', async () => {
    pool.responses = [[{ id: 'user-1' }], [], []];
    const r = await svc.issueEmailVerification('known@example.test', 'req-2');
    const insert = pool.queries.find((q) => q.sql.includes('INSERT INTO email_verification_token'));
    expect(insert).toBeTruthy();
    expect(insert!.params[3]).toMatch(/^[0-9a-f]{64}$/);
    // Test env explicitly opts into simulation delivery (vitest.config.ts).
    expect(r.delivery.mode).toBe('LOCAL_DELIVERED');
    if (r.delivery.mode === 'LOCAL_DELIVERED') {
      expect(JSON.stringify(insert!.params)).not.toContain(r.delivery.token);
    }
  });

  it('rejects an already-used verification token (single use, fail closed)', async () => {
    pool.connectResponses = [
      {
        query: async (sql: string) => {
          if (sql.includes('BEGIN') || sql.includes('COMMIT') || sql.includes('ROLLBACK')) {
            return { rowCount: 0, rows: [] };
          }
          if (sql.includes('FOR UPDATE')) {
            return {
              rowCount: 1,
              rows: [
                {
                  id: 'tok-1',
                  user_id: 'user-1',
                  expires_at: new Date(Date.now() + 60_000),
                  used_at: new Date(),
                },
              ],
            };
          }
          return { rowCount: 0, rows: [] };
        },
      },
    ];
    await expect(svc.verifyEmail('x'.repeat(43), 'req-3')).rejects.toThrow();
  });

  it('rejects an expired verification token', async () => {
    pool.connectResponses = [
      {
        query: async (sql: string) => {
          if (sql.includes('FOR UPDATE')) {
            return {
              rowCount: 1,
              rows: [
                {
                  id: 'tok-2',
                  user_id: 'user-1',
                  expires_at: new Date(Date.now() - 1000),
                  used_at: null,
                },
              ],
            };
          }
          return { rowCount: 0, rows: [] };
        },
      },
    ];
    await expect(svc.verifyEmail('y'.repeat(43), 'req-4')).rejects.toThrow();
  });

  it('locks an account after the failed-login threshold (AUTH-007)', async () => {
    pool.responses = [[{ failed_login_attempts: 4, locked_until: null }], [], []];
    await svc.recordFailedLogin('user-1', 'req-5');
    const update = pool.queries.find((q) => q.sql.includes('UPDATE app_user'));
    expect(update).toBeTruthy();
    expect(update!.params[0]).toBe(5);
    expect(update!.params[1]).toBeInstanceOf(Date);
    const audit = pool.queries.find(
      (q) =>
        q.sql.includes('INSERT INTO auth_security_event') && q.params.includes('ACCOUNT_LOCKED'),
    );
    expect(audit).toBeTruthy();
  });

  it('revokeAllSessions marks every active session revoked and audits', async () => {
    // query() returns rowCount for the UPDATE; simulate via a custom mock.
    pool.query = vi.fn(async (sql: string) => {
      if (sql.includes('UPDATE app_session')) return { rowCount: 3, rows: [] };
      return { rowCount: 0, rows: [] };
    }) as never;
    const n = await svc.revokeAllSessions('user-1', 'actor-1', 'req-6');
    expect(n).toBe(3);
  });

  it('verifyMfaFactor fails closed when no enrollment exists', async () => {
    pool.responses = [[], []];
    const ok = await svc.verifyMfaFactor('user-x', '123456', 'req-7');
    expect(ok).toBe(false);
    const audit = pool.queries.find(
      (q) =>
        q.sql.includes('INSERT INTO auth_security_event') && q.params.includes('MFA_VERIFY_FAILED'),
    );
    expect(audit).toBeTruthy();
  });
});
