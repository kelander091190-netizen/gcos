import { describe, expect, it } from 'vitest';
import { hashToken } from '../auth/crypto';
import { BUYER_SESSION_TTL_MS } from './buyer.constants';
import { BuyerDomainError } from './buyer.errors';
import { makeBuyerFakePool } from './buyer-test-utils';
import { BuyerSessionService } from './buyer-session.service';

function sessionRow(overrides: Record<string, unknown> = {}) {
  return {
    id: '01J00000000000000000000000',
    buyer_ref: 'guest_01J00000000000000000000001',
    app_user_id: null,
    email: null,
    email_verified_at: null,
    risk_state: 'active',
    expires_at: new Date(Date.now() + BUYER_SESSION_TTL_MS),
    revoked_at: null,
    csrf_hash: 'a'.repeat(64),
    ...overrides,
  };
}

function serviceWith(
  handler: (call: { sql: string; params: unknown[]; client: boolean }) => {
    rows: unknown[];
    rowCount?: number;
  },
) {
  const fake = makeBuyerFakePool(handler);
  return { service: new BuyerSessionService(fake.pool), fake };
}

describe('BuyerSessionService', () => {
  it('creates a session with hashed token/CSRF and a server-derived buyer_ref', async () => {
    const { service, fake } = serviceWith((call) => {
      if (call.sql.includes('INSERT INTO buyer_session')) return { rows: [], rowCount: 1 };
      if (call.sql.includes('INSERT INTO buyer_audit_log')) return { rows: [], rowCount: 1 };
      return { rows: [], rowCount: 0 };
    });
    const issued = await service.createSession({ email: '  BUYER@Example.COM ' });
    const insert = fake.calls.find((call) => call.sql.includes('INSERT INTO buyer_session'))!;
    const params = insert.params as unknown[];
    expect(issued.buyerRef).toMatch(/^guest_[0-9A-HJKMNP-TV-Z]{26}$/);
    expect(params[1]).toBe(hashToken(issued.token));
    expect(params[2]).toBe(hashToken(issued.csrfToken));
    expect(params[4]).toBe('buyer@example.com');
    expect(JSON.stringify(params)).not.toContain(issued.token);
    expect(JSON.stringify(params)).not.toContain(issued.csrfToken);
    expect(issued.expiresAt.getTime() - Date.now()).toBeLessThanOrEqual(BUYER_SESSION_TTL_MS);
  });

  it('resolves an active session and only refreshes last_seen_at', async () => {
    const row = sessionRow();
    const { service, fake } = serviceWith((call) => {
      if (call.sql.includes('UPDATE buyer_session')) return { rows: [row], rowCount: 1 };
      return { rows: [], rowCount: 0 };
    });
    const token = 't'.repeat(43);
    const context = await service.resolveSession(token);
    const update = fake.calls.find((call) => call.sql.includes('UPDATE buyer_session'))!;
    expect(update.params[0]).toBe(hashToken(token));
    expect(update.sql).not.toMatch(/expires_at\s*=/);
    expect(context).toMatchObject({
      buyerSessionId: row.id,
      buyerRef: row.buyer_ref,
      appUserId: null,
      emailVerified: false,
      riskState: 'active',
      csrfHash: row.csrf_hash,
    });
  });

  it('rejects malformed credentials before touching storage', async () => {
    const { service, fake } = serviceWith(() => ({ rows: [], rowCount: 0 }));
    await expect(service.resolveSession('short')).rejects.toMatchObject({
      code: 'BUYER_SESSION_INVALID',
    });
    expect(fake.calls).toHaveLength(0);
  });

  it.each([
    ['revoked', sessionRow({ revoked_at: new Date() }), 'BUYER_SESSION_REVOKED'],
    ['expired', sessionRow({ expires_at: new Date(Date.now() - 1000) }), 'BUYER_SESSION_EXPIRED'],
    ['risk', sessionRow({ risk_state: 'review' }), 'BUYER_RISK_BLOCKED'],
    ['missing', null, 'BUYER_SESSION_INVALID'],
  ])('classifies %s sessions fail-closed', async (_name, row, code) => {
    const { service } = serviceWith((call) => {
      if (call.sql.includes('UPDATE buyer_session')) return { rows: [], rowCount: 0 };
      return { rows: row ? [row] : [], rowCount: row ? 1 : 0 };
    });
    await expect(service.resolveSession('t'.repeat(43))).rejects.toMatchObject({ code });
  });

  it('revokes a session terminally without deleting it', async () => {
    const { service, fake } = serviceWith((call) => {
      if (call.sql.includes('UPDATE buyer_session')) return { rows: [], rowCount: 1 };
      if (call.sql.includes('INSERT INTO buyer_audit_log')) return { rows: [], rowCount: 1 };
      return { rows: [], rowCount: 0 };
    });
    await service.revokeSession('session-1', 'LOGOUT', 'guest_x');
    expect(fake.calls.some((call) => call.sql.includes('DELETE'))).toBe(false);
    expect(
      fake.calls.some((call) => (call.params as unknown[]).includes('BUYER_SESSION_REVOKED')),
    ).toBe(true);
  });

  it('rotates with one guarded UPDATE and inherits the original absolute expiry', async () => {
    const row = sessionRow({ expires_at: new Date(Date.now() + BUYER_SESSION_TTL_MS - 60_000) });
    const oldToken = 'o'.repeat(43);
    const { service, fake } = serviceWith((call) => {
      if (call.sql.includes('UPDATE buyer_session') && call.sql.includes('revoked_at = now()')) {
        return { rows: [row], rowCount: 1 };
      }
      if (call.sql.includes('INSERT INTO buyer_session')) return { rows: [], rowCount: 1 };
      if (call.sql.includes('INSERT INTO buyer_audit_log')) return { rows: [], rowCount: 1 };
      return { rows: [], rowCount: 0 };
    });
    const issued = await service.rotateSession(oldToken);
    const consume = fake.calls.find(
      (call) =>
        call.sql.includes('UPDATE buyer_session') && call.sql.includes('revoked_at = now()'),
    )!;
    const insert = fake.calls.find((call) => call.sql.includes('INSERT INTO buyer_session'))!;
    expect(consume.sql).toContain('token_hash = $1');
    expect(consume.sql).toContain('expires_at > now()');
    expect(((insert.params as unknown[])[8] as Date).getTime()).toBe(row.expires_at.getTime());
    expect(issued.expiresAt.getTime()).toBe(row.expires_at.getTime());
    expect(issued.token).not.toBe(oldToken);
    expect(fake.commits).toHaveLength(1);
    expect(fake.rollbacks).toHaveLength(0);
    expect(fake.released).toBe(1);
  });

  it('refuses a concurrent rotation loser after the old token was revoked', async () => {
    const { service, fake } = serviceWith((call) => {
      if (call.sql.includes('UPDATE buyer_session') && call.sql.includes('revoked_at = now()')) {
        return { rows: [], rowCount: 0 };
      }
      if (call.sql.includes('SELECT revoked_at, expires_at, risk_state')) {
        return { rows: [sessionRow({ revoked_at: new Date() })], rowCount: 1 };
      }
      return { rows: [], rowCount: 0 };
    });
    await expect(service.rotateSession('o'.repeat(43))).rejects.toMatchObject({
      code: 'BUYER_SESSION_REVOKED',
    });
    expect(fake.calls.some((call) => call.sql.includes('INSERT INTO buyer_session'))).toBe(false);
    expect(fake.rollbacks).toHaveLength(1);
    expect(fake.commits).toHaveLength(0);
  });

  it('never restores an expired credential through rotation', async () => {
    const { service } = serviceWith((call) => {
      if (call.sql.includes('UPDATE buyer_session') && call.sql.includes('revoked_at = now()')) {
        return { rows: [], rowCount: 0 };
      }
      if (call.sql.includes('SELECT revoked_at, expires_at, risk_state')) {
        return { rows: [sessionRow({ expires_at: new Date(Date.now() - 1000) })], rowCount: 1 };
      }
      return { rows: [], rowCount: 0 };
    });
    await expect(service.rotateSession('o'.repeat(43))).rejects.toMatchObject({
      code: 'BUYER_SESSION_EXPIRED',
    });
  });

  it('binds identity inside the caller transaction without extending expiry', async () => {
    const { service, fake } = serviceWith((call) => {
      if (call.sql.includes('UPDATE buyer_session')) return { rows: [], rowCount: 1 };
      if (call.sql.includes('INSERT INTO buyer_audit_log')) return { rows: [], rowCount: 1 };
      return { rows: [], rowCount: 0 };
    });
    const verifiedAt = new Date();
    await service.bindIdentityOnClient(
      fake.pool,
      'guest_01J00000000000000000000001',
      'user-1',
      verifiedAt,
    );
    const update = fake.calls.find((call) => call.sql.includes('UPDATE buyer_session'))!;
    expect(update.sql).toContain('app_user_id = $2');
    expect(update.sql).not.toMatch(/expires_at\s*=/);
    expect(update.params[1]).toBe('user-1');
  });

  it('lists identity links by authenticated app_user_id only', async () => {
    const { service } = serviceWith(() => ({
      rows: [
        {
          buyer_ref: 'guest_01J00000000000000000000001',
          app_user_id: 'user-1',
          verified_at: new Date('2026-12-01T00:00:00Z'),
          verification_method: 'EMAIL_CODE',
        },
      ],
      rowCount: 1,
    }));
    const links = await service.listIdentityLinks('user-1');
    expect(links).toHaveLength(1);
    expect(links[0].buyerRef).toBe('guest_01J00000000000000000000001');
    expect(links[0].verifiedAt).toBe('2026-12-01T00:00:00.000Z');
  });

  it('exposes an explicit domain error type for fail-closed mapping', () => {
    expect(new BuyerDomainError('BUYER_SESSION_INVALID', 'x').code).toBe('BUYER_SESSION_INVALID');
  });
});
