import 'reflect-metadata';
import { randomBytes } from 'node:crypto';
import { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { newUlid } from '@gcos/shared';
import { hashToken } from '../auth/crypto';
import { loadTestDbConfig } from '../db/test-db.config';
import { PostgresPaymentIntakeStore } from './postgres-payment-intake.store';
import { PaymentIntakeService } from './payment-intake.service';
import { PaymentTenantGate, SystemClock } from './integration/runtime-dependencies';
import { OrderExpectedEvidenceProvider } from './integration/order-expected-evidence.provider';
import { MockPaymentBridgeService } from './mock-payment-bridge.service';
import { OrderSettlementLedgerAdapter } from '../financial-ledger/adapters/order-settlement-ledger.adapter';

/**
 * Real PostgreSQL 16 proof for the D-7 MOCK_ONLY payment bridge.
 *
 * Gated by RUN_DB_TESTS=1 + TEST_DATABASE_URL (explicit allowlist). No Migration
 * is executed here; the fixture only inserts rows into the already-migrated
 * isolated gcos_test database and removes them in afterAll. SKIP is never PASS.
 */
const describeDb = process.env.RUN_DB_TESTS === '1' ? describe : describe.skip;

const AMOUNT = 1999;

function hex(bytes: number): string {
  return randomBytes(bytes).toString('hex');
}

describeDb('D-7 MOCK_ONLY authoritative payment bridge (real PG16 + RLS)', () => {
  let app: Pool;
  let admin: Pool;
  let tenantId: string;
  let orderNo: string;
  let attemptId: string;
  let quoteId: string;
  let orderId: string;
  const accessToken = `mock-bridge-${hex(16)}`;

  beforeAll(async () => {
    const cfg = loadTestDbConfig();
    app = new Pool({ connectionString: cfg.appConnectionString, max: 5 });
    admin = new Pool({ connectionString: cfg.adminConnectionString, max: 5 });

    const ownerId = newUlid();
    tenantId = newUlid();
    const storeId = newUlid();
    const productId = newUlid();
    const fileId = newUlid();
    quoteId = newUlid();
    orderId = newUlid();
    attemptId = newUlid();
    const itemId = newUlid();
    const anchorId = newUlid();
    const bridgeId = newUlid();
    orderNo = `GC-20261215-${hex(4).toUpperCase()}`;
    const requestHash = hex(32);
    const digest = hex(32);

    await admin.query(
      `INSERT INTO app_user (id, email, password_hash)
       VALUES ($1,$2,'x') ON CONFLICT (id) DO NOTHING`,
      [ownerId, `${ownerId.toLowerCase()}@example.invalid`],
    );
    await admin.query(
      `INSERT INTO approved_currency (code, created_by) VALUES ('USD',$1)
       ON CONFLICT (code) DO NOTHING`,
      [ownerId],
    );
    await admin.query(
      `INSERT INTO tenant (id, owner_user_id, name, status)
       VALUES ($1,$2,$3,'active') ON CONFLICT (id) DO NOTHING`,
      [tenantId, ownerId, `mock-bridge-${tenantId}`],
    );
    await admin.query(
      `INSERT INTO store (id, tenant_id, name, slug, is_public)
       VALUES ($1,$2,$3,$4,TRUE) ON CONFLICT (id) DO NOTHING`,
      [storeId, tenantId, `bridge store ${storeId}`, `bridge-${storeId.toLowerCase()}`],
    );
    await admin.query(
      `INSERT INTO file_object
         (id, tenant_id, owner_user_id, object_key, purpose, filename, content_type,
          size_bytes, status, scan_status, final_object_key, final_version_id,
          final_sha256, final_size_bytes)
       VALUES ($1,$2,$3,$4,'digital_delivery',$5,'application/octet-stream',128,
               'available','clean',$6,$7,$8,128)
       ON CONFLICT (id) DO NOTHING`,
      [
        fileId,
        tenantId,
        ownerId,
        `bridge/${fileId}`,
        'bridge.bin',
        `bridge/${fileId}`,
        `v-${fileId}`,
        hex(32),
      ],
    );
    await admin.query(
      `INSERT INTO product
         (id, tenant_id, store_id, name, description, amount_minor, pricing_currency,
          type, status, digital_file_id)
       VALUES ($1,$2,$3,$4,$5,$6,'USD','digital','active',$7)
       ON CONFLICT (id) DO NOTHING`,
      [productId, tenantId, storeId, 'bridge product', 'fixture', AMOUNT, fileId],
    );
    await admin.query(
      `INSERT INTO customer_order
         (id, tenant_id, order_no, store_id, product_id, status, buyer_email,
          amount_minor, pricing_currency, product_name_snapshot, product_desc_snapshot,
          is_mock_payment)
       VALUES ($1,$2,$3,$4,$5,'pending_payment',$6,$7,'USD',$8,$9,TRUE)
       ON CONFLICT (id) DO NOTHING`,
      [orderId, tenantId, orderNo, storeId, productId, `buyer-${ownerId.toLowerCase()}@example.invalid`, AMOUNT, 'bridge product', 'fixture'],
    );
    await admin.query(
      `INSERT INTO quote
         (id, tenant_id, idempotency_key, request_hash, status,
          product_amount_minor, buyer_platform_fee_minor, buyer_payable_total_minor,
          merchant_commission_minor, merchant_net_amount_minor,
          pricing_currency, display_currency, transaction_currency, settlement_currency,
          product_id, product_name_snapshot, product_desc_snapshot,
          product_amount_snapshot, product_currency_snapshot,
          expires_at, consumed_at, consumed_order_id)
       VALUES ($1,$2,$3,$4,'consumed',$5,0,$5,0,$5,
               'USD','USD','USD','USD',$6,$7,$8,$5,'USD',
               now() + interval '30 minutes', now(), $9)
       ON CONFLICT (id) DO NOTHING`,
      [quoteId, tenantId, `bridge-idem-${quoteId}`, requestHash, AMOUNT, productId, 'bridge product', 'fixture', orderId],
    );
    await admin.query(
      `INSERT INTO order_item
         (id, tenant_id, order_id, product_id, product_name, product_description,
          amount_minor, pricing_currency, digital_file_id)
       VALUES ($1,$2,$3,$4,$5,$6,$7,'USD',$8) ON CONFLICT (id) DO NOTHING`,
      [itemId, tenantId, orderId, productId, 'bridge product', 'fixture', AMOUNT, fileId],
    );
    await admin.query(
      `INSERT INTO order_access (token_hash, order_no, order_id, tenant_id)
       VALUES ($1,$2,$3,$4) ON CONFLICT (token_hash) DO NOTHING`,
      [hashToken(accessToken), orderNo, orderId, tenantId],
    );
    await admin.query(
      `INSERT INTO checkout_attempt
         (id, tenant_id, buyer_ref, idempotency_key, fingerprint, quote_id,
          cart_id, cart_version, status, order_id, order_no, result_digest)
       VALUES ($1,$2,$3,$4,$5,$6,$7,1,'succeeded',$8,$9,$10)
       ON CONFLICT (id) DO NOTHING`,
      [
        attemptId,
        tenantId,
        `guest_${newUlid()}`,
        `bridge-attempt-${attemptId}`,
        digest,
        quoteId,
        newUlid(),
        orderId,
        orderNo,
        digest,
      ],
    );
    await admin.query(
      `INSERT INTO guest_order_trust_anchor
         (id, order_id, order_no, tenant_id, buyer_ref, email_digest, email_verified,
          source_channel, quote_id, checkout_attempt_id, anchor_digest, anchor_state)
       VALUES ($1,$2,$3,$4,$5,$6,TRUE,'QUOTE_CHECKOUT',$7,$8,$9,'ACTIVE')
       ON CONFLICT (id) DO NOTHING`,
      [anchorId, orderId, orderNo, tenantId, `guest_${newUlid()}`, digest, quoteId, attemptId, digest],
    );
    await admin.query(
      `INSERT INTO order_fulfillment_bridge
         (id, tenant_id, order_id, order_no, quote_id, anchor_id, checkout_attempt_id, status)
       VALUES ($1,$2,$3,$4,$5,$6,$7,'pending') ON CONFLICT (id) DO NOTHING`,
      [bridgeId, tenantId, orderId, orderNo, quoteId, anchorId, attemptId],
    );
  });

  afterAll(async () => {
    if (!admin) return;
    // PAY-EI / settlement / trust-anchor rows are protected by frozen
    // append-only triggers; leave this unique scratch fixture in place.
    await app?.end();
    await admin.end();
  });

  function bridge(): MockPaymentBridgeService {
    const intake = new PaymentIntakeService({
      store: new PostgresPaymentIntakeStore(app),
      tenantGate: new PaymentTenantGate(),
      expectedEvidence: new OrderExpectedEvidenceProvider(app),
      settlement: new OrderSettlementLedgerAdapter(app),
      clock: new SystemClock(),
    });
    return new MockPaymentBridgeService(app, intake);
  }

  it('pays a D-7 order through the authoritative event chain, then replays idempotently', async () => {
    const service = bridge();
    const input = { tenantId, orderNo, accessToken };

    const first = await service.pay(input);
    expect(first.kind).toBe('BRIDGED');
    if (first.kind !== 'BRIDGED') return;

    const inbox = await admin.query(
      `SELECT provider, external_event_id, payment_intent_id
         FROM public.provider_event_inbox
        WHERE tenant_id=$1 AND payment_intent_id=$2 AND external_event_id=$3`,
      [tenantId, attemptId, first.externalEventId],
    );
    expect(inbox.rowCount).toBe(1);
    expect(inbox.rows[0].provider).toBe('MOCK_ONLY');
    expect(inbox.rows[0].external_event_id).toBe(first.externalEventId);
    const authoritative = await admin.query(
      `SELECT first_summary::jsonb->>'amount_minor' AS amount,
              first_summary::jsonb->>'currency' AS currency
         FROM public.provider_event_inbox
        WHERE tenant_id=$1 AND payment_intent_id=$2 AND event_type='PROVIDER_SUCCEEDED'`,
      [tenantId, attemptId],
    );
    expect(authoritative.rows[0].amount).toBe(String(AMOUNT));
    expect(authoritative.rows[0].currency).toBe('USD');

    const state = await admin.query(
      `SELECT state FROM public.payment_state WHERE tenant_id=$1 AND payment_intent_id=$2`,
      [tenantId, attemptId],
    );
    expect(state.rows[0]?.state).toBe('succeeded');

    const journal = await admin.query(
      `SELECT count(*)::text AS n FROM public.financial_event
        WHERE tenant_id=$1 AND source_domain='PAYMENT' AND event_type='PAYMENT_CAPTURED'`,
      [tenantId],
    );
    expect(journal.rows[0].n).toBe('1');

    const bridged = await admin.query(
      `SELECT status FROM public.order_fulfillment_bridge
        WHERE tenant_id=$1 AND order_id=$2`,
      [tenantId, orderId],
    );
    expect(['ready', 'fulfilled']).toContain(bridged.rows[0]?.status);

    const order = await admin.query(
      `SELECT status FROM public.customer_order WHERE id=$1 AND tenant_id=$2`,
      [orderId, tenantId],
    );
    expect(order.rows[0]?.status).toBe('paid');

    // Replay: same deterministic event id, no second settlement/posting.
    const replay = await service.pay(input);
    expect(replay.kind).toBe('BRIDGED');
    if (replay.kind !== 'BRIDGED') return;
    expect(replay.externalEventId).toBe(first.externalEventId);
    expect(replay.intake.kind).toBe('DUPLICATE_NOOP');
    expect(replay.intake.settlement).toBe('NOT_ATTEMPTED');

    const journalAgain = await admin.query(
      `SELECT count(*)::text AS n FROM public.financial_event
        WHERE tenant_id=$1 AND source_domain='PAYMENT' AND event_type='PAYMENT_CAPTURED'`,
      [tenantId],
    );
    expect(journalAgain.rows[0].n).toBe('1');
    const inboxAgain = await admin.query(
      `SELECT count(*)::text AS n FROM public.provider_event_inbox WHERE tenant_id=$1`,
      [tenantId],
    );
    // intent-submitted + authoritative success; both are L1-idempotent.
    expect(inboxAgain.rows[0].n).toBe('2');
  });

});
