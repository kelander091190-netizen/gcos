import { Inject, Injectable } from '@nestjs/common';
import { isUlid, newUlid } from '@gcos/shared';
import { FulfillmentDomainError } from './fulfillment.errors';
import {
  FULFILLMENT_ORDER_AUTHORITY,
  FULFILLMENT_REPOSITORY,
  type FulfillmentOrderAuthorityPort,
  type FulfillmentRepositoryPort,
} from './fulfillment.repository';
import {
  isAllowedServiceOrderTransition,
  resolveEventTargetState,
} from './fulfillment.state-machine';
import {
  FULFILLMENT_MARKERS,
  isTerminalServiceOrderState,
  type ServiceOrder,
  type ServiceOrderEventType,
  type ServiceOrderEventView,
  type ServiceOrderView,
  type ServiceProfileView,
} from './fulfillment.types';

/**
 * Internal-only service fulfillment. It never calls a payment, refund,
 * ledger or settlement API and never changes product publication state.
 */
@Injectable()
export class FulfillmentService {
  constructor(
    @Inject(FULFILLMENT_REPOSITORY) private readonly repository: FulfillmentRepositoryPort,
    @Inject(FULFILLMENT_ORDER_AUTHORITY)
    private readonly authority: FulfillmentOrderAuthorityPort,
  ) {}

  async createProfile(
    tenantId: string,
    actorRef: string,
    actorRole: string,
    input: { name: string; description?: string | null },
  ): Promise<ServiceProfileView> {
    this.assertMerchantOwner(actorRole);
    this.assertPrincipal(actorRef);
    this.assertTenant(tenantId);
    const name = this.requiredText(input.name, 120, 'name');
    const description = this.optionalText(input.description, 500, 'description');
    const now = new Date().toISOString();
    const profile = await this.repository.upsertProfile({
      id: newUlid(),
      tenantId,
      name,
      description,
      internalOnly: true,
      createdAt: now,
      updatedAt: now,
    });
    return {
      id: profile.id,
      name: profile.name,
      description: profile.description,
      internal_only: true,
      created_at: profile.createdAt,
      updated_at: profile.updatedAt,
      ...FULFILLMENT_MARKERS,
      note: 'Internal-only service profile. No public listing or checkout is created.',
    };
  }

  async listProfiles(tenantId: string, actorRole: string): Promise<ServiceProfileView[]> {
    this.assertMerchantOwner(actorRole);
    this.assertTenant(tenantId);
    const rows = await this.repository.listProfiles(tenantId);
    return rows.map((row) => ({
      id: row.id,
      name: row.name,
      description: row.description,
      internal_only: true,
      created_at: row.createdAt,
      updated_at: row.updatedAt,
      ...FULFILLMENT_MARKERS,
      note: 'Internal-only service profile. No public listing or checkout is created.',
    }));
  }

  /**
   * A service order can only be opened for a paid MOCK_ONLY order binding that
   * the authority port explicitly trusts. A missing authority is a hard
   * rejection; no payment fact is ever fabricated here.
   */
  async createOrder(
    tenantId: string,
    actorRef: string,
    actorRole: string,
    input: { orderNo: string; serviceProfileId: string; title: string },
  ): Promise<ServiceOrderView> {
    this.assertMerchantOwner(actorRole);
    this.assertPrincipal(actorRef);
    this.assertTenant(tenantId);
    const orderNo = this.requiredText(input.orderNo, 64, 'orderNo');
    const title = this.requiredText(input.title, 160, 'title');
    if (!isUlid(input.serviceProfileId)) {
      throw new FulfillmentDomainError('VALIDATION_ERROR', 'Invalid service profile', 422);
    }
    if (!(await this.repository.getProfile(tenantId, input.serviceProfileId))) {
      throw new FulfillmentDomainError('ORDER_NOT_FOUND', 'Service profile not found', 404);
    }
    if (await this.repository.getOrderByNo(tenantId, orderNo)) {
      throw new FulfillmentDomainError('ORDER_STATE_CONFLICT', 'Service order already exists', 409);
    }
    const trusted = await this.authority.getAuthoritative(tenantId, orderNo);
    if (!trusted || trusted.status !== 'PAID' || trusted.bindingMode !== 'MOCK_ONLY') {
      throw new FulfillmentDomainError(
        'ORDER_ENTITLEMENT_MISSING',
        'No paid MOCK_ONLY binding; service fulfillment is not permitted',
        422,
      );
    }
    const now = new Date().toISOString();
    const order = await this.repository.upsertOrder({
      id: newUlid(),
      tenantId,
      orderNo,
      serviceProfileId: input.serviceProfileId,
      title,
      state: 'NOT_STARTED',
      createdAt: now,
      updatedAt: now,
    });
    await this.repository.appendEvent({
      id: newUlid(),
      tenantId,
      orderNo,
      type: 'CREATED',
      fromState: 'NOT_STARTED',
      toState: 'NOT_STARTED',
      actorRef,
      note: 'SERVICE_ORDER_CREATED',
      createdAt: now,
    });
    return this.toOrderView(order);
  }

