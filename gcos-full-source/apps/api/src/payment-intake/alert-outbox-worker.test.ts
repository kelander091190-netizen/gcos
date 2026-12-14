import { describe, expect, it } from 'vitest';
import type { PaymentEvidence } from '@gcos/contracts';
import { AlertOutboxRelay, type AlertTransport } from './alert-outbox.relay';
import { InMemoryPaymentIntakeStore } from './in-memory-payment-intake.store';
import { PaymentIntakeService } from './payment-intake.service';
import { PaymentRecoveryWorker } from './payment-worker';
import type { Clock, RawPaymentEvent, SettlementPort, TenantGate } from './types';

const TENANT = '01J0000000000000000000000A';
const INTENT = '01J0000000000000000000000P';
const evidence: PaymentEvidence = {
  amount_minor: 1000,
  currency: 'USD',
  transaction_currency: 'USD',
  order_reference: 'order-1',
  provider_reference: 'pi-1',
  tenant_id: TENANT,
  is_authoritative: true,
};

function clockAt(initial = 1_700_000_000_000): Clock & { set(v: number): void } {
  let now = initial;
  return {
    nowMs: () => now,
    set(v) {
      now = v;
    },
  };
}

describe('alert_outbox relay', () => {
  it('retries a failed external delivery without rolling back business state', async () => {
    const store = new InMemoryPaymentIntakeStore();
    const clock = clockAt(1000);
    await store.enqueueAlert({
      alert_id: 'alert-1',
      tenant_id: TENANT,
      dedupe_key: 'tenant:evt-1:EVENT_ID_CONFLICT',
      type: 'EVENT_ID_CONFLICT',
      external_event_id: 'evt-1',
      payment_intent_id: INTENT,
      payload: { reason: 'EVENT_ID_CONTENT_CONFLICT' },
    });

    const relay = new AlertOutboxRelay({
      store,
      clock,
      workerId: 'relay-1',
      leaseMs: 10,
      retryDelayMs: 0,
    });
    const failing: AlertTransport = {
      async send() {
        throw new Error('TRANSPORT_DOWN');
      },
    };
    const first = await relay.relayOnce(failing);
    expect(first[0]?.outcome).toBe('RETRY_SCHEDULED');

    let delivered = 0;
    const succeeding: AlertTransport = {
      async send() {
        delivered += 1;
      },
    };
    const second = await relay.relayOnce(succeeding);
    expect(second[0]?.outcome).toBe('SENT');
    expect(delivered).toBe(1);
  });

  it('deduplicates alert enqueue by dedupe key', async () => {
    const store = new InMemoryPaymentIntakeStore();
    const alert = {
      alert_id: 'alert-dedupe',
      tenant_id: TENANT,
      dedupe_key: 'tenant:evt-2:EVENT_ID_CONFLICT',
      type: 'EVENT_ID_CONFLICT' as const,
      external_event_id: 'evt-2',
      payment_intent_id: INTENT,
      payload: {},
    };
    const first = await store.enqueueAlert(alert);
    const second = await store.enqueueAlert({ ...alert, alert_id: 'alert-duplicate' });
    expect(second.alert_id).toBe(first.alert_id);
    expect(store.snapshot().alerts).toBe(1);
  });

  it('dead-letters after max attempts', async () => {
    const store = new InMemoryPaymentIntakeStore();
    const clock = clockAt(1000);
    await store.enqueueAlert({
      alert_id: 'alert-dead',
      tenant_id: TENANT,
      dedupe_key: 'tenant:evt-3:UNKNOWN_RECOVERY',
      type: 'UNKNOWN_RECOVERY',
      external_event_id: 'evt-3',
      payment_intent_id: INTENT,
      payload: {},
    });
    const relay = new AlertOutboxRelay({
      store,
      clock,
      workerId: 'relay-dead',
      leaseMs: 10,
      maxAttempts: 1,
      retryDelayMs: 0,
    });
    const failing: AlertTransport = {
      async send() {
        throw new Error('PERMANENT_FAILURE');
      },
    };
    const results = await relay.relayOnce(failing);
    expect(results[0]?.outcome).toBe('DEAD_LETTER');
    expect(await store.listDueAlerts(clock.nowMs(), 10)).toHaveLength(0);
  });
});

describe('Worker / T-reap fencing', () => {
  it('reclaims an expired lease with a new generation and rejects stale completion', async () => {
    const store = new InMemoryPaymentIntakeStore();
    const clock = clockAt(0);
    const task = await store.createTask({
      task_id: 'task-1',
      type: 'RECOVER_UNKNOWN',
      tenant_id: TENANT,
      operation_id: 'op-1',
      external_event_id: 'evt-1',
      payment_intent_id: INTENT,
      created_at_ms: 0,
    });
    const ghostLease = await store.claimTask(task.task_id, 'worker-ghost', 0, 10);
    expect(ghostLease?.generation).toBe(1);

    clock.set(20);
    const worker = new PaymentRecoveryWorker({
      store,
      clock,
      workerId: 'worker-2',
      handlers: {
        RECOVER_UNKNOWN: async () => {
          /* recovered */
        },
      },
      leaseMs: 10,
    });
    expect(await worker.tReap()).toBe(1);
    expect(await store.completeTask(task.task_id, 'worker-ghost', 1)).toBe(false);

    const tick = await worker.tick();
    expect(tick.processed).toBe(1);
    expect(tick.recovered).toBe(1);
  });

  it('worker recovers an UNKNOWN commit through a fresh authoritative read', async () => {
    const store = new InMemoryPaymentIntakeStore();
    const clock = clockAt(1000);
    let settled = 0;
    const service = new PaymentIntakeService({
      store,
      tenantGate: {
        assertTenant() {
          /* single tenant */
        },
      } as TenantGate,
      expectedEvidence: {
        async getEvidence() {
          return evidence;
        },
      },
      settlement: {
        async markPaidOnce() {
          settled += 1;
          return 'FULFILLED';
        },
      } as SettlementPort,
      clock,
    });
    const base: RawPaymentEvent = {
      provider: 'mock',
      external_event_id: 'evt-intent',
      payment_intent_id: INTENT,
      tenant_id: TENANT,
      type: 'INTENT_CREATED',
      is_authoritative: true,
      amount_minor: 1000,
      currency: 'USD',
      transaction_currency: 'USD',
      order_reference: 'order-1',
      provider_reference: 'pi-1',
    };
    await service.ingest(base);
    store.commitOutcomeOverride = 'UNKNOWN';
    const unknown = await service.ingest({
      ...base,
      external_event_id: 'evt-unknown',
      type: 'PROVIDER_SUCCEEDED',
    });
    expect(unknown.kind).toBe('INTAKE_UNKNOWN');
    expect(settled).toBe(0);

    store.commitOutcomeOverride = null;
    const worker = new PaymentRecoveryWorker({
      store,
      clock,
      workerId: 'worker-recovery',
      handlers: {
        RECOVER_UNKNOWN: async () => {
          await service.recoverUnknownOperations();
        },
      },
      leaseMs: 1000,
    });
    const tick = await worker.tick();
    expect(tick.processed).toBe(1);
    expect(settled).toBe(1);
  });
});
