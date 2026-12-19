import { Body, Controller, Get, Param, Post, Query, Req, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Request } from 'express';
import { ok } from '@gcos/shared';
import { SessionGuard } from '../auth/session.guard';
import {
  MerchantOwnerOnly,
  MerchantRoleGuard,
  RequireMerchantPermission,
} from '../auth/merchant-role.guard';
import { MerchantPermission } from '../auth/merchant-permissions';
import { refundHttpException } from '../refund/refund.errors';
import { MerchantRefundRequestDto } from './merchant-refund.dto';
import { MerchantOperationsService } from './merchant-operations.service';

/**
 * Merchant-side operational reads. Every tenant value comes from the session;
 * client-supplied tenant_id is never accepted. Decisions and ledger writes are
 * deliberately absent: merchants can request/view refunds but never approve
 * them or mutate financial records.
 */
@ApiTags('Merchant Operations')
@Controller('merchant')
@UseGuards(SessionGuard)
export class MerchantOperationsController {
  constructor(private readonly operations: MerchantOperationsService) {}

  @Get('refunds')
  @RequireMerchantPermission(MerchantPermission.READ)
  @UseGuards(MerchantRoleGuard)
  @ApiOperation({ operationId: 'merchantRefundList', summary: 'List refunds of current tenant' })
  async refunds(@Req() req: Request, @Query('orderNo') orderNo?: string) {
    return ok(
      await this.operations.listRefunds(req.auth!.userId, req.auth!.tenantId, orderNo),
      req.requestId,
    );
  }

  @Post('refunds')
  @RequireMerchantPermission(MerchantPermission.REFUND)
  @MerchantOwnerOnly()
  @UseGuards(MerchantRoleGuard)
  @ApiOperation({
    operationId: 'merchantRefundRequest',
    summary: 'Request a refund for an own order',
  })
  async requestRefund(@Body() dto: MerchantRefundRequestDto, @Req() req: Request) {
    try {
      const data = await this.operations.requestRefund(req.auth!.userId, req.auth!.tenantId, dto);
      return ok(data, req.requestId);
    } catch (error) {
      throw refundHttpException(error, req.requestId ?? 'unknown');
    }
  }

  @Get('refunds/:refundId')
  @RequireMerchantPermission(MerchantPermission.READ)
  @UseGuards(MerchantRoleGuard)
  @ApiOperation({ operationId: 'merchantRefundGet', summary: 'Get own refund detail' })
  async refund(@Param('refundId') refundId: string, @Req() req: Request) {
    return ok(
      await this.operations.getRefund(req.auth!.userId, req.auth!.tenantId, refundId),
      req.requestId,
    );
  }

  @Get('transactions')
  @RequireMerchantPermission(MerchantPermission.READ)
  @UseGuards(MerchantRoleGuard)
  @ApiOperation({
    operationId: 'merchantTransactions',
    summary: 'Read-only transaction and ledger index',
  })
  async transactions(@Req() req: Request) {
    return ok(
      await this.operations.listTransactions(req.auth!.userId, req.auth!.tenantId),
      req.requestId,
    );
  }

  /**
   * ADM-002: read-only KYB data bridge for merchant/account management.
   * Projects the authoritative identity tables under the tenant's RLS context.
   */
  @Get('kyb-bridge')
  @RequireMerchantPermission(MerchantPermission.READ)
  @UseGuards(MerchantRoleGuard)
  @ApiOperation({
    operationId: 'merchantKybBridge',
    summary: 'Read-only KYB submission/entity/case bridge (ADM-002)',
  })
  async kybBridge(@Req() req: Request) {
    return ok(
      await this.operations.kybBridge(req.auth!.userId, req.auth!.tenantId),
      req.requestId,
    );
  }

  @Get('review-status')
  @RequireMerchantPermission(MerchantPermission.READ)
  @UseGuards(MerchantRoleGuard)
  @ApiOperation({
    operationId: 'merchantReviewStatus',
    summary: 'Merchant operational and review status',
  })
  async reviewStatus(@Req() req: Request) {
    return ok(
      await this.operations.reviewStatus(req.auth!.userId, req.auth!.tenantId),
      req.requestId,
    );
  }
}
