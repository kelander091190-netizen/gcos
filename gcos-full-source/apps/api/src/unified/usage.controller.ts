import { Controller, Get, Inject, Query, Req, Res, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Request, Response } from 'express';
import { ok } from '@gcos/shared';
import { SessionGuard } from '../auth/session.guard';
import { MerchantRoleGuard, RequireMerchantPermission } from '../auth/merchant-role.guard';
import { MerchantPermission } from '../auth/merchant-permissions';
import { issueCsrfCookies } from '../common/csrf/csrf.guard';
import { UsageService } from './usage.service';
import { unifiedHttpException } from './unified.errors';
import { UsageBillQueryDto, UsageRangeQueryDto } from './subscription.dto';

/**
 * Merchant usage read surface. P0-03 removed the direct event ingest route:
 * metering now derives from trusted business facts. P0-04 makes /quota
 * authoritative; the limit-accepting endpoint is explicitly diagnostic only.
 */
@ApiTags('Merchant Usage')
@Controller('merchant/usage')
@UseGuards(SessionGuard)
export class UsageController {
  constructor(@Inject(UsageService) private readonly usage: UsageService) {}

  @Get('quota')
  @RequireMerchantPermission(MerchantPermission.READ)
  @UseGuards(MerchantRoleGuard)
  @ApiOperation({
    operationId: 'merchantUsageQuota',
    summary: 'Read server-authoritative quota from the subscription catalogue snapshot',
  })
  async quota(
    @Query('metric') metric: string,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    issueCsrfCookies(res);
    try {
      return ok(
        await this.usage.authoritativeQuota(req.auth!.tenantId, {
          tenantId: req.auth!.tenantId,
          metric,
        }),
        req.requestId,
      );
    } catch (error) {
      throw unifiedHttpException(error, req.requestId ?? 'unknown');
    }
  }

  @Get('diagnostic-quota')
  @RequireMerchantPermission(MerchantPermission.READ)
  @UseGuards(MerchantRoleGuard)
  @ApiOperation({
    operationId: 'merchantUsageDiagnosticQuota',
    summary: 'Diagnostic-only quota read with caller-supplied limit (never authoritative)',
  })
  async diagnosticQuota(@Query() query: UsageRangeQueryDto, @Req() req: Request) {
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
