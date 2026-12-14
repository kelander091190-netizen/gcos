import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';

const repoRoot = path.resolve(__dirname, '../../../..');
const migration = readFileSync(
  path.join(repoRoot, 'infrastructure/db/0033_phase9_legal_hold_permission.sql'),
  'utf8',
);
const down = readFileSync(
  path.join(repoRoot, 'infrastructure/db/0033_phase9_legal_hold_permission.down.sql'),
  'utf8',
);
const controller = readFileSync(
  path.join(repoRoot, 'apps/api/src/identity/account-lifecycle.controller.ts'),
  'utf8',
);

function roleArray(sql: string, role: string): string {
  const start = sql.indexOf(`WHEN '${role}' THEN ARRAY[`);
  expect(start).toBeGreaterThan(-1);
  const end = sql.indexOf(']', start);
  return sql.slice(start, end);
}

describe('Phase 9 legal-hold least privilege', () => {
  it('grants legal-hold only to OWNER and ADMIN', () => {
    for (const role of ['PLATFORM_OWNER', 'PLATFORM_ADMIN']) {
      expect(roleArray(migration, role)).toContain('platform:account:legal-hold');
      expect(roleArray(migration, role)).toContain('platform:account:recovery-approve');
    }
    for (const role of ['PLATFORM_SUPPORT', 'PLATFORM_VIEWER']) {
      expect(roleArray(migration, role)).not.toContain('platform:account:legal-hold');
      expect(roleArray(migration, role)).not.toContain('platform:account:recovery-approve');
    }
  });

  it('does not widen merchant role permissions or guard logic', () => {
    expect(migration).not.toMatch(/MERCHANT_OWNER|MERCHANT_ADMIN/);
    expect(migration).toContain('CREATE OR REPLACE FUNCTION public.gcos_platform_role_permissions');
  });

  it('restores the 0026 matrix on rollback', () => {
    expect(down).not.toContain('platform:account:legal-hold');
    expect(down).not.toContain('platform:account:recovery-approve');
  });

  it('keeps both legal-hold routes permission-gated', () => {
    const matches = controller.match(/@RequirePlatform\('platform:account:legal-hold'\)/g) ?? [];
    expect(matches).toHaveLength(2);
  });
});
