import { Injectable } from '@nestjs/common';
import { FulfillmentDomainError } from './fulfillment.errors';
import type {
  ServiceOrder,
  ServiceOrderEvent,
  ServiceProfile,
  TrustedOrderStatus,
} from './fulfillment.types';

export const FULFILLMENT_REPOSITORY = Symbol('GCOS_FULFILLMENT_REPOSITORY');
export const FULFILLMENT_ORDER_AUTHORITY = Symbol('GCOS_FULFILLMENT_ORDER_AUTHORITY');

export interface FulfillmentRepositoryPort {
  upsertProfile(profile: ServiceProfile): Promise<ServiceProfile>;
  getProfile(tenantId: string, profileId: string): Promise<ServiceProfile | null>;
  listProfiles(tenantId: string): Promise<ServiceProfile[]>;

  upsertOrder(order: ServiceOrder): Promise<ServiceOrder>;
  getOrderByNo(tenantId: string, orderNo: string): Promise<ServiceOrder | null>;
  listOrders(tenantId: string): Promise<ServiceOrder[]>;

  /** Append-only: no update/delete path exists on this port. */
  appendEvent(event: ServiceOrderEvent): Promise<ServiceOrderEvent>;
  listEvents(tenantId: string, orderNo: string): Promise<ServiceOrderEvent[]>;
}

/**
 * Authority port for the paid MOCK_ONLY binding. The default adapter is an
 * explicit in-process trusted-status registry: it does not read a payment
 * provider, database or ledger and cannot manufacture a real payment fact.
 */
export interface FulfillmentOrderAuthorityPort {
  getAuthoritative(tenantId: string, orderNo: string): Promise<TrustedOrderStatus | null>;
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function key(...parts: string[]): string {
  return parts.join('|');
}

@Injectable()
export class InMemoryFulfillmentRepository implements FulfillmentRepositoryPort {
  private readonly profiles = new Map<string, ServiceProfile>();
  private readonly orders = new Map<string, ServiceOrder>();
  private readonly events = new Map<string, ServiceOrderEvent[]>();

  async upsertProfile(profile: ServiceProfile): Promise<ServiceProfile> {
    const stored = clone(profile);
    this.profiles.set(key(stored.tenantId, stored.id), stored);
    return clone(stored);
  }

  async getProfile(tenantId: string, profileId: string): Promise<ServiceProfile | null> {
    const found = this.profiles.get(key(tenantId, profileId));
    return found ? clone(found) : null;
  }

  async listProfiles(tenantId: string): Promise<ServiceProfile[]> {
    return [...this.profiles.values()]
      .filter((item) => item.tenantId === tenantId)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .map(clone);
  }

  async upsertOrder(order: ServiceOrder): Promise<ServiceOrder> {
    const stored = clone(order);
    this.orders.set(key(stored.tenantId, stored.orderNo), stored);
    return clone(stored);
  }

  async getOrderByNo(tenantId: string, orderNo: string): Promise<ServiceOrder | null> {
    const found = this.orders.get(key(tenantId, orderNo));
    return found ? clone(found) : null;
  }

  async listOrders(tenantId: string): Promise<ServiceOrder[]> {
    return [...this.orders.values()]
      .filter((item) => item.tenantId === tenantId)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .map(clone);
  }

  async appendEvent(event: ServiceOrderEvent): Promise<ServiceOrderEvent> {
    const stored = clone(event);
    const bucket = this.events.get(key(stored.tenantId, stored.orderNo)) ?? [];
    if (bucket.some((item) => item.id === stored.id)) {
      throw new FulfillmentDomainError(
        'ORDER_STATE_CONFLICT',
        'Fulfillment event id conflict',
        409,
      );
    }
    bucket.push(stored);
    this.events.set(key(stored.tenantId, stored.orderNo), bucket);
    return clone(stored);
  }

  async listEvents(tenantId: string, orderNo: string): Promise<ServiceOrderEvent[]> {
    return (this.events.get(key(tenantId, orderNo)) ?? []).map(clone);
  }
}

@Injectable()
export class InMemoryFulfillmentOrderAuthority implements FulfillmentOrderAuthorityPort {
  private readonly trusted = new Map<string, TrustedOrderStatus>();

  /** Seed an explicit trusted status. No payment provider or ledger is contacted. */
  seed(input: TrustedOrderStatus): void {
    this.trusted.set(key(input.tenantId, input.orderNo), clone(input));
  }

  async getAuthoritative(tenantId: string, orderNo: string): Promise<TrustedOrderStatus | null> {
    const found = this.trusted.get(key(tenantId, orderNo));
    if (!found) return null;
    if (found.status !== 'PAID' || found.bindingMode !== 'MOCK_ONLY') return null;
    return clone(found);
  }
}
