/**
 * ORD-007 persistent auto-acceptance runner.
 *
 * Authoritative source: the internal-only service-fulfilment repository (its
 * state and MARK_DELIVERED event), never client-supplied facts. The runner:
 *   1. evaluates via the frozen pure decision function (adapter in
 *      auto-acceptance.ts);
 *   2. persists EVERY decision through an append-only store;
 *   3. on ACCEPT, makes the single authoritative DELIVERED -> COMPLETED
 *      transition through the existing fulfilment state machine and appends a
 *      COMPLETE event.
 * No payment, refund, ledger or settlement side effect is introduced.
 */
import { Inject, Injectable, Optional } from '@nestjs/common';
import { newUlid } from '@gcos/shared';
import { FULFILLMENT_REPOSITORY, type FulfillmentRepositoryPort } from './fulfillment.repository';
import { FulfillmentDomainError } from './fulfillment.errors';
import { isAllowedServiceOrderTransition } from './fulfillment.state-machine';
import type { ServiceOrder, ServiceOrderEvent } from './fulfillment.types';
import {
  evaluateOrderAcceptance,
  type AcceptanceEvaluation,
  type AcceptanceFacts,
} from './auto-acceptance';
import {
  ACCEPTANCE_DECISION_STORE,
  type AcceptanceDecisionRecord,
  type AcceptanceDecisionStorePort,
} from './auto-acceptance.store';

/** Optional external authority. null => fail closed as protected. */
export interface DisputeRefundAuthorityPort {
  getFlags(
    tenantId: string,
    orderNo: string,
  ): Promise<{ hasOpenDispute: boolean | null; hasPendingRefund: boolean | null }>;
}

/**
 * Default authority for INTERNAL_ONLY service orders. Such orders have no
 * dispute/refund surface by construction (fulfillment never touches refund or
 * dispute domains), so the flags are authoritative `false`, not "unknown".
 * An external authority that cannot answer still returns null, which the
 * decision adapter treats as PROTECTED (fail closed).
 */
@Injectable()
export class NoDisputeRefundAuthority implements DisputeRefundAuthorityPort {
  async getFlags(): Promise<{ hasOpenDispute: false; hasPendingRefund: false }> {
    return { hasOpenDispute: false, hasPendingRefund: false };
  }
}

export const DISPUTE_REFUND_AUTHORITY = 'DISPUTE_REFUND_AUTHORITY';

export interface AcceptanceRunResult extends AcceptanceEvaluation {
  readonly stateChanged: boolean;
  readonly decisionId: string;
}

@Injectable()
export class AutoAcceptanceService {
  constructor(
    @Inject(FULFILLMENT_REPOSITORY) private readonly repository: FulfillmentRepositoryPort,
    @Inject(ACCEPTANCE_DECISION_STORE) private readonly store: AcceptanceDecisionStorePort,
    @Optional()
    @Inject(DISPUTE_REFUND_AUTHORITY)
    private readonly authority?: DisputeRefundAuthorityPort,
  ) {}

  /** Evaluate one authoritative service order and persist the decision. */
  async run(
    tenantId: string,
    orderNo: string,
    actorRef: string,
    nowIso?: string,
  ): Promise<AcceptanceRunResult> {
    const order = await this.repository.getOrderByNo(tenantId, orderNo);
    if (!order) {
      throw new FulfillmentDomainError('ORDER_NOT_FOUND', 'Service order not found', 404);
    }
    const now = nowIso ?? new Date().toISOString();
    if (Number.isNaN(Date.parse(now))) {
      throw new FulfillmentDomainError('VALIDATION_ERROR', 'Invalid evaluation time');
    }
    const events = await this.repository.listEvents(tenantId, orderNo);
    const delivered = [...events]
      .filter((event) => event.toState === 'DELIVERED')
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
    const flags = await (this.authority ?? new NoDisputeRefundAuthority()).getFlags(
      tenantId,
      orderNo,
    );
    const facts: AcceptanceFacts = {
      orderNo,
      tenantId,
      state: order.state,
      deliveryConfirmedAt: delivered?.createdAt ?? null,
      lastFulfilledAt: delivered?.createdAt ?? null,
      hasOpenDispute: flags.hasOpenDispute,
      hasPendingRefund: flags.hasPendingRefund,
      now,
    };
    const evaluation = evaluateOrderAcceptance(facts);
    const prior = await this.store.list(tenantId, orderNo);
    const alreadyCompleted = order.state === 'COMPLETED' || prior.some((row) => row.stateChanged);
    const stateChanged = evaluation.eligibleToComplete && !alreadyCompleted;
    if (stateChanged) {
      await this.completeOrder(order, actorRef, now);
    }
    const decisionId = newUlid();
    const record: AcceptanceDecisionRecord = {
      decisionId,
      tenantId,
      orderNo,
      code: evaluation.decision.code,
      accepted: evaluation.decision.accepted,
      stateChanged,
      actorRef,
      decidedAt: now,
    };
    await this.store.append(record);
    return { ...evaluation, stateChanged, decisionId };
  }

  /** Scheduler tick: evaluate all DELIVERED orders of one tenant. */
  async runDue(tenantId: string, actorRef: string, nowIso?: string): Promise<AcceptanceRunResult[]> {
    const now = nowIso ?? new Date().toISOString();
    const orders = await this.repository.listOrders(tenantId);
    const results: AcceptanceRunResult[] = [];
    for (const order of orders.filter((item) => item.state === 'DELIVERED')) {
      results.push(await this.run(tenantId, order.orderNo, actorRef, now));
    }
    return results;
  }

  private async completeOrder(order: ServiceOrder, actorRef: string, now: string): Promise<void> {
    if (!isAllowedServiceOrderTransition(order.state, 'COMPLETED')) {
      throw new FulfillmentDomainError('ORDER_STATE_CONFLICT', 'Order cannot be auto-completed');
    }
    const event: ServiceOrderEvent = {
      id: newUlid(),
      tenantId: order.tenantId,
      orderNo: order.orderNo,
      type: 'COMPLETE',
      fromState: order.state,
      toState: 'COMPLETED',
      actorRef,
      note: 'ORD-007_AUTO_ACCEPT',
      createdAt: now,
    };
    await this.repository.appendEvent(event);
    await this.repository.upsertOrder({ ...order, state: 'COMPLETED', updatedAt: now });
  }
}