  async listOrders(tenantId: string, actorRole: string): Promise<ServiceOrderView[]> {
    this.assertMerchantOwner(actorRole);
    this.assertTenant(tenantId);
    return (await this.repository.listOrders(tenantId)).map((row) => this.toOrderView(row));
  }

  async getOrder(tenantId: string, actorRole: string, orderNo: string): Promise<ServiceOrderView> {
    this.assertMerchantOwner(actorRole);
    this.assertTenant(tenantId);
    const order = await this.requireOrder(tenantId, orderNo);
    return this.toOrderView(order);
  }

  async listEvents(
    tenantId: string,
    actorRole: string,
    orderNo: string,
  ): Promise<ServiceOrderEventView[]> {
    this.assertMerchantOwner(actorRole);
    this.assertTenant(tenantId);
    await this.requireOrder(tenantId, orderNo);
    const events = await this.repository.listEvents(tenantId, orderNo);
    return events.map((event) => ({
      id: event.id,
      type: event.type,
      from_state: event.fromState,
      to_state: event.toState,
      actor_ref: event.actorRef,
      note: event.note,
      created_at: event.createdAt,
      ...FULFILLMENT_MARKERS,
    }));
  }

  async recordEvent(
    tenantId: string,
    actorRef: string,
    actorRole: string,
    orderNo: string,
    type: ServiceOrderEventType,
    note?: string | null,
  ): Promise<ServiceOrderView> {
    this.assertMerchantOwner(actorRole);
    this.assertPrincipal(actorRef);
    this.assertTenant(tenantId);
    const order = await this.requireOrder(tenantId, orderNo);
    const target = resolveEventTargetState(order.state, type);
    if (!isAllowedServiceOrderTransition(order.state, target)) {
      throw new FulfillmentDomainError(
        'ORDER_STATE_CONFLICT',
        `Transition ${order.state} -> ${target} is not allowed`,
        422,
      );
    }
    const now = new Date().toISOString();
    await this.repository.appendEvent({
      id: newUlid(),
      tenantId,
      orderNo,
      type,
      fromState: order.state,
      toState: target,
      actorRef,
      note: this.optionalText(note, 500, 'note'),
      createdAt: now,
    });
    const updated = await this.repository.upsertOrder({
      ...order,
      state: target,
      updatedAt: now,
    });
    return this.toOrderView(updated);
  }

  private async requireOrder(tenantId: string, orderNo: string): Promise<ServiceOrder> {
    const order = await this.repository.getOrderByNo(tenantId, orderNo);
    if (!order) throw new FulfillmentDomainError('ORDER_NOT_FOUND', 'Service order not found', 404);
    return order;
  }

  private toOrderView(order: ServiceOrder): ServiceOrderView {
    return {
      id: order.id,
      order_no: order.orderNo,
      service_profile_id: order.serviceProfileId,
      title: order.title,
      state: order.state,
      terminal: isTerminalServiceOrderState(order.state),
      created_at: order.createdAt,
      updated_at: order.updatedAt,
      ...FULFILLMENT_MARKERS,
      note: 'Internal-only service fulfillment. No payment, refund or settlement is performed.',
    };
  }

  private requiredText(value: string | null | undefined, max: number, field: string): string {
    const text = typeof value === 'string' ? value.trim() : '';
    if (!text || text.length > max) {
      throw new FulfillmentDomainError('VALIDATION_ERROR', `${field} is invalid`, 422);
    }
    return text;
  }

  private optionalText(
    value: string | null | undefined,
    max: number,
    field: string,
  ): string | null {
    if (value === null || value === undefined) return null;
    const text = value.trim();
    if (!text) return null;
    if (text.length > max) {
      throw new FulfillmentDomainError('VALIDATION_ERROR', `${field} is too long`, 422);
    }
    return text;
  }

  private assertMerchantOwner(role: string): void {
    if (role !== 'MERCHANT_OWNER') {
      throw new FulfillmentDomainError(
        'TENANT_ACCESS_DENIED',
        'Only MERCHANT_OWNER may access service fulfillment',
        403,
      );
    }
  }

  private assertPrincipal(actorRef: string): void {
    if (!actorRef?.trim()) {
      throw new FulfillmentDomainError('TENANT_ACCESS_DENIED', 'Actor reference is required', 403);
    }
  }

  private assertTenant(tenantId: string): void {
    if (!isUlid(tenantId)) {
      throw new FulfillmentDomainError('TENANT_ACCESS_DENIED', 'Invalid tenant context', 403);
    }
  }
}
