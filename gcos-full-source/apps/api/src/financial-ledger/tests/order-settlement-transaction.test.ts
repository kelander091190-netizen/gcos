import { describe, expect, it } from 'vitest';
import type { Pool, PoolClient } from 'pg';
import { withTenant } from '../../db/database.module';
import {
  ClientSettlementTransaction,
  OrderSettlementLedgerAdapter,
} from '../adapters/order-settlement-ledger.adapter';
import type { JournalDraft } from '../domain/journal';

const TENANT = '01J0000000000000000000000A';
const ORDER = '01J0000000000000000000000M';
const INTENT = '01J0000000000000000000000P';
const QUOTE = '01J0000000000000000000000Q';
const EVENT = '01J0000000000000000000000E';
const JOURNAL = '01J0000000000000000000000J';
const DIGEST = 'd'.repeat(64);

interface FakeState {
  readonly executed: string[];
  committed: boolean;
  rolledBack: boolean;
  orderStatus: string;
  failJournal: boolean;
  entitlementPresent: boolean;
  entitlementStatus: string;
  bridgePresent: boolean;
  bridgeStatus: string;
}

function makePool(state: FakeState): { pool: Pool; client: PoolClient } {
  const client = {
    query: async (sql: string, params?: readonly unknown[]) => {
      const normalized = sql.replace(/\s+/g, ' ').trim();
      state.executed.push(normalized);
      if (normalized.includes('public.gcos_financial_write_audit')) {
        state.executed.push(JSON.stringify(params ?? []));
      }
      const upper = normalized.toUpperCase();

      if (upper === 'BEGIN') return { rows: [], rowCount: 0 };
      if (upper === 'COMMIT') {
        state.committed = true;
        return { rows: [], rowCount: 0 };
      }
      if (upper === 'ROLLBACK') {
        state.rolledBack = true;
        state.orderStatus = 'pending_payment';
        return { rows: [], rowCount: 0 };
      }
      if (normalized.includes('set_config')) return { rows: [], rowCount: 0 };

      if (normalized.includes('SELECT o.id AS order_id')) {
        return {
          rows: [
            {
              order_id: ORDER,
              order_no: 'GC-20261202-0001',
              order_item_id: '01J0000000000000000000000N',
              payment_event_digest: DIGEST,
              quote_id: QUOTE,
              request_hash: DIGEST,
              product_amount_minor: '10000',
              buyer_platform_fee_minor: '0',
              merchant_commission_minor: '0',
              buyer_payable_total_minor: '10000',
              merchant_net_amount_minor: '10000',
              pricing_currency: 'USD',
              transaction_currency: 'USD',
            },
          ],
          rowCount: 1,
        };
      }
      if (normalized.includes('SELECT status FROM public.customer_order')) {
        return { rows: [{ status: state.orderStatus }], rowCount: 1 };
      }
      if (normalized.includes('SELECT id FROM public.customer_order')) {
        return state.orderStatus === 'paid'
          ? { rows: [{ id: ORDER }], rowCount: 1 }
          : { rows: [], rowCount: 0 };
      }
      if (normalized.includes('UPDATE public.customer_order')) {
        state.orderStatus = 'paid';
        return { rows: [], rowCount: 1 };
      }
      if (normalized.includes('SELECT id FROM public.delivery_entitlement')) {
        return state.entitlementPresent && state.entitlementStatus === 'active'
          ? { rows: [{ id: '01J0000000000000000000000D' }], rowCount: 1 }
          : { rows: [], rowCount: 0 };
      }
      if (normalized.includes('SELECT i.id, i.digital_file_id')) {
        return {
          rows: [
            {
              id: '01J0000000000000000000000I',
              digital_file_id: '01J0000000000000000000000F',
              buyer_email: 'buyer@example.test',
            },
          ],
          rowCount: 1,
        };
      }
      if (normalized.includes('INSERT INTO public.delivery_entitlement')) {
        return { rows: [], rowCount: 1 };
      }
      if (normalized.includes('SELECT status FROM public.order_fulfillment_bridge')) {
        return state.bridgePresent
          ? { rows: [{ status: state.bridgeStatus }], rowCount: 1 }
          : { rows: [], rowCount: 0 };
      }
      if (normalized.includes('UPDATE public.order_fulfillment_bridge')) {
        if (!state.bridgePresent || !['pending', 'ready'].includes(state.bridgeStatus)) {
          return { rows: [], rowCount: 0 };
        }
        state.bridgeStatus = 'fulfilled';
        return { rows: [], rowCount: 1 };
      }
      if (normalized.includes('public.gcos_financial_record_event')) {
        return { rows: [{ payload: { eventId: EVENT } }], rowCount: 1 };
      }
      if (normalized.includes('public.gcos_order_binding_insert_v1')) {
        return {
          rows: [
            {
              payload: {
                bindingId: '01J0000000000000000000000B',
                evidenceSha256: 'e'.repeat(64),
                duplicate: false,
              },
            },
          ],
          rowCount: 1,
        };
      }
      if (normalized.includes('public.gcos_financial_post_journal')) {
        if (state.failJournal) throw new Error('JOURNAL_FAILED');
        return { rows: [{ payload: { journalId: JOURNAL } }], rowCount: 1 };
      }
      if (
        normalized.includes('public.gcos_financial_transition_event') ||
        normalized.includes('public.gcos_financial_idempotency_finalize') ||
        normalized.includes('public.gcos_financial_write_audit')
      ) {
        return { rows: [], rowCount: 1 };
      }
      return { rows: [], rowCount: 0 };
    },
    release: () => undefined,
  } as unknown as PoolClient;

  return {
    pool: { connect: async () => client } as unknown as Pool,
    client,
  };
}

