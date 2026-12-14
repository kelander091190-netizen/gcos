import { describe, expect, it, vi } from 'vitest';
import { newUlid } from '@gcos/shared';
import {
  FULFILLMENT_ORDER_AUTHORITY,
  FULFILLMENT_REPOSITORY,
  InMemoryFulfillmentOrderAuthority,
  InMemoryFulfillmentRepository,
} from './fulfillment.repository';
import { isAllowedServiceOrderTransition } from './fulfillment.state-machine';
import { FulfillmentService } from './fulfillment.service';
import type { ServiceOrderState, TrustedOrderStatus } from './fulfillment.types';

function makeService() {
  const repository = new InMemoryFulfillmentRepository();
  const authority = new InMemoryFulfillmentOrderAuthority();
  const service = new FulfillmentService(repository, authority);
  return { repository, authority, service };
}

async function seedPaidOrder(
  authority: InMemoryFulfillmentOrderAuthority,
  tenantId: string,
  orderNo: string,
) {
  const trusted: TrustedOrderStatus = {
    tenantId,
    orderNo,
    status: 'PAID',
    bindingMode: 'MOCK_ONLY',
    evidenceRef: `mock-binding-${orderNo}`,
    createdAt: new Date().toISOString(),
  };
  authority.seed(trusted);
}

async function setupOrder() {
  const ctx = makeService();
  const tenantId = newUlid();
  const actor = newUlid();
  const profile = await ctx.service.createProfile(tenantId, actor, 'MERCHANT_OWNER', {
    name: '设计服务',
  });
  const orderNo = `SVC-${newUlid().slice(0, 10)}`;
  await seedPaidOrder(ctx.authority, tenantId, orderNo);
  const order = await ctx.service.createOrder(tenantId, actor, 'MERCHANT_OWNER', {
    orderNo,
    serviceProfileId: profile.id,
    title: '交付设计稿',
  });
  return { ...ctx, tenantId, actor, orderNo, order };
}

