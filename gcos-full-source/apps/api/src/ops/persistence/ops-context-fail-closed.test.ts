/**
 * Phase38 R1.3.3.3 - buyer assertion fail-closed contract (application layer).
 *
 * A buyer-identity path MUST abort before any DB context is written when the
 * server secret is missing/empty/malformed. It must never silently skip, never
 * fall back to a bare app.user_id GUC, and never treat the request as anonymous.
 * No error message may contain key material.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { applyBuyerAssertionContext } from './ops-context';
import {
  BUYER_ASSERTION_GUC,
  BUYER_ASSERTION_SECRET_ENV,
  BUYER_REF_GUC,
} from '../../db/buyer-assertion';

const GOOD_HEX = '9c2f1d4e7a6b8035c1e9f7a2b4d608ef3a5c7d91e2b4f806a3c5d7e9f1b2a4c6';
const BUYER = 'guest_01J00000000000000000000BA1';

function fakeClient() {
  const calls: Array<[string, unknown[] | undefined]> = [];
  return {
    calls,
    query: async (text: string, values?: unknown[]) => {
      calls.push([text, values]);
      return { rows: [] };
    },
  };
}

describe('R1.3.3.3 buyer assertion fail-closed', () => {
  const original = process.env[BUYER_ASSERTION_SECRET_ENV];
  afterEach(() => {
    if (original === undefined) delete process.env[BUYER_ASSERTION_SECRET_ENV];
    else process.env[BUYER_ASSERTION_SECRET_ENV] = original;
  });

  it('FC-01 valid secret: writes buyer_ref, app.user_id and signed assertion', async () => {
    process.env[BUYER_ASSERTION_SECRET_ENV] = GOOD_HEX;
    const c = fakeClient();
    await applyBuyerAssertionContext(c, BUYER);
    // GUC names are either bound as $1 values or embedded in SQL text.
    const gucs = c.calls.map((x) => `${x[0]} ${String(x[1]?.[0] ?? '')}`);
    expect(gucs.some((g) => g.includes(BUYER_REF_GUC))).toBe(true);
    expect(gucs.some((g) => g.includes(BUYER_ASSERTION_GUC))).toBe(true);
    expect(gucs.some((g) => g.includes('app.user_id'))).toBe(true);
    const assertionCall = c.calls.find((x) => String(x[1]?.[0]) === BUYER_ASSERTION_GUC);
    expect(assertionCall).toBeDefined();
    expect(String(assertionCall?.[1]?.[1])).toMatch(
      /^v1\|guest_[0-9A-HJKMNP-TV-Z]{26}\|ops\|\d+\|[0-9a-f]{16,}\.[0-9a-f]{64}$/,
    );
  });

  it('FC-02 missing secret: throws, writes nothing', async () => {
    delete process.env[BUYER_ASSERTION_SECRET_ENV];
    const c = fakeClient();
    await expect(applyBuyerAssertionContext(c, BUYER)).rejects.toThrow('BUYER_ASSERTION_SECRET_INVALID');
    expect(c.calls.length).toBe(0);
  });

  it('FC-03 empty secret: throws, writes nothing', async () => {
    process.env[BUYER_ASSERTION_SECRET_ENV] = '';
    const c = fakeClient();
    await expect(applyBuyerAssertionContext(c, BUYER)).rejects.toThrow('BUYER_ASSERTION_SECRET_INVALID');
    expect(c.calls.length).toBe(0);
  });

  it('FC-04 malformed secret (wrong length): throws, writes nothing', async () => {
    process.env[BUYER_ASSERTION_SECRET_ENV] = 'abc123';
    const c = fakeClient();
    await expect(applyBuyerAssertionContext(c, BUYER)).rejects.toThrow('BUYER_ASSERTION_SECRET_INVALID');
    expect(c.calls.length).toBe(0);
  });

  it('FC-05 non-hex secret (64 chars): throws, writes nothing', async () => {
    process.env[BUYER_ASSERTION_SECRET_ENV] = 'z'.repeat(64);
    const c = fakeClient();
    await expect(applyBuyerAssertionContext(c, BUYER)).rejects.toThrow('BUYER_ASSERTION_SECRET_INVALID');
    expect(c.calls.length).toBe(0);
  });

  it('FC-06 invalid buyerRef: throws before reading secret, writes nothing', async () => {
    delete process.env[BUYER_ASSERTION_SECRET_ENV];
    const c = fakeClient();
    await expect(applyBuyerAssertionContext(c, 'attacker-supplied')).rejects.toThrow('OPS_CONTEXT_BUYER_INVALID');
    expect(c.calls.length).toBe(0);
  });

  it('FC-07 error never leaks key material', async () => {
    const secret = 'deadbeef'.repeat(8);
    process.env[BUYER_ASSERTION_SECRET_ENV] = secret; // 64 chars but invalid pattern may still throw for other reasons
    const c = fakeClient();
    try {
      await applyBuyerAssertionContext(c, 'bad-ref');
    } catch (e) {
      expect(String((e as Error).message)).not.toContain(secret);
    }
  });
});
