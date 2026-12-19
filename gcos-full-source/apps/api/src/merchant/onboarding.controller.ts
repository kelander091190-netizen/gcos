import { Body, Controller, Get, Patch, Post, Req, Res, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { IsString, IsOptional, MaxLength, IsObject } from 'class-validator';
import { Request, Response } from 'express';
import { ok } from '@gcos/shared';
import { SessionGuard } from '../auth/session.guard';
import { CsrfGuard, issueCsrfCookies } from '../common/csrf/csrf.guard';
import { RequirePlatform, PlatformGuard } from '../platform/platform.guard';
import { OnboardingService } from './onboarding.service';

class SaveDraftDto {
  @IsOptional() @IsString() @MaxLength(200) legalName?: string;
  @IsOptional() @IsString() @MaxLength(80) businessType?: string;
  @IsOptional() @IsString() @MaxLength(8) countryCode?: string;
  @IsOptional() @IsObject() publicProfile?: Record<string, unknown>;
  @IsOptional() @IsString() @MaxLength(200) sensitiveRef?: string;
}
class SubmitDto {
  @IsString() @MaxLength(200) legalName!: string;
  @IsString() @MaxLength(8) countryCode!: string;
  // ONB-004: optional at the DTO boundary so a missing category is audited by
  // the service as a fail-closed denial instead of a silent validation skip.
  @IsOptional() @IsString() @MaxLength(80) categoryCode?: string;
}
class ReviewDto {
  @IsString() @MaxLength(40) toStatus!: string;
  @IsString() @MaxLength(500) reason!: string;
  @IsOptional() @IsString() @MaxLength(200) evidenceRef?: string;
}
class RecheckDto {
  @IsString() @MaxLength(500) reason!: string;
  @IsOptional() @IsString() @MaxLength(200) evidenceRef?: string;
}
class ProviderStatusDto {
  @IsString() @MaxLength(40) status!: string;
  @IsOptional() @IsString() @MaxLength(200) providerRef?: string;
}
class AppealDto {
  @IsString() @MaxLength(500) reason!: string;
  // Phase31 WS-B Fix #5: reviewer identity is NEVER client-supplied. The
  // service resolves the original reviewer from the append-only event log and
  // the acting reviewer from the authenticated session. Supplying reviewerId
  // or originalReviewerId is rejected by the global whitelist ValidationPipe.
}

/**
 * Phase-1 ONB endpoints (INTERNAL_SIMULATION). All reviews are GCOS-internal;
 * provider status is display-only. Nothing here performs real KYC/KYB or
 * enables real payment capability.
 */
@ApiTags('Merchant/Onboarding')
@Controller('merchant/onboarding')
@UseGuards(SessionGuard)
export class OnboardingController {
  constructor(private readonly onboarding: OnboardingService) {}

  @Get('csrf-token')
  @ApiOperation({
    operationId: 'onboardingCsrfToken',
    summary: 'Issue double-submit CSRF token pair',
  })
  async csrfToken(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    return ok(issueCsrfCookies(res), req.requestId);
  }

  @Patch('draft')
  @UseGuards(CsrfGuard)
  @ApiOperation({ operationId: 'onboardingSaveDraft', summary: 'Save merchant onboarding draft' })
  async saveDraft(@Body() dto: SaveDraftDto, @Req() req: Request) {
    return ok(
      await this.onboarding.saveDraft({
        ...dto,
        userId: req.auth!.userId,
        tenantId: req.auth!.tenantId,
      }),
      req.requestId,
    );
  }

  @Post('submit')
  @UseGuards(CsrfGuard)
  @ApiOperation({ operationId: 'onboardingSubmit', summary: 'Submit onboarding for review' })
  async submit(@Body() dto: SubmitDto, @Req() req: Request) {
    return ok(
      await this.onboarding.submit({
        ...dto,
        userId: req.auth!.userId,
        tenantId: req.auth!.tenantId,
        requestId: req.requestId,
      }),
      req.requestId,
    );
  }

  /**
   * ONB-001: read the current onboarding profile + review lifecycle so the
   * merchant form and the platform review state stay linked.
   */
  @Get('submission')
  @ApiOperation({
    operationId: 'onboardingGetSubmission',
    summary: 'Read current onboarding profile and review state (ONB-001)',
  })
  async submission(@Req() req: Request) {
    return ok(
      await this.onboarding.getSubmission(req.auth!.tenantId, req.auth!.userId),
      req.requestId,
    );
  }

  @Get('provider-status')
  @ApiOperation({
    operationId: 'onboardingProviderStatus',
    summary: 'Display-only provider onboarding status',
  })
  async providerStatus(@Req() req: Request) {
    return ok(
      await this.onboarding.getProviderStatus(req.auth!.tenantId, req.auth!.userId),
      req.requestId,
    );
  }

  @Get('capability')
  @ApiOperation({
    operationId: 'onboardingCapability',
    summary: 'Explicit commercial capability gate (fail closed)',
  })
  async capability(@Req() req: Request) {
    return ok(
      await this.onboarding.assertCommercialCapability(req.auth!.tenantId, req.auth!.userId),
      req.requestId,
    );
  }

  @Post('appeal')
  @UseGuards(CsrfGuard)
  @ApiOperation({
    operationId: 'onboardingAppeal',
    summary: 'Appeal a rejection with a different reviewer',
  })
  async appeal(@Body() dto: AppealDto, @Req() req: Request) {
    return ok(
      await this.onboarding.appeal({
        ...dto,
        tenantId: req.auth!.tenantId,
        actorId: req.auth!.userId,
      }),
      req.requestId,
    );
  }
}

/** Platform-side review endpoints: separate controller with platform guard. */
@ApiTags('Platform/Onboarding')
@Controller('platform/onboarding')
export class PlatformOnboardingController {
  constructor(private readonly onboarding: OnboardingService) {}

  @Post('review/:tenantId')
  // Phase 17 P1 / RISK-06: `platform:merchant:review` is not defined in the
  // frozen 0007 DB permission matrix, so this route was permanently unreachable.
  // PlatformGuard is frozen; map to the existing least-privilege merchant
  // governance bit `platform:merchant:suspend` (OWNER/ADMIN/SUPPORT). No new
  // privilege is granted; the accurate dedicated bit needs a future authorized
  // migration.
  @RequirePlatform('platform:merchant:suspend')
  @UseGuards(PlatformGuard, CsrfGuard)
  @ApiOperation({
    operationId: 'platformOnboardingReview',
    summary: 'Review merchant onboarding (reason required)',
  })
  async review(@Body() dto: ReviewDto, @Req() req: Request) {
    return ok(
      await this.onboarding.review({
        tenantId: String(req.params.tenantId),
        toStatus: dto.toStatus,
        reason: dto.reason,
        evidenceRef: dto.evidenceRef,
        actorId: req.platform!.userId,
      }),
      req.requestId,
    );
  }

  /**
   * ONB-005: recheck an appealed rejection before a final approve/reject.
   * Reuses the same platform permission as review; no new privilege is granted.
   */
  @Post('recheck/:tenantId')
  @RequirePlatform('platform:merchant:suspend')
  @UseGuards(PlatformGuard, CsrfGuard)
  @ApiOperation({
    operationId: 'platformOnboardingRecheck',
    summary: 'Recheck an appealed onboarding rejection (ONB-005)',
  })
  async recheck(@Body() dto: RecheckDto, @Req() req: Request) {
    return ok(
      await this.onboarding.recheck({
        tenantId: String(req.params.tenantId),
        reason: dto.reason,
        evidenceRef: dto.evidenceRef,
        actorId: req.platform!.userId,
      }),
      req.requestId,
    );
  }

  @Post('provider-status/:tenantId')
  // Phase 17 P1 / RISK-06: `platform:provider:status` is not defined in the
  // frozen 0007 matrix. This endpoint records DISPLAY-ONLY observed Provider
  // status; map to the existing `platform:audit:read` bit (OWNER/ADMIN), which
  // is the least privilege for recording an audited observation. Authoritative
  // Provider status is never accepted from a client (see provider account service).
  @RequirePlatform('platform:audit:read')
  @UseGuards(PlatformGuard, CsrfGuard)
  @ApiOperation({
    operationId: 'platformProviderStatus',
    summary: 'Record observed provider status (display only)',
  })
  async recordProvider(@Body() dto: ProviderStatusDto, @Req() req: Request) {
    return ok(
      await this.onboarding.recordProviderStatus({
        tenantId: String(req.params.tenantId),
        status: dto.status,
        providerRef: dto.providerRef,
        actorId: req.platform!.userId,
      }),
      req.requestId,
    );
  }
}
