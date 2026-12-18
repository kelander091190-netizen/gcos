import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Post,
  Req,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { ok } from '@gcos/shared';
import { Request } from 'express';
import { SessionGuard } from '../../auth/session.guard';
import { MerchantRoleGuard, RequireMerchantPermission } from '../../auth/merchant-role.guard';
import { MerchantPermission } from '../../auth/merchant-permissions';
import { CommercialPlatformGuard } from '../../platform/commercial-platform.guard';
import { RequirePlatform } from '../../platform/platform.guard';
import { apiError } from '../../common/api-error';
import { CreateApprovalDto, DecideApprovalDto, LockPeriodDto } from './finance-governance.dto';
import { FinanceGovernanceService } from './finance-governance.service';
import { FinanceExportService } from './finance-export.service';

/** Phase 24 C4/C5 HTTP surface. No ledger write and no money movement occurs here. */
@ApiTags('Finance Governance')
@Controller()
export class FinanceGovernanceController {
  constructor(
    private readonly governance: FinanceGovernanceService,
    private readonly exporter: FinanceExportService,
  ) {}

  @Post('merchant/finance/approval-requests')
  @HttpCode(201)
  @UseGuards(SessionGuard, MerchantRoleGuard)
  @RequireMerchantPermission(MerchantPermission.SETTLEMENT_REQUEST)
  @ApiOperation({
    operationId: 'merchantCreateApprovalRequest',
    summary: 'Create a settlement review request',
  })
  async createRequest(@Req() req: Request, @Body() dto: CreateApprovalDto) {
    return ok(
      await this.governance.createApprovalRequest({
        applicationId: dto.applicationId,
        requestedBy: this.merchantActor(req),
        period: dto.period,
      }),
      req.requestId,
    );
  }

  @Post('platform/finance/approvals/:applicationId/decide')
  @HttpCode(200)
  @UseGuards(CommercialPlatformGuard)
  @RequirePlatform('platform:account:recovery-approve')
  @ApiOperation({
    operationId: 'platformDecideApproval',
    summary: 'Decide a settlement review request',
  })
  async decide(
    @Req() req: Request,
    @Param('applicationId') applicationId: string,
    @Body() dto: DecideApprovalDto,
  ) {
    return ok(
      await this.governance.decideApproval({
        applicationId,
        reviewerId: this.platformActor(req),
        action: dto.action,
        reason: dto.reason,
      }),
      req.requestId,
    );
  }

  @Get('platform/finance/approvals/:applicationId')
  @UseGuards(CommercialPlatformGuard)
  @RequirePlatform('platform:ledger:read')
  @ApiOperation({ operationId: 'platformGetApproval', summary: 'Read persisted approval state' })
  async getApproval(@Req() req: Request, @Param('applicationId') applicationId: string) {
    return ok(await this.governance.getApproval(applicationId), req.requestId);
  }

  @Post('platform/finance/periods/:period/lock')
  @HttpCode(200)
  @UseGuards(CommercialPlatformGuard)
  @RequirePlatform('platform:account:recovery-approve')
  @ApiOperation({
    operationId: 'platformLockPeriod',
    summary: 'Lock or close an accounting period',
  })
  async lockPeriod(
    @Req() req: Request,
    @Param('period') period: string,
    @Body() dto: LockPeriodDto,
  ) {
    return ok(
      await this.governance.lockPeriod({
        period,
        target: dto.target,
        actorId: this.platformActor(req),
      }),
      req.requestId,
    );
  }

  @Get('platform/finance/periods/:period')
  @UseGuards(CommercialPlatformGuard)
  @RequirePlatform('platform:ledger:read')
  @ApiOperation({
    operationId: 'platformGetPeriod',
    summary: 'Read persisted accounting period state',
  })
  async getPeriod(@Req() req: Request, @Param('period') period: string) {
    return ok(await this.governance.periodState(period), req.requestId);
  }

  @Get('platform/finance/periods/:period/export')
  @UseGuards(CommercialPlatformGuard)
  @RequirePlatform('platform:ledger:read')
  @ApiOperation({
    operationId: 'platformExportPeriod',
    summary: 'Export observation-only finance data for a LOCKED/CLOSED period (CSV)',
  })
  async exportPeriod(@Req() req: Request, @Param('period') period: string) {
    const verdict = await this.exporter.exportPeriod(period);
    if (!verdict.allowed) {
      throw new BadRequestException(
        JSON.stringify(apiError(verdict.code as never, verdict.message, req.requestId ?? 'unknown')),
      );
    }
    return {
      period,
      format: 'csv',
      row_count: verdict.rowCount,
      fact_mode: verdict.factMode,
      content: verdict.csv,
      request_id: req.requestId,
    };
  }

  private merchantActor(req: Request): string {
    const actor = req.auth?.userId;
    if (!actor) {
      throw new UnauthorizedException(
        JSON.stringify(
          apiError('AUTH_UNAUTHENTICATED', 'Merchant actor required', req.requestId ?? 'unknown'),
        ),
      );
    }
    return actor;
  }

  private platformActor(req: Request): string {
    const actor = req.platform?.userId;
    if (!actor) {
      throw new UnauthorizedException(
        JSON.stringify(
          apiError(
            'PLATFORM_UNAUTHENTICATED',
            'Platform actor required',
            req.requestId ?? 'unknown',
          ),
        ),
      );
    }
    return actor;
  }
}
