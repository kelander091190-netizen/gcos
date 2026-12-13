/**
 * Phase33 C — versioned fee-rule domain types.
 *
 * Discipline (GCOS-PHASE33-... §6): a fee snapshot is an OBSERVATION / internal
 * simulation. It NEVER means GCOS has received, held or may spend money.
 * All monetary values are integer minor units plus an explicit currency;
 * IEEE-754 is never used for money arithmetic.
 */

export type FeeRuleType = 'PERCENT' | 'FIXED' | 'FIXED_PLUS_PERCENT';

export type FeeComputationMode = 'INTERNAL_SIMULATION';

/** Accepted integer-minor representations at the domain boundary. */
export type MinorInput = number | bigint | string;

/**
 * A versioned, governance-approved fee rule. `planId: '*'` means a
 * platform-wide rule; every other field must be an exact scope match.
 * `effectiveUntil` is exclusive: the rule is active for
 * `effectiveFrom <= at < effectiveUntil`.
 */
export interface FeePolicy {
  readonly policyId: string;
  readonly version: string;
  readonly ruleType: FeeRuleType;
  /** Basis points (1/100 of a percent). Required by PERCENT-family rules. */
  readonly feeBps?: number;
  /** Fixed integer minor charge. Required by FIXED-family rules. */
  readonly fixedMinor?: MinorInput;
  /** Optional hard ceiling for the computed fee, in integer minor units. */
  readonly capMinor?: MinorInput;
  readonly currency: string;
  readonly region: string;
  readonly businessType: string;
  readonly planId: string;
  /** Governance evidence (maker-checker / approval ticket reference). */
  readonly approvalRef: string;
  readonly effectiveFrom: string;
  readonly effectiveUntil: string | null;
}

export interface FeeComputationInput {
  readonly orderAmountMinor: MinorInput;
  readonly currency: string;
  readonly region: string;
  readonly businessType: string;
  readonly planId: string;
  /** ISO-8601 timestamp used for the effective-window check and the snapshot. */
  readonly calculatedAt?: string;
}

/** The immutable calculation basis recorded inside a snapshot. */
export interface FeeBasis {
  readonly ruleType: FeeRuleType;
  readonly feeBps: number | null;
  readonly fixedMinor: string | null;
  readonly capMinor: string | null;
  readonly rounding: 'HALF_UP_INTEGER_MINOR';
}

/**
 * Immutable historical snapshot. `Object.freeze` is applied at construction;
 * a persisted snapshot is append-only and is never recomputed retroactively.
 */
export interface FeeSnapshot {
  readonly mode: FeeComputationMode;
  readonly factLabel: 'INTERNAL_SIMULATION_OBSERVATION_ONLY';
  readonly policyId: string;
  readonly ruleVersion: string;
  readonly originalAmountMinor: string;
  readonly platformFeeMinor: string;
  readonly currency: string;
  readonly region: string;
  readonly businessType: string;
  readonly planId: string;
  readonly approvalRef: string;
  readonly basis: FeeBasis;
  readonly calculatedAt: string;
  /** Stable idempotency key for one (policy version, amount, scope, time) calc. */
  readonly snapshotKey: string;
}

export type FeeErrorCode =
  | 'INVALID_AMOUNT'
  | 'INVALID_CURRENCY'
  | 'CURRENCY_MISMATCH'
  | 'SCOPE_MISMATCH'
  | 'INVALID_POLICY'
  | 'POLICY_NOT_EFFECTIVE'
  | 'FEE_EXCEEDS_ORDER'
  | 'CAP_EXCEEDED';

export type FeeComputationOutcome =
  | { readonly ok: true; readonly snapshot: FeeSnapshot }
  | {
      readonly ok: false;
      readonly code: FeeErrorCode;
      readonly mode: FeeComputationMode;
    };
