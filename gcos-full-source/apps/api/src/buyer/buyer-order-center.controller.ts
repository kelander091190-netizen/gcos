import { Controller, Get, Req, UseGuards } from '@nestjs/common';
import { ok } from '@gcos/shared';
import { Request } from 'express';
import { BuyerDomainError, buyerHttpException } from './buyer.errors';
import { BuyerOrderCenterService } from './buyer-order-center.service';
import { BuyerSessionGuard } from './buyer-session.guard';

/** Read-only buyer order centre; identity is derived solely from the session. */
@Controller('buyer')
export class BuyerOrderCenterController {
  constructor(private readonly orders: BuyerOrderCenterService) {}

  @Get('orders')
  @UseGuards(BuyerSessionGuard)
  async list(@Req() req: Request) {
    const requestId = req.requestId ?? 'unknown';
    try {
      if (!req.buyer) {
        throw new BuyerDomainError('BUYER_SESSION_INVALID', 'Buyer session required');
      }
      return ok(await this.orders.list(req.buyer, requestId), requestId);
    } catch (error) {
      throw buyerHttpException(error, requestId);
    }
  }
}
