/**
 * PAY-EI event normalization — consumes PAY-SM contracts; does not redefine them.
 *
 * L1 identity is (provider, external_event_id). L2 content digest is derived
 * from the frozen PAY-SM canonicalEventKey, so duplicate/conflict decisions in
 * the intake layer cannot drift from the reducer semantics.
 */

import { createHash } from 'node:crypto';
import {
  canonicalEventKey,
  PAYMENT_EVENT_TYPES,
  type CurrencyCode,
  type PaymentEvent,
  type PaymentEventType,
  type PaymentEvidence,
  type RetrieveAuthorityState,
  type Ulid,
} from '@gcos/contracts';
import type { NormalizedPaymentEvent, RawPaymentEvent } from './types';

export class PaymentIntakeError extends Error {
  constructor(
    readonly reason: string,
    message: string,
  ) {
    super(message);
    this.name = 'PaymentIntakeError';
  }
}

const EVENT_ALIASES: Readonly<Record<string, PaymentEventType>> = {
  'payment_intent.created': 'INTENT_CREATED',
  'payment_intent.processing': 'INTENT_CREATED',
  'payment_intent.succeeded': 'PROVIDER_SUCCEEDED',
  'payment_intent.payment_failed': 'PROVIDER_FAILED',
  'payment_intent.canceled': 'CANCELLED',
  'payment.timeout': 'TIMEOUT',
  'payment.retrieve': 'RETRIEVE_RESULT',
  requires_action: 'REQUIRES_ACTION',
  buyer_action_completed: 'BUYER_ACTION_COMPLETED',
};

const RETRIEVE_RESULTS: readonly RetrieveAuthorityState[] = [
  'processing',
  'succeeded',
  'failed',
  'needs_review',
];

function nonEmpty(value: string | undefined, field: string): string {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new PaymentIntakeError('INVALID_EVENT_FIELD', `${field} is required`);
  }
  return value;
}

function mapEventType(rawType: string): PaymentEventType {
  const normalized = rawType.trim();
  if ((PAYMENT_EVENT_TYPES as readonly string[]).includes(normalized)) {
    return normalized as PaymentEventType;
  }
  const alias = EVENT_ALIASES[normalized];
  if (!alias) {
    throw new PaymentIntakeError('UNMAPPED_EVENT_TYPE', `unmapped event type: ${rawType}`);
  }
  return alias;
}

function mapRetrieveResult(value: string | undefined): RetrieveAuthorityState | undefined {
  if (value === undefined) return undefined;
  if (!RETRIEVE_RESULTS.includes(value as RetrieveAuthorityState)) {
    throw new PaymentIntakeError('INVALID_RETRIEVE_RESULT', `invalid retrieve_result: ${value}`);
  }
  return value as RetrieveAuthorityState;
}

function buildEvidence(raw: RawPaymentEvent): PaymentEvidence {
  if (raw.is_authoritative !== true) {
    throw new PaymentIntakeError('EVIDENCE_NOT_AUTHORITATIVE', 'is_authoritative must be true');
  }
  return {
    amount_minor: requireAmount(raw.amount_minor),
    currency: nonEmpty(raw.currency, 'currency') as CurrencyCode,
    transaction_currency: nonEmpty(
      raw.transaction_currency,
      'transaction_currency',
    ) as CurrencyCode,
    order_reference: nonEmpty(raw.order_reference, 'order_reference'),
    provider_reference: nonEmpty(raw.provider_reference, 'provider_reference'),
    tenant_id: nonEmpty(raw.tenant_id, 'tenant_id') as Ulid,
    ...(raw.account_reference ? { account_reference: raw.account_reference as Ulid } : {}),
    is_authoritative: true,
  };
}

function requireAmount(value: number | undefined): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) {
    throw new PaymentIntakeError(
      'INVALID_AMOUNT_MINOR',
      'amount_minor must be a safe non-negative integer',
    );
  }
  return value;
}

/**
 * Convert one raw provider/webhook event into the frozen PAY-SM input plus an
 * immutable L1 digest. The `from` field is deliberately NOT accepted from the
 * caller; PAY-SM never trusts it.
 */
export function normalizePaymentEvent(raw: RawPaymentEvent): NormalizedPaymentEvent {
  const provider = nonEmpty(raw.provider, 'provider');
  const externalEventId = nonEmpty(raw.external_event_id, 'external_event_id');
  const paymentIntentId = nonEmpty(raw.payment_intent_id, 'payment_intent_id');
  const tenantId = nonEmpty(raw.tenant_id, 'tenant_id');
  const type = mapEventType(raw.type);
  const retrieveResult = mapRetrieveResult(raw.retrieve_result);

  const event: PaymentEvent = {
    type,
    external_event_id: externalEventId,
    payment_intent_id: paymentIntentId as Ulid,
    tenant_id: tenantId as Ulid,
    from: 'requires_payment',
    ...(raw.occurred_at ? { occurred_at: raw.occurred_at } : {}),
    ...(retrieveResult ? { retrieve_result: retrieveResult } : {}),
  };

  // PAY-SM requires PaymentEvidence for authoritative success/retrieve paths.
  // Other event types may omit it, but an explicit expected evidence is still
  // needed by the caller when the reducer asks for it.
  const expected = raw.is_authoritative === true ? buildEvidence(raw) : null;
  if (expected) {
    Object.assign(event, { evidence: expected });
  }

  const key = canonicalEventKey(event);
  const digest = createHash('sha256').update(key).digest('hex');
  const summary = JSON.stringify({
    type,
    external_event_id: externalEventId,
    payment_intent_id: paymentIntentId,
    tenant_id: tenantId,
    amount_minor: expected?.amount_minor ?? null,
    currency: expected?.currency ?? null,
    order_reference: expected?.order_reference ?? null,
    provider_reference: expected?.provider_reference ?? null,
    retrieve_result: retrieveResult ?? null,
  });

  return {
    provider,
    raw,
    event,
    expected,
    l1Key: `${provider}:${externalEventId}`,
    digest,
    summary,
  };
}
