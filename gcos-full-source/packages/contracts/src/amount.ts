/**
 * GCOS M1-A.2 amount_minor boundary guard — conditional revision D-01.
 *
 * Scope: a DTO-boundary validation helper ONLY. It validates the INPUT shape of
 * `amount_minor` before a value is accepted into the contract layer. It does
 * NOT perform any payment arithmetic (fees, FX, refunds, cumulative totals).
 * Per PRD v2.2 FEE-004 / E3 and AGENTS.md INV: real money arithmetic in later
 * tasks MUST use BigInt or a deterministic Decimal with the approved rounding
 * mode; IEEE-754 number arithmetic on money is forbidden.
 *
 * Why a guard is needed: TypeScript `number` is IEEE-754 double precision and
 * is only exact for integers up to Number.MAX_SAFE_INTEGER (2^53-1 =
 * 9007199254740991). The frozen OpenAPI contract (docs/07 Money) uses
 * int64 (2^63-1), which is ~1024x larger. Accepting an amount_minor above the
 * safe limit via a `number` DTO silently loses precision at JSON.parse time —
 * before any business logic runs. D-01 therefore constrains the number DTO to
 * the safe-integer subset and rejects anything outside it.
 *
 * Rejection semantics: uses the EXISTING frozen error code VALIDATION_ERROR
 * (docs/07 components.schemas.Error; see response.ts). No new error code is
 * introduced. This is a temporary contract restriction for the Mock stage and
 * does not permanently abandon option B (decimal string + BigInt); a formal
 * payment/refund launch must re-review the amount representation.
 *
 * Traceability:
 *  - PRD v2.2 FEE-004 (L2205-2219): deterministic Decimal/minor units, no
 *    IEEE-754, boundary tests cover large amounts.
 *  - PRD v2.2 E3 (L4245): integer minor units or Decimal; no IEEE-754.
 *  - docs/04 §金额精度 (L131): integer minor units or Decimal; half-up.
 *  - docs/07 components.schemas.Money.amount_minor: integer, int64.
 *  - M1-A2_TA101_CONDITIONAL_REVIEW.md D-01.
 */

/** Maximum exact integer representable by the `number` amount_minor DTO. */
export const MAX_SAFE_AMOUNT_MINOR = Number.MAX_SAFE_INTEGER; // 9007199254740991

/** Frozen error code reused for rejection — never introduce a new code here. */
export type AmountValidationErrorCode = 'VALIDATION_ERROR';

/** Machine-readable reason for rejecting an amount_minor input. */
export type AmountRejectReason =
  | 'NOT_A_FINITE_NUMBER' // NaN, Infinity, -Infinity, non-number
  | 'NOT_AN_INTEGER' // fractional number
  | 'NEGATIVE' // value < 0
  | 'EXCEEDS_MAX_SAFE_INTEGER'; // value > Number.MAX_SAFE_INTEGER / unsafe integer

export type AmountMinorValidation =
  | { ok: true; value: number }
  | {
      ok: false;
      code: AmountValidationErrorCode;
      reason: AmountRejectReason;
      max_safe_amount_minor: number;
    };

/**
 * Validate an untrusted `amount_minor` input at the DTO boundary.
 *
 * Accepts only a finite, non-negative, safe integer <= Number.MAX_SAFE_INTEGER.
 * Returns the existing VALIDATION_ERROR code on rejection with an explicit
 * reason; the caller maps this to the frozen ErrorEnvelope.
 */
export function validateAmountMinor(value: unknown): AmountMinorValidation {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return reject('NOT_A_FINITE_NUMBER');
  }
  if (!Number.isInteger(value)) {
    return reject('NOT_AN_INTEGER');
  }
  if (value < 0) {
    return reject('NEGATIVE');
  }
  // Number.isSafeInteger also guards against non-exact integers beyond 2^53-1.
  if (value > MAX_SAFE_AMOUNT_MINOR || !Number.isSafeInteger(value)) {
    return reject('EXCEEDS_MAX_SAFE_INTEGER');
  }
  return { ok: true, value };
}

function reject(reason: AmountRejectReason): AmountMinorValidation {
  return {
    ok: false,
    code: 'VALIDATION_ERROR',
    reason,
    max_safe_amount_minor: MAX_SAFE_AMOUNT_MINOR,
  };
}