function newState(): FakeState {
  return {
    executed: [],
    committed: false,
    rolledBack: false,
    orderStatus: 'pending_payment',
    failJournal: false,
    entitlementPresent: true,
    entitlementStatus: 'active',
    bridgePresent: true,
    bridgeStatus: 'ready',
  };
}

const settlementInput = {
  tenantId: TENANT,
  paymentIntentId: INTENT,
  orderReference: 'GC-20261202-0001',
  externalEventId: 'evt_001',
};

describe('OrderSettlementLedgerAdapter', () => {
  it('commits order CAS, entitlement, bridge, event, transition, idempotency and audit in one transaction', async () => {
    const state = newState();
    const { pool } = makePool(state);
    const adapter = new OrderSettlementLedgerAdapter(pool);

    const outcome = await adapter.markPaidOnce(settlementInput);

    expect(outcome).toBe('FULFILLED');
    expect(state.committed).toBe(true);
    expect(state.rolledBack).toBe(false);
    expect(state.orderStatus).toBe('paid');
    expect(state.executed.some((sql) => sql.includes('UPDATE public.customer_order'))).toBe(true);
    expect(
      state.executed.some((sql) => sql.includes('INSERT INTO public.delivery_entitlement')),
    ).toBe(true);
    expect(
      state.executed.some((sql) => sql.includes('UPDATE public.order_fulfillment_bridge')),
    ).toBe(true);
    expect(state.executed.some((sql) => sql.includes('gcos_financial_record_event'))).toBe(true);
    expect(state.executed.some((sql) => sql.includes('gcos_financial_transition_event'))).toBe(
      true,
    );
    expect(state.executed.some((sql) => sql.includes('gcos_financial_idempotency_finalize'))).toBe(
      true,
    );
    expect(state.executed.some((sql) => sql.includes('gcos_financial_write_audit'))).toBe(true);
    expect(state.executed.some((sql) => sql.includes('gcos_financial_record_observation'))).toBe(
      true,
    );
    expect(state.executed.some((sql) => sql.includes('gcos_order_binding_insert_v1'))).toBe(true);
    expect(state.executed.some((sql) => sql.includes('gcos_financial_post_journal'))).toBe(false);
  });

  it('returns ALREADY_FULFILLED for a paid order without a second settlement', async () => {
    const state = newState();
    state.orderStatus = 'paid';
    state.bridgeStatus = 'fulfilled';
    const { pool } = makePool(state);
    const adapter = new OrderSettlementLedgerAdapter(pool);

    expect(await adapter.markPaidOnce(settlementInput)).toBe('ALREADY_FULFILLED');
    expect(state.executed.some((sql) => sql.includes('gcos_financial_record_event'))).toBe(false);
    expect(
      state.executed.some((sql) => sql.includes('PAYMENT_SETTLEMENT_ALREADY_PAID_INCONSISTENT')),
    ).toBe(false);
  });

  it.each([
    [
      'missing entitlement',
      (state: FakeState) => {
        state.entitlementPresent = false;
      },
      'ENTITLEMENT_MISSING',
    ],
    [
      'inactive entitlement',
      (state: FakeState) => {
        state.entitlementStatus = 'revoked';
      },
      'ENTITLEMENT_MISSING',
    ],
    [
      'missing bridge',
      (state: FakeState) => {
        state.bridgePresent = false;
      },
      'BRIDGE_MISSING',
    ],
    [
      'bridge not fulfilled',
      (state: FakeState) => {
        state.bridgeStatus = 'pending';
      },
      'BRIDGE_STATE_MISMATCH',
    ],
  ])('fails closed for paid order with %s', async (_label, mutate, reasonCode) => {
    const state = newState();
    state.orderStatus = 'paid';
    state.bridgeStatus = 'fulfilled';
    mutate(state);
    const { pool } = makePool(state);
    const adapter = new OrderSettlementLedgerAdapter(pool);

    expect(await adapter.markPaidOnce(settlementInput)).toBe('REJECTED');
    expect(state.committed).toBe(true);
    expect(state.executed.some((sql) => sql.includes('gcos_financial_record_event'))).toBe(false);
    expect(
      state.executed.some((sql) => sql.includes('PAYMENT_SETTLEMENT_ALREADY_PAID_INCONSISTENT')),
    ).toBe(true);
    expect(state.executed.some((sql) => sql.includes(reasonCode))).toBe(true);
  });

  it('rolls back a first settlement when the fulfillment bridge is missing', async () => {
    const state = newState();
    state.bridgePresent = false;
    const { pool } = makePool(state);
    const adapter = new OrderSettlementLedgerAdapter(pool);

    expect(await adapter.markPaidOnce(settlementInput)).toBe('REJECTED');
    expect(state.committed).toBe(false);
    expect(state.rolledBack).toBe(true);
    expect(state.orderStatus).toBe('pending_payment');
    expect(state.executed.some((sql) => sql.includes('gcos_financial_record_event'))).toBe(false);
  });
});

