import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const dbDir = resolve(process.cwd(), '../../infrastructure/db');
const read = (name: string) => readFileSync(resolve(dbDir, name), 'utf8');
const up = read('0028_identity_persistence.sql');
const down = read('0028_identity_persistence.down.sql');
const ledger = read('postgres_migration_ledger_control_v2.sql');
const moduleSource = readFileSync(
  resolve(process.cwd(), 'src/identity/identity.module.ts'),
  'utf8',
);

describe('Migration 0028 static protection', () => {
  it('creates and rolls back every identity persistence table', () => {
    const tables = [
      'identity_entity',
      'identity_person',
      'identity_person_relationship',
      'identity_case',
      'identity_kyb_submission',
      'identity_evidence',
      'identity_decision',
      'identity_review_history',
      'identity_encrypted_object',
      'identity_access_audit',
    ];
    for (const table of tables) {
      expect(up).toContain(`CREATE TABLE IF NOT EXISTS public.${table}`);
      expect(down).toContain(`DROP TABLE IF EXISTS public.${table}`);
    }
    expect(up).toContain('BEGIN;');
    expect(up).toContain('COMMIT;');
    expect(down).toContain('IDENTITY_0028_DOWN_NONEMPTY_REFUSED');
  });

  it('enforces RLS tenant isolation and an explicit platform review GUC', () => {
    expect(up).toContain('ENABLE ROW LEVEL SECURITY');
    expect(up).toContain('FORCE ROW LEVEL SECURITY');
    expect(up).toContain('tenant_id = public.gcos_tenant_id()');
    expect(up).toContain("current_setting('app.identity_platform_review', true) = '1'");
    expect(up).toContain("current_setting('app.platform_actor_id', true)");
    expect(up).toContain('NOT public.gcos_identity_platform_review_visible()');
    expect(up).toContain('gcos_identity_append_only_guard');
    expect(up).toContain('AES-256-GCM');
  });

  it('is not registered in the frozen migration ledger and is not executed', () => {
    expect(ledger).not.toContain('0028_identity_persistence');
    expect(up).toContain('NOT EXECUTED');
    expect(up).not.toMatch(/^\s*\\i\b/im);
    expect(moduleSource).toContain('PostgresIdentityRepository');
    expect(moduleSource).toContain('EncryptedIdentityDocumentStore');
    expect(moduleSource).toContain('IDENTITY_PROVIDER');
    expect(moduleSource).toContain('InMemoryIdentityRepository');
    expect(moduleSource).toContain('MockIdentityStorage');
  });
});
