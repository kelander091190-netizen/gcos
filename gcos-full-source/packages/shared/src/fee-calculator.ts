/**
 * FeeCalculator — S1-A pure fee calculation skeleton.
 *
 * Frozen-source mapping (DO NOT redefine business semantics here):
 *  - D1-02 five-amount relations: `docs/MVP05_S1_DESIGN_DECISIONS.md` §D1-02.
 *  - Service-layer BigInt / floor rule: `GCOS_MVP05_S1_MIGRATION_0013_DESIGN.md`
 *    §12 #1/#8 ("BigInt(product_minor) * BigInt(rate_bps) / 10000n", integer
 *    division == floor for non-negative amounts; never use JS Number for the
 *    intermediate multiplication).
 *  - REGION->GLOBAL fallback, no stacking, zero-fee => no FeeLine: design §3.3
 *    F-03 / §7.7 `gcos_fee_line_build` / §10 F-03.
 *  - Amount ceiling 2^53-1: design §3.2 quote CHECK / §12 #1.
 *  - fail-closed on unapproved currency: design §12 #9 / §7.7 F-04.
 *
 * SCOPE (S1-A authorization): PURE COMPUTATION ONLY.
 *  - No PostgreSQL connection, no SQL, no Repository/Service invocation.
 *  - Inputs are supplied by the caller; this module never reads a database.
 *  - OPEN-2 (amount mapping to customer_order.amount_minor) and OPEN-3
 *    (error-code mapping) are NOT decided here — see TODO markers below.
 */

/** 2^53-1: the frozen ceiling for every minor-unit amount (design §3.2). */
export const MAX_AMOUNT_MINOR = 9007199254740991n;

export const MAX_BPS = 10000;
export const MIN_BPS = 0;

/** The two independent fee types (design §3.3 CHECK / §7.7 v_types order). */
export const FEE_TYPES = ['buyer_platform_fee', 'merchant_commission'] as const;
export type FeeType = (typeof FEE_TYPES)[number];

/** Fee policy scope. STORE is intentionally excluded (D1-06 #3/#10). */
export type FeeScope = 'GLOBAL' | 'REGION';

/**
 * A minimal fee-policy view required for calculation. Mirrors the columns the
 * DB function reads (id/version/rate_bps/status/effective_at + scope keys).
 * This is a caller-supplied snapshot — never fetched from a DB by this module.
 */
export interface FeePolicySnapshot {
  scope: FeeScope;
  feeType: FeeType;
  rateBps: number;
  /** Only 'enabled' policies participate (design §7.7 / §10). */
  status: 'enabled' | 'draft' | 'disabled' | 'history';
  /** ISO-8601 timestamp; policy is eligible when effectiveAt <= pricingAt. */
  effectiveAt: string;
  /** Required for REGION scope; ignored for GLOBAL. */
  regionCode?: string;
  /** Opaque policy identity/version, carried into the FeeLine snapshot. */
  policyId: string;
  version: number;
}

export interface CalculateFeeInput {
  productAmountMinor: bigint | number | string;
  feeType: FeeType;
  regionCode: string;
  pricingAt: string;
  /** Caller-supplied, ordered policies; selection is done here (F-03). */
  policies: readonly FeePolicySnapshot[];
  /**
   * Approved-currency whitelist supplied by the caller (design §12 #9).
   * Empty/unlisted currency => fail-closed. S1-A does not read approved_currency.
   */
  approvedCurrencies: readonly string[];
  pricingCurrency: string;
}

export interface CalculatedFee {
  feeType: FeeType;
  amountMinor: bigint;
  rateBps: number;
  policyId: string;
  version: number;
}

/** Normalize a caller amount to bigint; reject unsafe/fractional inputs. */
export function toBigIntAmount(value: bigint | number | string): bigint {
  if (typeof value === 'bigint') return value;
  if (typeof value === 'number') {
    // Numbers at/above MAX_SAFE_INTEGER may already be imprecise: reject them.
    if (!Number.isSafeInteger(value)) {
      throw new RangeError('amount_minor: unsafe or non-integer Number; pass bigint or string');
    }
    return BigInt(value);
  }
  if (typeof value === 'string') {
    if (!/^\d+$/.test(value)) {
      throw new RangeError('amount_minor: string must be a non-negative integer of digits');
    }
    return BigInt(value);
  }
  throw new TypeError('amount_minor: unsupported type');
}

/** Assert a minor-unit amount satisfies [0, 2^53-1] (design §3.2). */
export function assertAmountCeiling(amount: bigint, label = 'amount_minor'): void {
  if (amount < 0n) throw new RangeError(`${label}: must be >= 0`);
  if (amount > MAX_AMOUNT_MINOR) {
    throw new RangeError(`${label}: exceeds 2^53-1 ceiling (fail-closed)`);
  }
}

/** bps must be within [0, 10000] (design §7.7 CHECK / §12 boundary tests). */
export function assertBps(rateBps: number): void {
  if (!Number.isInteger(rateBps)) throw new RangeError('rate_bps: must be an integer');
  if (rateBps < MIN_BPS || rateBps > MAX_BPS) {
    throw new RangeError(`rate_bps: must be within [${MIN_BPS}, ${MAX_BPS}]`);
  }
}

/**
 * Floor fee for a single amount+rate: floor(product * bps / 10000).
 * For non-negative integers, bigint division truncates toward zero == floor.
 * Never uses JS Number for the multiplication (design §12 #8 / F-06).
 */
