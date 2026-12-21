import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const dbDir = resolve(process.cwd(), '../../infrastructure/db');
const up = readFileSync(
  resolve(dbDir, '0079_phase38_r1_3_6_tenant_assertion_constant_time_fix.sql'),
  'utf8',
);
const down = readFileSync(
  resolve(dbDir, '0079_phase38_r1_3_6_tenant_assertion_constant_time_fix.down.sql'),
  'utf8',
);

describe('Migration 0079 security rollback guard', () => {
  it('keeps the non-cancelling signature-difference accumulator in the forward migration', () => {
    expect(up).toContain('v_diff := v_diff + (ascii(substr(v_expected, v_i, 1)) # ascii(substr(v_sig, v_i, 1)))');
    expect(up).not.toContain('v_diff := v_diff # (ascii(substr(v_expected, v_i, 1))');
  });

  it('refuses automatic downgrade instead of restoring the verified vulnerable XOR accumulator', () => {
    expect(down).toContain('0079_DOWN_REFUSED_SECURITY_REGRESSION');
    expect(down).toContain('RAISE EXCEPTION');
    expect(down).not.toContain('CREATE OR REPLACE FUNCTION public.gcos_tenant_assert_valid');
    expect(down).not.toContain('v_diff := v_diff # (ascii(substr(v_expected, v_i, 1))');
  });
});
