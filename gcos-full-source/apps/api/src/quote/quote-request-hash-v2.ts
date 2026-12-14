import { createHash } from 'node:crypto';

/**
 * Canonical requestHash v2 — D-6 (APPROVED — A), design §4 of
 * MULTI_ITEM_QUOTE_INTEGRITY_DESIGN.
 *
 * SCOPE / TRUST MODEL
 *  - PURE function. No DB, no Redis, no clock, no randomness.
 *  - All inputs are SERVER-TRUSTED snapshots (product version, price, fee/tax
 *    policy versions, terms version). No client amount/quantity may reach here
 *    unchecked — callers must build these inputs from the persisted Cart/server
 *    policy tables.
 *  - v2 covers tenant/store/cartId/cartVersion/items/quantity/fee policy/currency/
 *    terms version. It is versioned with `v: 2` so v1 history is never rewritten.
 *  - Frozen boundary: does NOT touch 0013, finalize signature, or intent whitelist.
 *    The frozen `quote.request_hash` CHAR(64) column carries the v2 digest.
 *  - Canonicalization: object keys sorted lexicographically; no whitespace;
 *    integers only (no floats / no exponential); amounts in minor units as
 *    decimal integer strings; items sorted by lineNo ascending; currency upper
 *    case ISO-4217; output 64-char lowercase hex.
 */

const HASH64_RE = /^[0-9a-f]{64}$/;
const CURRENCY_RE = /^[A-Z]{3}$/;
const ULID_RE = /^[0-9A-HJKMNP-TV-Z]{26}$/;
const MAX_SAFE = 9007199254740991n;

export class RequestHashV2Error extends Error {
  constructor(
    public readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'RequestHashV2Error';
  }
}

function fail(code: string, message: string): never {
  throw new RequestHashV2Error(code, message);
}

/** Normalize an integer minor amount to a canonical decimal string (BigInt-safe). */
function toMinorString(value: number | bigint | string, label: string): string {
  let n: bigint;
  if (typeof value === 'bigint') {
    n = value;
  } else if (typeof value === 'number') {
    if (!Number.isSafeInteger(value))
      fail('V2_AMOUNT_UNSAFE', `${label}: unsafe or non-integer Number`);
    n = BigInt(value);
  } else if (typeof value === 'string') {
    if (!/^\d+$/.test(value)) fail('V2_AMOUNT_INVALID', `${label}: string must be digits`);
    n = BigInt(value);
  } else {
    fail('V2_AMOUNT_INVALID', `${label}: unsupported amount type`);
  }
  if (n < 0n || n > MAX_SAFE) fail('V2_AMOUNT_RANGE', `${label}: out of [0, 2^53-1]`);
  return n.toString();
}

function assertInt(value: number, label: string, min: number, max: number): void {
  if (!Number.isSafeInteger(value) || value < min || value > max) {
    fail('V2_INT_INVALID', `${label}: expected integer in [${min}, ${max}]`);
  }
}

function assertHash64(value: string, label: string): void {
  if (typeof value !== 'string' || !HASH64_RE.test(value)) {
    fail('V2_HASH_INVALID', `${label}: expected 64-char lowercase hex`);
  }
}

function assertCurrency(value: string, label: string): void {
  if (typeof value !== 'string' || !CURRENCY_RE.test(value)) {
    fail('V2_CURRENCY_INVALID', `${label}: expected uppercase ISO-4217 code`);
  }
}

function assertId(value: string, label: string): void {
  if (typeof value !== 'string' || value.length === 0 || value.length > 128) {
    fail('V2_ID_INVALID', `${label}: expected non-empty id (<=128 chars)`);
  }
}

/** One trusted snapshot line (maps to a quote_line row). */
export interface QuoteLineV2Input {
  readonly lineNo: number;
  readonly productId: string;
  readonly productVersionId: string;
  readonly quantity: number;
  readonly optionSnapshotHash: string;
  readonly unitAmountMinor: number | bigint | string;
  readonly pricingCurrency: string;
}

/** Full v2 hash input. Every field is server-derived. */
export interface RequestHashV2Input {
  readonly tenantId: string;
  readonly storeId: string;
  readonly cartId: string;
  readonly cartVersion: number;
  readonly buyerRef: string;
  readonly pricingCurrency: string;
  readonly regionCode: string;
  readonly items: readonly QuoteLineV2Input[];
  readonly subtotalMinor: number | bigint | string;
  readonly feePolicyVersion: string;
  readonly taxPolicyVersion: string;
  readonly feeLinesHash: string;
  readonly termsVersion: string;
}

