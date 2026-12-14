import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';

const repoRoot = [
  path.resolve(process.cwd(), '../..'),
  path.resolve(process.cwd(), '../../..'),
  path.resolve(__dirname, '../../../../..'),
].find((c) => {
  try {
    return (
      readFileSync(path.join(c, 'apps/api/src/auth/account-security.service.ts'), 'utf8').length > 0
    );
  } catch {
    return false;
  }
})!;
const service = readFileSync(
  path.join(repoRoot, 'apps/api/src/auth/account-security.service.ts'),
  'utf8',
);
const errors = readFileSync(path.join(repoRoot, 'apps/api/src/common/api-error.ts'), 'utf8');
const controller = readFileSync(
  path.join(repoRoot, 'apps/api/src/platform/platform-auth.controller.ts'),
  'utf8',
);

describe('Phase 10 MFA approval separation', () => {
  it('rejects self-review before changing request state', () => {
    expect(service).toContain('MFA_RECOVERY_SELF_APPROVAL');
    expect(service.indexOf('MFA_RECOVERY_SELF_APPROVAL')).toBeLessThan(
      service.indexOf('SET status=$2, reviewer_user_id=$3'),
    );
    expect(errors).toContain("'MFA_RECOVERY_SELF_APPROVAL'");
  });

  it('keeps the platform permission gate and append-only audit', () => {
    expect(controller).toContain("@RequirePlatform('platform:account:recovery-approve')");
    expect(service).toContain(
      "eventType: decision === 'APPROVE' ? 'MFA_RECOVERY_APPROVED' : 'MFA_RECOVERY_REJECTED'",
    );
  });

  it('still requires two independent factors at completion', () => {
    expect(service).toContain("row.status !== 'APPROVED'");
    expect(service).toContain('token_hash = $1 AND user_id = $2');
    expect(service).toContain('code_hash = $2 AND used_at IS NULL');
  });
});
