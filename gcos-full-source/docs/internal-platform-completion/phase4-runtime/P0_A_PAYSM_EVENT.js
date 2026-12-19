#!/usr/bin/env node
/* Phase 4 P0-A: frozen PAY-SM reducer over a fresh mock payment event chain. */
'use strict';

const crypto = require('node:crypto');
const path = require('node:path');
const {
  canonicalEventKey,
  reducePayment,
  stateOf,
} = require(path.resolve(__dirname, '../../../packages/contracts/dist/payment-state-machine.js'));
const {
  mockOrderBindingDigest,
} = require(path.resolve(__dirname, '../../../apps/api/dist/order-binding/order-binding.domain.js'));

const ULID_CHARS = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
function uid(seed) {
  const digest = crypto.createHash('sha256').update(seed).digest();
  let out = '';
  for (let i = 0; i < 26; i += 1) out += ULID_CHARS[digest[i % digest.length] % 32];
  return out;
}
function sha256(value) {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

const nonce = `${Date.now()}-${crypto.randomBytes(8).toString('hex')}`;
const tenantId = uid(`phase4-p0a-tenant-${nonce}`);
const ownerId = uid(`phase4-p0a-owner-${nonce}`);
const storeId = uid(`phase4-p0a-store-${nonce}`);
const productId = uid(`phase4-p0a-product-${nonce}`);
const fileId = uid(`phase4-p0a-file-${nonce}`);
const quoteId = uid(`phase4-p0a-quote-${nonce}`);
const checkoutAttemptId = uid(`phase4-p0a-checkout-${nonce}`);
const cartId = uid(`phase4-p0a-cart-${nonce}`);
const orderId = uid(`phase4-p0a-order-${nonce}`);
const orderItemId = uid(`phase4-p0a-item-${nonce}`);
const entitlementId = uid(`phase4-p0a-ent-${nonce}`);
const anchorId = uid(`phase4-p0a-anchor-${nonce}`);
const bridgeId = uid(`phase4-p0a-bridge-${nonce}`);
const bindingId = uid(`phase4-p0a-binding-${nonce}`);
const paymentIntentId = uid(`phase4-p0a-payment-intent-${nonce}`);
const paymentEventId = uid(`phase4-p0a-payment-event-${nonce}`);
const externalEventId1 = uid(`phase4-p0a-ext-1-${nonce}`);
const externalEventId2 = uid(`phase4-p0a-ext-2-${nonce}`);
const financialEventId = uid(`phase4-p0a-fin-event-${nonce}`);
const journalId = uid(`phase4-p0a-journal-${nonce}`);
const buyerRef = `guest_${uid(`phase4-p0a-buyer-${nonce}`)}`;
const amountMinor = 10000;
const currency = 'USD';
const orderNo = `GC-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
const occurredAt = new Date().toISOString();

const evidence = {
  amount_minor: amountMinor,
  currency,
  transaction_currency: currency,
  order_reference: `order:${orderNo}`,
  provider_reference: `mock_pi_${paymentIntentId}`,
  tenant_id: tenantId,
  is_authoritative: true,
};

const event1 = {
  type: 'INTENT_CREATED',
  external_event_id: externalEventId1,
  payment_intent_id: paymentIntentId,
  tenant_id: tenantId,
  from: 'requires_payment',
  occurred_at: occurredAt,
};
const event2 = {
  type: 'PROVIDER_SUCCEEDED',
  external_event_id: externalEventId2,
  payment_intent_id: paymentIntentId,
  tenant_id: tenantId,
  from: 'processing',
  occurred_at: occurredAt,
  evidence,
};

let state = {
  state: 'requires_payment',
  seenEventIds: new Set(),
  seenEventDigests: {},
};
const intentResult = reducePayment(state, event1, evidence);
state = intentResult.state;
const successResult = reducePayment(state, event2, evidence);
state = successResult.state;
const duplicateResult = reducePayment(state, event2, evidence);

const quoteHash = sha256(`quote:${quoteId}:${nonce}`);
const paymentDigest1 = sha256(canonicalEventKey(event1));
const paymentDigest2 = sha256(canonicalEventKey(event2));
const financialDigest = sha256(`financial:${financialEventId}:${paymentDigest2}`);
const bindingEvidenceSha256 = mockOrderBindingDigest({
  factMode: 'MOCK_ONLY',
  tenantId,
  orderId,
  orderItemId,
  quoteId,
  quoteHash,
  checkoutAttemptId,
  paymentEventId,
  paymentEventRef: externalEventId2,
  financialEventId,
  journalId: null,
  amountMinor: String(amountMinor),
  currency,
  policyVersion: '1',
});

const output = {
  nonce,
  ids: {
    tenantId, ownerId, storeId, productId, fileId, quoteId, checkoutAttemptId, cartId,
    orderId, orderItemId, entitlementId, anchorId, bridgeId, bindingId,
    paymentIntentId, paymentEventId, externalEventId1, externalEventId2,
    financialEventId, journalId, buyerRef, orderNo,
  },
  amountMinor,
  currency,
  occurredAt,
  evidence,
  events: [event1, event2],
  reducer: {
    intent: {
      kind: intentResult.kind,
      from: intentResult.fact.from,
      to: stateOf(intentResult),
      reason: intentResult.fact.reason,
      fulfillment_signal: intentResult.fulfillment_signal,
    },
    success: {
      kind: successResult.kind,
      from: successResult.fact.from,
      to: stateOf(successResult),
      reason: successResult.fact.reason,
      fulfillment_signal: successResult.fulfillment_signal,
    },
    duplicate: {
      kind: duplicateResult.kind,
      to: stateOf(duplicateResult),
      fulfillment_signal: duplicateResult.fulfillment_signal,
    },
  },
  digests: {
    quoteHash,
    paymentDigest1,
    paymentDigest2,
    financialDigest,
    bindingEvidenceSha256,
  },
};

process.stdout.write(JSON.stringify(output));
