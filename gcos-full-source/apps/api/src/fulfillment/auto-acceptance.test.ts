import { describe, expect, it } from 'vitest';
import { evaluateOrderAcceptance, mapFulfillmentState, AUTO_ACCEPT_DAYS } from './auto-acceptance';
import { AutoAcceptanceService, NoDisputeRefundAuthority } from './auto-acceptance.service';
import {
  InMemoryAcceptanceDecisionStore,
  type AcceptanceDecisionStorePort,
} from './auto-acceptance.store';
import {
  InMemoryFulfillmentRepository,
  type FulfillmentRepositoryPort,
} from './fulfillment.repository';
import type { ServiceOrder } from './fulfillment.types';

const TENANT = '01J00000000000000000000001';
const ORDER = 'GC-20261201-ABCDEF12';
const ACTOR = '01J00000000000000000000002';
const NOW = '2026-12-19T00:00:00.000Z';
const OLD = new Date(Date.parse(NOW) - (AUTO_ACCEPT_DAYS + 1) * 86400000).toISOString();
const RECENT = new Date(Date.parse(NOW) - 86400000).toISOString();

function facts(overrides: Partial<Parameters<typeof evaluateOrderAcceptance>[0]> = {}) {
  return {
    orderNo: ORDER,
    tenantId: TENANT,
    state: 'DELIVERED' as const,
    deliveryConfirmedAt: OLD,
    lastFulfilledAt: OLD,
    hasOpenDispute: false,
    hasPendingRefund: false,
    now: NOW,
    ...overrides,
  };
}

function seedOrder(repo: FulfillmentRepositoryPort, state: ServiceOrder['state'] = 'DELIVERED') {
  const order: ServiceOrder = {
    id: '01JORDER0000000000000000001',
    tenantId: TENANT,
    orderNo: ORDER,
    serviceProfileId: '01JPROFILE00000000000000001',
    title: 'mock service',
    state,
    createdAt: OLD,
    updatedAt: OLD,
  };
  return repo.upsertOrder(order).then(() => repo.appendEvent({
    id: '01JEVENT0000000000000000001',
    tenantId: TENANT,
    orderNo: ORDER,
    type: 'MARK_DELIVERED',
    fromState: 'IN_PROGRESS',
    toState: 'DELIVERED',
    actorRef: ACTOR,
    note: 'mock delivery',
    createdAt: OLD,
  }));
}

describe('ORD-007 auto-acceptance decision adapter', () => {
  it('maps DELIVERED to the FULFILLED decision state', () => {
    expect(mapFulfillmentState('DELIVERED')).toBe('FULFILLED');
    expect(mapFulfillmentState('COMPLETED')).toBe('COMPLETED');
    expect(mapFulfillmentState('NOT_STARTED')).toBe('NOT_STARTED');
  });

  it('accepts a delivered order after the auto-accept window', () => {
    const evaluation = evaluateOrderAcceptance(facts());
    expect(evaluation.decision.code).toBe('ACCEPT');
    expect(evaluation.eligibleToComplete).toBe(true);
  });

  it('waits for the window and protects disputes/refunds', () => {
    expect(evaluateOrderAcceptance(facts({ lastFulfilledAt: RECENT })).decision.code).toBe(
      'WAIT_FOR_AUTO_ACCEPT_WINDOW',
    );
    expect(evaluateOrderAcceptance(facts({ hasOpenDispute: true })).decision.code).toBe(
      'PROTECTED_BY_DISPUTE',
    );
    expect(evaluateOrderAcceptance(facts({ hasPendingRefund: true })).decision.code).toBe(
      'PROTECTED_BY_REFUND',
    );
  });

  it('fail-closes when dispute/refund authority is absent', () => {
    const evaluation = evaluateOrderAcceptance(facts({ hasOpenDispute: null, hasPendingRefund: null }));
    expect(evaluation.decision.code).toBe('PROTECTED_BY_DISPUTE');
    expect(evaluation.eligibleToComplete).toBe(false);
  });

  it('rejects non-delivered states', () => {
    expect(evaluateOrderAcceptance(facts({ state: 'NOT_STARTED' })).decision.code).toBe(
      'INVALID_STATE_TRANSITION',
    );
  });
});

describe('ORD-007 persistent runner + API trigger', () => {
  it('persists a decision and completes the order exactly once', async () => {
    const repo = new InMemoryFulfillmentRepository();
    await seedOrder(repo);
    const store: AcceptanceDecisionStorePort = new InMemoryAcceptanceDecisionStore();
    const runner = new AutoAcceptanceService(repo, store, new NoDisputeRefundAuthority());

    const first = await runner.run(TENANT, ORDER, ACTOR, NOW);
    expect(first.decision.code).toBe('ACCEPT');
    expect(first.stateChanged).toBe(true);
    expect(await repo.getOrderByNo(TENANT, ORDER)).toMatchObject({ state: 'COMPLETED' });
    expect(await store.list(TENANT, ORDER)).toHaveLength(1);

    const second = await runner.run(TENANT, ORDER, ACTOR, NOW);
    expect(second.stateChanged).toBe(false);
    expect(await store.list(TENANT, ORDER)).toHaveLength(2);
    expect((await repo.listEvents(TENANT, ORDER)).filter((e) => e.type === 'COMPLETE')).toHaveLength(1);
  });

  it('scheduler tick only evaluates DELIVERED orders', async () => {
    const repo = new InMemoryFulfillmentRepository();
    await seedOrder(repo);
    const runner = new AutoAcceptanceService(
      repo,
      new InMemoryAcceptanceDecisionStore(),
      new NoDisputeRefundAuthority(),
    );
    const results = await runner.runDue(TENANT, ACTOR, NOW);
    expect(results).toHaveLength(1);
    expect(results[0].decision.code).toBe('ACCEPT');
  });
});
