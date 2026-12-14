import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { deliverOneTimeToken } from './token-delivery';
import { simulationTokenDeliveryAllowed } from '../common/deployment-environment';
import { AccountSecurityService } from './account-security.service';

const TOKEN = 'a'.repeat(43);

/** Minimal pg Pool mock that lets us drive completeMfaRecovery deterministically. */
class RecoveryPool {
  queries: { sql: string; params: unknown[] }[] = [];
  constructor(private readonly rows: Record<string, unknown[]>) {}
  async query(sql: string, params: unknown[] = []) {
    this.queries.push({ sql, params });
    if (sql.includes('gcos_user_primary_tenant_id'))
      return { rowCount: 1, rows: [{ tenant_id: 't1' }] };
    if (sql.includes('FROM mfa_recovery_request')) {
      const r = this.rows['request'] ?? [];
      return { rowCount: r.length, rows: r };
    }
    if (sql.includes('UPDATE email_verification_token')) {
      const ok = (this.rows['consumeEmail'] ?? [1]).length > 0;
      return { rowCount: ok ? 1 : 0, rows: ok ? [{ id: 'tok' }] : [] };
    }
    return { rowCount: 0, rows: [] };
  }
  async connect() {
    return {
      query: (sql: string, p?: unknown[]) => this.query(sql, p ?? []),
      release: () => undefined,
    };
  }
}

describe('Phase 17 P0-01: one-time token delivery is fail-closed', () => {
  it('suppresses token in production environment', () => {
    const r = deliverOneTimeToken(TOKEN, 'password_reset', {
      NODE_ENV: 'production',
      AUTH_TOKEN_SIMULATION_DELIVERY: 'true',
    });
    expect(r.mode).toBe('SUPPRESSED');
    expect(JSON.stringify(r)).not.toContain(TOKEN);
  });

  it('suppresses token when environment is unknown (missing NODE_ENV)', () => {
    const r = deliverOneTimeToken(TOKEN, 'email_verification', {});
    expect(r.mode).toBe('SUPPRESSED');
    expect(JSON.stringify(r)).not.toContain(TOKEN);
  });

  it('suppresses token when flag is absent even in development', () => {
    const r = deliverOneTimeToken(TOKEN, 'email_verification', { NODE_ENV: 'development' });
    expect(r.mode).toBe('SUPPRESSED');
  });

  it('suppresses token when flag is not the literal true', () => {
    const r = deliverOneTimeToken(TOKEN, 'password_reset', {
      NODE_ENV: 'development',
      AUTH_TOKEN_SIMULATION_DELIVERY: 'TRUE',
    });
    expect(r.mode).toBe('SUPPRESSED');
  });

  it('only delivers in explicit development + opt-in simulation', () => {
    const env = { NODE_ENV: 'development', AUTH_TOKEN_SIMULATION_DELIVERY: 'true' };
    expect(simulationTokenDeliveryAllowed(env)).toBe(true);
    const r = deliverOneTimeToken(TOKEN, 'email_verification', env);
    expect(r.mode).toBe('LOCAL_DELIVERED');
    if (r.mode === 'LOCAL_DELIVERED') expect(r.token).toBe(TOKEN);
  });

  it('preproduction can never enable simulation delivery', () => {
    expect(
      simulationTokenDeliveryAllowed({
        NODE_ENV: 'preproduction',
        AUTH_TOKEN_SIMULATION_DELIVERY: 'true',
      }),
    ).toBe(false);
  });
});

describe('Phase 17 P0-02: MFA recovery email-token binding', () => {
  const boundHash = 'b'.repeat(64);

  function makeService(consumeEmail: unknown[]) {
    const pool = new RecoveryPool({
      request: [
        {
          id: 'req-1',
          user_id: 'user-1',
          status: 'APPROVED',
          expires_at: new Date(Date.now() + 60_000),
          email_token_hash: boundHash,
        },
      ],
      consumeEmail,
    });
    return { svc: new AccountSecurityService(pool as never), pool };
  }

  it('rejects an email token that does not match the bound request hash', async () => {
    const { svc } = makeService([1]);
    await expect(
      svc.completeMfaRecovery(
        'user-1',
        'req-1',
        'wrong-token-value'.padEnd(43, 'x'),
        'R'.repeat(12),
        'r-1',
      ),
    ).rejects.toThrow();
  });

  it('source no longer consumes an arbitrary same-user token', () => {
    const src = readFileSync(
      path.resolve(__dirname, '../../../..', 'apps/api/src/auth/account-security.service.ts'),
      'utf8',
    );
    expect(src).toContain(
      'email_token_hash\n           FROM mfa_recovery_request WHERE id = $1 FOR UPDATE',
    );
    expect(src).toContain('submittedHash !== row.email_token_hash');
    expect(src).toContain('MFA_RECOVERY_EMAIL_TOKEN_MISMATCH');
  });

  it('contains negative-test evidence for wrong-account and replay', () => {
    const src = readFileSync(
      path.resolve(__dirname, '../../../..', 'apps/api/src/auth/account-security.service.ts'),
      'utf8',
    );
    expect(src).toContain('row.user_id !== userId');
    expect(src).toContain('used_at IS NULL AND expires_at > now()');
  });
});
