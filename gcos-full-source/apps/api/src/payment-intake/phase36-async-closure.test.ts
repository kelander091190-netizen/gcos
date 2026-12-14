/**
 * Phase36 B 组「业务状态机与异步闭环收敛」聚焦回归测试。
 *
 * 锁定 team-lead 点名的 5 类硬约束：
 *  1) fact.to 唯一履约出口（仅 succeeded+CANDIDATE 结算一次）
 *  2) 迟到消息不覆盖终态、不二次履约
 *  3) 重复投递幂等（DUPLICATE_NOOP）
 *  4) 证据不一致隔离不结算
 *  5) 告警 Outbox 重试→成功 / 超过上限死信 / Worker 崩溃恢复 generation 栅栏 /
 *     固定恢复顺序 reap→tick→relay
 *
 * 纪律：纯新增测试文件，不修改任何既有实现与断言；全部 Sandbox/Mock，
 * authoritative=false；无真实 Provider、无真实资金、无钱包、无网络出口。
 */
import { describe, expect, it, vi } from 'vitest';
import type { PaymentEvidence } from '@gcos/contracts';
import { AlertOutboxRelay, type AlertTransport } from './alert-outbox.relay';
import { InMemoryPaymentIntakeStore } from './in-memory-payment-intake.store';
import { PaymentIntakeService } from './payment-intake.service';
import { PaymentRecoveryWorker } from './payment-worker';
import { NoopAlertTransport } from './runtime/noop-alert.transport';
import { RecoveryOrchestrator } from './runtime/recovery-orchestrator';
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

function makeService(
  store: InMemoryPaymentIntakeStore,
  clock: Clock,
  onSettle: () => void,
): PaymentIntakeService {
  return new PaymentIntakeService({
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
        onSettle();
        return 'FULFILLED';
      },
    } as SettlementPort,
    clock,
  });
}

function baseEvent(overrides: Partial<RawPaymentEvent> = {}): RawPaymentEvent {
  return {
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
    ...overrides,
  };
}

describe('Phase36 唯一履约出口 fact.to + 迟到/重复/隔离消息', () => {
  it('仅在 fact.to=succeeded 且 CANDIDATE 时结算恰好一次；迟到与重复不二次履约', async () => {
    const store = new InMemoryPaymentIntakeStore();
    const clock = clockAt(1000);
    let settled = 0;
    const service = makeService(store, clock, () => {
      settled += 1;
    });

    const created = await service.ingest(baseEvent());
    expect(created.paymentState).toBe('processing');
    expect(created.settlement).toBe('NOT_ATTEMPTED');
    expect(settled).toBe(0);

    const success = await service.ingest(
      baseEvent({ external_event_id: 'evt-success', type: 'PROVIDER_SUCCEEDED' }),
    );
    expect(success.kind).toBe('APPLIED');
    expect(success.paymentState).toBe('succeeded');
    expect(success.fulfillmentSignal).toBe('CANDIDATE');
    expect(success.settlement).toBe('FULFILLED');
    expect(settled).toBe(1);

    // 同一 external_event_id 重放 -> DUPLICATE_NOOP，不二次履约
    const replay = await service.ingest(
      baseEvent({ external_event_id: 'evt-success', type: 'PROVIDER_SUCCEEDED' }),
    );
    expect(replay.kind).toBe('DUPLICATE_NOOP');
    expect(settled).toBe(1);

    // 迟到成功（新 id）-> REJECTED_ILLEGAL，不覆盖终态，不结算
    const lateSuccess = await service.ingest(
      baseEvent({ external_event_id: 'evt-late-success', type: 'PROVIDER_SUCCEEDED' }),
    );
    expect(lateSuccess.kind).toBe('REJECTED_ILLEGAL');
    expect(lateSuccess.paymentState).toBe('succeeded');
    expect(settled).toBe(1);

    // 迟到失败（新 id）-> REJECTED_ILLEGAL，终态保持 succeeded
    const lateFail = await service.ingest(
      baseEvent({ external_event_id: 'evt-late-fail', type: 'PROVIDER_FAILED' }),
    );
    expect(lateFail.kind).toBe('REJECTED_ILLEGAL');
    expect(lateFail.paymentState).toBe('succeeded');
    expect(settled).toBe(1);
  });

  it('证据不一致成功事件被隔离为 unknown_review，不结算不履约', async () => {
    const store = new InMemoryPaymentIntakeStore();
    const clock = clockAt(1000);
    let settled = 0;
    const service = makeService(store, clock, () => {
      settled += 1;
    });
    await service.ingest(baseEvent());
    const mismatch = await service.ingest(
      baseEvent({
        external_event_id: 'evt-mismatch',
        type: 'PROVIDER_SUCCEEDED',
        amount_minor: 9999,
      }),
    );
    expect(mismatch.kind).toBe('EVIDENCE_MISMATCH_QUARANTINE');
    expect(mismatch.paymentState).toBe('unknown_review');
    expect(mismatch.fulfillmentSignal).toBe('NONE');
    expect(mismatch.settlement).toBe('NOT_ATTEMPTED');
    expect(settled).toBe(0);
  });
});

