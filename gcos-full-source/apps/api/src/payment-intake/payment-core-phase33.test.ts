/**
 * Phase33 / 任务书 14.1 — 支付核心真实断言测试（Mock/Sandbox only）。
 *
 * 覆盖：创建支付、幂等键重复/冲突、成功/失败事件、Webhook 验证失败、
 * 重复 Webhook、迟到 Webhook 不覆盖终态、金额/币种不一致、Provider 超时
 * 不直接重付、非法状态转换、支付状态与订单状态一致性。
 *
 * 约束：不修改冻结 PAY-SM；不新增第二条“支付成功 → 履约”通道；
 * 全部断言通过现有 PaymentIntakeService + InMemoryPaymentIntakeStore 执行。
 */
import { describe, expect, it } from 'vitest';
import {
  reducePayment,
  stateOf,
  type PaymentEvent,
  type PaymentEvidence,
  type PaymentReducerState,
} from '@gcos/contracts';
import { InMemoryPaymentIntakeStore } from './in-memory-payment-intake.store';
import { PaymentIntakeService } from './payment-intake.service';
import type {
  Clock,
  ExpectedEvidenceProvider,
  RawPaymentEvent,
  SettlementPort,
  TenantGate,
} from './types';

const TENANT = '01J0000000000000000000000A';
const INTENT = '01J0000000000000000000000P';

const EXPECTED: PaymentEvidence = {
  amount_minor: 2500,
  currency: 'USD',
  transaction_currency: 'USD',
  order_reference: 'PHASE33-ORDER-1',
  provider_reference: INTENT,
  tenant_id: TENANT,
  is_authoritative: true,
};

interface SettlementCall {
  tenantId: string;
  paymentIntentId: string;
  orderReference: string;
  externalEventId: string;
}

interface Harness {
  store: InMemoryPaymentIntakeStore;
  service: PaymentIntakeService;
  settlementCalls: SettlementCall[];
  /** 模拟订单侧状态：只有 SettlementPort 能把它从 unpaid 推进到 paid。 */
  order: { status: 'unpaid' | 'paid' };
}

