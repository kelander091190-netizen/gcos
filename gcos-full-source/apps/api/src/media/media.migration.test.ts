import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  APPEND_ONLY_MEDIA_TABLES,
  MEDIA_TABLES,
  MOCK_PROVIDER_CODES,
} from './media.constants';

const DB_DIR = resolve(__dirname, '../../../../infrastructure/db');
const UP = readFileSync(resolve(DB_DIR, '0060_phase_media_native_core.sql'), 'utf8');
const DOWN = readFileSync(resolve(DB_DIR, '0060_phase_media_native_core.down.sql'), 'utf8');

const stripLineComments = (sql: string): string => sql.replace(/--[^\n]*/g, '');

describe('migration 0060 up — structure', () => {
  it('is wrapped in a single BEGIN ... COMMIT transaction', () => {
    const code = stripLineComments(UP).trim();
    expect(code.startsWith('BEGIN;')).toBe(true);
    expect(code.endsWith('COMMIT;')).toBe(true);
    expect((code.match(/\bBEGIN;/g) ?? []).length).toBe(1);
    expect((code.match(/\bCOMMIT;/g) ?? []).length).toBe(1);
  });

  it('creates exactly the 15 media tables with IF NOT EXISTS (idempotent re-run)', () => {
    const created = [...UP.matchAll(/CREATE TABLE IF NOT EXISTS public\.(media_[a-z_]+)/g)].map((m) => m[1]);
    expect(created).toHaveLength(15);
    expect([...created].sort()).toEqual([...MEDIA_TABLES].sort());
  });

  it('seeds the three mock providers idempotently and never seeds a real provider', () => {
    const seed = UP.match(/INSERT INTO public\.media_channel_provider[\s\S]*?ON CONFLICT \(code\) DO NOTHING;/);
    expect(seed).not.toBeNull();
    for (const code of MOCK_PROVIDER_CODES) {
      expect(seed![0]).toContain(`'${code}'`);
    }
    const seededCodes = [...seed![0].matchAll(/^\s*\('([a-z0-9_]+)'/gm)].map((m) => m[1]);
    expect(seededCodes.sort()).toEqual([...MOCK_PROVIDER_CODES].sort());
    expect(seededCodes.every((code) => code.startsWith('mock_'))).toBe(true);
  });

  it('creates no functions, triggers, types or extensions', () => {
    expect(UP).not.toMatch(/\bCREATE\s+(OR\s+REPLACE\s+)?(FUNCTION|TRIGGER|TYPE|EXTENSION)\b/i);
  });

  it('carries explicit idempotency guards for indexes, constraints and policies', () => {
    expect(UP).not.toMatch(/\bCREATE\s+INDEX\s+(?!IF NOT EXISTS)/i);
    expect(UP).not.toMatch(/\bCREATE\s+UNIQUE\s+INDEX\s+(?!IF NOT EXISTS)/i);
    expect(UP).not.toMatch(/\bADD\s+CONSTRAINT\s+(?!IF NOT EXISTS)/i);
    expect(UP).toContain('DROP POLICY IF EXISTS');
  });
});

describe('migration 0060 up — RLS and grants', () => {
  it('provider table is read-only for gcos_app with a SELECT-only policy and no tenant policy', () => {
    expect(UP).toMatch(/CREATE POLICY media_channel_provider_read_all ON public\.media_channel_provider\s+FOR SELECT USING \(true\);/);
    expect(UP).toContain('ALTER TABLE public.media_channel_provider ENABLE ROW LEVEL SECURITY');
    expect(UP).toMatch(/ALTER TABLE public\.media_channel_provider FORCE\s+ROW LEVEL SECURITY;/);
    expect(UP).toContain('REVOKE ALL ON TABLE public.media_channel_provider FROM PUBLIC;');
    expect(UP).toContain('GRANT SELECT ON TABLE public.media_channel_provider TO gcos_app;');
  });

  it('enables AND forces RLS on exactly the 14 tenant tables via the <table>_tenant_platform_isolation policy', () => {
    const arrayBlock = UP.match(/tenant_tables TEXT\[\] := ARRAY\[([\s\S]*?)\];/);
    expect(arrayBlock).not.toBeNull();
    const tenantTables = [...arrayBlock![1].matchAll(/'([a-z_]+)'/g)].map((m) => m[1]);
    expect(tenantTables).toHaveLength(14);
    expect(tenantTables).not.toContain('media_channel_provider');
    expect([...tenantTables, 'media_channel_provider'].sort()).toEqual([...MEDIA_TABLES].sort());
    expect(UP).toContain("EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);");
    expect(UP).toContain("EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY', t);");
    expect(UP).toContain("t || '_tenant_platform_isolation'");
    // tenant branch
    expect(UP).toContain('(tenant_id = public.gcos_tenant_id())');
    // platform dual-GUC branch (scope + non-empty actor)
    expect(UP).toContain("current_setting(''app.platform_ops_scope'', true) = ''1''");
    expect(UP).toContain("NULLIF(current_setting(''app.platform_actor_id'', true), '''') IS NOT NULL");
    // WITH CHECK is present so writes cannot escape the tenant
    expect(UP).toContain(') WITH CHECK (');
  });

  it('grants SELECT/INSERT/UPDATE on the 11 mutable tables and SELECT/INSERT only on the 3 append-only tables', () => {
    const mutable = UP.match(/GRANT SELECT, INSERT, UPDATE ON TABLE([\s\S]*?)TO gcos_app;/);
    const appendOnly = UP.match(/GRANT SELECT, INSERT ON TABLE([\s\S]*?)TO gcos_app;/);
    expect(mutable).not.toBeNull();
    expect(appendOnly).not.toBeNull();
    const mutableTables = [...mutable![1].matchAll(/public\.(media_[a-z_]+)/g)].map((m) => m[1]).sort();
    const appendTables = [...appendOnly![1].matchAll(/public\.(media_[a-z_]+)/g)].map((m) => m[1]).sort();
    expect(appendTables).toEqual([...APPEND_ONLY_MEDIA_TABLES].sort());
    expect(mutableTables).toHaveLength(11);
    expect([...mutableTables, ...appendTables].sort()).toEqual(
      MEDIA_TABLES.filter((t) => t !== 'media_channel_provider').sort(),
    );
    expect(mutableTables.some((t) => (APPEND_ONLY_MEDIA_TABLES as readonly string[]).includes(t))).toBe(false);
  });

  it('never grants DELETE or TRUNCATE to gcos_app, and revokes them defensively', () => {
    expect(UP).not.toMatch(/GRANT[^;]*\b(DELETE|TRUNCATE|ALL)\b[^;]*TO\s+gcos_app/i);
    expect(UP).toMatch(/REVOKE DELETE, TRUNCATE ON TABLE[\s\S]*?FROM gcos_app;/);
    // every table is also revoked from PUBLIC before granting
    const publicRevoke = UP.match(/REVOKE ALL ON TABLE([\s\S]*?)FROM PUBLIC;/g) ?? [];
    expect(publicRevoke.length).toBeGreaterThanOrEqual(2);
  });
});

describe('migration 0060 down', () => {
  it('is a single transaction and drops all 15 tables in FK-safe (children before parents) order', () => {
    const code = stripLineComments(DOWN).trim();
    expect(code.startsWith('BEGIN;')).toBe(true);
    expect(code.endsWith('COMMIT;')).toBe(true);
    const dropped = [...DOWN.matchAll(/DROP TABLE IF EXISTS public\.(media_[a-z_]+);/g)].map((m) => m[1]);
    expect(dropped).toHaveLength(15);
    expect([...dropped].sort()).toEqual([...MEDIA_TABLES].sort());
    const pos = (table: string): number => dropped.indexOf(table);
    expect(pos('media_order_attribution')).toBeLessThan(pos('media_attribution_touch'));
    expect(pos('media_lead_activity')).toBeLessThan(pos('media_lead'));
    expect(pos('media_distribution_attempt')).toBeLessThan(pos('media_distribution'));
    expect(pos('media_attribution_touch')).toBeLessThan(pos('media_tracking_link'));
    expect(pos('media_lead')).toBeLessThan(pos('media_tracking_link'));
    expect(pos('media_growth_insight')).toBeLessThan(pos('media_tracking_link'));
    expect(pos('media_distribution')).toBeLessThan(pos('media_campaign'));
    expect(pos('media_distribution')).toBeLessThan(pos('media_tracking_link'));
    expect(pos('media_asset_version')).toBeLessThan(pos('media_asset'));
    expect(pos('media_channel_account')).toBeLessThan(pos('media_channel_provider'));
    expect(pos('media_channel_provider')).toBe(14);
    expect(pos('media_order_attribution')).toBe(0);
  });

  it('drops the provider policy plus the 14 tenant_platform_isolation policies (all IF EXISTS)', () => {
    const policies = [...DOWN.matchAll(/DROP POLICY IF EXISTS ([a-z_]+) ON public\.([a-z_]+);/g)].map((m) => ({
      policy: m[1],
      table: m[2],
    }));
    expect(policies).toHaveLength(15);
    for (const { policy, table } of policies) {
      if (table === 'media_channel_provider') expect(policy).toBe('media_channel_provider_read_all');
      else expect(policy).toBe(`${table}_tenant_platform_isolation`);
    }
  });

  it('touches nothing outside the 0060 object set (no DROP of other tables/functions/types)', () => {
    expect(DOWN).not.toMatch(/DROP\s+(FUNCTION|TYPE|TRIGGER|EXTENSION|SCHEMA)/i);
    const tables = [...DOWN.matchAll(/DROP TABLE IF EXISTS public\.([a-z_]+);/g)].map((m) => m[1]);
    expect(tables.every((t) => (MEDIA_TABLES as readonly string[]).includes(t))).toBe(true);
  });
});
