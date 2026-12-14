import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = resolve(process.cwd(), '../..');
const read = (rel: string) => readFileSync(resolve(root, rel), 'utf8');
const sha = (rel: string) =>
  createHash('sha256')
    .update(readFileSync(resolve(root, rel)))
    .digest('hex');

const up18 = read('infrastructure/db/0018_quote_line.sql');
const down18 = read('infrastructure/db/0018_quote_line.down.sql');
/** Executable SQL only (header/comments intentionally mention frozen names). */
const up18Sql = up18
  .split('\n')
  .filter((line) => !line.trimStart().startsWith('--'))
  .join('\n');

describe('S3 quote_line Migration (file creation only; D-6)', () => {
  it('declares the file is not executed and has no data backfill', () => {
    expect(up18).toContain('NOT EXECUTED');
    expect(up18).toContain('NO BACKFILL');
    expect(down18).toContain('NOT EXECUTED');
  });

  it('defines the design §3.1 table with immutable, tenant-scoped composite constraints', () => {
    for (const col of [
      'product_version_id',
      'option_snapshot_hash',
      'unit_amount_minor',
      'line_amount_minor',
      'pricing_currency',
      'region_code',
    ]) {
      expect(up18).toContain(col);
    }
    expect(up18).toContain('UNIQUE (tenant_id, quote_id, line_no)');
    expect(up18).toContain('UNIQUE (tenant_id, quote_id, cart_item_id)');
    expect(up18).toContain('FOREIGN KEY (quote_id, tenant_id)');
    expect(up18).toContain('line_amount_minor = unit_amount_minor * quantity');
  });

  it('enables RLS FORCE with a tenant isolation policy', () => {
    expect(up18).toContain('ALTER TABLE public.quote_line ENABLE ROW LEVEL SECURITY');
    expect(up18).toContain('ALTER TABLE public.quote_line FORCE  ROW LEVEL SECURITY');
    expect(up18).toContain('tenant_id = public.gcos_tenant_id()');
  });

  it('does not add a SECURITY DEFINER function or break the frozen 0015 count', () => {
    // Immutability trigger must be INVOKER (no SECURITY DEFINER attribute).
    expect(up18Sql).toContain('RETURNS TRIGGER');
    expect(up18Sql.toUpperCase()).not.toContain('SECURITY DEFINER');
    expect(down18).toContain('DROP FUNCTION IF EXISTS public.gcos_quote_line_immutable()');
    // No buyer/merchant/app DELETE grant on the immutable snapshot table.
    expect(up18Sql.toUpperCase()).not.toContain(
      'GRANT SELECT, INSERT, UPDATE, DELETE ON public.quote_line',
    );
    expect(up18Sql).toContain('GRANT SELECT, INSERT ON public.quote_line TO gcos_app');
  });

  it('does not modify the frozen finalize signature or intent whitelist', () => {
    expect(up18Sql).not.toContain('gcos_quote_order_finalize');
    expect(up18Sql).not.toContain('HISTORY_READ');
  });

  it('does not grant hard delete or cascading deletes', () => {
    expect(up18.toUpperCase()).not.toContain('ON DELETE CASCADE');
  });

  it('keeps the frozen 0006/0013/0014/0015 files byte-identical to the continuous baseline', () => {
    const baseline = read(
      'docs/recovery/post-zip-history/GCOS_MVP05_BUYER_CHECKOUT_CONTINUOUS_IMPLEMENTATION_001/PHASE_AB_EVIDENCE.md',
    );
    for (const file of [
      '0006_orders_delivery.sql',
      '0013_quote_fee.sql',
      '0014_cart.sql',
      '0015_security_definer_owner_hardening.sql',
    ]) {
      const row = baseline.split('\n').find((line) => line.includes(`infrastructure/db/${file}`));
      expect(row).toBeDefined();
      const expected = row!.match(/[0-9a-f]{64}/)![0];
      expect(sha(`infrastructure/db/${file}`)).toBe(expected);
    }
  });
});
