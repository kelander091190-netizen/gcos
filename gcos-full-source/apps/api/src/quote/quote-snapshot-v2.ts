import {
  computeRequestHashV2,
  canonicalJson,
  RequestHashV2Error,
  type QuoteLineV2Input,
  type RequestHashV2Input,
} from './quote-request-hash-v2';

/**
 * Server-side multi-item Quote snapshot builder — D-6 / S3.
 *
 * PURE. Converts a trusted, server-loaded Cart (all items already repriced from
 * the product table under RLS) into:
 *   - deterministic quote_line rows (lineNo from 1, source order preserved),
 *   - a recomputed subtotal (BigInt, minor units), and
 *   - the canonical requestHash v2.
 *
 * The client submits NO monetary value and NO quantity here: every amount is
 * taken from the server-trusted `unitAmountMinor` snapshot. lineAmountMinor is
 * derived (unit * quantity) and subtotal is the sum of line amounts — never
 * accepted from input. This closes C-8 (requestHash blind to quantity/multi-item)
 * and the "only anchor item validated" gap without touching finalize.
 */

const HASH64_RE = /^[0-9a-f]{64}$/;
const MAX_SAFE = 9007199254740991n;

/** A server-trusted line loaded from cart_item joined to the live product row. */
export interface TrustedCartLine {
  readonly cartItemId: string;
  readonly productId: string;
  readonly productVersionId: string;
  readonly quantity: number;
  readonly optionSnapshotHash: string;
  readonly unitAmountMinor: number | bigint | string;
  readonly pricingCurrency: string;
  readonly regionCode: string;
}

export interface BuildQuoteSnapshotV2Input {
  readonly tenantId: string;
  readonly storeId: string;
  readonly cartId: string;
  readonly cartVersion: number;
  readonly buyerRef: string;
  readonly pricingCurrency: string;
  readonly regionCode: string;
  readonly lines: readonly TrustedCartLine[];
  readonly feePolicyVersion: string;
  readonly taxPolicyVersion: string;
  readonly feeLinesHash: string;
  readonly termsVersion: string;
}

export interface QuoteLineSnapshotRow {
  readonly lineNo: number;
  readonly cartItemId: string;
  readonly productId: string;
  readonly productVersionId: string;
  readonly quantity: number;
  readonly optionSnapshotHash: string;
  readonly unitAmountMinor: string;
  readonly lineAmountMinor: string;
  readonly pricingCurrency: string;
  readonly regionCode: string;
}

export interface QuoteSnapshotV2Result {
  readonly lines: readonly QuoteLineSnapshotRow[];
  readonly subtotalMinor: string;
  readonly requestHash: string;
  /** Canonical bytes actually hashed — exposed for evidence tests only. */
  readonly canonicalJson: string;
}

function fail(code: string, message: string): never {
  throw new RequestHashV2Error(code, message);
}

function toMinor(value: number | bigint | string, label: string): bigint {
  let n: bigint;
  if (typeof value === 'bigint') n = value;
  else if (typeof value === 'number') {
    if (!Number.isSafeInteger(value))
      fail('SNAP_AMOUNT_UNSAFE', `${label}: unsafe/non-integer Number`);
    n = BigInt(value);
  } else if (typeof value === 'string') {
    if (!/^\d+$/.test(value)) fail('SNAP_AMOUNT_INVALID', `${label}: digits required`);
    n = BigInt(value);
  } else fail('SNAP_AMOUNT_INVALID', `${label}: unsupported type`);
  if (n < 0n || n > MAX_SAFE) fail('SNAP_AMOUNT_RANGE', `${label}: out of range`);
  return n;
}

/**
 * Build the immutable multi-item snapshot. Fail-closed:
 *  - rejects an empty Cart, mixed currencies, duplicate cartItemId,
 *    duplicate productId (one line per product), out-of-range quantity;
 *  - recomputes every lineAmountMinor and the subtotal from trusted prices.
 */
