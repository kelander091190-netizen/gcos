import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = resolve(process.cwd(), '../..');
const read = (rel: string) => readFileSync(resolve(root, rel), 'utf8');
const strip = (s: string) =>
  s
    .split('\n')
    .filter((l) => !l.trimStart().startsWith('--'))
    .join('\n');

const up20 = read('infrastructure/db/0020_guest_order_trust_anchor.sql');
const down20 = read('infrastructure/db/0020_guest_order_trust_anchor.down.sql');
const def30 = read('infrastructure/db/postgres_security_acceptance_def30.sql');
const up20Sql = strip(up20);
const def30Sql = strip(def30);

describe('S5 Trust Anchor Migration (file creation only; design revision A)', () => {
  it('declares not executed / no backfill / runs after 0015', () => {
    expect(up20).toContain('NOT EXECUTED');
    expect(up20).toContain('NO BACKFILL');
    expect(up20).toContain('MUST run AFTER 0015');
    expect(down20).toContain('NOT EXECUTED');
  });

  it('uses the single composite FK and new unique target (design §4.1/§4.2)', () => {
    expect(up20Sql).toContain('CREATE UNIQUE INDEX IF NOT EXISTS customer_order_id_no_tenant_uq');
    expect(up20Sql).toContain('FOREIGN KEY (order_id, order_no, tenant_id)');
    expect(up20Sql).toContain('REFERENCES public.customer_order(id, order_no, tenant_id)');
    expect(up20Sql).toContain('MATCH FULL');
    expect(up20Sql).toContain('ON DELETE RESTRICT');
  });

  it('keeps the anchor immutable (ACTIVE->REVOKED only) with no hard delete', () => {
    expect(up20Sql).toContain('ANCHOR_IMMUTABLE_NO_DELETE');
    expect(up20Sql).toContain('ANCHOR_STATE_TRANSITION_INVALID');
    expect(up20Sql).toContain('ANCHOR_BINDING_IMMUTABLE');
    expect(up20Sql).toContain("anchor_state IN ('ACTIVE','REVOKED')");
    expect(up20Sql.toUpperCase()).not.toContain('GRANT DELETE');
    expect(up20Sql.toUpperCase()).not.toContain('ON DELETE CASCADE');
  });

  it('uses a precise-key trust domain: no RLS FORCE and no direct gcos_app DML', () => {
    expect(up20Sql).toContain('DISABLE ROW LEVEL SECURITY');
    expect(up20Sql).toContain('NO FORCE ROW LEVEL SECURITY');
    expect(up20Sql).toContain('REVOKE ALL ON TABLE public.guest_order_trust_anchor FROM gcos_app');
  });

  it('defines exactly 3 new DEFINER functions and an INVOKER trigger guard', () => {
    const definerCount = (up20Sql.match(/SECURITY DEFINER/g) || []).length;
    expect(definerCount).toBe(3);
    expect(up20Sql).toContain('RETURNS TRIGGER');
    expect(up20Sql).not.toMatch(
      /gcos_guest_order_trust_anchor_immutable_guard[\s\S]{0,200}SECURITY DEFINER/,
    );
  });

  it('does not touch finalize signature, intent whitelist, or frozen migration files', () => {
    expect(up20Sql).not.toContain('gcos_quote_order_finalize');
    expect(up20Sql).not.toContain('HISTORY_READ');
    expect(up20Sql).not.toContain('CREATE OR REPLACE FUNCTION public.gcos_quote');
  });
});

describe('DEF-30 security acceptance baseline (separate script)', () => {
  it('asserts DEF-30 / EXEC-24 / TEST-0 / PUBLIC-0', () => {
    expect(def30).toContain('DEF-30 / EXEC-24 / TEST-0 / PUBLIC-0');
    expect(def30Sql).toContain('<> 30');
    expect(def30Sql).toContain('<> 24');
    expect(def30Sql).toContain("grantee=0 AND a.privilege_type='EXECUTE'");
    expect(def30Sql).toContain("rolname='gcos_test_app'");
  });

  it('asserts the trigger guard is SECURITY INVOKER and gcos_app has no table DML', () => {
    expect(def30Sql).toContain('immutable guard must be SECURITY INVOKER');
    expect(def30Sql).toContain('gcos_app holds direct DML on guest_order_trust_anchor');
    expect(def30Sql).toContain('search_path=pg_catalog, public, pg_temp');
  });

  it('does not modify the frozen 0015 / G12 baseline (separate file only)', () => {
    expect(def30).toContain('does NOT modify 0015');
    expect(def30Sql).not.toContain('DROP FUNCTION');
  });
});
