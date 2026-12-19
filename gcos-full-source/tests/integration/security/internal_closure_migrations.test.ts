import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const WS = resolve(__dirname, '../../..');
const DB = resolve(WS, 'infrastructure/db');

function sql(name: string): string {
  return readFileSync(resolve(DB, name), 'utf8');
}

describe('internal-closure security migrations (0067..0070) contract', () => {
  it.each([
    '0067_internal_closure_tenant_context_guard.sql',
    '0068_internal_closure_definer_owner_hardening.sql',
    '0069_internal_closure_read_all_policy_scope.sql',
    '0070_internal_closure_reconciliation_execute_revoke.sql',
  ])('%s has Up/Down and explicit RLS + permission impact', (name) => {
    const up = sql(name);
    const down = sql(name.replace(/\.sql$/, '.down.sql'));
    expect(up).toMatch(/^BEGIN;/m);
    expect(up).toMatch(/^COMMIT;/m);
    expect(down).toContain('BEGIN;');
    expect(down).toContain('COMMIT;');
    expect(up).toMatch(/RLS impact:/i);
    expect(up).toMatch(/Permission impact:/i);
    expect(up).toContain('ISOLATED PG16');
  });

  it('NEW_GAP-001 migration validates tenant and detects forgery without policy change', () => {
    const up = sql('0067_internal_closure_tenant_context_guard.sql');
    expect(up).toContain('gcos_internal_set_tenant_context');
    expect(up).toContain('gcos_internal_tenant_context_valid');
    expect(up).toContain('membership');
    expect(up).toMatch(/set_config\('app\.tenant_ctx_seal'/);
    expect(up).not.toMatch(/CREATE POLICY|DROP POLICY/);
  });

  it('NEW_GAP-002 migration discovers and re-owns migadmin definer functions', () => {
    const up = sql('0068_internal_closure_definer_owner_hardening.sql');
    expect(up).toContain("pg_get_userbyid(p.proowner) = 'migadmin'");
    expect(up).toContain('gcos_internal_definer_owner');
    expect(up).toContain('gcos_internal_definer_owner_reassign');
    expect(up).toMatch(/NOSUPERUSER/);
  });

  it('NEW_GAP-003 migration removes USING (true) read-all predicates', () => {
    const up = sql('0069_internal_closure_read_all_policy_scope.sql');
    expect(up).toContain('ops_sla_rule_read');
    expect(up).toContain('media_channel_provider_read_all');
    expect(up).toContain("current_user = 'gcos_platform_app'::name");
    expect(up).not.toMatch(/FOR SELECT\s+USING\s*\(\s*true\s*\)/i);
    const down = sql('0069_internal_closure_read_all_policy_scope.down.sql');
    expect(down).toMatch(/FOR SELECT USING \(true\)/);
  });

  it('NEW_GAP-004 migration moves reconciliation EXECUTE to the platform role', () => {
    const up = sql('0070_internal_closure_reconciliation_execute_revoke.sql');
    expect(up).toContain('gcos_reconciliation_case_list_v2');
    expect(up).toMatch(/REVOKE ALL ON FUNCTION[^\n]*FROM PUBLIC, gcos_app/);
    expect(up).toMatch(/GRANT EXECUTE ON FUNCTION[^\n]*TO gcos_platform_app/);
  });
});
