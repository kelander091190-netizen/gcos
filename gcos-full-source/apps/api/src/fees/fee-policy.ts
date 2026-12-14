/**
 * Phase33 C — pure versioned fee-rule engine.
 *
 * No hardcoded rate exists here. The 2% figure from the commercial deck is a
 * *candidate* that must be injected as `feeBps = 200` by an approved policy;
 * this module never supplies a default production rate.
 *
 * All money math uses BigInt on integer minor units. Percentages are applied
 * in basis points with HALF_UP rounding expressed as integer arithmetic:
 *   fee = floor((amount * bps + 5000) / 10000)
 * There is no floating-point operation on any monetary value.
 */
import { createHash } from 'node:crypto';
import type {
  FeeBasis,
  FeeComputationInput,
  FeeComputationOutcome,
  FeePolicy,
  FeeSnapshot,
  MinorInput,
} from './fee-policy.types';

const CURRENCY_RE = /^[A-Z]{3}$/;
const BPS_DENOMINATOR = 10_000n;
const BPS_HALF = 5_000n;
const SCOPE_WILDCARD = '*';

/** Convert a boundary minor value to BigInt. Rejects float and unsafe ints. */
export function toMinorBigInt(value: MinorInput): bigint | null {
  if (typeof value === 'bigint') return value;
  if (typeof value === 'number') {
    return Number.isSafeInteger(value) ? BigInt(value) : null;
  }
  if (typeof value === 'string' && /^\d+$/.test(value)) {
    try {
      return BigInt(value);
    } catch {
      return null;
    }
  }
  return null;
}

/**
 * Exact basis-point fee on integer minor units. Exported so the legacy
 * `simulateFee` can share one integer-only implementation (no Math.round).
 */
export function computeBpsFeeMinor(amountMinor: number, bps: number): number {
  const amount = toMinorBigInt(amountMinor);
  if (amount === null || !Number.isSafeInteger(bps) || bps < 0 || bps > 10_000) {
    throw new RangeError('INVALID_BPS_FEE_INPUT');
  }
  const fee = (amount * BigInt(bps) + BPS_HALF) / BPS_DENOMINATOR;
  if (fee > BigInt(Number.MAX_SAFE_INTEGER)) throw new RangeError('FEE_OVERFLOW');
  return Number(fee);
}

function parseTimestamp(value: string): number | null {
  if (typeof value !== 'string' || value.length === 0) return null;
  const ms = Date.parse(value);
  return Number.isNaN(ms) ? null : ms;
}

function normalizePolicyBps(policy: FeePolicy): number | null {
  if (policy.ruleType === 'FIXED') {
    return policy.feeBps === undefined
      ? 0
      : Number.isSafeInteger(policy.feeBps) && policy.feeBps >= 0 && policy.feeBps <= 10_000
        ? policy.feeBps
        : null;
  }
  if (!Number.isSafeInteger(policy.feeBps)) return null;
  const bps = policy.feeBps as number;
  return bps >= 0 && bps <= 10_000 ? bps : null;
}

function normalizePolicyFixed(policy: FeePolicy): bigint | null {
  if (policy.ruleType === 'PERCENT') {
    return policy.fixedMinor === undefined ? 0n : toMinorBigInt(policy.fixedMinor);
  }
  if (policy.fixedMinor === undefined) return null;
  return toMinorBigInt(policy.fixedMinor);
}

function scopeMatches(
  policy: FeePolicy,
  input: Pick<FeeComputationInput, 'region' | 'businessType' | 'planId'>,
): boolean {
  return (
    policy.region === input.region &&
    policy.businessType === input.businessType &&
    (policy.planId === SCOPE_WILDCARD || policy.planId === input.planId)
  );
}

/** Deterministic, non-secret idempotency key for an immutable snapshot. */
export function feeSnapshotKey(input: {
  readonly policyId: string;
  readonly version: string;
  readonly currency: string;
  readonly region: string;
  readonly businessType: string;
  readonly planId: string;
  readonly amountMinor: string;
  readonly calculatedAt: string;
}): string {
  const canonical = [
    input.policyId,
    input.version,
    input.currency,
    input.region,
    input.businessType,
    input.planId,
    input.amountMinor,
    input.calculatedAt,
  ].join('|');
  return createHash('sha256').update(canonical, 'utf8').digest('hex');
}

