import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = resolve(process.cwd(), '../..');
const read = (rel: string) => readFileSync(resolve(root, rel), 'utf8');
const up19 = read('infrastructure/db/0019_checkout_attempt.sql');
const down19 = read('infrastructure/db/0019_checkout_attempt.down.sql');
const up19Sql = up19
  .split('\n')
  .filter((l) => !l.trimStart().startsWith('--'))
  .join('\n');
const decision = read(
  'docs/recovery/post-zip-history/GCOS_MVP05_BUYER_CHECKOUT_CONTINUOUS_IMPLEMENTATION_001/DECISION_REQUEST_PENDING_TIMEOUT.md',
);

describe('S4 checkout_attempt Migration (file creation only; D-4)', () => {
  it('declares not executed and contains no default pending timeout', () => {
    expect(up19).toContain('NOT EXECUTED');
    // No default PENDING WINDOW / no scheduled reaper with a chosen minute value.
    expect(up19Sql).not.toMatch(/expires_at[^,]*DEFAULT/);
    expect(up19Sql).not.toMatch(/pending_timeout/i);
    expect(up19).toContain('PENDING TIMEOUT IS NOT FROZEN');
  });

  it('enforces scope (tenant,buyer_ref,idempotency_key)+fingerprint and one success per quote', () => {
    expect(up19Sql).toContain('UNIQUE (tenant_id, buyer_ref, idempotency_key)');
    expect(up19Sql).toContain('checkout_attempt_fingerprint_chk');
    expect(up19Sql).toContain("status = 'succeeded'");
    expect(up19Sql).toContain('checkout_attempt_quote_success_uq');
  });

  it('uses RLS FORCE and never grants hard delete', () => {
    expect(up19Sql).toContain('ENABLE ROW LEVEL SECURITY');
    expect(up19Sql).toContain('FORCE  ROW LEVEL SECURITY');
    expect(up19Sql).toContain('REVOKE DELETE ON public.checkout_attempt FROM gcos_app');
    expect(up19Sql.toUpperCase()).not.toContain('ON DELETE CASCADE');
    expect(down19).toContain('NOT EXECUTED');
  });

  it('adds no SECURITY DEFINER function and does not touch finalize', () => {
    expect(up19Sql.toUpperCase()).not.toContain('SECURITY DEFINER');
    expect(up19Sql).not.toContain('gcos_quote_order_finalize');
    expect(up19Sql).not.toContain('HISTORY_READ');
  });

  it('records the pending-timeout decision request as PENDING with no chosen value', () => {
    expect(decision).toContain('PENDING FOUNDER DECISION');
    expect(decision).toContain('DEFAULT TIMEOUT VALUE IN SOURCE: NONE');
  });
});
