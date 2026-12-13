import 'reflect-metadata';
import { RequestMethod } from '@nestjs/common';
import { GUARDS_METADATA, METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { describe, expect, it, vi } from 'vitest';
import { BuyerSessionGuard } from '../buyer/buyer-session.guard';
import { RefundBuyerController } from '../refund/refund-buyer.controller';
import { RefundDomainError } from '../refund/refund.errors';
import type { RefundRecord } from '../refund/refund.types';

function refundRecord(buyerRef: string, refundId: string): RefundRecord {
  return {
    refundId,
    tenantId: '01J0000000000000000000001',
    buyerRef,
    orderId: '01J0000000000000000000002',
    orderItemId: '01J0000000000000000000003',
    orderNo: 'ORD-1',
    productId: '01J0000000000000000000004',
    amountMinor: 1500n,
    currency: 'USD',
    reason: 'BUYER_REQUEST',
    status: 'REQUESTED',
    generation: 1,
    providerStatus: 'NONE',
    providerRefundReference: null,
    providerFundSource: 'UNKNOWN',
    ledgerStatus: 'NOT_ATTEMPTED',
    ledgerJournalId: null,
    evidenceDigest: null,
    idempotencyKey: 'key-1',
    isMockRefund: true,
    isFullRefund: false,
    cumulativeRefundMinor: 0n,
    refundIncrementMinor: 1500n,
    entitlementRevoked: false,
    quoteSnapshot: null,
    originalJournalId: '01J0000000000000000000005',
    arOutstandingMinor: 1500n,
    entitlementId: null,
    createdAt: '2026-12-13T10:00:00.000Z',
    updatedAt: '2026-12-13T10:00:00.000Z',
    audits: [],
  };
}

describe('Phase33 C — GET /buyer/refunds contract', () => {
  it('is registered as a session-guarded GET at buyer/refunds', () => {
    const handler = RefundBuyerController.prototype.listRefunds;
    expect(Reflect.getMetadata(PATH_METADATA, handler)).toBe('buyer/refunds');
    expect(Reflect.getMetadata(METHOD_METADATA, handler)).toBe(RequestMethod.GET);
    expect(Reflect.getMetadata(GUARDS_METADATA, handler)).toContain(BuyerSessionGuard);
  });

  it('uses the guard-supplied buyerRef and never a client-supplied tenant', async () => {
    const listForBuyer = vi.fn(async (buyerRef: string) =>
      buyerRef === 'BUYER-1' ? [refundRecord('BUYER-1', 'RF-1')] : [],
    );
    const controller = new RefundBuyerController({ listForBuyer } as never, {} as never);
    const req = { requestId: 'req-1', buyer: { buyerRef: 'BUYER-1' } };
    const response = await controller.listRefunds(req as never);
    expect(listForBuyer).toHaveBeenCalledWith('BUYER-1');
    expect(response).toMatchObject({ ok: true, request_id: 'req-1' });
    const data = response.data as { factMode: string; monetaryEffect: string; refunds: unknown[] };
    expect(data.factMode).toBe('MOCK_ONLY');
    expect(data.monetaryEffect).toBe('NONE');
    expect(data.refunds).toHaveLength(1);
    expect(data.refunds[0]).toMatchObject({ refundId: 'RF-1', amountMinor: '1500' });

    const other = await controller.listRefunds({
      requestId: 'req-2',
      buyer: { buyerRef: 'BUYER-2' },
    } as never);
    expect((other.data as { refunds: unknown[] }).refunds).toHaveLength(0);
  });

  it('maps service failures to the existing stable refund error envelope', async () => {
    const controller = new RefundBuyerController(
      {
        listForBuyer: async () => {
          throw new RefundDomainError('REFUND_NOT_FOUND', 'Refund not found', 404);
        },
      } as never,
      {} as never,
    );
    try {
      await controller.listRefunds({ requestId: 'req-3', buyer: { buyerRef: 'BUYER-1' } } as never);
      throw new Error('EXPECTED_HTTP_EXCEPTION');
    } catch (error) {
      expect((error as { getStatus(): number }).getStatus()).toBe(404);
    }
  });
});
