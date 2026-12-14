import { Body, Controller, Get, Post, Query, Req, Res, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Request, Response } from 'express';
import { ok } from '@gcos/shared';
import { SessionGuard } from '../auth/session.guard';
import { MerchantRoleGuard, RequireMerchantPermission } from '../auth/merchant-role.guard';
import { MerchantPermission } from '../auth/merchant-permissions';
import { CsrfGuard, issueCsrfCookies } from '../common/csrf/csrf.guard';
import { UsageService } from './usage.service';
import { unifiedHttpException } from './unified.errors';
import { RecordUsageDto, UsageBillQueryDto, UsageRangeQueryDto } from './subscription.dto';

/**
 * Merchant usage metering surface. Recording is idempotent per (tenant,
 * eventId) and append-only; quota and bill reads never price a unit.
 */
@ApiTags('Merchant Usage')
@Controller('merchant/usage')
@UseGuards(SessionGuard)
export class UsageController {
  constructor(private readonly usage: UsageService) {}

  @Post('events')
  @RequireMerchantPermission(MerchantPermission.CREATE)
  @UseGuards(CsrfGuard, MerchantRoleGuard)
  @ApiOperation({
    operationId: 'merchantUsageRecordEvent',
    summary: 'Record one idempotent usage event',
  })
  async record(@Body() dto: RecordUsageDto, @Req() req: Request) {
    try {
      return ok(await this.usage.record(req.auth!.tenantId, dto), req.requestId);
    } catch (error) {
      throw unifiedHttpException(error, req.requestId ?? 'unknown');
    }
  }

  @Get('quota')
  @RequireMerchantPermission(MerchantPermission.READ)
  @UseGuards(MerchantRoleGuard)
  @ApiOperation({
    operationId: 'merchantUsageQuota',
    summary: 'Read quota consumption for one metric and window',
  })
  async quota(
    @Query() query: UsageRangeQueryDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    issueCsrfCookies(res);
    try {
      return ok(await this.usage.quota(req.auth!.tenantId, query), req.requestId);
    } catch (error) {
      throw unifiedHttpException(error, req.requestId ?? 'unknown');
    }
  }

  @Get('bill')
  @RequireMerchantPermission(MerchantPermission.READ)
  @UseGuards(MerchantRoleGuard)
  @ApiOperation({
    operationId: 'merchantUsageBill',
    summary: 'Read an unpriced usage statement (no monetary effect)',
  })
  async bill(@Query() query: UsageBillQueryDto, @Req() req: Request) {
    try {
      return ok(await this.usage.bill(req.auth!.tenantId, query), req.requestId);
    } catch (error) {
      throw unifiedHttpException(error, req.requestId ?? 'unknown');
    }
  }
}
