import 'reflect-metadata';
import { RequestMethod } from '@nestjs/common';
import { GUARDS_METADATA, METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { describe, expect, it } from 'vitest';
import { BuyerCsrfGuard } from './buyer/buyer-csrf.guard';
import { BuyerFulfillmentController } from './buyer/buyer-fulfillment.controller';
import { BuyerSessionGuard } from './buyer/buyer-session.guard';
import { BuyerScopedCartController } from './buyer/buyer-scoped-cart.controller';
import { RefundBuyerController } from './refund/refund-buyer.controller';

describe('Phase 20 buyer HTTP contracts', () => {
  it('registers B-02 display-order refund route with session + CSRF guards', () => {
    const handler = RefundBuyerController.prototype.createRefundRequestByOrderNo;
    expect(Reflect.getMetadata(PATH_METADATA, handler)).toBe(
      'buyer/orders/:orderNo/refund-requests',
    );
    expect(Reflect.getMetadata(METHOD_METADATA, handler)).toBe(RequestMethod.POST);
    const guards = Reflect.getMetadata(GUARDS_METADATA, handler) as unknown[];
    expect(guards).toContain(BuyerSessionGuard);
    expect(guards).toContain(BuyerCsrfGuard);
  });

  it('registers B-03 authoritative fulfillment read as a session-bound GET', () => {
    const handler = BuyerFulfillmentController.prototype.get;
    expect(Reflect.getMetadata(PATH_METADATA, handler)).toBe('orders/:orderNo/fulfillment');
    expect(Reflect.getMetadata(METHOD_METADATA, handler)).toBe(RequestMethod.GET);
    expect(Reflect.getMetadata(GUARDS_METADATA, handler)).toContain(BuyerSessionGuard);
    expect(Reflect.getMetadata(GUARDS_METADATA, handler)).not.toContain(BuyerCsrfGuard);
  });

  it('registers B-05 read and explicit-claim routes without silent merge', () => {
    const recover = BuyerScopedCartController.prototype.recover;
    const claim = BuyerScopedCartController.prototype.claim;
    expect(Reflect.getMetadata(PATH_METADATA, recover)).toBe('recover');
    expect(Reflect.getMetadata(METHOD_METADATA, recover)).toBe(RequestMethod.GET);
    expect(Reflect.getMetadata(GUARDS_METADATA, recover)).toContain(BuyerSessionGuard);
    expect(Reflect.getMetadata(PATH_METADATA, claim)).toBe('recover/:cartId/claim');
    expect(Reflect.getMetadata(METHOD_METADATA, claim)).toBe(RequestMethod.POST);
    expect(Reflect.getMetadata(GUARDS_METADATA, claim)).toContain(BuyerCsrfGuard);
  });
});
