/**
 * Phase33 read-only payment query/timeline tests.
 * Exercises PaymentQueryService against the same InMemory store the intake
 * service writes to, proving the query layer projects real frozen PAY-SM
 * facts and never mutates them.
 */
import { describe, expect, it } from 'vitest';
import type { PaymentEvidence } from '@gcos/contracts';
import { InMemoryPaymentIntakeStore } from './in-memory-payment-intake.store';
import { PaymentQueryService } from './payment-query.service';
import { PaymentIntakeService } from './payment-intake.service';
import type {
  Clock,
  ExpectedEvidenceProvider,
  RawPaymentEvent,
  SettlementPort,
  TenantGate,
} from './types';

const TENANT = '01J0000000000000000000000A';
const OTHER_TENANT = '01J0000000000000000000000B';
const INTENT = '01J0000000000000000000000P';

const evidence: PaymentEvidence = {
  amount_minor: 1000,
  currency: 'USD',
  transaction_currency: 'USD',
  order_reference: 'QUERY-ORDER-1',
  provider_reference: INTENT,
  tenant_id: TENANT,
  is_authoritative: true,
};

interface Env {
  store: InMemoryPaymentIntakeStore;
  intake: PaymentIntakeService;
  query: PaymentQueryService;
}

function env(): Env {
  const store = new InMemoryPaymentIntakeStore();
  const clock: Clock = { nowMs: () => 1_700_000_000_000 };
  const tenantGate: TenantGate = {
    assertTenant(tenantId) {
      if (tenantId !== TENANT) throw new Error('TENANT_MISMATCH');
    },
  };
  const expectedEvidence: ExpectedEvidenceProvider = {
    async getEvidence(tenantId, paymentIntentId) {
      return tenantId === TENANT && paymentIntentId === INTENT ? evidence : null;
    },
  };
  const settlement: SettlementPort = {
    async markPaidOnce() {
      return 'FULFILLED';
    },
  };
  const intake = new PaymentIntakeService({
    store,
    tenantGate,
    expectedEvidence,
    settlement,
    clock,
  });
  const query = new PaymentQueryService(store, tenantGate);
  return { store, intake, query };
}

function evt(patch: Partial<RawPaymentEvent> = {}): RawPaymentEvent {
  return {
    provider: 'mock',
    external_event_id: 'evt-default',
    payment_intent_id: INTENT,
    tenant_id: TENANT,
    type: 'INTENT_CREATED',
    is_authoritative: true,
    amount_minor: 1000,
    currency: 'USD',
    transaction_currency: 'USD',
    order_reference: 'QUERY-ORDER-1',
    provider_reference: INTENT,
    ...patch,
  };
}

describe('Phase33 支付查询/时间线只读能力', () => {
  it('Q1 未创建支付：getStatus 返回 found=false / state=null，不伪造状态', async () => {
    const e = env();
    const status = await e.query.getStatus(TENANT, INTENT);
    expect(status.found).toBe(false);
    expect(status.state).toBeNull();
    expect(status.tenant_id).toBe(TENANT);
    expect(status.payment_intent_id).toBe(INTENT);
  });

  it('Q2 getStatus 反映冻结 PAY-SM 状态：创建→processing，成功→succeeded', async () => {
    const e = env();
    await e.intake.ingest(evt({ external_event_id: 'evt-create', type: 'INTENT_CREATED' }));
    expect((await e.query.getStatus(TENANT, INTENT)).state).toBe('processing');

    await e.intake.ingest(evt({ external_event_id: 'evt-success', type: 'PROVIDER_SUCCEEDED' }));
    const status = await e.query.getStatus(TENANT, INTENT);
    expect(status.found).toBe(true);
    expect(status.state).toBe('succeeded');
    expect((await e.store.readPaymentState(TENANT, INTENT))?.state).toBe(status.state);
  });

  it('Q3 getTimeline 按真实审计顺序投影状态转换与履约信号', async () => {
    const e = env();
    await e.intake.ingest(evt({ external_event_id: 'evt-create', type: 'INTENT_CREATED' }));
    await e.intake.ingest(evt({ external_event_id: 'evt-success', type: 'PROVIDER_SUCCEEDED' }));

    const timeline = await e.query.getTimeline(TENANT, INTENT);
    expect(timeline).toHaveLength(2);
    expect(timeline[0]).toMatchObject({
      external_event_id: 'evt-create',
      from_state: 'requires_payment',
      to_state: 'processing',
      reason: 'INTENT_SUBMITTED',
      fulfillment_signal: 'NONE',
    });
    expect(timeline[1]).toMatchObject({
      external_event_id: 'evt-success',
      from_state: 'processing',
      to_state: 'succeeded',
      reason: 'PROVIDER_AUTHORITATIVE_SUCCESS',
      fulfillment_signal: 'CANDIDATE',
    });
    expect(timeline[0].recorded_at_ms).toBeLessThanOrEqual(timeline[1].recorded_at_ms);
  });

  it('Q4 getDetail 汇总状态、已见事件数与时间线', async () => {
    const e = env();
    await e.intake.ingest(evt({ external_event_id: 'evt-create', type: 'INTENT_CREATED' }));
    await e.intake.ingest(evt({ external_event_id: 'evt-success', type: 'PROVIDER_SUCCEEDED' }));

    const detail = await e.query.getDetail(TENANT, INTENT);
    expect(detail.found).toBe(true);
    expect(detail.state).toBe('succeeded');
    expect(detail.seen_event_count).toBe(2);
    expect(detail.timeline).toHaveLength(2);
    expect(detail.timeline.map((t) => t.external_event_id)).toEqual(['evt-create', 'evt-success']);
  });

  it('Q5 跨租户读取在 store 访问前被 TenantGate 拒绝（三个方法）', async () => {
    const e = env();
    await e.intake.ingest(evt({ external_event_id: 'evt-create', type: 'INTENT_CREATED' }));
    await expect(e.query.getStatus(OTHER_TENANT, INTENT)).rejects.toThrow('TENANT_MISMATCH');
    await expect(e.query.getTimeline(OTHER_TENANT, INTENT)).rejects.toThrow('TENANT_MISMATCH');
    await expect(e.query.getDetail(OTHER_TENANT, INTENT)).rejects.toThrow('TENANT_MISMATCH');
  });

  it('Q6 查询为纯只读：状态/审计/操作数量不变', async () => {
    const e = env();
    await e.intake.ingest(evt({ external_event_id: 'evt-create', type: 'INTENT_CREATED' }));
    const before = e.store.snapshot();

    await e.query.getStatus(TENANT, INTENT);
    await e.query.getTimeline(TENANT, INTENT);
    await e.query.getDetail(TENANT, INTENT);

    expect(e.store.snapshot()).toEqual(before);
    expect((await e.store.readPaymentState(TENANT, INTENT))?.state).toBe('processing');
  });
});
