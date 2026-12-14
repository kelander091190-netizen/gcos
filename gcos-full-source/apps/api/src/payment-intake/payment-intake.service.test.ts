import { describe, expect, it } from 'vitest';
import type { PaymentEvidence } from '@gcos/contracts';
import { InMemoryPaymentIntakeStore } from './in-memory-payment-intake.store';
import { PaymentIntakeService } from './payment-intake.service';
import type {
  Clock,
  ExpectedEvidenceProvider,
  RawPaymentEvent,
  SettlementOutcome,
  SettlementPort,
  TenantGate,
} from './types';

const TENANT_A = '01J0000000000000000000000A';
const TENANT_B = '01J0000000000000000000000B';
const PAYMENT_INTENT = '01J0000000000000000000000P';

const evidence: PaymentEvidence = {
  amount_minor: 1000,
  currency: 'USD',
  transaction_currency: 'USD',
  order_reference: 'order-1',
  provider_reference: 'pi-1',
  tenant_id: TENANT_A,
  is_authoritative: true,
};

function env(clockValue = 1_700_000_000_000) {
  let now = clockValue;
  const clock: Clock = { nowMs: () => now };
  const store = new InMemoryPaymentIntakeStore();
  const tenantGate: TenantGate = {
    assertTenant(tenantId) {
      if (tenantId !== TENANT_A) throw new Error('TENANT_MISMATCH');
    },
  };
  const expectedEvidence: ExpectedEvidenceProvider = {
    async getEvidence(tenantId, paymentIntentId) {
      if (tenantId !== TENANT_A || paymentIntentId !== PAYMENT_INTENT) return null;
      return evidence;
    },
  };
  const settlementCalls: Array<{
    tenantId: string;
    paymentIntentId: string;
    externalEventId: string;
  }> = [];
  const seen = new Set<string>();
  const settlement: SettlementPort = {
    async markPaidOnce(input): Promise<SettlementOutcome> {
      settlementCalls.push(input);
      const key = `${input.tenantId}:${input.paymentIntentId}`;
      if (seen.has(key)) return 'ALREADY_FULFILLED';
      seen.add(key);
      return 'FULFILLED';
    },
  };
  const service = new PaymentIntakeService({
    store,
    tenantGate,
    expectedEvidence,
    settlement,
    clock,
  });
  return {
    store,
    service,
    settlementCalls,
    setNow(value: number) {
      now = value;
    },
  };
}

function raw(patch: Partial<RawPaymentEvent> = {}): RawPaymentEvent {
  return {
    provider: 'mock',
    external_event_id: 'evt-1',
    payment_intent_id: PAYMENT_INTENT,
    tenant_id: TENANT_A,
    type: 'INTENT_CREATED',
    is_authoritative: true,
    amount_minor: 1000,
    currency: 'USD',
    transaction_currency: 'USD',
    order_reference: 'order-1',
    provider_reference: 'pi-1',
    ...patch,
  };
}

async function seedProcessing(e: ReturnType<typeof env>): Promise<void> {
  const result = await e.service.ingest(
    raw({ external_event_id: 'evt-intent', type: 'INTENT_CREATED' }),
  );
  expect(result.kind).toBe('APPLIED');
  expect(result.paymentState).toBe('processing');
}