/** Select exactly one active policy; ambiguous or missing matches fail closed. */
export function resolveActivePolicy(
  policies: readonly FeePolicy[],
  input: Pick<FeeComputationInput, 'currency' | 'region' | 'businessType' | 'planId'> & {
    readonly at: string;
  },
): FeePolicy | null {
  const at = parseTimestamp(input.at);
  if (at === null || !CURRENCY_RE.test(input.currency)) return null;
  const eligible = policies.filter(
    (policy) =>
      policy.currency === input.currency &&
      scopeMatches(policy, input) &&
      (parseTimestamp(policy.effectiveFrom) ?? Number.POSITIVE_INFINITY) <= at &&
      (policy.effectiveUntil === null
        ? true
        : (parseTimestamp(policy.effectiveUntil) ?? Number.NEGATIVE_INFINITY) > at),
  );
  if (eligible.length === 0) return null;
  const versions = new Set(eligible.map((policy) => policy.version));
  // Two rules with the same version for one scope is a governance conflict.
  if (versions.size !== eligible.length) return null;
  const froms = eligible.map((policy) => parseTimestamp(policy.effectiveFrom) ?? 0);
  const newestFrom = Math.max(...froms);
  const tied = eligible.filter((_, index) => froms[index] === newestFrom);
  // Two rules becoming effective at the same instant is a governance conflict.
  if (tied.length !== 1) return null;
  return tied[0] ?? null;
}

/**
 * Compute an immutable fee snapshot. Returns a result union rather than
 * throwing so callers cannot confuse a failed simulation with a zero fee.
 */
export function computeFee(policy: FeePolicy, input: FeeComputationInput): FeeComputationOutcome {
  const mode = 'INTERNAL_SIMULATION' as const;
  const amount = toMinorBigInt(input.orderAmountMinor);
  if (amount === null || amount < 0n) return { ok: false, code: 'INVALID_AMOUNT', mode };

  if (!CURRENCY_RE.test(input.currency) || !CURRENCY_RE.test(policy.currency)) {
    return { ok: false, code: 'INVALID_CURRENCY', mode };
  }
  if (input.currency !== policy.currency) {
    return { ok: false, code: 'CURRENCY_MISMATCH', mode };
  }
  if (!scopeMatches(policy, input)) return { ok: false, code: 'SCOPE_MISMATCH', mode };

  if (
    policy.policyId.length === 0 ||
    policy.version.length === 0 ||
    policy.approvalRef.length === 0 ||
    (policy.ruleType !== 'PERCENT' &&
      policy.ruleType !== 'FIXED' &&
      policy.ruleType !== 'FIXED_PLUS_PERCENT')
  ) {
    return { ok: false, code: 'INVALID_POLICY', mode };
  }

  const bps = normalizePolicyBps(policy);
  const fixed = normalizePolicyFixed(policy);
  const cap = policy.capMinor === undefined ? null : toMinorBigInt(policy.capMinor);
  if (bps === null || fixed === null || fixed < 0n || (cap !== null && cap < 0n)) {
    return { ok: false, code: 'INVALID_POLICY', mode };
  }
  if (
    (policy.ruleType === 'PERCENT' && (bps === 0 || fixed !== 0n)) ||
    (policy.ruleType === 'FIXED_PLUS_PERCENT' && (bps === 0 || fixed === 0n))
  ) {
    return { ok: false, code: 'INVALID_POLICY', mode };
  }

  const calculatedAt = input.calculatedAt ?? new Date().toISOString();
  const at = parseTimestamp(calculatedAt);
  const effectiveFrom = parseTimestamp(policy.effectiveFrom);
  const effectiveUntil =
    policy.effectiveUntil === null ? null : parseTimestamp(policy.effectiveUntil);
  if (
    at === null ||
    effectiveFrom === null ||
    (policy.effectiveUntil !== null && effectiveUntil === null) ||
    at < effectiveFrom ||
    (effectiveUntil !== null && at >= effectiveUntil)
  ) {
    return { ok: false, code: 'POLICY_NOT_EFFECTIVE', mode };
  }

  const percentComponent = (amount * BigInt(bps) + BPS_HALF) / BPS_DENOMINATOR;
  const fee = fixed + percentComponent;
  if (fee > amount) return { ok: false, code: 'FEE_EXCEEDS_ORDER', mode };
  if (cap !== null && fee > cap) return { ok: false, code: 'CAP_EXCEEDED', mode };

  const basis: FeeBasis = Object.freeze({
    ruleType: policy.ruleType,
    feeBps: policy.ruleType === 'FIXED' ? null : bps,
    fixedMinor: policy.ruleType === 'PERCENT' ? null : fixed.toString(),
    capMinor: cap === null ? null : cap.toString(),
    rounding: 'HALF_UP_INTEGER_MINOR',
  });

  const snapshot: FeeSnapshot = Object.freeze({
    mode,
    factLabel: 'INTERNAL_SIMULATION_OBSERVATION_ONLY',
    policyId: policy.policyId,
    ruleVersion: policy.version,
    originalAmountMinor: amount.toString(),
    platformFeeMinor: fee.toString(),
    currency: policy.currency,
    region: policy.region,
    businessType: policy.businessType,
    planId: input.planId,
    approvalRef: policy.approvalRef,
    basis,
    calculatedAt,
    snapshotKey: feeSnapshotKey({
      policyId: policy.policyId,
      version: policy.version,
      currency: policy.currency,
      region: policy.region,
      businessType: policy.businessType,
      planId: input.planId,
      amountMinor: amount.toString(),
      calculatedAt,
    }),
  });
  return { ok: true, snapshot };
}
