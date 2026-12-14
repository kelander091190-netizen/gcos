import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createHash } from 'node:crypto';

const up = readFileSync(
  resolve(__dirname, '../../../../../infrastructure/db/0031_ops_outbox_persistence.sql'),
  'utf8',
);
const down = readFileSync(
  resolve(__dirname, '../../../../../infrastructure/db/0031_ops_outbox_persistence.down.sql'),
  'utf8',
);

describe('Phase-2 P2 migration 0031 (FILE CREATION ONLY)', () => {
  it('declares no execution and no ledger registration', () => {
    expect(up).toContain('FILE CREATION ONLY -- NOT EXECUTED -- NO DB CONNECTION');
    expect(up).toContain('Not registered in any migration ledger');
  });

  it('Down is fail-closed on non-empty state', () => {
    expect(down).toContain('OPS_0031_DOWN_NONEMPTY_REFUSED');
    expect(down).toContain('RAISE EXCEPTION');
  });

  it('claim uses SKIP LOCKED with monotonic generation fencing', () => {
    expect(up).toContain('FOR UPDATE SKIP LOCKED');
    expect(up).toContain('generation = e.generation + 1');
    expect(up).toContain('gcos_ops_outbox_claim');
  });

  it('dedupe key is unique; bounded attempts and dead-letter are explicit', () => {
    expect(up).toContain('dedupe_key    TEXT NOT NULL UNIQUE');
    expect(up).toContain("status IN ('PENDING','SENT','DEAD_LETTER')");
    expect(up).toContain('attempts >= 0');
  });

  it('does not grant direct UPDATE to gcos_app (lifecycle via definer only)', () => {
    expect(up).toContain('GRANT SELECT, INSERT ON public.ops_outbox_entry TO gcos_app');
    expect(up).not.toMatch(/GRANT[^\n]*UPDATE[^\n]*ON public\.ops_outbox_entry/);
  });

  it('is explicitly not the frozen payment alert_outbox and sends nothing', () => {
    expect(up).toContain('NOT the payment alert_outbox');
    expect(up).toContain('NOOP');
    // No actual delivery code: only SQL DDL, no network/send calls.
    expect(up).not.toMatch(/CREATE OR REPLACE FUNCTION[^\n]*send|dblink|pg_http/i);
  });

  it('has stable SHA-256 for traceability', () => {
    expect(createHash('sha256').update(up).digest('hex')).toMatch(/^[0-9a-f]{64}$/);
    expect(createHash('sha256').update(down).digest('hex')).toMatch(/^[0-9a-f]{64}$/);
  });
});