describe('PAY-EI intake lifecycle (Mock/Sandbox only)', () => {
  it('accepts a normal event and triggers exactly one settlement on authoritative success', async () => {
    const e = env();
    await seedProcessing(e);

    const success = await e.service.ingest(
      raw({ external_event_id: 'evt-success', type: 'PROVIDER_SUCCEEDED' }),
    );
    expect(success.kind).toBe('APPLIED');
    expect(success.paymentState).toBe('succeeded');
    expect(success.fulfillmentSignal).toBe('CANDIDATE');
    expect(success.settlement).toBe('FULFILLED');
    expect(e.settlementCalls).toHaveLength(1);

    const state = await e.store.readPaymentState(TENANT_A, PAYMENT_INTENT);
    expect(state?.state).toBe('succeeded');
  });

  it('replays the same external_event_id safely without a second settlement', async () => {
    const e = env();
    await seedProcessing(e);
    await e.service.ingest(raw({ external_event_id: 'evt-success', type: 'PROVIDER_SUCCEEDED' }));

    const duplicate = await e.service.ingest(
      raw({ external_event_id: 'evt-success', type: 'PROVIDER_SUCCEEDED' }),
    );
    expect(duplicate.kind).toBe('DUPLICATE_NOOP');
    expect(duplicate.eventOutcome).toBe('DUPLICATE');
    expect(e.settlementCalls).toHaveLength(1);
    expect(e.store.snapshot().audits).toBe(2);
  });

  it('handles out-of-order events: TIMEOUT then authoritative retrieve recovery', async () => {
    const e = env();
    await seedProcessing(e);

    const timeout = await e.service.ingest(
      raw({ external_event_id: 'evt-timeout', type: 'TIMEOUT' }),
    );
    expect(timeout.paymentState).toBe('unknown_review');
    expect(timeout.fulfillmentSignal).toBe('NONE');

    const retrieve = await e.service.ingest(
      raw({
        external_event_id: 'evt-retrieve',
        type: 'RETRIEVE_RESULT',
        retrieve_result: 'succeeded',
      }),
    );
    expect(retrieve.paymentState).toBe('succeeded');
    expect(retrieve.fulfillmentSignal).toBe('CANDIDATE');
    expect(e.settlementCalls).toHaveLength(1);
  });

  it('detects EVENT_ID_CONFLICT, keeps first digest, blocks fulfillment and queues alert', async () => {
    const e = env();
    await seedProcessing(e);
    await e.service.ingest(raw({ external_event_id: 'evt-conflict', type: 'PROVIDER_SUCCEEDED' }));
    const first = await e.store.getProviderEvent(TENANT_A, 'mock', 'evt-conflict');

    const conflict = await e.service.ingest(
      raw({
        external_event_id: 'evt-conflict',
        type: 'PROVIDER_SUCCEEDED',
        amount_minor: 2000,
      }),
    );
    expect(conflict.kind).toBe('EVENT_ID_CONFLICT');
    expect(conflict.paymentState).toBe('needs_review');
    expect(conflict.fulfillmentSignal).toBe('NONE');
    expect(conflict.settlement).toBe('NOT_ATTEMPTED');
    expect(conflict.alertQueued).toBe(true);

    const after = await e.store.getProviderEvent(TENANT_A, 'mock', 'evt-conflict');
    expect(after?.first_digest).toBe(first?.first_digest);
    expect(after?.first_summary).toBe(first?.first_summary);
    expect(e.settlementCalls).toHaveLength(1);
    expect(
      await e.store.listDueAlerts(e.store.snapshot().events ? 1_700_000_000_000 : 0, 10),
    ).toHaveLength(1);
  });

  it('does not treat UNKNOWN commit as success or failure; recovery settles once', async () => {
    const e = env();
    await seedProcessing(e);
    e.store.commitOutcomeOverride = 'UNKNOWN';

    const unknown = await e.service.ingest(
      raw({ external_event_id: 'evt-unknown', type: 'PROVIDER_SUCCEEDED' }),
    );
    expect(unknown.kind).toBe('INTAKE_UNKNOWN');
    expect(unknown.transactionResult).toBe('UNKNOWN');
    expect(unknown.settlement).toBe('NOT_ATTEMPTED');
    expect(e.settlementCalls).toHaveLength(0);

    e.store.commitOutcomeOverride = null;
    const recovered = await e.service.recoverUnknownOperations();
    expect(recovered).toBe(1);
    expect(e.settlementCalls).toHaveLength(1);
  });

  it('handles concurrent duplicate consumption with one settlement', async () => {
    const e = env();
    await seedProcessing(e);
    const event = raw({ external_event_id: 'evt-concurrent', type: 'PROVIDER_SUCCEEDED' });

    const results = await Promise.all(Array.from({ length: 6 }, () => e.service.ingest(event)));
    expect(results.filter((item) => item.kind === 'APPLIED')).toHaveLength(1);
    expect(results.filter((item) => item.kind === 'DUPLICATE_NOOP')).toHaveLength(5);
    expect(e.settlementCalls).toHaveLength(1);
    expect(e.store.snapshot().audits).toBe(2);
  });

  it('rejects cross-tenant access before any state change', async () => {
    const e = env();
    await expect(e.service.ingest(raw({ tenant_id: TENANT_B }))).rejects.toThrow('TENANT_MISMATCH');
    expect(e.store.snapshot().events).toBe(0);
    expect(e.store.snapshot().states).toBe(0);
  });

  it('does not let an authoritative event self-certify expected evidence', async () => {
    const e = env();
    const store = e.store;
    const settlementCalls: string[] = [];
    const service = new PaymentIntakeService({
      store,
      tenantGate: {
        assertTenant() {
          /* single tenant */
        },
      } as TenantGate,
      expectedEvidence: {
        async getEvidence() {
          return null;
        },
      },
      settlement: {
        async markPaidOnce(): Promise<SettlementOutcome> {
          settlementCalls.push('called');
          return 'FULFILLED';
        },
      } as SettlementPort,
      clock: { nowMs: () => 1_700_000_000_000 },
    });

    const result = await service.ingest(raw({ type: 'PROVIDER_SUCCEEDED' }));
    expect(result.kind).toBe('REJECTED');
    expect(result.reason).toBe('EXPECTED_EVIDENCE_MISSING');
    expect(settlementCalls).toHaveLength(0);
    expect(store.snapshot().events).toBe(0);
  });

  it('rejects illegal transitions without state change or settlement', async () => {
    const e = env();
    await seedProcessing(e);
    await e.service.ingest(raw({ external_event_id: 'evt-success', type: 'PROVIDER_SUCCEEDED' }));
    const before = await e.store.readPaymentState(TENANT_A, PAYMENT_INTENT);

    const illegal = await e.service.ingest(
      raw({ external_event_id: 'evt-failed-late', type: 'PROVIDER_FAILED' }),
    );
    expect(illegal.kind).toBe('REJECTED_ILLEGAL');
    expect(illegal.settlement).toBe('NOT_ATTEMPTED');
    expect((await e.store.readPaymentState(TENANT_A, PAYMENT_INTENT))?.state).toBe(before?.state);
    expect(e.settlementCalls).toHaveLength(1);
  });

  it('quarantines a late success after cancellation without fulfillment', async () => {
    const e = env();
    await seedProcessing(e);
    await e.service.ingest(raw({ external_event_id: 'evt-cancel', type: 'CANCELLED' }));

    const late = await e.service.ingest(
      raw({ external_event_id: 'evt-late-success', type: 'PROVIDER_SUCCEEDED' }),
    );
    expect(late.paymentState).toBe('needs_review');
    expect(late.fulfillmentSignal).toBe('NONE');
    expect(late.settlement).toBe('NOT_ATTEMPTED');
    expect(e.settlementCalls).toHaveLength(0);
  });
});
