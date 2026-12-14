import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = resolve(process.cwd(), '../..');
const read = (rel: string): string => readFileSync(resolve(root, rel), 'utf8');
const stripComments = (sql: string): string =>
  sql
    .split('\n')
    .filter((line) => !line.trimStart().startsWith('--'))
    .join('\n');

const up = read('infrastructure/db/0023_payment_event_intake.sql');
const down = read('infrastructure/db/0023_payment_event_intake.down.sql');
const upSql = stripComments(up);
const downSql = stripComments(down);

const tenantTables = [
  'provider_event_inbox',
  'event_conflict_record',
  'payment_state',
  'payment_operation',
  'operation_control',
  'operation_attempt',
  'payment_state_transition_audit',
  'alert_outbox',
  'worker_task',
  'recovery_audit',
] as const;

const definerFunctions = [
  'gcos_pay_ei_list_unknown_operations',
  'gcos_pay_ei_get_operation',
  'gcos_pay_ei_list_due_alerts',
  'gcos_pay_ei_claim_alert',
  'gcos_pay_ei_mark_alert_sent',
  'gcos_pay_ei_mark_alert_failed',
  'gcos_pay_ei_list_due_tasks',
  'gcos_pay_ei_claim_task',
  'gcos_pay_ei_complete_task',
  'gcos_pay_ei_fail_task',
  'gcos_pay_ei_reap_expired_tasks',
] as const;

describe('PAY-EI 0023 Migration — source-only boundary', () => {
  it('is explicitly not executed and does not touch frozen migrations or roles', () => {
    expect(up).toContain('SQL FILE CREATION / SOURCE REVIEW ONLY');
    expect(up).toContain('NOT EXECUTED');
    expect(down).toContain('NOT EXECUTED');
    expect(upSql).not.toMatch(/CREATE\s+(OR REPLACE\s+)?ROLE|ALTER\s+ROLE/i);
    expect(upSql).not.toContain('gcos_quote_order_finalize');
    expect(upSql).not.toContain('gcos_platform_owner_bootstrap');
    expect(upSql).not.toMatch(/connectionString|password\s*=/i);
  });

  it('creates all tenant tables with RLS ENABLE + FORCE and tenant policies', () => {
    for (const table of tenantTables) {
      expect(upSql).toMatch(
        new RegExp(`ALTER TABLE public\\.${table}\\s+ENABLE ROW LEVEL SECURITY`),
      );
      expect(upSql).toMatch(
        new RegExp(`ALTER TABLE public\\.${table}\\s+FORCE\\s+ROW LEVEL SECURITY`),
      );
      expect(upSql).toContain(`ON public.${table}`);
    }
    expect(upSql.match(/USING \(tenant_id = public\.gcos_tenant_id\(\)\)/g) ?? []).toHaveLength(
      tenantTables.length,
    );
    expect(
      upSql.match(/WITH CHECK \(tenant_id = public\.gcos_tenant_id\(\)\)/g) ?? [],
    ).toHaveLength(tenantTables.length);
  });

  it('declares required uniqueness, partial uniqueness and append-only guards', () => {
    expect(upSql).toContain(
      'CONSTRAINT provider_event_inbox_l1_uq UNIQUE (provider, external_event_id)',
    );
    expect(upSql).toContain('CONSTRAINT event_conflict_first_conflict_uq');
    expect(upSql).toContain('CONSTRAINT alert_outbox_dedupe_uq UNIQUE (tenant_id, dedupe_key)');
    expect(upSql).toContain('CONSTRAINT recovery_audit_evidence_ref_uq UNIQUE (evidence_ref)');
    expect(upSql).toContain('CREATE UNIQUE INDEX IF NOT EXISTS worker_task_recover_uq');
    expect(upSql).toContain("WHERE type = 'RECOVER_UNKNOWN' AND state <> 'DONE'");
    expect(upSql).toContain('CONSTRAINT payment_state_transition_audit_event_uq');
    expect(upSql.match(/CREATE TRIGGER pay_ei_.*_append_only/g) ?? []).toHaveLength(4);
  });

  it('uses fixed search_path for every SECURITY DEFINER function', () => {
    const blocks = upSql.match(/SECURITY DEFINER[\s\S]*?AS \$fn\$/g) ?? [];
    expect(blocks).toHaveLength(definerFunctions.length);
    for (const block of blocks) {
      expect(block).toContain('SET search_path = pg_catalog, public, pg_temp');
    }
    const guardStart = upSql.indexOf(
      'CREATE OR REPLACE FUNCTION public.gcos_pay_ei_append_only_guard()',
    );
    const guardEnd = upSql.indexOf('ALTER FUNCTION public.gcos_pay_ei_append_only_guard()');
    expect(guardStart).toBeGreaterThanOrEqual(0);
    expect(guardEnd).toBeGreaterThan(guardStart);
    expect(upSql.slice(guardStart, guardEnd)).not.toContain('SECURITY DEFINER');
  });

  it('applies least privilege to new objects only', () => {
    for (const table of tenantTables) {
      expect(upSql).toContain(`REVOKE ALL ON public.${table} FROM PUBLIC, gcos_app, gcos_test_app`);
      expect(upSql).toContain(`GRANT SELECT, INSERT ON public.${table} TO gcos_app`);
    }
    expect(upSql).not.toMatch(/GRANT DELETE ON public\./);
    expect(upSql).not.toMatch(/GRANT\s+ALL\s+ON\s+public\./);
    for (const fn of definerFunctions) {
      expect(upSql).toContain(`'${fn}'`);
    }
    expect(upSql).toContain('REVOKE ALL ON FUNCTION %s FROM PUBLIC, gcos_test_app');
    expect(upSql).toContain('GRANT EXECUTE ON FUNCTION %s TO gcos_app');
  });

  it('documents unified lock order and UNKNOWN semantics', () => {
    expect(up).toContain('operation_control -> operation_attempt');
    expect(upSql).toMatch(/status = 'UNKNOWN'/);
    expect(upSql).toContain(
      "decision IN ('CONFIRMED_COMMITTED','CONFIRMED_ROLLED_BACK','STILL_UNKNOWN')",
    );
  });
});

describe('PAY-EI 0023 DOWN — fail-closed source', () => {
  it('refuses destructive down while evidence tables are non-empty', () => {
    expect(downSql).toContain('PAY_EI_DOWN_EVENT_EVIDENCE_NOT_EMPTY');
    expect(downSql).toContain('PAY_EI_DOWN_CONFLICT_EVIDENCE_NOT_EMPTY');
    expect(downSql).toContain('PAY_EI_DOWN_TRANSITION_AUDIT_NOT_EMPTY');
    expect(downSql).toContain('PAY_EI_DOWN_RECOVERY_AUDIT_NOT_EMPTY');
    for (const fn of definerFunctions) {
      expect(downSql).toContain(`DROP FUNCTION IF EXISTS public.${fn}(`);
    }
    for (const table of tenantTables) {
      expect(downSql).toContain(`DROP TABLE IF EXISTS public.${table};`);
    }
  });
});
