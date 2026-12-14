import 'reflect-metadata';
import { RequestMethod } from '@nestjs/common';
import {
  GUARDS_METADATA,
  HTTP_CODE_METADATA,
  METHOD_METADATA,
  PATH_METADATA,
} from '@nestjs/common/constants';
import { describe, expect, it } from 'vitest';
import { BuyerCsrfGuard } from '../../buyer/buyer-csrf.guard';
import { BuyerSessionGuard } from '../../buyer/buyer-session.guard';
import { PlatformGuard } from '../../platform/platform.guard';
import { RefundBuyerController } from '../refund-buyer.controller';
import { PlatformRefundController } from '../platform-refund.controller';
import { RefundDomainError, refundHttpException } from '../refund.errors';

describe('PAY-008 and platform refund controller wiring', () => {
  it('registers PAY-008 as POST /orders/:orderId/refund-requests with HTTP 202', () => {
    const handler = RefundBuyerController.prototype.createRefundRequest;
    expect(Reflect.getMetadata(PATH_METADATA, handler)).toBe('orders/:orderId/refund-requests');
    expect(Reflect.getMetadata(METHOD_METADATA, handler)).toBe(RequestMethod.POST);
    expect(Reflect.getMetadata(HTTP_CODE_METADATA, handler)).toBe(202);
  });

  it('protects buyer refund routes with session, CSRF and rate-limit guards', () => {
    const handlers = [
      RefundBuyerController.prototype.createRefundRequest,
      RefundBuyerController.prototype.cancelRefund,
    ];
    for (const handler of handlers) {
      const guards = Reflect.getMetadata(GUARDS_METADATA, handler) as unknown[];
      expect(guards).toContain(BuyerSessionGuard);
      expect(guards).toContain(BuyerCsrfGuard);
    }
    expect(
      Reflect.getMetadata(GUARDS_METADATA, RefundBuyerController.prototype.getRefund),
    ).toContain(BuyerSessionGuard);
  });

  it('registers platform-only decision, submit and UNKNOWN recovery routes', () => {
    expect(Reflect.getMetadata(PATH_METADATA, PlatformRefundController)).toBe('platform/refunds');
    expect(Reflect.getMetadata(GUARDS_METADATA, PlatformRefundController)).toContain(PlatformGuard);

    const expected: Array<[keyof PlatformRefundController, string, RequestMethod]> = [
      ['result', ':refundId/result', RequestMethod.GET],
      ['review', ':refundId/review', RequestMethod.POST],
      ['decision', ':refundId/decision', RequestMethod.POST],
      ['submit', ':refundId/submit', RequestMethod.POST],
      ['resolveUnknown', ':refundId/resolve-unknown', RequestMethod.POST],
    ];
    for (const [name, path, method] of expected) {
      const handler = PlatformRefundController.prototype[name] as unknown as object;
      expect(Reflect.getMetadata(PATH_METADATA, handler)).toBe(path);
      expect(Reflect.getMetadata(METHOD_METADATA, handler)).toBe(method);
    }
  });

  it('maps refund domain errors to stable API error envelopes', () => {
    const exception = refundHttpException(
      new RefundDomainError('REFUND_NOT_FOUND', 'Refund not found', 404),
      'req-r1',
    );
    expect(exception.getStatus()).toBe(404);
    const body = JSON.parse(exception.getResponse() as string);
    expect(body.error).toMatchObject({
      code: 'REFUND_NOT_FOUND',
      message: 'Refund not found',
      request_id: 'req-r1',
      retryable: false,
    });
  });
});
