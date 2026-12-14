import { createHash } from 'node:crypto';
import { isUlid } from '@gcos/shared';

export const MOCK_ONLY_FACT_MODE = 'MOCK_ONLY' as const;
export const ORDER_BINDING_POLICY_VERSION = 1;

/** Canonical JSON digest input. Key order MUST match 0027 json_build_object. */
export interface MockOrderBindingDigestInput {
  readonly factMode: 'MOCK_ONLY';
  readonly tenantId: string;
  readonly orderId: string;
  readonly orderItemId: string;
  readonly quoteId: string;
  readonly quoteHash: string;
  readonly checkoutAttemptId: string;
  readonly paymentEventId: string;
  readonly paymentEventRef: string;
  readonly financialEventId: string;
  readonly journalId: null;
  readonly amountMinor: string;
  readonly currency: string;
  readonly policyVersion: string;
}

export interface MockOrderBindingInput extends MockOrderBindingDigestInput {
  readonly bindingId: string;
  readonly orderNo: string;
  readonly paymentEventDigest: string;
  readonly financialEventDigest: string;
  readonly evidenceSha256: string;
}

export interface RecordedMockOrderBinding {
  readonly bindingId: string;
  readonly evidenceSha256: string;
  readonly duplicate: boolean;
}

const SHA256 = /^[0-9a-f]{64}$/;

/**
 * PostgreSQL `json_build_object(...)::text` emits `{"key" : value}` with a
 * space on both sides of the colon and `, ` between entries. JSON.stringify
 * emits `{"key":value}` instead. The SQL side is the authority for 0027, so
 * this serializer must reproduce its exact byte layout rather than reusing
 * the ledger-wide compact stableStringify helper.
 */
function canonical(input: MockOrderBindingDigestInput): string {
  const fields: Array<[string, string | null]> = [
    ['factMode', input.factMode],
    ['tenantId', input.tenantId],
    ['orderId', input.orderId],
    ['orderItemId', input.orderItemId],
    ['quoteId', input.quoteId],
    ['quoteHash', input.quoteHash],
    ['checkoutAttemptId', input.checkoutAttemptId],
    ['paymentEventId', input.paymentEventId],
    ['paymentEventRef', input.paymentEventRef],
    ['financialEventId', input.financialEventId],
    ['journalId', input.journalId],
    ['amountMinor', input.amountMinor],
    ['currency', input.currency],
    ['policyVersion', input.policyVersion],
  ];
  return `{${fields
    .map(([key, value]) => `${JSON.stringify(key)} : ${JSON.stringify(value)}`)
    .join(', ')}}`;
}

export function mockOrderBindingDigest(input: MockOrderBindingDigestInput): string {
  return createHash('sha256').update(canonical(input), 'utf8').digest('hex');
}

/** Fail-closed checks before the Settings adapter calls the DEFINER function. */
export function assertMockOrderBindingInput(input: MockOrderBindingInput): void {
  if (input.factMode !== MOCK_ONLY_FACT_MODE) throw new Error('ORDER_BINDING_FACT_MODE_INVALID');
  if (input.journalId !== null) throw new Error('ORDER_BINDING_JOURNAL_NOT_NULL');
  if (!isUlid(input.bindingId)) throw new Error('ORDER_BINDING_ID_INVALID');
  if (!isUlid(input.tenantId)) throw new Error('ORDER_BINDING_TENANT_INVALID');
  if (!isUlid(input.orderId)) throw new Error('ORDER_BINDING_ORDER_INVALID');
  if (!isUlid(input.orderItemId)) throw new Error('ORDER_BINDING_ITEM_INVALID');
  if (!isUlid(input.quoteId)) throw new Error('ORDER_BINDING_QUOTE_INVALID');
  if (!isUlid(input.checkoutAttemptId)) throw new Error('ORDER_BINDING_CHECKOUT_INVALID');
  if (!isUlid(input.paymentEventId)) throw new Error('ORDER_BINDING_PAYMENT_EVENT_INVALID');
  if (!isUlid(input.financialEventId)) throw new Error('ORDER_BINDING_FINANCIAL_EVENT_INVALID');
  if (!SHA256.test(input.quoteHash)) throw new Error('ORDER_BINDING_QUOTE_HASH_INVALID');
  if (!SHA256.test(input.paymentEventDigest))
    throw new Error('ORDER_BINDING_PAYMENT_DIGEST_INVALID');
  if (!SHA256.test(input.financialEventDigest))
    throw new Error('ORDER_BINDING_FINANCIAL_DIGEST_INVALID');
  if (!/^[A-Z]{3}$/.test(input.currency)) throw new Error('ORDER_BINDING_CURRENCY_INVALID');
  if (!/^\d+$/.test(input.amountMinor) || BigInt(input.amountMinor) <= 0n) {
    throw new Error('ORDER_BINDING_AMOUNT_INVALID');
  }
  if (input.policyVersion !== String(ORDER_BINDING_POLICY_VERSION)) {
    throw new Error('ORDER_BINDING_POLICY_INVALID');
  }
  if (mockOrderBindingDigest(input) !== input.evidenceSha256) {
    throw new Error('ORDER_BINDING_DIGEST_MISMATCH');
  }
}
