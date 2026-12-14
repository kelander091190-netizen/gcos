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
      readFileSync(
        path.join(c, 'apps/api/src/identity/postgres-account-lifecycle.store.ts'),
        'utf8',
      ).length > 0
    );
  } catch {
    return false;
  }
})!;
const store = readFileSync(
  path.join(repoRoot, 'apps/api/src/identity/postgres-account-lifecycle.store.ts'),
  'utf8',
);

describe('Phase 10 legal-hold target validation', () => {
  it('requires a non-deleted tenant and user', () => {
    expect(store).toContain('JOIN public.app_user u ON u.id = $2 AND u.deleted_at IS NULL');
    expect(store).toContain('WHERE t.id = $1 AND t.deleted_at IS NULL');
  });

  it('accepts durable historical evidence without accepting arbitrary identifiers', () => {
    expect(store).toContain('EXISTS (SELECT 1 FROM public.membership m');
    expect(store).toContain('EXISTS (SELECT 1 FROM public.app_session s');
    expect(store).toContain('EXISTS (SELECT 1 FROM public.account_lifecycle l');
  });

  it('still guards both hold operations', () => {
    expect((store.match(/await this\.assertLegalHoldTarget\(/g) ?? []).length).toBe(2);
  });
});
