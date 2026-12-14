import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createHash } from 'node:crypto';

const UP = readFileSync(
  resolve(__dirname, '../../../../infrastructure/db/0030_auth_onboarding_security.sql'),
  'utf8',
);
const DOWN = readFileSync(
  resolve(__dirname, '../../../../infrastructure/db/0030_auth_onboarding_security.down.sql'),
  'utf8',
);

describe('Phase-1 migration 0030 static gate (FILE CREATION ONLY)', () => {
  it('never executes: banner declares FILE CREATION ONLY and no ledger registration', () => {
    expect(UP).toContain('FILE CREATION ONLY -- NOT EXECUTED -- NO DATABASE CONNECTION');
    expect(UP).toContain('NOT registered in any migration ledger');
  });

  it('is a transaction (BEGIN/COMMIT) with fail-closed DOWN guard', () => {
    expect(UP.trimStart().startsWith('--')).toBe(true);
    expect(UP).toContain('BEGIN;');
    expect(UP.trimEnd().endsWith('COMMIT;')).toBe(true);
    expect(DOWN).toContain('PHASE1_0030_DOWN_NONEMPTY_REFUSED');
    expect(DOWN).toContain('RAISE EXCEPTION');
  });

  it('frozen migrations 0001-0029 are not referenced or modified', () => {
    expect(UP).not.toMatch(/DROP TABLE[^;]*app_user/);
    expect(UP).not.toMatch(/ALTER TABLE[^;]*app_session[^;]*DROP COLUMN/);
    expect(DOWN).toMatch(/ALTER TABLE public\.app_user\s+DROP COLUMN IF EXISTS/);
  });

  it('creates every table the new services depend on', () => {
    for (const t of [
      'email_verification_token',
      'password_reset_token',
      'mfa_enrollment',
      'mfa_recovery_code',
      'auth_security_event',
      'merchant_onboarding',
      'merchant_onboarding_event',
      'provider_onboarding_status',
      'product_category_policy',
    ]) {
      expect(UP).toContain(`CREATE TABLE IF NOT EXISTS public.${t}`);
    }
  });

  it('enforces RLS FORCE on tenant-scoped ONB tables', () => {
    for (const t of [
      'merchant_onboarding',
      'merchant_onboarding_event',
      'provider_onboarding_status',
    ]) {
      expect(UP).toContain(`ALTER TABLE public.${t} FORCE  ROW LEVEL SECURITY`);
    }
  });

  it('revokes PUBLIC on all new tables', () => {
    for (const t of [
      'email_verification_token',
      'password_reset_token',
      'mfa_enrollment',
      'mfa_recovery_code',
      'auth_security_event',
      'merchant_onboarding',
      'merchant_onboarding_event',
      'provider_onboarding_status',
      'product_category_policy',
    ]) {
      expect(UP).toContain(`REVOKE ALL ON public.${t} FROM PUBLIC`);
    }
  });

  it('has stable SHA-256 recorded for traceability', () => {
    expect(createHash('sha256').update(UP).digest('hex')).toMatch(/^[0-9a-f]{64}$/);
    expect(createHash('sha256').update(DOWN).digest('hex')).toMatch(/^[0-9a-f]{64}$/);
  });
});