export function buildQuoteSnapshotV2(input: BuildQuoteSnapshotV2Input): QuoteSnapshotV2Result {
  if (!Array.isArray(input.lines) || input.lines.length === 0) {
    fail('SNAP_CART_EMPTY', 'lines: cart has no items');
  }

  const seenCartItem = new Set<string>();
  const seenProduct = new Set<string>();
  let subtotal = 0n;

  const lines: QuoteLineSnapshotRow[] = input.lines.map((line, idx) => {
    const lineNo = idx + 1;
    if (!line.cartItemId || seenCartItem.has(line.cartItemId)) {
      fail('SNAP_CART_ITEM_DUP', `cartItemId duplicated at line ${lineNo}`);
    }
    seenCartItem.add(line.cartItemId);
    if (!line.productId || seenProduct.has(line.productId)) {
      fail('SNAP_PRODUCT_DUP', `productId duplicated at line ${lineNo}`);
    }
    seenProduct.add(line.productId);
    if (line.pricingCurrency !== input.pricingCurrency) {
      fail('SNAP_CURRENCY_MIX', `line ${lineNo}: currency differs from cart pricingCurrency`);
    }
    if (!Number.isSafeInteger(line.quantity) || line.quantity < 1 || line.quantity > 99) {
      fail('SNAP_QTY_INVALID', `line ${lineNo}: quantity out of [1,99]`);
    }
    if (!HASH64_RE.test(line.optionSnapshotHash)) {
      fail('SNAP_OPTION_HASH_INVALID', `line ${lineNo}: optionSnapshotHash must be 64-hex`);
    }
    const unit = toMinor(line.unitAmountMinor, `line ${lineNo} unitAmountMinor`);
    const lineAmount = unit * BigInt(line.quantity);
    if (lineAmount > MAX_SAFE)
      fail('SNAP_AMOUNT_RANGE', `line ${lineNo}: lineAmount exceeds 2^53-1`);
    subtotal += lineAmount;
    if (subtotal > MAX_SAFE) fail('SNAP_AMOUNT_RANGE', 'subtotal exceeds 2^53-1');

    return {
      lineNo,
      cartItemId: line.cartItemId,
      productId: line.productId,
      productVersionId: line.productVersionId,
      quantity: line.quantity,
      optionSnapshotHash: line.optionSnapshotHash,
      unitAmountMinor: unit.toString(),
      lineAmountMinor: lineAmount.toString(),
      pricingCurrency: line.pricingCurrency,
      regionCode: line.regionCode,
    };
  });

  const hashInput: RequestHashV2Input = {
    tenantId: input.tenantId,
    storeId: input.storeId,
    cartId: input.cartId,
    cartVersion: input.cartVersion,
    buyerRef: input.buyerRef,
    pricingCurrency: input.pricingCurrency,
    regionCode: input.regionCode,
    items: lines.map<QuoteLineV2Input>((l) => ({
      lineNo: l.lineNo,
      productId: l.productId,
      productVersionId: l.productVersionId,
      quantity: l.quantity,
      optionSnapshotHash: l.optionSnapshotHash,
      unitAmountMinor: l.unitAmountMinor,
      pricingCurrency: l.pricingCurrency,
    })),
    subtotalMinor: subtotal.toString(),
    feePolicyVersion: input.feePolicyVersion,
    taxPolicyVersion: input.taxPolicyVersion,
    feeLinesHash: input.feeLinesHash,
    termsVersion: input.termsVersion,
  };

  const requestHash = computeRequestHashV2(hashInput);
  // Build the exact canonical bytes for evidence. Mirrors computeRequestHashV2's
  // canonical object; both are derived from the same validated hashInput.
  const canonical = {
    v: 2,
    tenantId: hashInput.tenantId,
    storeId: hashInput.storeId,
    cartId: hashInput.cartId,
    cartVersion: hashInput.cartVersion,
    buyerRef: hashInput.buyerRef,
    pricingCurrency: hashInput.pricingCurrency,
    regionCode: hashInput.regionCode,
    items: lines.map((l) => ({
      lineNo: l.lineNo,
      productId: l.productId,
      productVersionId: l.productVersionId,
      quantity: l.quantity,
      optionSnapshotHash: l.optionSnapshotHash,
      unitAmountMinor: l.unitAmountMinor,
      lineAmountMinor: l.lineAmountMinor,
      pricingCurrency: l.pricingCurrency,
    })),
    subtotalMinor: hashInput.subtotalMinor,
    feePolicyVersion: hashInput.feePolicyVersion,
    taxPolicyVersion: hashInput.taxPolicyVersion,
    feeLinesHash: hashInput.feeLinesHash,
    termsVersion: hashInput.termsVersion,
  };

  return {
    lines,
    subtotalMinor: subtotal.toString(),
    requestHash,
    canonicalJson: canonicalJson(canonical),
  };
}