describe('ClientSettlementTransaction rollback boundary', () => {
  const draft: JournalDraft = {
    journalType: 'REFUND_REVERSAL',
    ownerScope: 'TENANT',
    tenantId: TENANT,
    currency: 'USD',
    businessDate: '2026-12-02',
    sourceEventId: EVENT,
    reversalOfJournalId: JOURNAL,
    idempotencyScope: 'refund-reversal',
    idempotencyKey: 'refund:test',
    lines: [
      {
        lineNo: 1,
        accountCode: '4100-BUYER-FEE-CONTRA',
        direction: 'DEBIT',
        amountMinor: 50n,
        currency: 'USD',
        feeType: 'REVERSAL',
      },
      {
        lineNo: 2,
        accountCode: '1300-GCOS-CASH-CLEARING',
        direction: 'CREDIT',
        amountMinor: 50n,
        currency: 'USD',
        feeType: 'REVERSAL',
      },
    ],
  };

  it('rolls back the order CAS when journal posting fails on the same client', async () => {
    const state = newState();
    state.failJournal = true;
    const { pool } = makePool(state);

    await expect(
      withTenant(pool, { tenantId: TENANT }, async (client) => {
        const tx = new ClientSettlementTransaction(client);
        await tx.casOrderToPaid({
          tenantId: TENANT,
          orderId: ORDER,
          orderNo: 'GC-20261202-0001',
          expectedStates: ['pending_payment'],
        });
        await tx.postJournal(draft, DIGEST);
      }),
    ).rejects.toThrow('JOURNAL_FAILED');

    expect(state.committed).toBe(false);
    expect(state.rolledBack).toBe(true);
    expect(state.orderStatus).toBe('pending_payment');
  });
});
