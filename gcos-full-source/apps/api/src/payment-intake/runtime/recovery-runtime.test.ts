import { afterEach, describe, expect, it, vi } from 'vitest';
import { ForbiddenException } from '@nestjs/common';
import { AlertOutboxRelay, type AlertTransport } from '../alert-outbox.relay';
import { InMemoryPaymentIntakeStore } from '../in-memory-payment-intake.store';
import { PaymentRecoveryWorker } from '../payment-worker';
import type { AlertRecord, Clock } from '../types';
import { NoopAlertTransport } from './noop-alert.transport';
import { RecoveryOrchestrator } from './recovery-orchestrator';
import { RecoveryRuntimeController } from './recovery-runtime.controller';

const TENANT = '01J0000000000000000000000A';
const INTENT = '01J0000000000000000000000P';
const originalToken = process.env.PAYMENT_EVENT_INTAKE_TOKEN;

afterEach(() => {
  if (originalToken === undefined) delete process.env.PAYMENT_EVENT_INTAKE_TOKEN;
  else process.env.PAYMENT_EVENT_INTAKE_TOKEN = originalToken;
  vi.restoreAllMocks();
});

function clockAt(initial = 1000): Clock & { set(v: number): void } {
  let now = initial;
  return {
    nowMs: () => now,
    set(v) {
      now = v;
    },
  };
}

function enqueue(store: InMemoryPaymentIntakeStore, id: string): Promise<AlertRecord> {
  return store.enqueueAlert({
    alert_id: id,
    tenant_id: TENANT,
    dedupe_key: `tenant:${id}:UNKNOWN_RECOVERY`,
    type: 'UNKNOWN_RECOVERY',
    external_event_id: `evt-${id}`,
    payment_intent_id: INTENT,
    payload: {},
  });
}

function makeWorker(store: InMemoryPaymentIntakeStore, clock: Clock, handler: () => Promise<void>) {
  return new PaymentRecoveryWorker({
    store,
    clock,
    workerId: 'runtime-worker',
    handlers: { RECOVER_UNKNOWN: handler },
    leaseMs: 10,
  });
}

function makeRelay(
  store: InMemoryPaymentIntakeStore,
  clock: Clock,
  maxAttempts: number,
): AlertOutboxRelay {
  return new AlertOutboxRelay({
    store,
    clock,
    workerId: 'runtime-relay',
    leaseMs: 10,
    maxAttempts,
    retryDelayMs: 0,
  });
}

describe('RecoveryRuntime generation fencing and handler failure', () => {
  it('reaps an expired lease with a new generation and refuses stale completion', async () => {
    const store = new InMemoryPaymentIntakeStore();
    const clock = clockAt(0);
    const task = await store.createTask({
      task_id: 'task-fence',
      type: 'RECOVER_UNKNOWN',
      tenant_id: TENANT,
      operation_id: 'op-1',
      external_event_id: 'evt-1',
      payment_intent_id: INTENT,
      created_at_ms: 0,
    });
    const stale = await store.claimTask(task.task_id, 'ghost', 0, 10);
    expect(stale?.generation).toBe(1);

    clock.set(20);
    const worker = makeWorker(store, clock, async () => {
      /* no-op */
    });
    expect(await worker.tReap()).toBe(1);
    expect(await store.completeTask(task.task_id, 'ghost', 1)).toBe(false);

    const tick = await worker.tick();
    expect(tick).toEqual({ processed: 1, recovered: 1, failed: 0 });
  });

  it('counts a throwing handler as failed without completing the task', async () => {
    const store = new InMemoryPaymentIntakeStore();
    const clock = clockAt(1000);
    await store.createTask({
      task_id: 'task-throw',
      type: 'RECOVER_UNKNOWN',
      tenant_id: TENANT,
      operation_id: 'op-2',
      external_event_id: 'evt-2',
      payment_intent_id: INTENT,
      created_at_ms: 1000,
    });
    const worker = makeWorker(store, clock, async () => {
      throw new Error('HANDLER_DOWN');
    });
    const tick = await worker.tick();
    expect(tick.failed).toBe(1);
    expect(tick.processed).toBe(0);
    const due = await store.listDueTasks(clock.nowMs(), 10);
    expect(due[0]?.last_error).toBe('HANDLER_DOWN');
    expect(due[0]?.attempts).toBe(1);
  });
});

