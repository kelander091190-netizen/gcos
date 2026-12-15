import { Body, Controller, HttpCode, Post, Req, UseGuards } from '@nestjs/common';
import { ok } from '@gcos/shared';
import { Request } from 'express';
import { RateLimit, type RateLimitRule } from '../common/rate-limit/rate-limit-rule';
import { RateLimitGuard } from '../common/rate-limit/rate-limit.guard';
import { BuyerCartOrchestrationService } from './buyer-cart-orchestration.service';
import { BuyerCartPrepareDto, type BuyerCartPrepareView } from './buyer-cart.dto';
import { BuyerCsrfGuard } from './buyer-csrf.guard';
import { BuyerDomainError, buyerHttpException } from './buyer.errors';
import { BuyerSessionGuard } from './buyer-session.guard';

/** Independent edge bucket; the frozen /buyer/checkout bucket is untouched. */
export const BUYER_CART_PREPARE_RATE_LIMIT: RateLimitRule = {
  name: 'buyer-cart-prepare',
  limit: 20,
  windowMs: 5 * 60 * 1000,
  dimensions: ['ip', 'principal', 'business', 'endpoint'],
  failClosed: true,
};

/**
 * Buyer-scoped preparation endpoint. Session + CSRF establish the principal;
 * no Merchant identity is required or accepted. The returned Quote credential
 * is a one-time value in the response body only.
 */
@Controller('buyer/carts')
export class BuyerCartController {
  constructor(private readonly preparation: BuyerCartOrchestrationService) {}

  @Post('prepare')
  @HttpCode(200)
  @UseGuards(BuyerSessionGuard, BuyerCsrfGuard, RateLimitGuard)
  @RateLimit(BUYER_CART_PREPARE_RATE_LIMIT)
  async prepare(
    @Req() req: Request,
    @Body() dto: BuyerCartPrepareDto,
  ): Promise<Record<string, unknown>> {
    const requestId = req.requestId ?? 'unknown';
    try {
      if (!req.buyer) {
        throw new BuyerDomainError('BUYER_SESSION_INVALID', 'Buyer session required');
      }
      const result: BuyerCartPrepareView = await this.preparation.prepare(
        { buyer: req.buyer, dto },
        requestId,
      );
      // Unified success envelope {ok:true,data,request_id} (handoff contract
      // OkResponse; same shape as every other controller). The web transport
      // reads `data` and the request_id is the server trace id.
      return ok(result, requestId) as unknown as Record<string, unknown>;
    } catch (error) {
      // buyerHttpException never serializes tokens, SQL or stack traces.
      throw buyerHttpException(error, requestId);
    }
  }
}