describe('work package C - service fulfillment state machine', () => {
  it('allows the forward chain and non-terminal side branches', () => {
    expect(isAllowedServiceOrderTransition('NOT_STARTED', 'IN_PROGRESS')).toBe(true);
    expect(isAllowedServiceOrderTransition('IN_PROGRESS', 'DELIVERED')).toBe(true);
    expect(isAllowedServiceOrderTransition('DELIVERED', 'COMPLETED')).toBe(true);
    for (const from of ['NOT_STARTED', 'IN_PROGRESS', 'DELIVERED'] as ServiceOrderState[]) {
      for (const to of ['BLOCKED', 'EXCEPTION', 'CANCELLED'] as ServiceOrderState[]) {
        expect(isAllowedServiceOrderTransition(from, to)).toBe(true);
      }
    }
  });

  it('rejects skips, self-transitions and every terminal-state transition', () => {
    expect(isAllowedServiceOrderTransition('NOT_STARTED', 'DELIVERED')).toBe(false);
    expect(isAllowedServiceOrderTransition('NOT_STARTED', 'NOT_STARTED')).toBe(false);
    expect(isAllowedServiceOrderTransition('IN_PROGRESS', 'COMPLETED')).toBe(false);
    for (const from of ['COMPLETED', 'BLOCKED', 'EXCEPTION', 'CANCELLED'] as ServiceOrderState[]) {
      for (const to of [
        'IN_PROGRESS',
        'DELIVERED',
        'COMPLETED',
        'BLOCKED',
      ] as ServiceOrderState[]) {
        expect(isAllowedServiceOrderTransition(from, to)).toBe(false);
      }
    }
  });

  it('drives an order to COMPLETED and refuses further events', async () => {
    const { service, tenantId, actor, orderNo } = await setupOrder();
    expect((await service.getOrder(tenantId, 'MERCHANT_OWNER', orderNo)).state).toBe('NOT_STARTED');
    await service.recordEvent(tenantId, actor, 'MERCHANT_OWNER', orderNo, 'START');
    await service.recordEvent(tenantId, actor, 'MERCHANT_OWNER', orderNo, 'MARK_DELIVERED');
    const completed = await service.recordEvent(
      tenantId,
      actor,
      'MERCHANT_OWNER',
      orderNo,
      'COMPLETE',
    );
    expect(completed.state).toBe('COMPLETED');
    expect(completed.terminal).toBe(true);
    await expect(
      service.recordEvent(tenantId, actor, 'MERCHANT_OWNER', orderNo, 'CANCEL'),
    ).rejects.toMatchObject({ code: 'ORDER_STATE_CONFLICT' });
  });

  it('keeps events append-only and never edits existing entries', async () => {
    const { service, repository, tenantId, actor, orderNo } = await setupOrder();
    await service.recordEvent(tenantId, actor, 'MERCHANT_OWNER', orderNo, 'START');
    const before = await repository.listEvents(tenantId, orderNo);
    expect(before.map((e) => e.type)).toEqual(['CREATED', 'START']);
    await expect(repository.appendEvent({ ...before[0] })).rejects.toMatchObject({
      code: 'ORDER_STATE_CONFLICT',
    });
    const after = await repository.listEvents(tenantId, orderNo);
    expect(after).toEqual(before);
  });

  it('rejects when no paid MOCK_ONLY binding exists (no payment fabrication)', async () => {
    const { service } = makeService();
    const tenantId = newUlid();
    const actor = newUlid();
    const profile = await service.createProfile(tenantId, actor, 'MERCHANT_OWNER', {
      name: '咨询',
    });
    await expect(
      service.createOrder(tenantId, actor, 'MERCHANT_OWNER', {
        orderNo: 'UNPAID-1',
        serviceProfileId: profile.id,
        title: '不应创建',
      }),
    ).rejects.toMatchObject({ code: 'ORDER_ENTITLEMENT_MISSING' });
    expect(await service.listOrders(tenantId, 'MERCHANT_OWNER')).toEqual([]);
  });

  it('only queries the trusted order authority; no payment call surface exists', async () => {
    const repository = new InMemoryFulfillmentRepository();
    const authority = new InMemoryFulfillmentOrderAuthority();
    const spy = vi.spyOn(authority, 'getAuthoritative');
    const service = new FulfillmentService(repository, authority);
    const tenantId = newUlid();
    const actor = newUlid();
    const profile = await service.createProfile(tenantId, actor, 'MERCHANT_OWNER', {
      name: '服务',
    });
    await seedPaidOrder(authority, tenantId, 'PAID-1');
    const order = await service.createOrder(tenantId, actor, 'MERCHANT_OWNER', {
      orderNo: 'PAID-1',
      serviceProfileId: profile.id,
      title: '服务',
    });
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy).toHaveBeenCalledWith(tenantId, 'PAID-1');
    expect(Object.keys(authority).sort()).toEqual(['trusted']);
    expect(order.payment_calls).toBe('NO_PAYMENT_CALLS');
    expect(order.verification_mode).toBe('INTERNAL_SIMULATION');
    expect(order.fact_mode).toBe('MOCK_ONLY');
    expect(order.fulfillment_mode).toBe('INTERNAL_ONLY');
  });

  it('isolates tenants for service orders and events', async () => {
    const { service, orderNo, order } = await setupOrder();
    const otherTenant = newUlid();
    expect(await service.listOrders(otherTenant, 'MERCHANT_OWNER')).toEqual([]);
    await expect(service.getOrder(otherTenant, 'MERCHANT_OWNER', orderNo)).rejects.toMatchObject({
      code: 'ORDER_NOT_FOUND',
    });
    await expect(service.listEvents(otherTenant, 'MERCHANT_OWNER', orderNo)).rejects.toMatchObject({
      code: 'ORDER_NOT_FOUND',
    });
    expect(order.order_no).toBe(orderNo);
  });

  it('rejects non-owner merchant roles', async () => {
    const { service, orderNo } = await setupOrder();
    await expect(service.listOrders(newUlid(), 'MERCHANT_STAFF')).rejects.toMatchObject({
      code: 'TENANT_ACCESS_DENIED',
    });
    await expect(
      service.recordEvent(newUlid(), newUlid(), 'MERCHANT_OWNER', orderNo, 'START'),
    ).rejects.toMatchObject({ code: 'ORDER_NOT_FOUND' });
  });

  it('exposes explicit port tokens used by the internal-only module', () => {
    expect(FULFILLMENT_REPOSITORY).toBeTypeOf('symbol');
    expect(FULFILLMENT_ORDER_AUTHORITY).toBeTypeOf('symbol');
  });
});
