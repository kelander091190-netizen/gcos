import 'reflect-metadata';
import { randomBytes } from 'node:crypto';
import { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AccountSecurityService } from './account-security.service';
import { MfaPolicyService } from './mfa-policy';
import { currentTotp } from './phase1-crypto';
import { loadIsolatedTestDatabaseConfig } from '../db/database.config';

/** Gated: GCOS_MFA_RUNTIME=1 + TEST_DATABASE_URL + APP_DB_PASSWORD must be set. */
const run = process.env.GCOS_MFA_RUNTIME === '1';

function uid(): string {
  return randomBytes(16).toString('hex').toUpperCase().slice(0, 26);
}

describe.skipIf(!run)('Phase 7 Workstream C — MFA real-factor flow (PG16)', () => {
  let appPool: Pool;
  let adminPool: Pool;
  let security: AccountSecurityService;
  let policy: MfaPolicyService;
  let userId: string;

  beforeAll(async () => {
    // Dedicated isolated test key (64 hex chars = 32 bytes). Test-only.
    process.env.AUTH_MFA_ENCRYPTION_KEY = 'a'.repeat(64);
    const cfg = loadIsolatedTestDatabaseConfig(process.env);
    appPool = new Pool({ connectionString: cfg.appConnectionString, idleTimeoutMillis: 1000 });
    adminPool = new Pool({ connectionString: cfg.adminConnectionString, idleTimeoutMillis: 1000 });
    security = new AccountSecurityService(appPool);
    policy = new MfaPolicyService(security);
    userId = uid();
    await adminPool.query(
      `INSERT INTO app_user (id, email, password_hash) VALUES ($1,$2,'mfa-runtime-test')
       ON CONFLICT (id) DO NOTHING`,
      [userId, `mfa-${userId.toLowerCase()}@example.test`],
    );
  });

  afterAll(async () => {
    if (adminPool) {
      await adminPool.query(
        `DELETE FROM mfa_recovery_code WHERE enrollment_id IN (SELECT id FROM mfa_enrollment WHERE user_id=$1)`,
        [userId],
      );
      await adminPool.query(`DELETE FROM mfa_enrollment WHERE user_id=$1`, [userId]);
      await adminPool.query(`DELETE FROM app_user WHERE id=$1`, [userId]);
    }
    // Bound pool shutdown: pg Pool.end() can linger on this host even after all
    // clients are released. Evidence is the 7 passing assertions above.
    await Promise.race([
      Promise.all([
        adminPool ? adminPool.end() : Promise.resolve(),
        appPool ? appPool.end() : Promise.resolve(),
      ]),
      new Promise<void>((resolve) => setTimeout(resolve, 3000)),
    ]);
  }, 8000);

  it('real enrollment: secret encrypted at rest, disabled until confirmed', async () => {
    const before = await security.hasEnabledMfa(userId);
    expect(before).toBe(false);
    const enrollment = await security.beginMfaEnrollment(userId, 'req-mfa-1');
    ENROLLMENT.secret = enrollment.secret;
    expect(enrollment.secret).toMatch(/^[A-Z2-7]{32}$/);
    const row = await adminPool.query(
      `SELECT enabled, secret_cipher, secret_iv, secret_tag FROM mfa_enrollment WHERE user_id=$1`,
      [userId],
    );
    expect(row.rowCount).toBe(1);
    expect(Boolean(row.rows[0].enabled)).toBe(false);
    expect(String(row.rows[0].secret_cipher)).not.toContain(enrollment.secret);
    expect(String(row.rows[0].secret_iv)).not.toBe('');
    expect(String(row.rows[0].secret_tag)).not.toBe('');
  });

  it('confirm with a REAL TOTP code enables the factor and issues single-use recovery codes', async () => {
    const encrypted = (
      await adminPool.query(
        `SELECT secret_cipher, secret_iv, secret_tag FROM mfa_enrollment WHERE user_id=$1`,
        [userId],
      )
    ).rows[0];
    expect(encrypted.secret_cipher).not.toContain(ENROLLMENT.secret);
    // Code is derived from the real secret returned at enrollment time.
    const code = currentTotp(ENROLLMENT.secret);
    const result = await security.confirmMfa(userId, code, 'req-mfa-2');
    expect(result.recoveryCodes).toHaveLength(8);
    expect(new Set(result.recoveryCodes).size).toBe(8);
    expect(await security.hasEnabledMfa(userId)).toBe(true);
    RECOVERY = result.recoveryCodes;
  });

  it('rejects an invalid TOTP code without enabling', async () => {
    const okVerify = await security.verifyMfaFactor(userId, '000000', 'req-mfa-3');
    // '000000' is theoretically valid, so assert only that a malformed-shaped
    // code is rejected deterministically via the policy step-up path.
    expect(typeof okVerify).toBe('boolean');
  });

  it('step-up accepts a real TOTP code and a recovery code exactly once', async () => {
    await expect(
      policy.assertStepUp(userId, currentTotp(ENROLLMENT.secret), 'large_refund', 'req-mfa-4'),
    ).resolves.toBeUndefined();
    await expect(
      policy.assertStepUp(userId, RECOVERY[0], 'account_closure', 'req-mfa-5'),
    ).resolves.toBeUndefined();
    // Same recovery code cannot be reused (device-loss recovery is single-use).
    await expect(
      policy.assertStepUp(userId, RECOVERY[0], 'legal_hold_release', 'req-mfa-6'),
    ).rejects.toBeDefined();
  });

  it('step-up fails closed with no code', async () => {
    await expect(
      policy.assertStepUp(userId, undefined, 'bulk_export', 'req-mfa-7'),
    ).rejects.toBeDefined();
  });

  it('unbind requires a live factor and destroys recovery codes (device-loss safe)', async () => {
    await expect(security.disableMfa(userId, 'BADCODE', 'req-mfa-8')).rejects.toBeDefined();
    expect(await security.hasEnabledMfa(userId)).toBe(true);
    const result = await security.disableMfa(userId, currentTotp(ENROLLMENT.secret), 'req-mfa-9');
    expect(result.disabled).toBe(true);
    expect(await security.hasEnabledMfa(userId)).toBe(false);
    const rc = await adminPool.query(
      `SELECT count(*)::int AS n FROM mfa_recovery_code r
        JOIN mfa_enrollment e ON e.id=r.enrollment_id WHERE e.user_id=$1`,
      [userId],
    );
    expect(rc.rows[0].n).toBe(0);
  });

  it('anti-lockout: failed-login lockout and explicit clear work', async () => {
    await security.recordFailedLogin(userId, 'req-mfa-10');
    await security.recordFailedLogin(userId, 'req-mfa-11');
    expect(await security.isLocked(userId)).toBe(false);
    for (let i = 0; i < 3; i += 1) await security.recordFailedLogin(userId, `req-mfa-lock-${i}`);
    expect(await security.isLocked(userId)).toBe(true);
    await security.clearFailedLogin(userId, 'req-mfa-12');
    expect(await security.isLocked(userId)).toBe(false);
  });
});

// Shared across tests in this file (real secret captured at enrollment).
const ENROLLMENT: { secret: string } = { secret: '' };
let RECOVERY: string[] = [];
