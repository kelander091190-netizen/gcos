import { Body, Controller, Get, Post, Req, Res, UseGuards } from '@nestjs/common';
import { RequireHighRiskStepUp } from '../auth/mfa-enforcement.interceptor';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Request, Response } from 'express';
import { ok } from '@gcos/shared';
import { SessionGuard } from '../auth/session.guard';
import {
  MerchantOwnerOnly,
  MerchantRoleGuard,
  RequireMerchantPermission,
} from '../auth/merchant-role.guard';
import { MerchantPermission } from '../auth/merchant-permissions';
import { CsrfGuard, issueCsrfCookies } from '../common/csrf/csrf.guard';
import { SettlementCenterService } from './settlement-center.service';
import { CreateSettlementApplicationDto } from './settlement.dto';

/**
 * Merchant settlement center. Reads are seven-domain status observations;
 * writes only record a review request after a fail-closed policy gate. There
 * is deliberately no payout execution route.
 */
@ApiTags('Merchant Settlement')
@Controller('merchant/settlement')
@UseGuards(SessionGuard)
export class SettlementCenterController {
  constructor(private readonly settlements: SettlementCenterService) {}

  @Get('center')
  @RequireMerchantPermission(MerchantPermission.SETTLEMENT_READ)
  @UseGuards(MerchantRoleGuard)
  @ApiOperation({
    operationId: 'merchantSettlementCenter',
    summary: 'Read seven-domain settlement status',
  })
  async center(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    // The GET response issues the double-submit pair used by the POST guard.
    issueCsrfCookies(res);
    const data = await this.settlements.getCenter({
      tenantId: req.auth!.tenantId,
      userId: req.auth!.userId,
    });
    return ok(data, req.requestId);
  }

  @Get('applications')
  @RequireMerchantPermission(MerchantPermission.SETTLEMENT_READ)
  @UseGuards(MerchantRoleGuard)
  @ApiOperation({
    operationId: 'merchantSettlementApplications',
    summary: 'List settlement applications',
  })
  async applications(@Req() req: Request) {
    const data = await this.settlements.getApplications({
      tenantId: req.auth!.tenantId,
      userId: req.auth!.userId,
    });
    return ok(data, req.requestId);
  }

  @Post('applications')
  @RequireHighRiskStepUp('settlement_request')
  @RequireMerchantPermission(MerchantPermission.SETTLEMENT_REQUEST)
  @MerchantOwnerOnly()
  @UseGuards(CsrfGuard, MerchantRoleGuard)
  @ApiOperation({
    operationId: 'merchantSettlementCreateApplication',
    summary: 'Request settlement review (fail closed)',
  })
  async createApplication(@Body() dto: CreateSettlementApplicationDto, @Req() req: Request) {
    const data = await this.settlements.createApplication(
      { tenantId: req.auth!.tenantId, userId: req.auth!.userId },
      dto,
    );
    return ok(data, req.requestId);
  }
}
