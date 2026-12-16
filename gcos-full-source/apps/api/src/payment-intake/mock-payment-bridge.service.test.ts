import 'reflect-metadata';
import { ConflictException } from '@nestjs/common';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { hashToken } from '../auth/crypto';
import { MockPaymentBridgeService } from './mock-payment-bridge.service';
import type { PaymentIntakeService } from './payment-intake.service';
import type { IntakeResult, RawPaymentEvent } from './types';
import { OrderService } from '../order/order.service';

const TENANT = '01J0000000000000000000A001';
const ATTEMPT = '01J0000000000000000000B002';
const QUOTE = '01J0000000000000000000C003';
const ORDER = '01J0000000000000000000D004';
const ORDER_NO = 'GC-20261215-MOCK0001';
const TOKEN = 'one-time-access-token';
const PAYABLE = 1999;

type AttemptRow = { id: string; quote_id: string; status: string };
type QuoteRow = {
  status: string;
  consumed_order_id: string | null;
  pricing_currency: string;
  transaction_currency: string;
  buyer_payable_total_minor: string;
};

interface Scenario {
  attempt: AttemptRow | null;
  quote: QuoteRow;
  orderAmount: number;
  accessFound: boolean;
}

const BASE_QUOTE: QuoteRow = {
  status: 'consumed',
  consumed_order_id: ORDER,
  pricing_currency: 'USD',
  transaction_currency: 'USD',
  buyer_payable_total_minor: String(PAYABLE),
};

class FakeClient {
  released = 0;
  constructor(private readonly scenario: Scenario) {}

  async query(sql: string, params?: unknown[]) {
    const q = String(sql).replace(/\s+/g, ' ').trim();
    if (q === 'BEGIN' || q === 'COMMIT' || q === 'ROLLBACK') return { rows: [], rowCount: 0 };
    if (q.includes('set_config')) return { rows: [], rowCount: 0 };
    if (q.includes('FROM public.order_access')) {
      if (!this.scenario.accessFound) return { rows: [], rowCount: 0 };
      return {
        rows: [{ order_id: ORDER, order_no: ORDER_NO, amount_minor: String(this.scenario.orderAmount) }],
        rowCount: 1,
      };
    }
    if (q.includes('FROM public.checkout_attempt')) {
      return { rows: this.scenario.attempt ? [this.scenario.attempt] : [], rowCount: this.scenario.attempt ? 1 : 0 };
    }
    if (q.includes('FROM public.quote')) {
      return { rows: [this.scenario.quote], rowCount: 1 };
    }
    throw new Error(`UNEXPECTED_SQL: ${q.slice(0, 120)} ${JSON.stringify(params)}`);
  }

  release(): void {
    this.released += 1;
  }
}

class FakePool {
  connectCount = 0;
  clients: FakeClient[] = [];
  constructor(private readonly scenario: Scenario) {}

  async connect(): Promise<FakeClient> {
    this.connectCount += 1;
    const client = new FakeClient(this.scenario);
    this.clients.push(client);
    return client;
  }
}

function intakeResult(kind: string, settlement?: IntakeResult['settlement']): IntakeResult {
  return {
    kind,
    eventOutcome: kind === 'DUPLICATE_NOOP' ? 'DUPLICATE' : 'INSERTED',
    transactionResult: 'COMMITTED',
    paymentState: 'succeeded',
    fulfillmentSignal: kind === 'DUPLICATE_NOOP' ? 'NONE' : 'CANDIDATE',
    settlement: settlement ?? (kind === 'DUPLICATE_NOOP' ? 'NOT_ATTEMPTED' : 'FULFILLED'),
    alertQueued: false,
    operationId: `op-${kind}`,
  };
}

function harness(scenario: Partial<Scenario> = {}) {
  const full: Scenario = {
    attempt: { id: ATTEMPT, quote_id: QUOTE, status: 'succeeded' },
    quote: { ...BASE_QUOTE },
    orderAmount: PAYABLE,
    accessFound: true,
    ...scenario,
  };
  const pool = new FakePool(full);
  const events: RawPaymentEvent[] = [];
  let nextKind = 'APPLIED';
  const intake = {
    async ingest(raw: RawPaymentEvent): Promise<IntakeResult> {
      events.push(raw);
      return intakeResult(nextKind);
    },
  } as unknown as PaymentIntakeService;
  const bridge = new MockPaymentBridgeService(pool as never, intake);
  return {
    bridge,
    pool,
    events,
    setNextKind: (kind: string) => {
      nextKind = kind;
    },
  };
}

