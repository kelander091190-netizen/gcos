import { describe, expect, it } from 'vitest';
import { computeBpsFeeMinor, computeFee, resolveActivePolicy } from './fee-policy';
import type { FeePolicy } from './fee-policy.types';

const AT = '2026-12-13T10:00:00.000Z';

function policy(overrides: Partial<FeePolicy> = {}): FeePolicy {
  return {
    policyId: 'POLICY-1',
    version: 'v1',
    ruleType: 'PERCENT',
    feeBps: 200, // 2% is an injected test parameter, never a module default
    currency: 'USD',
    region: 'US',
    businessType: 'PHYSICAL_GOODS',
    planId: 'PLAN-A',
    approvalRef: 'APPROVAL-001',
    effectiveFrom: '2026-01-01T00:00:00.000Z',
    effectiveUntil: null,
    ...overrides,
  };
}

function input(overrides: Record<string, unknown> = {}) {
  return {
    orderAmountMinor: 100_000,
    currency: 'USD',
    region: 'US',
    businessType: 'PHYSICAL_GOODS',
    planId: 'PLAN-A',
    calculatedAt: AT,
    ...overrides,
  };
}

describe('Phase33 C versioned fee policy engine (INTERNAL_SIMULATION)', () => {
  it('PERCENT: computes injected bps on integer minor amounts', () => {
    const result = computeFee(policy({ feeBps: 200 }), input());
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.snapshot.platformFeeMinor).toBe('2000');
  });

  it('FIXED: applies only the fixed minor charge, no percentage', () => {
    const result = computeFee(
      policy({ ruleType: 'FIXED', fixedMinor: '1500', feeBps: undefined }),
      input(),
    );
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.snapshot.platformFeeMinor).toBe('1500');
      expect(result.snapshot.basis.feeBps).toBeNull();
    }
  });

  it('FIXED_PLUS_PERCENT: adds fixed and percentage components exactly', () => {
    const result = computeFee(
      policy({ ruleType: 'FIXED_PLUS_PERCENT', fixedMinor: 500, feeBps: 200 }),
      input(),
    );
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.snapshot.platformFeeMinor).toBe('2500');
  });

  it('boundary: HALF_UP integer rounding at 0.5 minor, no floating point', () => {
    expect(computeBpsFeeMinor(1, 5000)).toBe(1);
    expect(computeBpsFeeMinor(1, 4999)).toBe(0);
    expect(computeBpsFeeMinor(3, 5000)).toBe(2);
    const result = computeFee(policy({ feeBps: 5000 }), input({ orderAmountMinor: 1 }));
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.snapshot.platformFeeMinor).toBe('1');
  });

  it('version: snapshot records ruleVersion and is deeply immutable', () => {
    const result = computeFee(policy({ version: 'v7', feeBps: 350 }), input());
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.snapshot.ruleVersion).toBe('v7');
    expect(Object.isFrozen(result.snapshot)).toBe(true);
    expect(Object.isFrozen(result.snapshot.basis)).toBe(true);
    expect(() => {
      (result.snapshot as { ruleVersion?: string }).ruleVersion = 'tampered';
    }).toThrow();
  });

  it('currency: invalid ISO code and policy/input mismatch are rejected', () => {
    expect(computeFee(policy(), input({ currency: 'usd' }))).toMatchObject({
      ok: false,
      code: 'INVALID_CURRENCY',
    });
    expect(computeFee(policy(), input({ currency: 'EUR' }))).toMatchObject({
      ok: false,
      code: 'CURRENCY_MISMATCH',
    });
  });

  it('scope mismatch: region / businessType / planId must match the policy', () => {
    expect(computeFee(policy(), input({ region: 'EU' }))).toMatchObject({
      ok: false,
      code: 'SCOPE_MISMATCH',
    });
    expect(computeFee(policy(), input({ businessType: 'DIGITAL' }))).toMatchObject({
      ok: false,
      code: 'SCOPE_MISMATCH',
    });
    expect(computeFee(policy(), input({ planId: 'PLAN-B' }))).toMatchObject({
      ok: false,
      code: 'SCOPE_MISMATCH',
    });
  });

  it('wildcard planId matches any plan but still records the concrete plan', () => {
    const result = computeFee(policy({ planId: '*' }), input({ planId: 'PLAN-Z' }));
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.snapshot.planId).toBe('PLAN-Z');
  });

  it('over-charge interception: fee above order amount is rejected', () => {
    const result = computeFee(
      policy({ ruleType: 'FIXED', fixedMinor: 2000, feeBps: undefined }),
      input({ orderAmountMinor: 1000 }),
    );
    expect(result).toMatchObject({ ok: false, code: 'FEE_EXCEEDS_ORDER' });
  });

  it('cap interception: configured ceiling is enforced exactly', () => {
    const result = computeFee(policy({ feeBps: 200, capMinor: 1000 }), input());
    expect(result).toMatchObject({ ok: false, code: 'CAP_EXCEEDED' });
  });

  it('effective window: exclusive effectiveUntil and missing approval fail closed', () => {
    expect(
      computeFee(policy({ effectiveFrom: '2026-12-14T00:00:00.000Z' }), input()),
    ).toMatchObject({ ok: false, code: 'POLICY_NOT_EFFECTIVE' });
    expect(
      computeFee(policy({ effectiveUntil: '2026-12-13T10:00:00.000Z' }), input()),
    ).toMatchObject({ ok: false, code: 'POLICY_NOT_EFFECTIVE' });
    expect(computeFee(policy({ approvalRef: '' }), input())).toMatchObject({
      ok: false,
      code: 'INVALID_POLICY',
    });
  });

  it('INVALID_POLICY: PERCENT rule without an injected bps cannot compute', () => {
    expect(computeFee(policy({ feeBps: undefined }), input())).toMatchObject({
      ok: false,
      code: 'INVALID_POLICY',
    });
    expect(computeFee(policy(), input({ orderAmountMinor: 1.5 }))).toMatchObject({
      ok: false,
      code: 'INVALID_AMOUNT',
    });
  });

  it('resolveActivePolicy selects the latest version and rejects ambiguity', () => {
    const older = policy({ version: 'v1', feeBps: 100, effectiveFrom: '2026-01-01T00:00:00.000Z' });
    const newer = policy({ version: 'v2', feeBps: 200, effectiveFrom: '2026-06-01T00:00:00.000Z' });
    const selected = resolveActivePolicy([older, newer], { ...input(), at: AT });
    expect(selected?.version).toBe('v2');
    expect(
      resolveActivePolicy([older, newer], { ...input(), at: '2026-03-01T00:00:00.000Z' })?.version,
    ).toBe('v1');
    expect(
      resolveActivePolicy([older, { ...newer, effectiveFrom: older.effectiveFrom }], {
        ...input(),
        at: AT,
      }),
    ).toBeNull();
  });

  it('snapshotKey is stable for one calc and changes with fee version', () => {
    const first = computeFee(policy(), input());
    const replay = computeFee(policy(), input());
    const changed = computeFee(policy({ version: 'v2' }), input());
    expect(first.ok && replay.ok && changed.ok).toBe(true);
    if (first.ok && replay.ok && changed.ok) {
      expect(first.snapshot.snapshotKey).toBe(replay.snapshot.snapshotKey);
      expect(first.snapshot.snapshotKey).not.toBe(changed.snapshot.snapshotKey);
      expect(first.snapshot.factLabel).toBe('INTERNAL_SIMULATION_OBSERVATION_ONLY');
    }
  });
});
