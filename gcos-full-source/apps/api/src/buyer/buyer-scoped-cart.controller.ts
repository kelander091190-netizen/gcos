import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiOperation } from '@nestjs/swagger';
import { ok } from '@gcos/shared';
import { Request } from 'express';
import { apiError } from '../common/api-error';
import { RateLimit, type RateLimitRule } from '../common/rate-limit/rate-limit-rule';
import { RateLimitGuard } from '../common/rate-limit/rate-limit.guard';
import { BuyerCsrfGuard } from './buyer-csrf.guard';
import { BuyerDomainError, buyerHttpException } from './buyer.errors';
import { BuyerSessionGuard } from './buyer-session.guard';
import {
  BuyerCartAddItemDto,
  BuyerCartCancelDto,
  BuyerCartUpdateQuantityDto,
  type BuyerScopedCartView,
} from './buyer-scoped-cart.dto';
import { BuyerScopedCartService } from './buyer-scoped-cart.service';
import { BuyerCartRecoveryService } from './buyer-cart-recovery.service';

/** Independent bucket; the frozen /buyer/checkout and /carts buckets are untouched. */
export const BUYER_SCOPED_CART_MUTATE_RATE_LIMIT: RateLimitRule = {
  name: 'buyer-scoped-cart-mutate',
  limit: 60,
  windowMs: 5 * 60 * 1000,
  dimensions: ['ip', 'principal', 'endpoint'],
  failClosed: true,
};

function parseExpectedVersion(raw: string | undefined, requestId: string): number {
  const value = Number(raw);
  if (!raw || !Number.isSafeInteger(value) || value < 1) {
    throw new BadRequestException(
      JSON.stringify(
        apiError('VALIDATION_ERROR', 'expectedVersion must be a positive integer', requestId),
      ),
    );
  }
  return value;
}

/**
 * Buyer-scoped cart CRUD. Tenant/store/buyer ownership is resolved from the
 * cart anchor by BuyerScopedCartService; no client field may carry tenant,
 * store, amount, currency, order or payment state.
 */
@Controller('buyer/carts')
export class BuyerScopedCartController {
  constructor(
    private readonly carts: BuyerScopedCartService,
    private readonly recovery: BuyerCartRecoveryService,
  ) {}

  @Get('recover')
  @UseGuards(BuyerSessionGuard)
  @ApiOperation({ operationId: 'buyerCartRecover', summary: 'B-05 list recoverable carts' })
  async recover(@Req() req: Request) {
    const requestId = req.requestId ?? 'unknown';
    try {
      return ok(await this.recovery.recover(this.requireBuyer(req)), requestId);
    } catch (error) {
      throw buyerHttpException(error, requestId);
    }
  }

  @Post('recover/:cartId/claim')
  @HttpCode(HttpStatus.OK)
  @UseGuards(BuyerSessionGuard, BuyerCsrfGuard, RateLimitGuard)
  @RateLimit(BUYER_SCOPED_CART_MUTATE_RATE_LIMIT)
  @ApiOperation({ operationId: 'buyerCartRecoverClaim', summary: 'B-05 explicitly claim a cart' })
  async claim(@Param('cartId') cartId: string, @Req() req: Request) {
    const requestId = req.requestId ?? 'unknown';
    try {
      return ok(await this.recovery.claim(cartId, this.requireBuyer(req), requestId), requestId);
    } catch (error) {
      throw buyerHttpException(error, requestId);
    }
  }

  @Get(':cartId')
  @UseGuards(BuyerSessionGuard)
  async get(@Param('cartId') cartId: string, @Req() req: Request) {
    const requestId = req.requestId ?? 'unknown';
    try {
      const buyer = this.requireBuyer(req);
      const view: BuyerScopedCartView = await this.carts.get(cartId, buyer, requestId);
      return ok(view, requestId);
    } catch (error) {
      throw buyerHttpException(error, requestId);
    }
  }

  @Post(':cartId/items')
  @HttpCode(HttpStatus.OK)
  @UseGuards(BuyerSessionGuard, BuyerCsrfGuard, RateLimitGuard)
  @RateLimit(BUYER_SCOPED_CART_MUTATE_RATE_LIMIT)
  async add(
    @Param('cartId') cartId: string,
    @Body() dto: BuyerCartAddItemDto,
    @Req() req: Request,
  ) {
    const requestId = req.requestId ?? 'unknown';
    try {
      const buyer = this.requireBuyer(req);
      return ok(await this.carts.add(cartId, dto, buyer, requestId), requestId);
    } catch (error) {
      throw buyerHttpException(error, requestId);
    }
  }

  @Patch(':cartId/items/:productId')
  @UseGuards(BuyerSessionGuard, BuyerCsrfGuard, RateLimitGuard)
  @RateLimit(BUYER_SCOPED_CART_MUTATE_RATE_LIMIT)
  async setQuantity(
    @Param('cartId') cartId: string,
    @Param('productId') productId: string,
    @Body() dto: BuyerCartUpdateQuantityDto,
    @Req() req: Request,
  ) {
    const requestId = req.requestId ?? 'unknown';
    try {
      const buyer = this.requireBuyer(req);
      return ok(await this.carts.setQuantity(cartId, productId, dto, buyer, requestId), requestId);
    } catch (error) {
      throw buyerHttpException(error, requestId);
    }
  }

  @Delete(':cartId/items/:productId')
  @UseGuards(BuyerSessionGuard, BuyerCsrfGuard, RateLimitGuard)
  @RateLimit(BUYER_SCOPED_CART_MUTATE_RATE_LIMIT)
  async remove(
    @Param('cartId') cartId: string,
    @Param('productId') productId: string,
    @Query('expectedVersion') rawVersion: string | undefined,
    @Req() req: Request,
  ) {
    const requestId = req.requestId ?? 'unknown';
    try {
      const buyer = this.requireBuyer(req);
      const expectedVersion = parseExpectedVersion(rawVersion, requestId);
      return ok(
        await this.carts.remove(cartId, productId, expectedVersion, buyer, requestId),
        requestId,
      );
    } catch (error) {
      throw buyerHttpException(error, requestId);
    }
  }

  @Post(':cartId/cancel')
  @HttpCode(HttpStatus.OK)
  @UseGuards(BuyerSessionGuard, BuyerCsrfGuard, RateLimitGuard)
  @RateLimit(BUYER_SCOPED_CART_MUTATE_RATE_LIMIT)
  async cancel(
    @Param('cartId') cartId: string,
    @Body() dto: BuyerCartCancelDto,
    @Req() req: Request,
  ) {
    const requestId = req.requestId ?? 'unknown';
    try {
      const buyer = this.requireBuyer(req);
      return ok(await this.carts.cancel(cartId, dto, buyer, requestId), requestId);
    } catch (error) {
      throw buyerHttpException(error, requestId);
    }
  }

  private requireBuyer(req: Request) {
    if (!req.buyer) {
      throw new BuyerDomainError('BUYER_SESSION_INVALID', 'Buyer session required');
    }
    return req.buyer;
  }
}
