import { Controller, Get, Query, Req, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Request } from 'express';
import { ok } from '@gcos/shared';
import { SessionGuard } from '../auth/session.guard';
import { PLATFORM_SESSION_COOKIE, RequirePlatform } from '../platform/platform.guard';
import { CommercialPlatformGuard } from '../platform/commercial-platform.guard';
import { ReportQueryDto } from './reporting.dto';
import { ReportingService, reportTokenFromCookie } from './reporting.service';

/** Tenant derived from SessionGuard; no client tenant/scope input is accepted. */
@ApiTags('Merchant Reporting')
@Controller('merchant/reports')
@UseGuards(SessionGuard)
export class MerchantReportingController {
  constructor(private readonly reporting: ReportingService) {}

  @Get('overview')
  @ApiOperation({
    operationId: 'merchantReportsOverview',
    summary: 'UTC, per-currency simulated report overview',
  })
  async overview(@Query() query: ReportQueryDto, @Req() req: Request) {
    const data = await this.reporting.merchantOverview(req.auth!, query);
    return ok(data, req.requestId);
  }
}

/** Existing CommercialPlatformGuard + frozen dashboard permission bit only. */
@ApiTags('Platform Reporting')
@Controller('platform')
@UseGuards(CommercialPlatformGuard)
export class PlatformReportingController {
  constructor(private readonly reporting: ReportingService) {}

  private token(req: Request): string {
    return reportTokenFromCookie(req.cookies?.[PLATFORM_SESSION_COOKIE]);
  }

  @Get('reports/overview')
  @RequirePlatform('platform:dashboard:read')
  @ApiOperation({
    operationId: 'platformReportsOverview',
    summary: 'Read-only platform report overview (UTC)',
  })
  async overview(@Query() query: ReportQueryDto, @Req() req: Request) {
    const data = await this.reporting.platformOverview(this.token(req), query);
    return ok(data, req.requestId);
  }

  @Get('ops/governance')
  @RequirePlatform('platform:dashboard:read')
  @ApiOperation({
    operationId: 'platformOpsGovernance',
    summary: 'Read-only Ops mode/outbox/task governance view',
  })
  async governance(@Req() req: Request) {
    const data = await this.reporting.governance();
    return ok(data, req.requestId);
  }
}
