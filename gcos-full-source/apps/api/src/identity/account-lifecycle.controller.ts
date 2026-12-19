import { Body, Controller, Get, Param, Post, Req, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { IsOptional, IsString, MaxLength, Matches } from 'class-validator';
import { Request } from 'express';
import { ok } from '@gcos/shared';
import { SessionGuard } from '../auth/session.guard';
import {
  MerchantOwnerOnly,
  MerchantRoleGuard,
  RequireMerchantPermission,
} from '../auth/merchant-role.guard';
import { MerchantPermission } from '../auth/merchant-permissions';
import { RequireHighRiskStepUp, RequireMfaStepUp } from '../auth/mfa-enforcement.interceptor';
import { PlatformGuard, RequirePlatform } from '../platform/platform.guard';
import { AccountLifecycleFacade } from './account-lifecycle.facade';
import { AccountDataExportService } from './account-data-export.service';

class LifecycleReasonDto {
  @IsString() @MaxLength(500) reason!: string;
}

class ClosureRequestDto extends LifecycleReasonDto {
  @IsOptional() @IsString() @Matches(/^[0-9A-Za-z_-]{6,128}$/) mfaCode?: string;
}

class LegalHoldDto {
  @IsString() @MaxLength(500) retentionBasis!: string;
}

class LegalHoldReleaseDto {
  @IsOptional() @IsString() @Matches(/^[0-9A-Za-z_-]{6,128}$/) mfaCode?: string;
}

@ApiTags('Account Lifecycle')
@Controller('merchant/account-lifecycle')
@UseGuards(SessionGuard)
export class MerchantAccountLifecycleController {
  constructor(
    private readonly lifecycle: AccountLifecycleFacade,
    private readonly dataExports: AccountDataExportService,
  ) {}

  @Get('current')
  @ApiOperation({
    operationId: 'merchantAccountLifecycleCurrent',
    summary: 'Current account lifecycle state',
  })
  async current(@Req() req: Request) {
    return ok(
      await this.lifecycle.getCurrent(
        req.auth!.tenantId,
        req.auth!.userId,
        req.auth!.role,
        req.requestId,
      ),
      req.requestId,
    );
  }

  /**
   * AUTH-008 / SEC-006 / TEN-007: signed full account data export.
   * OWNER-only, step-up protected. Returns the complete structured payload
   * (identity + account + onboarding + lifecycle + audit) with a sha256 digest
   * and an HMAC-SHA256 signature that can be verified offline. No migration is
   * introduced; every read is tenant-scoped via RLS and the export is audited.
   */
  @Post('data-export')
  @RequireMerchantPermission(MerchantPermission.MEMBER_MANAGE)
  @MerchantOwnerOnly()
  @UseGuards(MerchantRoleGuard)
  @RequireHighRiskStepUp('bulk_export')
  @ApiOperation({
    operationId: 'merchantAccountDataExport',
    summary: 'Signed full account data export (DSR; AUTH-008/SEC-006/TEN-007)',
  })
  async dataExport(@Req() req: Request) {
    const data = await this.dataExports.exportAccountData(
      req.auth!.tenantId,
      req.auth!.userId,
      req.auth!.role,
      req.requestId,
    );
    return ok(data, req.requestId);
  }

  @Post('export-request')
  @RequireHighRiskStepUp('bulk_export')
  @ApiOperation({
    operationId: 'merchantAccountExportRequest',
    summary: 'Create audited export request (no payload yet)',
  })
  async requestExport(@Body() dto: LifecycleReasonDto, @Req() req: Request) {
    return ok(
      await this.lifecycle.requestExport(
        req.auth!.tenantId,
        req.auth!.userId,
        req.auth!.role,
        dto.reason,
        req.requestId,
      ),
      req.requestId,
    );
  }

  @Post('closure-request')
  @RequireMerchantPermission(MerchantPermission.MEMBER_MANAGE)
  @MerchantOwnerOnly()
  @UseGuards(MerchantRoleGuard)
  @RequireHighRiskStepUp('account_closure')
  @ApiOperation({
    operationId: 'merchantAccountClosureRequest',
    summary: 'Request account closure with MFA step-up',
  })
  async requestClosure(@Body() dto: ClosureRequestDto, @Req() req: Request) {
    return ok(
      await this.lifecycle.requestClosure(
        req.auth!.tenantId,
        req.auth!.userId,
        req.auth!.role,
        dto.mfaCode,
        dto.reason,
        req.requestId,
      ),
      req.requestId,
    );
  }

  @Post('verify')
  @RequireMerchantPermission(MerchantPermission.MEMBER_MANAGE)
  @MerchantOwnerOnly()
  @UseGuards(MerchantRoleGuard)
  @ApiOperation({
    operationId: 'merchantAccountClosureVerify',
    summary: 'Verify closure request prerequisites',
  })
  async verify(@Req() req: Request) {
    return ok(
      await this.lifecycle.verifyClosure(
        req.auth!.tenantId,
        req.auth!.userId,
        req.auth!.role,
        req.requestId,
      ),
      req.requestId,
    );
  }

  @Post('grace')
  @RequireMerchantPermission(MerchantPermission.MEMBER_MANAGE)
  @MerchantOwnerOnly()
  @UseGuards(MerchantRoleGuard)
  @ApiOperation({
    operationId: 'merchantAccountGrace',
    summary: 'Move verified closure into grace period',
  })
  async grace(@Req() req: Request) {
    return ok(
      await this.lifecycle.enterGrace(
        req.auth!.tenantId,
        req.auth!.userId,
        req.auth!.role,
        req.requestId,
      ),
      req.requestId,
    );
  }

  @Post('close')
  @RequireMerchantPermission(MerchantPermission.MEMBER_MANAGE)
  @MerchantOwnerOnly()
  @UseGuards(MerchantRoleGuard)
  @RequireHighRiskStepUp('account_closure')
  @ApiOperation({
    operationId: 'merchantAccountClose',
    summary: 'Close only when no legal retention applies',
  })
  async close(@Req() req: Request) {
    return ok(
      await this.lifecycle.closeUnretained(
        req.auth!.tenantId,
        req.auth!.userId,
        req.auth!.role,
        req.requestId,
      ),
      req.requestId,
    );
  }
}

@ApiTags('Platform Account Lifecycle')
@Controller('platform/account-lifecycle')
@UseGuards(PlatformGuard)
export class PlatformAccountLifecycleController {
  constructor(private readonly lifecycle: AccountLifecycleFacade) {}

  @Post(':tenantId/:userId/legal-hold')
  @RequirePlatform('platform:account:legal-hold')
  @ApiOperation({
    operationId: 'platformAccountLegalHold',
    summary: 'Apply legal hold; never sets statutory period',
  })
  async applyLegalHold(
    @Param('tenantId') tenantId: string,
    @Param('userId') userId: string,
    @Body() dto: LegalHoldDto,
    @Req() req: Request,
  ) {
    return ok(
      await this.lifecycle.applyLegalHold(
        tenantId,
        userId,
        req.platform!.userId,
        dto.retentionBasis,
        req.requestId,
      ),
      req.requestId,
    );
  }

  @Post(':tenantId/:userId/legal-hold/release')
  @RequirePlatform('platform:account:legal-hold')
  // Phase 17 P1 / RISK-04: attach the declared step-up operation to the real
  // handler. Shadow mode only audits (no behaviour change); commercial enforce
  // remains unauthorized. The service-level mfaCode check stays authoritative.
  @RequireMfaStepUp('legal_hold_release')
  @RequireHighRiskStepUp('legal_hold_release')
  @ApiOperation({
    operationId: 'platformAccountLegalHoldRelease',
    summary: 'Release legal hold with MFA step-up',
  })
  async releaseLegalHold(
    @Param('tenantId') tenantId: string,
    @Param('userId') userId: string,
    @Body() dto: LegalHoldReleaseDto,
    @Req() req: Request,
  ) {
    return ok(
      await this.lifecycle.releaseLegalHold(
        tenantId,
        userId,
        req.platform!.userId,
        dto.mfaCode,
        req.requestId,
      ),
      req.requestId,
    );
  }
}
