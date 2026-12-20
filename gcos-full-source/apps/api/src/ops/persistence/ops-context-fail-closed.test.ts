/**
 * Phase38 R1.3.3.3 / R1.3.3.4 (P2-01) - buyer assertion fail-closed contract.
 *
 * A buyer-identity path MUST abort before any DB context is written when the
 * server secret is missing/empty/malformed. It must never silently skip, never
 * fall back to a bare app.user_id GUC, and never treat the request as anonymous.
 * No error message / log line may contain key material.
 *
 * R1.3.3.4 P2-01 fix: FC-07 previously used an INVALID buyerRef ('bad-ref'),
 * which throws OPS_CONTEXT_BUYER_INVALID BEFORE the secret is read, so the
 * secret-material error branch was never exercised. All fail-closed cases now
 * use a VALID buyerRef so the key-material branch is actually entered.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { applyBuyerAssertionContext } from './ops-context';
import {
  BUYER_ASSERTION_GUC,
  BUYER_ASSERTION_SECRET_ENV,
  BUYER_REF_GUC,
} from '../../db/buyer-assertion';

const GOOD_HEX = '9c2f1d4e7a6b8035c1e9f7a2b4d608ef3a5c7d91e2b4f806a3c5d7e9f1b2a4c6';
const BUYER = 'guest_01J00000000000000000000BA1';
const OTHER_BUYER = 'guest_01J00000000000000000000BB2';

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

/** Collect anything an implementation might emit as an error/log line. */
function captureLogs(): () => string {
  const chunks: string[] = [];
  const origError = console.error;
  const origWarn = console.warn;
  const origLog = console.log;
  vi.spyOn(console, 'error').mockImplementation((...args: unknown[]) => {
    chunks.push(args.map(String).join(' '));
  });
  vi.spyOn(console, 'warn').mockImplementation((...args: unknown[]) => {
    chunks.push(args.map(String).join(' '));
  });
  vi.spyOn(console, 'log').mockImplementation((...args: unknown[]) => {
    chunks.push(args.map(String).join(' '));
  });
  return () => {
    console.error = origError;
    console.warn = origWarn;
    console.log = origLog;
    return chunks.join('\n');
  };
}

function thrownMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