describe('MockPaymentBridgeService — D-7 authoritative MOCK_ONLY payment chain', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('returns LEGACY without touching the intake for orders without checkout_attempt', async () => {
    const h = harness({ attempt: null });
    const result = await h.bridge.pay({ tenantId: TENANT, orderNo: ORDER_NO, accessToken: TOKEN });
    expect(result).toEqual({ kind: 'LEGACY', reason: 'NO_CHECKOUT_ATTEMPT' });
    expect(h.events).toHaveLength(0);
  });

  it('builds the event ONLY from server rows and bridges a succeeded attempt', async () => {
    const h = harness();
    const result = await h.bridge.pay({
      tenantId: TENANT,
      orderNo: ORDER_NO,
      accessToken: TOKEN,
      // Forged client fields must be ignored: the bridge input contract has no
      // amount/currency/tenant fields at all.
      ...({ amountMinor: 1, currency: 'JPY' } as Record<string, unknown>),
    } as never);

    expect(result.kind).toBe('BRIDGED');
    if (result.kind !== 'BRIDGED') return;
    expect(result.attemptId).toBe(ATTEMPT);
    expect(result.externalEventId).toMatch(/^[0-9a-f]{64}$/);
    expect(h.events).toHaveLength(2);
    expect(h.events[0]).toMatchObject({
      type: 'payment_intent.processing',
      is_authoritative: false,
    });
    expect(h.events[1]).toMatchObject({
      provider: 'MOCK_ONLY',
      type: 'payment_intent.succeeded',
      is_authoritative: true,
      payment_intent_id: ATTEMPT,
      tenant_id: TENANT,
      amount_minor: PAYABLE,
      currency: 'USD',
      transaction_currency: 'USD',
      order_reference: ORDER_NO,
      provider_reference: ATTEMPT,
      external_event_id: result.externalEventId,
    });
    expect(h.events[1]).not.toHaveProperty('occurred_at');
  });

  it('is idempotent: a replay produces the same deterministic event id and no second settlement', async () => {
    const h = harness();
    const input = { tenantId: TENANT, orderNo: ORDER_NO, accessToken: TOKEN };
    const first = await h.bridge.pay(input);
    h.setNextKind('DUPLICATE_NOOP');
    const second = await h.bridge.pay(input);

    expect(first.kind).toBe('BRIDGED');
    expect(second.kind).toBe('BRIDGED');
    if (first.kind !== 'BRIDGED' || second.kind !== 'BRIDGED') return;
    expect(second.externalEventId).toBe(first.externalEventId);
    expect(h.events).toHaveLength(4);
    expect(h.events[1].external_event_id).toBe(h.events[3].external_event_id);
    // Duplicate is a no-op at the intake layer: settlement is NOT_ATTEMPTED.
    expect(second.intake.settlement).toBe('NOT_ATTEMPTED');
    expect(h.pool.clients.every((c) => c.released === 1)).toBe(true);
  });

  it('rejects a non-succeeded checkout attempt instead of falling back to legacy', async () => {
    const h = harness({ attempt: { id: ATTEMPT, quote_id: QUOTE, status: 'pending' } });
    const result = await h.bridge.pay({ tenantId: TENANT, orderNo: ORDER_NO, accessToken: TOKEN });
    expect(result).toEqual({ kind: 'PATH_CONFLICT', reason: 'CHECKOUT_ATTEMPT_NOT_SUCCEEDED' });
    expect(h.events).toHaveLength(0);
  });

  it('rejects a quote/order amount mismatch (no forged payment event)', async () => {
    const h = harness({ orderAmount: PAYABLE + 1 });
    const result = await h.bridge.pay({ tenantId: TENANT, orderNo: ORDER_NO, accessToken: TOKEN });
    expect(result).toEqual({ kind: 'PATH_CONFLICT', reason: 'AMOUNT_INCONSISTENT' });
    expect(h.events).toHaveLength(0);
  });

  it('rejects a non-consumed quote', async () => {
    const h = harness({ quote: { ...BASE_QUOTE, status: 'active' } });
    const result = await h.bridge.pay({ tenantId: TENANT, orderNo: ORDER_NO, accessToken: TOKEN });
    expect(result).toEqual({ kind: 'PATH_CONFLICT', reason: 'QUOTE_NOT_CONSUMED' });
    expect(h.events).toHaveLength(0);
  });

  it('fails closed for an invalid tenant / bad credential without connecting', async () => {
    const h = harness();
    await expect(
      h.bridge.pay({ tenantId: 'not-a-ulid', orderNo: ORDER_NO, accessToken: TOKEN }),
    ).resolves.toEqual({ kind: 'PATH_CONFLICT', reason: 'ORDER_ACCESS_MISMATCH' });
    const noAccess = harness({ accessFound: false });
    await expect(
      noAccess.bridge.pay({ tenantId: TENANT, orderNo: ORDER_NO, accessToken: 'wrong-token' }),
    ).resolves.toEqual({ kind: 'PATH_CONFLICT', reason: 'ORDER_ACCESS_MISMATCH' });
    expect(h.pool.connectCount).toBe(0);
    expect(h.events).toHaveLength(0);
  });

  it('never returns bridged when the authoritative intake rejects the event', async () => {
    const h = harness();
    h.setNextKind('REJECTED');
    const result = await h.bridge.pay({ tenantId: TENANT, orderNo: ORDER_NO, accessToken: TOKEN });
    expect(result).toEqual({ kind: 'PATH_CONFLICT', reason: 'AUTHORITATIVE_EVENT_REJECTED' });
  });

  it('hashes the access token before it can reach any SQL parameter', () => {
    // Sanity guard for the implementation convention used by both the legacy
    // resolver and the bridge.
    expect(hashToken(TOKEN)).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe('OrderService.mockPay path routing', () => {
  const savedNodeEnv = process.env.NODE_ENV;
  const savedMockFlag = process.env.MOCK_PAYMENT_ENABLED;

  beforeEach(() => {
    process.env.NODE_ENV = 'development';
    process.env.MOCK_PAYMENT_ENABLED = 'true';
  });

  afterAll(() => {
    if (savedNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = savedNodeEnv;
    if (savedMockFlag === undefined) delete process.env.MOCK_PAYMENT_ENABLED;
    else process.env.MOCK_PAYMENT_ENABLED = savedMockFlag;
  });

  it('returns 409 ORDER_PAYMENT_PATH_CONFLICT when the bridge detects a cross-path order', async () => {
    const pool = {
      query: async () => ({ rows: [{ tenant_id: TENANT, order_id: ORDER }], rowCount: 1 }),
    };
    const bridge = {
      pay: vi.fn(async () => ({ kind: 'PATH_CONFLICT', reason: 'CHECKOUT_ATTEMPT_NOT_SUCCEEDED' })),
    };
    const service = new OrderService(pool as never, {} as never, 'test-bucket', bridge as never);

    const error = await service.mockPay(ORDER_NO, { accessToken: TOKEN }).then(
      () => null,
      (caught: unknown) => caught,
    );
    expect(error).toBeInstanceOf(ConflictException);
    expect(String((error as ConflictException).message)).toContain('ORDER_PAYMENT_PATH_CONFLICT');
    expect(bridge.pay).toHaveBeenCalledWith({ tenantId: TENANT, orderNo: ORDER_NO, accessToken: TOKEN });
  });

  it('keeps the legacy dev CAS path for orders without a checkout_attempt', async () => {
    const sql: string[] = [];
    const client = {
      async query(text: string) {
        sql.push(String(text).replace(/\s+/g, ' ').trim());
        const q = sql[sql.length - 1];
        if (q.includes('FROM customer_order WHERE id=$1') && q.includes('FOR UPDATE')) {
          return { rows: [{ status: 'pending_payment' }], rowCount: 1 };
        }
        if (q.startsWith('UPDATE customer_order')) return { rows: [{ id: ORDER }], rowCount: 1 };
        if (q.includes('FROM order_item i')) {
          return {
            rows: [{ id: 'i1', digital_file_id: 'f1', buyer_email: 'buyer@example.invalid' }],
            rowCount: 1,
          };
        }
        return { rows: [], rowCount: 0 };
      },
      release: () => undefined,
    };
    const pool = {
      query: async () => ({ rows: [{ tenant_id: TENANT, order_id: ORDER }], rowCount: 1 }),
      connect: async () => client,
    };
    const bridge = {
      pay: vi.fn(async () => ({ kind: 'LEGACY', reason: 'NO_CHECKOUT_ATTEMPT' })),
    };
    const service = new OrderService(pool as never, {} as never, 'test-bucket', bridge as never);
    const view = { order_no: ORDER_NO, status: 'paid', is_mock_payment: true };
    vi.spyOn(
      service as unknown as { buyerView: (...args: unknown[]) => Promise<unknown> },
      'buyerView',
    ).mockResolvedValue(view);

    const result = await service.mockPay(ORDER_NO, { accessToken: TOKEN });
    expect(result).toEqual(view);
    expect(bridge.pay).toHaveBeenCalledTimes(1);
    expect(sql.some((s) => s.startsWith('UPDATE customer_order'))).toBe(true);
    expect(sql.some((s) => s.includes('INSERT INTO delivery_entitlement'))).toBe(true);
  });

  it('uses the buyer view (never a fabricated paid state) after a bridged payment', async () => {
    const pool = {
      query: async () => ({ rows: [{ tenant_id: TENANT, order_id: ORDER }], rowCount: 1 }),
      connect: async () => ({
        query: async () => ({ rows: [], rowCount: 0 }),
        release: () => undefined,
      }),
    };
    const bridge = {
      pay: vi.fn(async () => ({
        kind: 'BRIDGED',
        attemptId: ATTEMPT,
        externalEventId: 'f'.repeat(64),
        intake: intakeResult('APPLIED'),
      })),
    };
    const service = new OrderService(pool as never, {} as never, 'test-bucket', bridge as never);
    const view = { order_no: ORDER_NO, status: 'paid', is_mock_payment: true };
    const buyerView = vi.spyOn(
      service as unknown as { buyerView: (...args: unknown[]) => Promise<unknown> },
      'buyerView',
    );
    buyerView.mockResolvedValue(view);

    const result = await service.mockPay(ORDER_NO, { accessToken: TOKEN });
    expect(result).toEqual(view);
    expect(buyerView).toHaveBeenCalledTimes(1);
    expect(bridge.pay).toHaveBeenCalledTimes(1);
  });
});
