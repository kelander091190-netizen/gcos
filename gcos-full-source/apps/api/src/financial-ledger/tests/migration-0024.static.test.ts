import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const dbDir = resolve(process.cwd(), '../../infrastructure/db');
const up = readFileSync(resolve(dbDir, '0024_financial_ledger.sql'), 'utf8');
const down = readFileSync(resolve(dbDir, '0024_financial_ledger.down.sql'), 'utf8');

describe('Migration 0024 static structure', () => {
  it('creates all required financial objects', () => {
    const requiredTables = [
      'financial_account',
      'account_mapping_policy',
      'financial_idempotency',
      'financial_event',
      'financial_event_state_transition',
      'journal',
      'journal_line',
      'financial_observation',
      'financial_operation',
      'financial_reversal_state',
      'ledger_recovery_task',
      'settlement_report_batch',
      'reconciliation_case',
      'financial_audit_log',
    ];
    for (const table of requiredTables) {
      expect(up).toContain(`CREATE TABLE IF NOT EXISTS public.${table}`);
      expect(down).toContain(`DROP TABLE IF EXISTS public.${table}`);
    }
  });

  it('uses COALESCE tenant identity for platform-level keys', () => {
    expect(up).toContain(
      "ON public.financial_idempotency (scope, COALESCE(tenant_id, ''::text), idempotency_key)",
    );
    expect(up).toContain(
      "ON public.financial_event (idempotency_scope, COALESCE(tenant_id, ''::text), idempotency_key)",
    );
    expect(up).toContain(
      "ON public.journal (idempotency_scope, COALESCE(tenant_id, ''::text), idempotency_key)",
    );
  });

  it('fixes secure search_path on every SECURITY DEFINER function', () => {
    const definerCount = (up.match(/SECURITY DEFINER/g) ?? []).length;
    const searchPathCount = (up.match(/SET search_path = pg_catalog, public, pg_temp/g) ?? [])
      .length;
    expect(definerCount).toBeGreaterThanOrEqual(15);
    expect(searchPathCount).toBeGreaterThanOrEqual(definerCount);
  });

  it('enables and forces RLS on tenant-owned financial tables', () => {
    for (const table of [
      'financial_idempotency',
      'financial_event',
      'financial_event_state_transition',
      'journal',
      'journal_line',
      'financial_observation',
      'financial_operation',
      'financial_reversal_state',
      'ledger_recovery_task',
      'reconciliation_case',
      'financial_audit_log',
    ]) {
      expect(up).toMatch(new RegExp(`ALTER TABLE public\\.${table}\\s+ENABLE ROW LEVEL SECURITY`));
      expect(up).toMatch(
        new RegExp(`ALTER TABLE public\\.${table}\\s+FORCE\\s+ROW LEVEL SECURITY`),
      );
    }
  });

  it('does not create or alter existing roles and does not grant BYPASSRLS', () => {
    expect(up).not.toMatch(/ALTER\s+ROLE/i);
    expect(up).not.toMatch(/DROP\s+ROLE/i);
    expect(up).toContain(
      'CREATE ROLE gcos_financial_owner NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE',
    );
    expect(up).toContain('NOREPLICATION NOBYPASSRLS NOINHERIT');
  });

  it('implements immutable guards and fail-closed Down', () => {
    expect(up).toContain('FINANCIAL_ROW_IMMUTABLE');
    expect(up).toContain('BEFORE UPDATE OR DELETE ON public.financial_event');
    expect(up).toContain('BEFORE UPDATE OR DELETE ON public.journal_line');
    expect(down).toContain('FINANCIAL_LEDGER_DOWN_REFUSED_NONEMPTY');
  });

  it('uses a dedicated platform reader role and rejects app-role membership', () => {
    expect(up).toContain(
      'CREATE ROLE gcos_financial_platform_app NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE',
    );
    expect(up).toContain('GRANT gcos_financial_platform_reader TO gcos_financial_platform_app');
    expect(up).toContain("s.rolname IN ('gcos_app', 'gcos_test_app')");
    expect(up).toContain(
      'FINANCIAL_LEDGER_PRECONDITION_FAILED: platform reader granted to app role',
    );
    expect(up).not.toMatch(/GRANT\s+gcos_financial_platform_reader\s+TO\s+gcos_app/gi);
    expect(up).not.toMatch(/GRANT\s+gcos_financial_platform_reader\s+TO\s+gcos_test_app/gi);
  });

  it('requires session_user membership in addition to the platform GUC', () => {
    expect(up).toContain('v_session TEXT := session_user');
    expect(up).toContain("current_setting('app.financial_platform', true) IS DISTINCT FROM '1'");
    expect(up).toContain("r.rolname = 'gcos_financial_platform_reader'");
    expect(up).toContain('s.rolname = v_session');
    expect(up).toContain('FINANCIAL_PLATFORM_CONTEXT_REQUIRED');
  });

  it('asserts trusted tenant context inside DEFINER mutations', () => {
    expect(up).toContain('FUNCTION public.gcos_financial_assert_tenant(TEXT)');
    expect(up).toContain('public.gcos_tenant_id() IS DISTINCT FROM p_tenant_id::CHARACTER(26)');
    expect(up).toContain('FINANCIAL_TENANT_CONTEXT_INVALID');
    expect(up).toContain('FINANCIAL_TENANT_MISMATCH');
  });

  it('contains the DEFINER functions used by the production adapter', () => {
    for (const fn of [
      'gcos_financial_record_event',
      'gcos_financial_get_event',
      'gcos_financial_transition_event',
      'gcos_financial_idempotency_get',
      'gcos_financial_idempotency_insert',
      'gcos_financial_idempotency_finalize',
      'gcos_financial_post_journal',
      'gcos_financial_get_journal',
      'gcos_financial_record_observation',
      'gcos_financial_get_reversal_state',
      'gcos_financial_upsert_reversal_state',
      'gcos_financial_resolve_reversal_accounts',
      'gcos_financial_write_audit',
      'gcos_financial_open_reconciliation',
      'gcos_financial_platform_visible',
      'gcos_financial_assert_tenant',
    ]) {
      expect(up).toContain(`FUNCTION public.${fn}`);
      expect(down).toContain(`DROP FUNCTION IF EXISTS public.${fn}`);
    }
  });
});