describe('RecoveryRuntime external I/O boundary', () => {
  it('relays through a no-op transport without invoking any external call', async () => {
    const store = new InMemoryPaymentIntakeStore();
    const alert = await enqueue(store, 'alert-noop');
    const transport = new NoopAlertTransport();
    const call = vi.fn(async () => {
      throw new Error('EXTERNAL_CALL_FORBIDDEN');
    });
    const originalFetch = globalThis.fetch;
    Object.defineProperty(globalThis, 'fetch', { configurable: true, value: call, writable: true });
    try {
      await expect(transport.send(alert)).resolves.toBeUndefined();
      expect(call).not.toHaveBeenCalled();
      expect(transport.mode).toBe('NOOP_NO_EXTERNAL_IO');
    } finally {
      Object.defineProperty(globalThis, 'fetch', {
        configurable: true,
        value: originalFetch,
        writable: true,
      });
    }
  });

  it('fails the alert into dead letter when the transport throws', async () => {
    const store = new InMemoryPaymentIntakeStore();
    const clock = clockAt(1000);
    await enqueue(store, 'alert-fail');
    const orchestrator = new RecoveryOrchestrator(
      makeWorker(store, clock, async () => {
        /* no tasks */
      }),
      makeRelay(store, clock, 1),
      {
        async send() {
          throw new Error('TRANSPORT_DOWN');
        },
      } satisfies AlertTransport,
    );
    const result = await orchestrator.runOnce();
    expect(result.alerts[0]?.outcome).toBe('DEAD_LETTER');
    expect(await store.listDueAlerts(clock.nowMs(), 10)).toHaveLength(0);
  });

  it('runs reap, then tick, then relay in that exact order', async () => {
    const store = new InMemoryPaymentIntakeStore();
    const clock = clockAt(1000);
    const worker = makeWorker(store, clock, async () => {
      /* no tasks */
    });
    const relay = makeRelay(store, clock, 3);
    const order: string[] = [];
    vi.spyOn(worker, 'tReap').mockImplementation(async () => {
      order.push('reap');
      return 0;
    });
    vi.spyOn(worker, 'tick').mockImplementation(async () => {
      order.push('tick');
      return { processed: 0, recovered: 0, failed: 0 };
    });
    vi.spyOn(relay, 'relayOnce').mockImplementation(async () => {
      order.push('relay');
      return [];
    });
    const result = await new RecoveryOrchestrator(
      worker,
      relay,
      new NoopAlertTransport(),
    ).runOnce();
    expect(order).toEqual(['reap', 'tick', 'relay']);
    expect(result.sequence).toBe('T_REAP_THEN_TICK_THEN_RELAY');
  });
});

describe('RecoveryRuntimeController token gate', () => {
  it('returns 403 for a wrong token and never starts the orchestrator', async () => {
    process.env.PAYMENT_EVENT_INTAKE_TOKEN = 'correct-token';
    const runOnce = vi.fn(async () => ({
      sequence: 'T_REAP_THEN_TICK_THEN_RELAY' as const,
      reaped: 0,
      tick: { processed: 0, recovered: 0, failed: 0 },
      alerts: [],
    }));
    const controller = new RecoveryRuntimeController({ runOnce } as never);
    await expect(controller.runOnce('wrong-token')).rejects.toBeInstanceOf(ForbiddenException);
    expect(runOnce).not.toHaveBeenCalled();
  });

  it('starts one bounded pass only with the configured token', async () => {
    process.env.PAYMENT_EVENT_INTAKE_TOKEN = 'correct-token';
    const runOnce = vi.fn(async () => ({
      sequence: 'T_REAP_THEN_TICK_THEN_RELAY' as const,
      reaped: 0,
      tick: { processed: 0, recovered: 0, failed: 0 },
      alerts: [],
    }));
    const controller = new RecoveryRuntimeController({ runOnce } as never);
    const result = await controller.runOnce('correct-token');
    expect(runOnce).toHaveBeenCalledTimes(1);
    expect(result.sequence).toBe('T_REAP_THEN_TICK_THEN_RELAY');
  });
});