function harness(expected: PaymentEvidence | null = EXPECTED): Harness {
  const store = new InMemoryPaymentIntakeStore();
  const clock: Clock = { nowMs: () => 1_700_000_000_000 };
  const tenantGate: TenantGate = {
    assertTenant(tenantId) {
      if (tenantId !== TENANT) throw new Error('TENANT_MISMATCH');
    },
  };
  const expectedEvidence: ExpectedEvidenceProvider = {
    async getEvidence(tenantId, paymentIntentId) {
      return tenantId === TENANT && paymentIntentId === INTENT ? expected : null;
    },
  };
  const settlementCalls: SettlementCall[] = [];
  const order: { status: 'unpaid' | 'paid' } = { status: 'unpaid' };
  const settlement: SettlementPort = {
    async markPaidOnce(input) {
      settlementCalls.push({ ...input });
      if (order.status === 'paid') return 'ALREADY_FULFILLED';
      order.status = 'paid';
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
  return { store, service, settlementCalls, order };
}

function evt(patch: Partial<RawPaymentEvent> = {}): RawPaymentEvent {
  return {
    provider: 'mock',
    external_event_id: 'evt-default',
    payment_intent_id: INTENT,
    tenant_id: TENANT,
    type: 'INTENT_CREATED',
    is_authoritative: true,
    amount_minor: 2500,
    currency: 'USD',
    transaction_currency: 'USD',
    order_reference: 'PHASE33-ORDER-1',
    provider_reference: INTENT,
    ...patch,
  };
}

async function createPayment(h: Harness, externalEventId = 'evt-create'): Promise<void> {
  const created = await h.service.ingest(
    evt({ external_event_id: externalEventId, type: 'INTENT_CREATED' }),
  );
  expect(created.kind).toBe('APPLIED');
  expect(created.paymentState).toBe('processing');
  expect(created.settlement).toBe('NOT_ATTEMPTED');
}

function processingReducerState(): PaymentReducerState {
  return { state: 'processing', seenEventIds: new Set<string>(), seenEventDigests: {} };
}

describe('Phase33 14.1 支付核心真实断言（Mock/Sandbox）', () => {
  // 1) 创建支付
  it('01 创建支付：INTENT_CREATED 推进到 processing 且不触发履约', async () => {
    const h = harness();
    await createPayment(h);
    expect((await h.store.readPaymentState(TENANT, INTENT))?.state).toBe('processing');
    expect(h.store.snapshot().events).toBe(1);
    expect(h.settlementCalls).toHaveLength(0);
    expect(h.order.status).toBe('unpaid');
  });

  // 2) 重复创建（幂等键重复）
  it('02 重复创建：同 external_event_id 回放为 DUPLICATE_NOOP，不重复建单', async () => {
    const h = harness();
    await createPayment(h, 'evt-create');
    const again = await h.service.ingest(
      evt({ external_event_id: 'evt-create', type: 'INTENT_CREATED' }),
    );
    expect(again.kind).toBe('DUPLICATE_NOOP');
    expect(again.eventOutcome).toBe('DUPLICATE');
    expect(again.paymentState).toBe('processing');
    expect(h.store.snapshot().events).toBe(1);
    expect((await h.store.readPaymentState(TENANT, INTENT))?.state).toBe('processing');
  });

  // 3) 幂等键内容冲突（同一 key 不同内容）
  it('03 幂等键冲突：同 key 不同金额进入 needs_review 并告警，不履约', async () => {
    const h = harness();
    await h.service.ingest(evt({ external_event_id: 'evt-c', type: 'INTENT_CREATED' }));
    const first = await h.store.getProviderEvent(TENANT, 'mock', 'evt-c');

    const conflict = await h.service.ingest(
      evt({
        external_event_id: 'evt-c',
        type: 'INTENT_CREATED',
        amount_minor: 9999,
      }),
    );
    expect(conflict.kind).toBe('EVENT_ID_CONFLICT');
    expect(conflict.paymentState).toBe('needs_review');
    expect(conflict.fulfillmentSignal).toBe('NONE');
    expect(conflict.settlement).toBe('NOT_ATTEMPTED');
    expect(conflict.alertQueued).toBe(true);
    const after = await h.store.getProviderEvent(TENANT, 'mock', 'evt-c');
    expect(after?.first_digest).toBe(first?.first_digest);
    expect(h.settlementCalls).toHaveLength(0);
    expect(h.order.status).toBe('unpaid');
  });

  // 4) 支付成功事件
  it('04 支付成功：PROVIDER_SUCCEEDED → succeeded + 恰好一次履约', async () => {
    const h = harness();
    await createPayment(h);
    const success = await h.service.ingest(
      evt({ external_event_id: 'evt-success', type: 'PROVIDER_SUCCEEDED' }),
    );
    expect(success.kind).toBe('APPLIED');
    expect(success.paymentState).toBe('succeeded');
    expect(success.fulfillmentSignal).toBe('CANDIDATE');
    expect(success.settlement).toBe('FULFILLED');
    expect(h.settlementCalls).toHaveLength(1);
    expect((await h.store.readPaymentState(TENANT, INTENT))?.state).toBe('succeeded');
  });

  // 5) 支付失败事件
  it('05 支付失败：PROVIDER_FAILED → failed，不触发任何履约', async () => {
    const h = harness();
    await createPayment(h);
    const failed = await h.service.ingest(
      evt({ external_event_id: 'evt-failed', type: 'PROVIDER_FAILED' }),
    );
    expect(failed.kind).toBe('APPLIED');
    expect(failed.paymentState).toBe('failed');
    expect(failed.fulfillmentSignal).toBe('NONE');
    expect(failed.settlement).toBe('NOT_ATTEMPTED');
    expect((await h.store.readPaymentState(TENANT, INTENT))?.state).toBe('failed');
    expect(h.settlementCalls).toHaveLength(0);
    expect(h.order.status).toBe('unpaid');
  });

  // 6) Webhook 验证失败：未映射事件类型
  it('06 Webhook 验证失败：未映射事件类型 → REJECTED 且不落库', async () => {
    const h = harness();
    const result = await h.service.ingest(
      evt({ external_event_id: 'evt-bad-type', type: 'not.a.real.event' }),
    );
    expect(result.kind).toBe('REJECTED');
    expect(result.reason).toBe('UNMAPPED_EVENT_TYPE');
    expect(result.transactionResult).toBe('NOT_COMMITTED');
    expect(result.settlement).toBe('NOT_ATTEMPTED');
    expect(h.store.snapshot().events).toBe(0);
    expect(h.store.snapshot().states).toBe(0);
  });

  // 7) Webhook 验证失败：金额非安全整数
  it('07 Webhook 验证失败：非法 amount_minor → REJECTED', async () => {
    const h = harness();
    const result = await h.service.ingest(
      evt({ external_event_id: 'evt-bad-amount', type: 'PROVIDER_SUCCEEDED', amount_minor: -1 }),
    );
    expect(result.kind).toBe('REJECTED');
    expect(result.reason).toBe('INVALID_AMOUNT_MINOR');
    expect(h.store.snapshot().events).toBe(0);
    expect(h.settlementCalls).toHaveLength(0);
  });

  // 8) Webhook 验证失败：缺少币种
  it('08 Webhook 验证失败：缺少 currency → REJECTED', async () => {
    const h = harness();
    const result = await h.service.ingest(
      evt({
        external_event_id: 'evt-bad-currency',
        type: 'PROVIDER_SUCCEEDED',
        currency: undefined,
      }),
    );
    expect(result.kind).toBe('REJECTED');
    expect(result.reason).toBe('INVALID_EVENT_FIELD');
    expect(h.store.snapshot().events).toBe(0);
    expect(h.settlementCalls).toHaveLength(0);
  });

  // 9) 重复 Webhook
  it('09 重复 Webhook：成功事件重复投递只履约一次', async () => {
    const h = harness();
    await createPayment(h);
    await h.service.ingest(evt({ external_event_id: 'evt-success', type: 'PROVIDER_SUCCEEDED' }));
    const replay = await h.service.ingest(
      evt({ external_event_id: 'evt-success', type: 'PROVIDER_SUCCEEDED' }),
    );
    expect(replay.kind).toBe('DUPLICATE_NOOP');
    expect(replay.eventOutcome).toBe('DUPLICATE');
    expect(replay.paymentState).toBe('succeeded');
    expect(replay.settlement).toBe('NOT_ATTEMPTED');
    expect(h.settlementCalls).toHaveLength(1);
    expect(h.order.status).toBe('paid');
  });

  // 10) 迟到 Webhook 不得覆盖终态
  it('10 迟到 Webhook：succeeded 后再来成功/失败均不覆盖终态、不二次履约', async () => {
    const h = harness();
    await createPayment(h);
    await h.service.ingest(evt({ external_event_id: 'evt-success', type: 'PROVIDER_SUCCEEDED' }));

    const lateSuccess = await h.service.ingest(
      evt({ external_event_id: 'evt-late-success', type: 'PROVIDER_SUCCEEDED' }),
    );
    expect(lateSuccess.kind).toBe('REJECTED_ILLEGAL');
    expect(lateSuccess.paymentState).toBe('succeeded');

    const lateFailed = await h.service.ingest(
      evt({ external_event_id: 'evt-late-failed', type: 'PROVIDER_FAILED' }),
    );
    expect(lateFailed.kind).toBe('REJECTED_ILLEGAL');
    expect(lateFailed.paymentState).toBe('succeeded');

    expect((await h.store.readPaymentState(TENANT, INTENT))?.state).toBe('succeeded');
    expect(h.settlementCalls).toHaveLength(1);
    expect(h.order.status).toBe('paid');
  });

  // 11) 金额不一致
  it('11 金额不一致：进入隔离态 unknown_review，审计记录 EVIDENCE_INCONSISTENT，不履约', async () => {
    const h = harness();
    await createPayment(h);
    const mismatched = await h.service.ingest(
      evt({
        external_event_id: 'evt-amount-mismatch',
        type: 'PROVIDER_SUCCEEDED',
        amount_minor: 9999,
      }),
    );
    expect(mismatched.kind).toBe('EVIDENCE_MISMATCH_QUARANTINE');
    expect(mismatched.paymentState).toBe('unknown_review');
    expect(mismatched.fulfillmentSignal).toBe('NONE');
    expect(mismatched.settlement).toBe('NOT_ATTEMPTED');
    expect(mismatched.alertQueued).toBe(true);
    const audit = await h.store.findAuditByExternalEvent(TENANT, 'evt-amount-mismatch');
    expect(audit?.reason).toBe('EVIDENCE_INCONSISTENT');
    expect(h.settlementCalls).toHaveLength(0);
    expect(h.order.status).toBe('unpaid');
  });

  // 12) 币种不一致
  it('12 币种不一致：进入隔离态 unknown_review，不履约', async () => {
    const h = harness();
    await createPayment(h);
    const mismatched = await h.service.ingest(
      evt({
        external_event_id: 'evt-currency-mismatch',
        type: 'PROVIDER_SUCCEEDED',
        currency: 'EUR',
      }),
    );
    expect(mismatched.kind).toBe('EVIDENCE_MISMATCH_QUARANTINE');
    expect(mismatched.paymentState).toBe('unknown_review');
    expect(mismatched.fulfillmentSignal).toBe('NONE');
    expect(mismatched.settlement).toBe('NOT_ATTEMPTED');
    expect((await h.store.readPaymentState(TENANT, INTENT))?.state).toBe('unknown_review');
    expect(h.settlementCalls).toHaveLength(0);
  });

  // 13) 直接验证冻结 reducer：fact.to 唯一出口 + CURRENCY 字段精确定位
  it('13 PAY-SM 边界：fact.to 是唯一状态出口，币种不一致精确标记为 CURRENCY', () => {
    const event: PaymentEvent = {
      type: 'PROVIDER_SUCCEEDED',
      external_event_id: 'evt-reduce-currency',
      payment_intent_id: INTENT,
      tenant_id: TENANT,
      from: 'succeeded', // reducer 不得信任 from
      evidence: { ...EXPECTED, currency: 'EUR' as PaymentEvidence['currency'] },
    };
    const result = reducePayment(processingReducerState(), event, EXPECTED);
    expect(result.kind).toBe('EVIDENCE_MISMATCH_QUARANTINE');
    if (result.kind === 'EVIDENCE_MISMATCH_QUARANTINE') {
      expect(result.mismatches).toContain('CURRENCY');
      expect(result.mismatches).not.toContain('AMOUNT_MINOR');
    }
    expect(result.fact.from).toBe('processing');
    expect(result.fact.to).toBe('unknown_review');
    expect(stateOf(result)).toBe(result.fact.to);
    expect(result.fulfillment_signal).toBe('NONE');
  });

  // 14) Provider 超时：结果未知不得直接重付
  it('14 Provider 超时：unknown_review 不重付；需权威 retrieve 才能履约一次', async () => {
    const h = harness();
    await createPayment(h);

    const timeout = await h.service.ingest(
      evt({ external_event_id: 'evt-timeout', type: 'TIMEOUT' }),
    );
    expect(timeout.paymentState).toBe('unknown_review');
    expect(timeout.fulfillmentSignal).toBe('NONE');
    expect(timeout.settlement).toBe('NOT_ATTEMPTED');
    expect(h.settlementCalls).toHaveLength(0);
    expect(h.order.status).toBe('unpaid');

    const stillUnknown = await h.service.ingest(
      evt({
        external_event_id: 'evt-retrieve-processing',
        type: 'RETRIEVE_RESULT',
        retrieve_result: 'processing',
      }),
    );
    expect(stillUnknown.paymentState).toBe('unknown_review');
    expect(stillUnknown.settlement).toBe('NOT_ATTEMPTED');
    expect(h.settlementCalls).toHaveLength(0);

    const authoritative = await h.service.ingest(
      evt({
        external_event_id: 'evt-retrieve-success',
        type: 'RETRIEVE_RESULT',
        retrieve_result: 'succeeded',
      }),
    );
    expect(authoritative.paymentState).toBe('succeeded');
    expect(authoritative.settlement).toBe('FULFILLED');
    expect(h.settlementCalls).toHaveLength(1);
  });

  // 15) 非法状态转换
  it('15 非法状态转换：未创建即失败 → REJECTED_ILLEGAL，不落状态、不履约', async () => {
    const h = harness();
    const illegal = await h.service.ingest(
      evt({ external_event_id: 'evt-failed-before-create', type: 'PROVIDER_FAILED' }),
    );
    expect(illegal.kind).toBe('REJECTED_ILLEGAL');
    expect(illegal.paymentState).toBe('requires_payment');
    expect(illegal.settlement).toBe('NOT_ATTEMPTED');
    expect(h.store.snapshot().states).toBe(0);
    expect(h.settlementCalls).toHaveLength(0);
    expect(h.order.status).toBe('unpaid');
  });

  // 16) 支付状态与订单状态一致性
  it('16 状态一致性：succeeded↔paid，failed/unknown_review↔unpaid', async () => {
    const successHarness = harness();
    await createPayment(successHarness);
    await successHarness.service.ingest(
      evt({ external_event_id: 'evt-ok', type: 'PROVIDER_SUCCEEDED' }),
    );
    expect((await successHarness.store.readPaymentState(TENANT, INTENT))?.state).toBe('succeeded');
    expect(successHarness.order.status).toBe('paid');
    expect(successHarness.settlementCalls).toHaveLength(1);

    const failedHarness = harness();
    await createPayment(failedHarness);
    await failedHarness.service.ingest(
      evt({ external_event_id: 'evt-no', type: 'PROVIDER_FAILED' }),
    );
    expect((await failedHarness.store.readPaymentState(TENANT, INTENT))?.state).toBe('failed');
    expect(failedHarness.order.status).toBe('unpaid');
    expect(failedHarness.settlementCalls).toHaveLength(0);

    const timeoutHarness = harness();
    await createPayment(timeoutHarness);
    await timeoutHarness.service.ingest(evt({ external_event_id: 'evt-to', type: 'TIMEOUT' }));
    expect((await timeoutHarness.store.readPaymentState(TENANT, INTENT))?.state).toBe(
      'unknown_review',
    );
    expect(timeoutHarness.order.status).toBe('unpaid');
    expect(timeoutHarness.settlementCalls).toHaveLength(0);
  });
});
