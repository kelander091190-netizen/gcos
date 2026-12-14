import { Controller, Get, Param, Req, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { ok } from '@gcos/shared';
import { Request } from 'express';
import { buyerHttpException } from './buyer.errors';
import { BuyerFulfillmentService } from './buyer-fulfillment.service';
import { BuyerSessionGuard } from './buyer-session.guard';

/** B-03: server-authoritative buyer fulfillment read. No front-end inference. */
@ApiTags('Buyer / Fulfillment')
@Controller('buyer')
@UseGuards(BuyerSessionGuard)
export class BuyerFulfillmentController {
  constructor(private readonly fulfillment: BuyerFulfillmentService) {}

  @Get('orders/:orderNo/fulfillment')
  @ApiOperation({
    operationId: 'buyerFulfillmentGet',
    summary: 'B-03 authoritative fulfillment view for an owned order',
  })
  async get(@Param('orderNo') orderNo: string, @Req() req: Request) {
    const requestId = req.requestId ?? 'unknown';
    try {
      const view = await this.fulfillment.get(req.buyer!, orderNo);
      return ok(view, requestId);
    } catch (error) {
      throw buyerHttpException(error, requestId);
    }
  }
}