describe('Phase36 告警 Outbox 重试 / 死信', () => {
  async function enqueue(store: InMemoryPaymentIntakeStore, id: string) {
    return store.enqueueAlert({
      alert_id: id,
      tenant_id: TENANT,
      dedupe_key: `tenant:${id}:EVENT_ID_CONFLICT`,
      type: 'EVENT_ID_CONFLICT',
      external_event_id: `evt-${id}`,
      payment_intent_id: INTENT,
      payload: { reason: 'EVENT_ID_CONTENT_CONFLICT' },
    });
  }

  it('投递失败先 RETRY_SCHEDULED，传输恢复后 SENT 恰好一次', async () => {
    const store = new InMemoryPaymentIntakeStore();
    const clock = clockAt(1000);
    await enqueue(store, 'alert-retry');
    const relay = new AlertOutboxRelay({
      store,
      clock,
      workerId: 'relay-retry',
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

  it('超过 maxAttempts 进入 DEAD_LETTER 并移出待投递队列', async () => {
    const store = new InMemoryPaymentIntakeStore();
    const clock = clockAt(1000);
    await enqueue(store, 'alert-dead');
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

describe('Phase36 Worker 崩溃恢复栅栏 / 固定恢复顺序', () => {
  it('过期租约由 T-reap 以新 generation 回收，stale completion 被拒', async () => {
    const store = new InMemoryPaymentIntakeStore();
    const clock = clockAt(0);
    const task = await store.createTask({
      task_id: 'task-phase36-fence',
      type: 'RECOVER_UNKNOWN',
      tenant_id: TENANT,
      operation_id: 'op-1',
      external_event_id: 'evt-1',
      payment_intent_id: INTENT,
      created_at_ms: 0,
    });
    const ghost = await store.claimTask(task.task_id, 'ghost-worker', 0, 10);
    expect(ghost?.generation).toBe(1);

    clock.set(20);
    const worker = new PaymentRecoveryWorker({
      store,
      clock,
      workerId: 'live-worker',
      leaseMs: 10,
      handlers: {
        RECOVER_UNKNOWN: async () => {
          /* recovered */
        },
      },
    });
    expect(await worker.tReap()).toBe(1);
    // 崩溃 worker 不能完成过期租约
    expect(await store.completeTask(task.task_id, 'ghost-worker', 1)).toBe(false);
    const tick = await worker.tick();
    expect(tick.processed).toBe(1);
    expect(tick.recovered).toBe(1);
  });

  it('RecoveryOrchestrator 严格按 reap→tick→relay 顺序，外部 IO 为 NOOP', async () => {
    const store = new InMemoryPaymentIntakeStore();
    const clock = clockAt(1000);
    const worker = new PaymentRecoveryWorker({
      store,
      clock,
      workerId: 'w',
      leaseMs: 10,
      handlers: { RECOVER_UNKNOWN: async () => {} },
    });
    const relay = new AlertOutboxRelay({ store, clock, workerId: 'r', leaseMs: 10 });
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