export function computeFeeAmountMinor(productAmountMinor: bigint, rateBps: number): bigint {
  assertAmountCeiling(productAmountMinor, 'product_amount_minor');
  assertBps(rateBps);
  const fee = (productAmountMinor * BigInt(rateBps)) / 10000n;
  // Fee can never exceed the ceiling here given inputs are bounded and bps<=10000,
  // but assert to keep the invariant explicit and fail-closed.
  assertAmountCeiling(fee, 'fee_amount_minor');
  return fee; // floor; non-negative => no negative result
}

/**
 * F-03 policy selection: for a given fee_type, pick an enabled, effective REGION
 * policy matching regionCode; otherwise fall back to an enabled, effective GLOBAL.
 * REGION and GLOBAL are NEVER stacked. Draft/disabled/history/not-yet-effective
 * policies are excluded. Candidate uniqueness is guaranteed in DB by the
 * one_enabled partial index; here we fail-closed if more than one eligible
 * candidate exists in a scope (defensive, does not fabricate a choice).
 */
export function selectFeePolicy(
  feeType: FeeType,
  regionCode: string,
  pricingAt: string,
  policies: readonly FeePolicySnapshot[],
): FeePolicySnapshot | null {
  const eligible = (p: FeePolicySnapshot): boolean =>
    p.feeType === feeType && p.status === 'enabled' && p.effectiveAt <= pricingAt;

  const region = policies.filter(
    (p) => p.scope === 'REGION' && p.regionCode === regionCode && eligible(p),
  );
  if (region.length > 1) {
    throw new Error('REGION policy candidate not unique (one_enabled invariant violated)');
  }
  if (region.length === 1) return region[0]!;

  const global = policies.filter((p) => p.scope === 'GLOBAL' && eligible(p));
  if (global.length > 1) {
    throw new Error('GLOBAL policy candidate not unique (one_enabled invariant violated)');
  }
  return global.length === 1 ? global[0]! : null;
}

/** Currency must be in the caller-supplied approved whitelist (fail-closed). */
export function assertCurrencyApproved(pricingCurrency: string, approved: readonly string[]): void {
  if (!/^[A-Z]{3}$/.test(pricingCurrency)) {
    throw new RangeError('pricing_currency: must be a 3-letter uppercase ISO code');
  }
  if (!approved.includes(pricingCurrency)) {
    throw new Error(`pricing_currency ${pricingCurrency}: not approved (fail-closed)`);
  }
}

/**
 * Calculate the fee for one fee type. Returns null when no fee line should be
 * generated (zero fee / no eligible policy), matching D1-02 #6 & design §7.7.
 */
export function calculateFee(input: CalculateFeeInput): CalculatedFee | null {
  assertCurrencyApproved(input.pricingCurrency, input.approvedCurrencies);
  const product = toBigIntAmount(input.productAmountMinor);
  assertAmountCeiling(product, 'product_amount_minor');

  const policy = selectFeePolicy(input.feeType, input.regionCode, input.pricingAt, input.policies);
  // No policy, zero bps => zero fee => do not generate a FeeLine.
  if (policy === null || policy.rateBps === 0) return null;

  const amount = computeFeeAmountMinor(product, policy.rateBps);
  if (amount <= 0n) return null; // floor produced zero => no FeeLine
  return {
    feeType: input.feeType,
    amountMinor: amount,
    rateBps: policy.rateBps,
    policyId: policy.policyId,
    version: policy.version,
  };
}

export interface QuoteAmountsInput {
  productAmountMinor: bigint | number | string;
  buyerPlatformFeeMinor: bigint | number | string;
  merchantCommissionMinor: bigint | number | string;
}

/**
 * D1-02 five-amount relations (DB-side CHECK mirrored in pure form):
 *   buyer_payable_total = product + buyer_platform_fee   (excludes commission)
 *   merchant_net        = product - merchant_commission   (must be >= 0)
 * All results are bigint and bounded by 2^53-1 (fail-closed).
 *
 * TODO(OPEN-2): which Quote amount maps to customer_order.amount_minor is NOT
 * decided here. This helper only computes the five Quote-internal amounts;
 * it does not assert or produce the Order write value.
 */
export interface QuoteAmounts {
  productAmountMinor: bigint;
  buyerPlatformFeeMinor: bigint;
  buyerPayableTotalMinor: bigint;
  merchantCommissionMinor: bigint;
  merchantNetAmountMinor: bigint;
}

export function computeQuoteAmounts(input: QuoteAmountsInput): QuoteAmounts {
  const product = toBigIntAmount(input.productAmountMinor);
  const buyerFee = toBigIntAmount(input.buyerPlatformFeeMinor);
  const commission = toBigIntAmount(input.merchantCommissionMinor);
  for (const [label, v] of [
    ['product_amount_minor', product],
    ['buyer_platform_fee_minor', buyerFee],
    ['merchant_commission_minor', commission],
  ] as const) {
    assertAmountCeiling(v, label);
  }
  const buyerPayable = product + buyerFee; // commission excluded (D1-02 #7)
  const merchantNet = product - commission;
  if (merchantNet < 0n) {
    throw new RangeError('merchant_net_amount_minor: must be >= 0 (D1-02 #5, fail-closed)');
  }
  assertAmountCeiling(buyerPayable, 'buyer_payable_total_minor');
  assertAmountCeiling(merchantNet, 'merchant_net_amount_minor');
  return {
    productAmountMinor: product,
    buyerPlatformFeeMinor: buyerFee,
    buyerPayableTotalMinor: buyerPayable,
    merchantCommissionMinor: commission,
    merchantNetAmountMinor: merchantNet,
  };
}

/** Serialize a bigint minor amount to a decimal string (no precision loss). */
export function amountToString(amount: bigint): string {
  return amount.toString();
}
