import { assertCurrency, assertMinorAmount } from './money';

export type OwnerScope = 'TENANT' | 'PLATFORM';
export type SourceDomain =
  'ORDER' | 'PAYMENT' | 'REFUND' | 'PROVIDER' | 'SETTLEMENT' | 'FEE' | 'RECONCILIATION';
export type FinancialEventState =
  'OBSERVED' | 'POSTED' | 'REVERSED' | 'SUPERSEDED' | 'CANCELLED' | 'NEEDS_REVIEW';

export interface FinancialEventInput {
  readonly tenantId: string | null;
  readonly ownerScope: OwnerScope;
  readonly eventType: string;
  readonly sourceDomain: SourceDomain;
  readonly externalReference: string | null;
  readonly idempotencyScope: string;
  readonly idempotencyKey: string;
  readonly digest: string;
  readonly amountMinor: bigint;
  readonly currency: string;
  readonly effectiveAt: string;
  readonly policyVersion: number;
  readonly payloadSha256: string;
}

export interface FinancialEventRecord extends FinancialEventInput {
  readonly eventId: string;
  readonly firstDigest: string;
  readonly recordedState: 'OBSERVED' | 'NEEDS_REVIEW';
}

export interface EventStateTransition {
  readonly transitionId: string;
  readonly eventId: string;
  readonly tenantId: string | null;
  readonly ownerScope: OwnerScope;
  readonly state: FinancialEventState;
  readonly reasonCode: string | null;
  readonly evidenceRef: string | null;
}

export function assertFinancialEventInput(input: FinancialEventInput): void {
  if (input.ownerScope === 'TENANT' && !input.tenantId)
    throw new Error('TENANT_EVENT_MISSING_TENANT');
  if (input.ownerScope === 'PLATFORM' && input.tenantId !== null)
    throw new Error('PLATFORM_EVENT_TENANT_NOT_NULL');
  assertMinorAmount(input.amountMinor, 'event.amountMinor');
  assertCurrency(input.currency);
  if (!/^[a-f0-9]{64}$/.test(input.digest)) throw new Error('EVENT_DIGEST_INVALID');
  if (!/^[a-f0-9]{64}$/.test(input.payloadSha256)) throw new Error('EVENT_PAYLOAD_SHA_INVALID');
  if (!input.idempotencyKey) throw new Error('IDEMPOTENCY_KEY_EMPTY');
}

export function evaluateEventDigest(
  firstDigest: string,
  incomingDigest: string,
): 'DUPLICATE_NOOP' | 'FINANCIAL_IDEMPOTENCY_CONFLICT' {
  return firstDigest === incomingDigest ? 'DUPLICATE_NOOP' : 'FINANCIAL_IDEMPOTENCY_CONFLICT';
}

/**
 * Identity keys intentionally exclude the digest. Content changes must collide
 * with the first delivery so the first trusted digest is preserved and the
 * later delivery is classified as FINANCIAL_IDEMPOTENCY_CONFLICT.
 */
export function paymentEventIdempotencyKey(input: {
  readonly tenantId: string;
  readonly paymentIntentId: string;
  readonly externalEventId: string;
}): string {
  return `payment:${input.tenantId}:${input.paymentIntentId}:${input.externalEventId}`;
}

export function refundEventIdempotencyKey(input: {
  readonly tenantId: string;
  readonly refundId: string;
  readonly providerRefundReference: string;
  readonly status: string;
}): string {
  return `refund:${input.tenantId}:${input.refundId}:${input.providerRefundReference}:${input.status}`;
}

export function createRecordedEvent(
  eventId: string,
  input: FinancialEventInput,
): FinancialEventRecord {
  assertFinancialEventInput(input);
  return { ...input, eventId, firstDigest: input.digest, recordedState: 'OBSERVED' };
}