describe('R1.3.3.3/R1.3.3.4 buyer assertion fail-closed', () => {
  const original = process.env[BUYER_ASSERTION_SECRET_ENV];
  afterEach(() => {
    vi.restoreAllMocks();
    if (original === undefined) delete process.env[BUYER_ASSERTION_SECRET_ENV];
    else process.env[BUYER_ASSERTION_SECRET_ENV] = original;
  });

  it('FC-01 valid secret: writes buyer_ref, app.user_id and signed assertion', async () => {
    process.env[BUYER_ASSERTION_SECRET_ENV] = GOOD_HEX;
    const c = fakeClient();
    await applyBuyerAssertionContext(c, BUYER);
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

  it('FC-02 missing secret + VALID buyerRef: throws key error, writes nothing', async () => {
    delete process.env[BUYER_ASSERTION_SECRET_ENV];
    const c = fakeClient();
    await expect(applyBuyerAssertionContext(c, BUYER)).rejects.toThrow('BUYER_ASSERTION_SECRET_INVALID');
    expect(c.calls.length).toBe(0);
  });

  it('FC-03 empty secret + VALID buyerRef: throws key error, writes nothing', async () => {
    process.env[BUYER_ASSERTION_SECRET_ENV] = '';
    const c = fakeClient();
    await expect(applyBuyerAssertionContext(c, BUYER)).rejects.toThrow('BUYER_ASSERTION_SECRET_INVALID');
    expect(c.calls.length).toBe(0);
  });

  it('FC-04 malformed secret (wrong length) + VALID buyerRef: throws key error, writes nothing', async () => {
    process.env[BUYER_ASSERTION_SECRET_ENV] = 'abc123';
    const c = fakeClient();
    await expect(applyBuyerAssertionContext(c, BUYER)).rejects.toThrow('BUYER_ASSERTION_SECRET_INVALID');
    expect(c.calls.length).toBe(0);
  });

  it('FC-05 non-hex secret (64 chars) + VALID buyerRef: throws key error, writes nothing', async () => {
    process.env[BUYER_ASSERTION_SECRET_ENV] = 'z'.repeat(64);
    const c = fakeClient();
    await expect(applyBuyerAssertionContext(c, BUYER)).rejects.toThrow('BUYER_ASSERTION_SECRET_INVALID');
    expect(c.calls.length).toBe(0);
  });

  it('FC-06 invalid buyerRef: throws buyer error before reading secret, writes nothing', async () => {
    delete process.env[BUYER_ASSERTION_SECRET_ENV];
    const c = fakeClient();
    await expect(applyBuyerAssertionContext(c, 'attacker-supplied')).rejects.toThrow('OPS_CONTEXT_BUYER_INVALID');
    expect(c.calls.length).toBe(0);
  });

  /**
   * R1.3.3.4 P2-01 - the repaired FC-07. A VALID buyerRef is paired with a
   * 64-char NON-HEX secret so the failure is genuinely raised from the
   * key-material branch (BUYER_ASSERTION_SECRET_INVALID), not from the earlier
   * buyerRef shape guard. We then assert the secret never appears in the
   * thrown error message or in anything written to stdout/stderr.
   */
  it('FC-07 VALID buyerRef + malformed secret enters key branch and leaks nothing', async () => {
    const secret = 'zz'.repeat(32); // 64 chars, fails the /^[0-9a-fA-F]{64}$/ check
    process.env[BUYER_ASSERTION_SECRET_ENV] = secret;
    const flushLogs = captureLogs();
    const c = fakeClient();
    let thrown = '';
    let logs = '';
    try {
      await applyBuyerAssertionContext(c, BUYER);
      throw new Error('FC-07_EXPECTED_FAILURE_DID_NOT_HAPPEN');
    } catch (e) {
      thrown = thrownMessage(e);
    } finally {
      logs = flushLogs();
    }
    // The failure must be the key-material error, not the buyerRef guard and
    // not a generic failure — this proves we actually entered the secret branch.
    expect(thrown).toBe('BUYER_ASSERTION_SECRET_INVALID');
    expect(thrown).not.toContain(secret);
    expect(String(logs)).not.toContain(secret);
    // Nothing may be written to the DB context on a failed key resolution.
    expect(c.calls.length).toBe(0);
  });

  it('FC-08 no fallback to a bare app.user_id GUC when the secret is invalid', async () => {
    process.env[BUYER_ASSERTION_SECRET_ENV] = 'q'.repeat(64);
    const c = fakeClient();
    await expect(applyBuyerAssertionContext(c, BUYER)).rejects.toThrow('BUYER_ASSERTION_SECRET_INVALID');
    const wroteUserId = c.calls.some((x) => String(x[1]?.[0]) === 'app.user_id' || String(x[0]).includes('app.user_id'));
    expect(wroteUserId).toBe(false);
    const wroteAssertion = c.calls.some((x) => String(x[1]?.[0]) === BUYER_ASSERTION_GUC);
    expect(wroteAssertion).toBe(false);
  });

  it('FC-09 never degrades to an anonymous context: valid buyerRef + missing secret throws', async () => {
    delete process.env[BUYER_ASSERTION_SECRET_ENV];
    const c = fakeClient();
    await expect(applyBuyerAssertionContext(c, BUYER)).rejects.toThrow('BUYER_ASSERTION_SECRET_INVALID');
    // No transaction-local GUC of any kind may be set, so RLS stays closed.
    expect(c.calls.filter((x) => x[0].includes('set_config')).length).toBe(0);
  });

  it('FC-10 client-supplied buyerRef cannot substitute for the trusted principal', async () => {
    process.env[BUYER_ASSERTION_SECRET_ENV] = GOOD_HEX;
    const c = fakeClient();
    // A request-controlled value that merely looks like a buyer ref is still
    // rejected by shape validation; only the server-resolved principal passes.
    await expect(applyBuyerAssertionContext(c, 'guest_client_controlled')).rejects.toThrow('OPS_CONTEXT_BUYER_INVALID');
    expect(c.calls.length).toBe(0);
    // The genuinely server-resolved principal binds the assertion to itself.
    const c2 = fakeClient();
    await applyBuyerAssertionContext(c2, BUYER);
    const assertion = String(c2.calls.find((x) => String(x[1]?.[0]) === BUYER_ASSERTION_GUC)?.[1]?.[1]);
    expect(assertion).toContain(`|${BUYER}|`);
    expect(assertion).not.toContain(OTHER_BUYER);
  });
});
