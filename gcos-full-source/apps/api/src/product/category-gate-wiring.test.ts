import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const read = (rel: string) => readFileSync(resolve(__dirname, '../../../../', rel), 'utf8');

/**
 * ONB-004 wiring guard (Phase-2): proves the category gate is invoked from
 * BOTH server-side entry points (product publish and quote/checkout path),
 * so a client cannot bypass it by calling the API directly.
 * Behaviour of the gate itself is covered in category-policy.service.test.ts.
 */
describe('ONB-004 server-side wiring (no UI bypass)', () => {
  it('product publish calls the category gate with publish operation', () => {
    const src = read('apps/api/src/product/product.service.ts');
    expect(src).toContain('private readonly categoryPolicy: CategoryPolicyService');
    expect(src).toMatch(/categoryPolicy\.check\([^)]*'publish'/);
    // P25-FIX-01: the gate lives in one authoritative assertPublishable()
    // method, invoked from BOTH the status transition and create-as-active.
    // Both call sites must run before their respective INSERT/UPDATE.
    const defIdx = src.indexOf('private async assertPublishable');
    const gateIdx = src.indexOf('categoryPolicy.check');
    expect(gateIdx).toBeGreaterThan(defIdx);
    const activeIdx = src.indexOf("if (target === 'active')");
    const updateIdx = src.indexOf('UPDATE product SET status');
    expect(src.slice(activeIdx, updateIdx)).toContain('this.assertPublishable(');
    const createActiveIdx = src.indexOf("if (status === 'active')");
    const insertIdx = src.indexOf('INSERT INTO product');
    expect(createActiveIdx).toBeGreaterThan(-1);
    expect(src.slice(createActiveIdx, insertIdx)).toContain('this.assertPublishable(');
  });

  it('quote creation (checkout predecessor) calls the gate with quote operation', () => {
    const src = read('apps/api/src/quote/quote.service.ts');
    expect(src).toContain('private readonly categoryPolicy: CategoryPolicyService');
    expect(src).toMatch(/categoryPolicy\.check\([^)]*'quote'/);
    expect(src).toContain(', category\n'); // SELECT reads product.category
    // Gate runs before quote INSERT (no credential issued for denied category).
    const gateIdx = src.indexOf('categoryPolicy.check');
    const insertIdx = src.indexOf('INSERT INTO quote');
    expect(gateIdx).toBeGreaterThan(0);
    expect(gateIdx).toBeLessThan(insertIdx);
  });

  it('gate is fail-closed on missing/unknown/error and never default-allows', () => {
    const src = read('apps/api/src/product/category-policy.service.ts');
    expect(src).toContain('Fail-closed');
    expect(src).toContain('ServiceUnavailableException');
    expect(src).toMatch(/rowCount \?\? 0\) === 0/);
    expect(src).toContain('if (!normalized)');
  });

  it('frozen checkout/finalize semantics untouched by the gate wiring', () => {
    const checkout = read('apps/api/src/buyer/buyer-checkout.service.ts');
    expect(checkout).toContain('order_fulfillment_bridge');
    expect(checkout).toContain('feeLinesHash = ZERO_HASH');
    const quote = read('apps/api/src/quote/quote.service.ts');
    // The gate adds no request_hash/finalize/intent modifications.
    expect(quote).not.toContain('categoryPolicy.check(requestHash');
  });

  it('modules wire the gate into both ProductModule and QuoteModule', () => {
    const pm = read('apps/api/src/product/product.module.ts');
    const qm = read('apps/api/src/quote/quote.module.ts');
    expect(pm).toContain('CategoryPolicyService');
    expect(qm).toContain('ProductModule');
  });
});
