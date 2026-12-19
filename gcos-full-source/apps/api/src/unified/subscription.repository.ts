import { Injectable } from '@nestjs/common';
import { UnifiedDomainError } from './unified.errors';
import type { Subscription, SubscriptionEvent, SubscriptionState } from './subscription';

export const SUBSCRIPTION_REPOSITORY = Symbol('GCOS_SUBSCRIPTION_REPOSITORY');

/**
 * Ledger event vocabulary for the subscription aggregate: the five domain
 * transitions plus the one-time CREATE marker written when the aggregate row is
 * first inserted. CREATE never flows through `transitionSubscription`.
 */
export type SubscriptionLedgerEvent = SubscriptionEvent | 'CREATE';

/** Immutable audit record for one accepted subscription transition. */
export interface SubscriptionTransitionRecord {
  readonly id: string;
  readonly event: SubscriptionLedgerEvent;
  readonly fromState: SubscriptionState | null;
  readonly toState: SubscriptionState;
  readonly actorRef: string;
  readonly reason: string | null;
  readonly occurredAt: string;
  /**
   * Durable renewal idempotency key (0053 `merchant_subscription_event.event_key`,
   * UNIQUE(tenant_id,event_key)). Optional so legacy/CREATE/non-renewal events
   * stay valid; set by SubscriptionService.renew() for RENEW_* events.
   */
  readonly eventKey?: string | null;
}

/**
 * Persistence port for the merchant subscription aggregate.
 *
 * The domain already computes the target state (`transitionSubscription`); this
 * port only has to persist it atomically together with its audit record and to
 * reject a stale write when the stored state no longer matches the state the
 * caller based its decision on.
 */
export interface SubscriptionRepositoryPort {
  get(tenantId: string): Promise<Subscription | null>;
  create(subscription: Subscription, record: SubscriptionTransitionRecord): Promise<Subscription>;
  transition(
    expectedFromState: SubscriptionState,
    next: Subscription,
    record: SubscriptionTransitionRecord,
  ): Promise<Subscription>;
  listEvents(tenantId: string): Promise<SubscriptionTransitionRecord[]>;
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

@Injectable()
export class InMemorySubscriptionRepository implements SubscriptionRepositoryPort {
  private readonly current = new Map<string, Subscription>();
  private readonly events = new Map<string, SubscriptionTransitionRecord[]>();

  async get(tenantId: string): Promise<Subscription | null> {
    const found = this.current.get(tenantId);
    return found ? clone(found) : null;
  }

  async create(
    subscription: Subscription,
    record: SubscriptionTransitionRecord,
  ): Promise<Subscription> {
    if (this.current.has(subscription.tenantId)) {
      throw new UnifiedDomainError(
        'SUBSCRIPTION_STATE_CONFLICT',
        'Subscription already exists for this tenant',
        409,
      );
    }
    this.current.set(subscription.tenantId, clone(subscription));
    this.events.set(subscription.tenantId, [clone(record)]);
    return clone(subscription);
  }

  async transition(
    expectedFromState: SubscriptionState,
    next: Subscription,
    record: SubscriptionTransitionRecord,
  ): Promise<Subscription> {
    const stored = this.current.get(next.tenantId);
    if (!stored || stored.state !== expectedFromState) {
      throw new UnifiedDomainError(
        'SUBSCRIPTION_STATE_CONFLICT',
        'Subscription state changed since it was read',
        409,
      );
    }
    const bucket = this.events.get(next.tenantId) ?? [];
    if (bucket.some((item) => item.id === record.id)) {
      throw new UnifiedDomainError(
        'SUBSCRIPTION_STATE_CONFLICT',
        'Subscription event id conflict',
        409,
      );
    }
    const merged: Subscription = {
      ...next,
      history: [
        ...stored.history,
        {
          at: record.occurredAt,
          event: record.event as SubscriptionEvent,
          from: record.fromState as SubscriptionState,
          to: record.toState,
        },
      ],
    };
    this.current.set(next.tenantId, clone(merged));
    bucket.push(clone(record));
    this.events.set(next.tenantId, bucket);
    return clone(merged);
  }

  async listEvents(tenantId: string): Promise<SubscriptionTransitionRecord[]> {
    return (this.events.get(tenantId) ?? []).map(clone);
  }
}
