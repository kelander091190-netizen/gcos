import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

// @ts-expect-error import.meta is ESM-only; vitest transpiles this test as ESM.
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DB_DIR = path.resolve(__dirname, '../../../../infrastructure/db');

function read(name: string): string {
  return readFileSync(path.join(DB_DIR, name), 'utf8');
}

/**
 * Regression lock for DEF-OWNER-REVOKE-GRANT.
 *
 * The lifecycle functions are SECURITY DEFINER owned by gcos_ops_definer.
 * gcos_platform_owner_revoke() runs
 *   UPDATE platform_session SET revoked_at = now()
 *    WHERE user_id = ... AND revoked_at IS NULL
 * which requires SELECT on the WHERE columns. 0015 granted only table-level
 * UPDATE, so every real revoke died with "permission denied for table
 * platform_session" — and looked healthy whenever the caller passed a
 * non-owner id, because the function raises PLATFORM_OWNER_NOT_FOUND first.
 *
 * Runtime proof lives in platform-owner-bootstrap.test.ts (E1/G1/G3/G4).
 * This static test only guarantees the grant cannot be deleted from the SQL
 * files without a red test, i.e. that the fix survives future edits.
 */
describe('DEF-OWNER-REVOKE-GRANT regression lock', () => {
  it('0045 grants gcos_ops_definer column-level SELECT on platform_session', () => {
    const sql = read('0045_platform_owner_revoke_session_privilege.sql');
    const grant = sql
      .split('\n')
      .filter((line) => /^\s*GRANT\s/i.test(line) && /platform_session/i.test(line))
      .join('\n');

    expect(grant).toMatch(/GRANT\s+SELECT\s*\(\s*user_id\s*,\s*revoked_at\s*\)/i);
    expect(grant).toMatch(/TO\s+gcos_ops_definer/i);
  });

  it('0045 never widens the grant to table-level SELECT or write privileges', () => {
    const sql = read('0045_platform_owner_revoke_session_privilege.sql');
    const grants = sql
      .split('\n')
      .filter((line) => /^\s*GRANT\s/i.test(line) && /platform_session/i.test(line))
      .join('\n');

    // A table-wide SELECT would expose token_hash; INSERT/DELETE are unrelated to revoke.
    expect(grants).not.toMatch(/GRANT\s+SELECT\s+ON\s+public\.platform_session/i);
    expect(grants).not.toMatch(/GRANT[^;]*\bINSERT\b/i);
    expect(grants).not.toMatch(/GRANT[^;]*\bDELETE\b/i);
  });

  it('0015 is the file that omitted the grant — it must still be the only table-level UPDATE source', () => {
    const sql = read('0015_security_definer_owner_hardening.sql');
    // Documents the pre-fix state; if 0015 is ever repaired in place this assertion
    // should be replaced by an explicit "SELECT included" check.
    expect(sql).toMatch(
      /GRANT UPDATE ON public\.platform_role, public\.platform_session TO gcos_ops_definer;/,
    );
  });

  it('the downgrade restores the (broken) pre-fix state instead of silently doing nothing', () => {
    const down = read('0045_platform_owner_revoke_session_privilege.down.sql');
    expect(down).toMatch(/REVOKE\s+SELECT\s*\(\s*user_id\s*,\s*revoked_at\s*\)/i);
    expect(down).toMatch(/FROM\s+gcos_ops_definer/i);
  });
});
