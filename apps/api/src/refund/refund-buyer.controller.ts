import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Param,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { ok } from '@gcos/shared';
import { Request } from 'express';
import { assertIdempotencyKey } from '../order/checkout-fingerprint';
import { RateLimit } from '../common/rate-limit/rate-limit-rule';
import { RateLimitGuard } from '../common/rate-limit/rate-limit.guard';
import { BuyerCsrfGuard } from '../buyer/buyer-csrf.guard';
import { BuyerDomainError } from '../buyer/buyer.errors';
import { BuyerOrderResolverService } from '../buyer/buyer-order-resolver.service';
import { BuyerSessionGuard } from '../buyer/buyer-session.guard';
import { toRefundView } from './refund.types';
import { RefundDomainError, refundHttpException } from './refund.errors';
import { RefundRequestDto } from './refund.dto';
import { BUYER_REFUND_REQUEST_RATE_LIMIT } from './refund.rate-limit';
import { RefundService } from './refund.service';

/**
 * PAY-008 is enabled at the M0 skeleton layer only. It creates a refund in
 * REQUESTED and drives the independent refund business state machine. PAY-SM,
 * M1-A.2 and DR-M1A2-002 are untouched.
 */
@ApiTags('Refund / Buyer')
@Controller()
export class RefundBuyerController {
  constructor(
    private readonly refunds: RefundService,
    private readonly orders: BuyerOrderResolverService,
  ) {}

  @Post('orders/:orderId/refund-requests')
  @HttpCode(202)
  @UseGuards(BuyerSessionGuard, BuyerCsrfGuard, RateLimitGuard)
  @RateLimit(BUYER_REFUND_REQUEST_RATE_LIMIT)
  @ApiOperation({
    operationId: 'processPayment_008',
    summary: 'PAY-008 Create refund request (original currency/channel; idempotent)',
  })
  async createRefundRequest(
    @Req() req: Request,
    @Param('orderId') orderId: string,
    @Body() dto: RefundRequestDto,
    @Headers('idempotency-key') idempotencyHeader: string | string[] | undefined,
  ) {
    const requestId = req.requestId ?? 'unknown';
    try {
      if (typeof idempotencyHeader !== 'string') {
        throw new RefundDomainError('REFUND_AMOUNT_INVALID', 'Idempotency-Key is required');
      }
      const idempotencyKey = assertIdempotencyKey(idempotencyHeader);
      const buyer = req.buyer!;
      const record = await this.refunds.requestRefund({
        buyerRef: buyer.buyerRef,
        orderId,
        amountMinor: BigInt(dto.amount.amount_minor),
        currency: dto.amount.currency,
        reason: dto.reason,
        idempotencyKey,
        requestId,
      });
      return ok(toRefundView(record), requestId);
    } catch (error) {
      throw refundHttpException(error, requestId);
    }
  }

  /**
   * Phase 20 B-02. The browser sends only the DISPLAY order number. The
   * internal order id is resolved server-side through the active guest trust
   * anchor and is never serialized into a public DTO or frontend route.
   * Legacy PAY-008 route above is retained for compatibility; no PAY-SM or
   * refund business semantics are changed.
   */
  @Post('buyer/orders/:orderNo/refund-requests')
  @HttpCode(202)
  @UseGuards(BuyerSessionGuard, BuyerCsrfGuard, RateLimitGuard)
  @RateLimit(BUYER_REFUND_REQUEST_RATE_LIMIT)
  @ApiOperation({
    operationId: 'phase20BuyerRefundByOrderNo',
    summary: 'B-02 create refund request from a display order number',
  })
  async createRefundRequestByOrderNo(
    @Req() req: Request,
    @Param('orderNo') orderNo: string,
    @Body() dto: RefundRequestDto,
    @Headers('idempotency-key') idempotencyHeader: string | string[] | undefined,
  ) {
    const requestId = req.requestId ?? 'unknown';
    try {
      if (typeof idempotencyHeader !== 'string') {
        throw new RefundDomainError('REFUND_AMOUNT_INVALID', 'Idempotency-Key is required');
      }
      const idempotencyKey = assertIdempotencyKey(idempotencyHeader);
      const buyer = req.buyer!;
      let resolved: Awaited<ReturnType<BuyerOrderResolverService['resolveOwnedOrder']>>;
      try {
        resolved = await this.orders.resolveOwnedOrder(buyer, orderNo);
      } catch (error) {
        if (error instanceof BuyerDomainError) {
          throw new RefundDomainError('REFUND_NOT_FOUND', 'Order not found', 404);
        }
        throw error;
      }
      const record = await this.refunds.requestRefund({
        buyerRef: buyer.buyerRef,
        tenantId: resolved.tenantId,
        orderId: resolved.orderId,
        amountMinor: BigInt(dto.amount.amount_minor),
        currency: dto.amount.currency,
        reason: dto.reason,
        idempotencyKey,
        requestId,
      });
      return ok(toRefundView(record), requestId);
    } catch (error) {
      throw refundHttpException(error, requestId);
    }
  }

  /**
   * Phase33 C-FINOPS: Phase32 recorded GET /buyer/refunds as NOT_FOUND.
   * Read-only list of the authenticated buyer's own refund requests. The
   * buyerRef comes exclusively from BuyerSessionGuard (never from a query
   * parameter), so one buyer cannot enumerate another buyer's refunds.
   * Refund records are MOCK_ONLY observations; no money movement is implied.
   */
  @Get('buyer/refunds')
  @UseGuards(BuyerSessionGuard)
  @ApiOperation({
    operationId: 'buyerRefundList',
    summary: 'List own refund requests (MOCK_ONLY observation, no fund movement)',
  })
  async listRefunds(@Req() req: Request) {
    const requestId = req.requestId ?? 'unknown';
    try {
      const records = await this.refunds.listForBuyer(req.buyer!.buyerRef);
      return ok(
        {
          factMode: 'MOCK_ONLY' as const,
          monetaryEffect: 'NONE' as const,
          refunds: records.map(toRefundView),
        },
        requestId,
      );
    } catch (error) {
      throw refundHttpException(error, requestId);
    }
  }

  @Get('buyer/refunds/:refundId')
  @UseGuards(BuyerSessionGuard)
  @ApiOperation({ operationId: 'buyerRefundGet', summary: 'Get own refund status' })
  async getRefund(@Req() req: Request, @Param('refundId') refundId: string) {
    const requestId = req.requestId ?? 'unknown';
    try {
      const record = await this.refunds.get(refundId);
      if (!record || record.buyerRef !== req.buyer!.buyerRef) {
        throw new RefundDomainError('REFUND_NOT_FOUND', 'Refund not found');
      }
      return ok(toRefundView(record), requestId);
    } catch (error) {
      throw refundHttpException(error, requestId);
    }
  }

  @Post('buyer/refunds/:refundId/cancel')
  @HttpCode(200)
  @UseGuards(BuyerSessionGuard, BuyerCsrfGuard)
  @ApiOperation({ operationId: 'buyerRefundCancel', summary: 'Cancel REQUESTED/APPROVED refund' })
  async cancelRefund(@Req() req: Request, @Param('refundId') refundId: string) {
    const requestId = req.requestId ?? 'unknown';
    try {
      const record = await this.refunds.cancelRefund({
        refundId,
        buyerRef: req.buyer!.buyerRef,
        reasonCode: 'BUYER_CANCELLED',
      });
      return ok(toRefundView(record), requestId);
    } catch (error) {
      throw refundHttpException(error, requestId);
    }
  }
}