/**
 * Deterministic canonical JSON: sorted keys, no whitespace, integers only.
 * Accepts string / safe-integer number / bigint / null / arrays / plain objects.
 */
export function canonicalJson(value: unknown): string {
  if (value === null) return 'null';
  if (typeof value === 'string') return JSON.stringify(value);
  if (typeof value === 'bigint') return value.toString();
  if (typeof value === 'number') {
    if (!Number.isSafeInteger(value))
      fail('V2_CANON_NONINTEGER', 'canonical number must be a safe integer');
    return String(value);
  }
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    const keys = Object.keys(obj).sort();
    return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalJson(obj[k])}`).join(',')}}`;
  }
  return fail('V2_CANON_TYPE', 'unsupported canonical value type');
}

/**
 * Compute the canonical requestHash v2 digest. Fail-closed on any malformed
 * or untrusted-shaped input.
 */
export function computeRequestHashV2(input: RequestHashV2Input): string {
  if (input === null || typeof input !== 'object')
    fail('V2_INPUT_INVALID', 'v2 input must be an object');

  assertId(input.tenantId, 'tenantId');
  if (!ULID_RE.test(input.tenantId)) fail('V2_ID_INVALID', 'tenantId: expected ULID');
  assertId(input.storeId, 'storeId');
  assertId(input.cartId, 'cartId');
  assertInt(input.cartVersion, 'cartVersion', 0, Number.MAX_SAFE_INTEGER);
  assertId(input.buyerRef, 'buyerRef');
  assertCurrency(input.pricingCurrency, 'pricingCurrency');
  assertId(input.regionCode, 'regionCode');

  if (!Array.isArray(input.items) || input.items.length === 0) {
    fail('V2_ITEMS_EMPTY', 'items: expected at least one line');
  }
  if (input.items.length > 200) fail('V2_ITEMS_LIMIT', 'items: line count exceeds 200');

  const seenLineNo = new Set<number>();
  const canonicalItems = [...input.items]
    .sort((a, b) => a.lineNo - b.lineNo)
    .map((line) => {
      assertInt(line.lineNo, 'lineNo', 1, 10000);
      if (seenLineNo.has(line.lineNo)) fail('V2_LINENO_DUP', `lineNo ${line.lineNo} duplicated`);
      seenLineNo.add(line.lineNo);

      if (!ULID_RE.test(line.productId)) fail('V2_ID_INVALID', 'productId: expected ULID');
      if (!ULID_RE.test(line.productVersionId))
        fail('V2_ID_INVALID', 'productVersionId: expected ULID');
      assertInt(line.quantity, 'quantity', 1, 99);
      assertHash64(line.optionSnapshotHash, 'optionSnapshotHash');
      assertCurrency(line.pricingCurrency, 'pricingCurrency(line)');

      const unit = toMinorString(line.unitAmountMinor, 'unitAmountMinor');
      const lineAmount = (BigInt(unit) * BigInt(line.quantity)).toString();
      if (BigInt(lineAmount) > MAX_SAFE) fail('V2_AMOUNT_RANGE', 'lineAmountMinor: exceeds 2^53-1');

      return {
        lineNo: line.lineNo,
        productId: line.productId,
        productVersionId: line.productVersionId,
        quantity: line.quantity,
        optionSnapshotHash: line.optionSnapshotHash,
        unitAmountMinor: unit,
        lineAmountMinor: lineAmount,
        pricingCurrency: line.pricingCurrency,
      };
    });

  const subtotal = toMinorString(input.subtotalMinor, 'subtotalMinor');
  assertId(input.feePolicyVersion, 'feePolicyVersion');
  assertId(input.taxPolicyVersion, 'taxPolicyVersion');
  assertHash64(input.feeLinesHash, 'feeLinesHash');
  assertId(input.termsVersion, 'termsVersion');

  const canonical = {
    v: 2,
    tenantId: input.tenantId,
    storeId: input.storeId,
    cartId: input.cartId,
    cartVersion: input.cartVersion,
    buyerRef: input.buyerRef,
    pricingCurrency: input.pricingCurrency,
    regionCode: input.regionCode,
    items: canonicalItems,
    subtotalMinor: subtotal,
    feePolicyVersion: input.feePolicyVersion,
    taxPolicyVersion: input.taxPolicyVersion,
    feeLinesHash: input.feeLinesHash,
    termsVersion: input.termsVersion,
  };

  return createHash('sha256').update(canonicalJson(canonical), 'utf8').digest('hex');
}
