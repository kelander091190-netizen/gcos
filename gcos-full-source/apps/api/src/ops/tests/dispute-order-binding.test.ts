import { describe, expect, it, vi } from 'vitest';
import { ValidationPipe } from '@nestjs/common';
import type { Request } from 'express';
import { BuyerDomainError } from '../../buyer/buyer.errors';
import type { GuestOrderTrustAnchorService } from '../../buyer/guest-order-trust-anchor.service';
import { TrustAnchorOrderBinding } from '../adapters/trust-anchor-order-binding';
import { BuyerOpsController } from '../buyer-ops.controller';
import { CreateDisputeDto } from '../dto/ops.dto';
import { OpsDomainError } from '../ops.errors';
import type { DisputeOrderBindingPort } from '../ops.ports';
import { OpsAtomicService } from '../persistence/ops-atomic.service';
import { buildOpsHarness } from './ops-test-harness';

const ORDER = 'GC-20260101-ABC12345';
const REASON = '订单商品未交付';
const BUYER = 'guest_01J00000000000000000000001';

const pipe = new ValidationPipe({ whitelist: true, transform: true, forbidNonWhitelisted: true });
async function transform(body: Record<string, unknown>): Promise<CreateDisputeDto> {
  return pipe.transform(body, {
    type: 'body',
    metatype: CreateDisputeDto,
  }) as Promise<CreateDisputeDto>;
}

function reqFor(buyerRef: string | undefined): Request {
  return {
    buyer: buyerRef ? { buyerRef } : undefined,
    requestId: 'req-binding-test',
  } as unknown as Request;
}

function controllerWith(binding: DisputeOrderBindingPort) {
  const { disputes, tickets, notifications } = buildOpsHarness();
  // Phase 7: tests exercise the memory authority path. The atomic facade is
  // stubbed to report memory mode so no PG connection/config is required.
  const atomic = {
    getMode: () => 'memory' as const,
    isPostgres: () => false,
    projectDispute: vi
      .fn()
      .mockResolvedValue({ attempted: false, wouldSucceed: false, error: null }),
    createDispute: vi.fn(),
    createTicket: vi.fn(),
    getMetrics: () => ({ shadowProjections: 0, shadowFailures: 0, committedWrites: 0 }),
  } as unknown as OpsAtomicService;
  return {
    controller: new BuyerOpsController(disputes, tickets, notifications, binding, atomic),
    disputes,
  };
}

describe('Buyer dispute creation (principal + order ownership)', () => {
  it('rejects forged buyerRef / scope / principalId / tenantId body fields', async () => {
    const base = { orderNo: ORDER, reason: REASON };
    for (const forged of [
      { buyerRef: 'guest_01J00000000000000000000002' },
      { scope: 'PLATFORM' },
      { principalId: 'another_principal' },
      { tenantId: '01J0000000000000000000000T' },
    ]) {
      await expect(transform({ ...base, ...forged })).rejects.toBeDefined();
    }
  });

  it('derives buyerRef from the Buyer Session and binds that exact buyer to the order', async () => {
    const assertBuyerOrderBinding = vi.fn().mockResolvedValue(undefined);
    const { controller } = controllerWith({ assertBuyerOrderBinding });
    const dto = await transform({ orderNo: ORDER, reason: REASON });
    const result = await controller.createDispute(dto, reqFor(BUYER));

    expect(assertBuyerOrderBinding).toHaveBeenCalledWith(BUYER, ORDER);
    expect(result.data?.buyerRef).toBe(BUYER);
  });

  it('rejects another buyer order reference before any dispute is persisted', async () => {
    const { controller, disputes } = controllerWith({
      assertBuyerOrderBinding: vi
        .fn()
        .mockRejectedValue(
          new OpsDomainError('OPS_INVALID_INPUT', '订单未绑定当前买家，争议未创建'),
        ),
    });
    const dto = await transform({ orderNo: ORDER, reason: REASON });
    await expect(controller.createDispute(dto, reqFor(BUYER))).rejects.toBeDefined();
    expect(disputes.listForBuyer(BUYER)).toHaveLength(0);
  });

  it('rejects a request without a Buyer Session', async () => {
    const assertBuyerOrderBinding = vi.fn().mockResolvedValue(undefined);
    const { controller } = controllerWith({ assertBuyerOrderBinding });
    const dto = await transform({ orderNo: ORDER, reason: REASON });
    await expect(controller.createDispute(dto, reqFor(undefined))).rejects.toBeDefined();
    expect(assertBuyerOrderBinding).not.toHaveBeenCalled();
  });

  it('service rejects a spoofed non-BUYER actor scope', () => {
    const { disputes } = buildOpsHarness();
    expect(() =>
      disputes.createBuyer({
        actor: { scope: 'PLATFORM', id: 'spoofed', role: 'PLATFORM_OWNER' },
        orderNo: ORDER,
        reason: REASON,
      }),
    ).toThrow(OpsDomainError);
  });

  it('trust-anchor adapter maps an unbound order to OPS_INVALID_INPUT (fail closed)', async () => {
    const anchors = {
      assertUsableOnPool: vi
        .fn()
        .mockRejectedValue(
          new BuyerDomainError('BUYER_CLAIM_INVALID', 'Claim cannot be completed'),
        ),
    } as unknown as GuestOrderTrustAnchorService;
    const binding = new TrustAnchorOrderBinding(anchors);
    await expect(binding.assertBuyerOrderBinding(BUYER, ORDER)).rejects.toMatchObject({
      code: 'OPS_INVALID_INPUT',
    });
  });
});
