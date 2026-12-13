import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

function read(name: string): string {
  return readFileSync(resolve(process.cwd(), '../../infrastructure/db', name), 'utf8');
}

describe('WG32-06 ADM-006 migration 0050 static invariants', () => {
  const up = read('0050_phase32_feature_flag.sql');
  const down = read('0050_phase32_feature_flag.down.sql');

  it('creates the three required feature-flag tables plus admin durability tables', () => {
    for (const table of [
      'platform_feature_flag',
      'platform_feature_flag_scope',
      'platform_feature_flag_event',
      'ops_platform_user',
      'ops_platform_setting',
    ]) {
      expect(up).toContain(`CREATE TABLE IF NOT EXISTS public.${table}`);
    }
  });

  it('ENABLEs and FORCEs RLS on every new table', () => {
    for (const table of [
      'platform_feature_flag', 'platform_feature_flag_scope', 'platform_feature_flag_event',
      'ops_platform_user', 'ops_platform_setting',
    ]) {
      expect(up).toContain(`ALTER TABLE public.${table} ENABLE ROW LEVEL SECURITY`);
      expect(up).toContain(`ALTER TABLE public.${table} FORCE  ROW LEVEL SECURITY`);
    }
  });

  it('enforces fail-closed platform scope via the two GUCs', () => {
    expect(up).toContain("current_setting('app.platform_ops_scope', true) = '1'");
    expect(up).toContain("NULLIF(current_setting('app.platform_actor_id', true), '') IS NOT NULL");
  });

  it('keeps default_enabled constraint-false and event append-only', () => {
    expect(up).toContain('CHECK (default_enabled = FALSE)');
    expect(up).toContain('BEFORE UPDATE OR DELETE ON public.platform_feature_flag_event');
    expect(up).toContain('gcos_phase1_append_only_guard()');
  });

  it('adds PLATFORM_SRE with a minimal permission bit and no direct 0007 edit', () => {
    expect(up).toContain("ADD VALUE IF NOT EXISTS 'PLATFORM_SRE'");
    expect(up).toContain("WHEN 'PLATFORM_SRE' THEN ARRAY[");
    expect(up).toContain("'platform:role:manage'");
  });

  it('DOWN removes all tables/policies and restores the 0007 permissions function', () => {
    expect(down).toContain('DROP TABLE IF EXISTS public.platform_feature_flag_event');
    expect(down).toContain('DROP TABLE IF EXISTS public.ops_platform_user');
    expect(down).toContain('CREATE OR REPLACE FUNCTION public.gcos_platform_role_permissions');
    expect(down).not.toContain("WHEN 'PLATFORM_SRE' THEN");
  });

  it('is file-creation + isolated-verified only, never an authoritative ledger write', () => {
    expect(up).toContain('ISOLATED VERIFIED');
    expect(up).toContain('NOT registered in the authoritative V2 ledger');
  });
});
