import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';

const repoRoot = path.resolve(__dirname, '../../../..');
const controller = readFileSync(
  path.join(repoRoot, 'apps/api/src/auth/account-security.controller.ts'),
  'utf8',
);
const service = readFileSync(
  path.join(repoRoot, 'apps/api/src/auth/account-security.service.ts'),
  'utf8',
);
const platformController = readFileSync(
  path.join(repoRoot, 'apps/api/src/platform/platform-auth.controller.ts'),
  'utf8',
);
const migration = readFileSync(
  path.join(repoRoot, 'infrastructure/db/0034_phase9_mfa_recovery_request.sql'),
  'utf8',
);

describe('Phase 9 MFA recovery guards', () => {
  it('accepts TOTP or base64url recovery codes for step-up', () => {
    expect(controller).toContain('/^(\\d{6}|[0-9A-Za-z_-]{12,128})$/');
  });

  it('does not allow email-only MFA recovery', () => {
    expect(service).toContain("eventType: 'MFA_RECOVERY_REQUESTED'");
    expect(service).toContain("status: 'PENDING_MANUAL_REVIEW'");
    expect(service).toContain("status !== 'APPROVED'");
    expect(service).toContain('code_hash = $2 AND used_at IS NULL');
  });

  it('requires platform recovery-approve permission for review', () => {
    expect(platformController).toContain("@RequirePlatform('platform:account:recovery-approve')");
  });

  it('stores only digests and never deletes recovery requests from the app role', () => {
    expect(migration).toContain('email_token_hash  CHAR(64) NOT NULL');
    expect(migration).toContain(
      'GRANT SELECT, INSERT, UPDATE ON public.mfa_recovery_request TO gcos_app',
    );
    expect(migration).not.toContain('GRANT DELETE');
  });
});
