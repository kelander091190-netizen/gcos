import { Body, Controller, Get, Param, Post, Req, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Request } from 'express';
import { ok } from '@gcos/shared';
import { SessionGuard } from '../auth/session.guard';
import { PlatformGuard, RequirePlatform } from '../platform/platform.guard';
import { identityHttpException } from './identity.errors';
import {
  IdentityAppealDto,
  IdentityObjectAccessDto,
  IdentityObjectRegisterDto,
  KycSubmissionDto,
  MerchantSubjectProfileDto,
} from './identity.dto';
import { IdentityService } from './identity.service';

/**
 * Verifiable identity lifecycle surface.
 *
 * Merchant routes resolve tenant/actor exclusively from SessionGuard; no
 * client-supplied tenant_id, role or decision is accepted. Platform routes use
 * PlatformGuard + RequirePlatform and pass an explicit review actor into the
 * persistent adapter. All review outputs are internal simulations and never
 * change payment / settlement / payout eligibility.
 */
@ApiTags('Merchant Identity Lifecycle')
@Controller('merchant/identity/lifecycle')
@UseGuards(SessionGuard)
export class MerchantIdentityLifecycleController {
  constructor(private readonly identities: IdentityService) {}

  @Post('subjects')
  @ApiOperation({
    operationId: 'merchantIdentityUpsertSubjectProfile',
    summary: 'Register entity / sole proprietor / individual creator subject profile',
  })
  async upsertSubject(@Body() dto: MerchantSubjectProfileDto, @Req() req: Request) {
    try {
      const data = await this.identities.upsertSubjectProfile(
        req.auth!.tenantId,
        req.auth!.userId,
        req.auth!.role,
        dto,
      );
      return ok(data, req.requestId);
    } catch (error) {
      throw identityHttpException(error, req.requestId ?? 'unknown');
    }
  }

  @Get('subjects')
  @ApiOperation({
    operationId: 'merchantIdentityListSubjectProfiles',
    summary: 'List own subject profiles (metadata only)',
  })
  async subjects(@Req() req: Request) {
    try {
      return ok(
        await this.identities.listSubjectProfiles(req.auth!.tenantId, req.auth!.role),
        req.requestId,
      );
    } catch (error) {
      throw identityHttpException(error, req.requestId ?? 'unknown');
    }
  }

  @Post('objects')
  @ApiOperation({
    operationId: 'merchantIdentityRegisterObject',
    summary: 'Register identity evidence metadata (no document bytes, no public URL)',
  })
  async registerObject(@Body() dto: IdentityObjectRegisterDto, @Req() req: Request) {
    try {
      const data = await this.identities.registerIdentityObject(
        req.auth!.tenantId,
        req.auth!.userId,
        req.auth!.role,
        dto,
      );
      return ok(data, req.requestId);
    } catch (error) {
      throw identityHttpException(error, req.requestId ?? 'unknown');
    }
  }

  @Post('objects/delete-request')
  @ApiOperation({
    operationId: 'merchantIdentityRequestObjectDelete',
    summary: 'Request deletion of an identity object (metadata status only)',
  })
  async requestDelete(@Body() dto: IdentityObjectAccessDto, @Req() req: Request) {
    try {
      const data = await this.identities.requestIdentityDelete(
        req.auth!.tenantId,
        req.auth!.userId,
        req.auth!.role,
        dto.objectId,
        dto.purpose,
        dto.caseId,
      );
      return ok(data, req.requestId);
    } catch (error) {
      throw identityHttpException(error, req.requestId ?? 'unknown');
    }
  }

  @Post('objects/download-request')
  @ApiOperation({
    operationId: 'merchantIdentityRequestObjectDownload',
    summary: 'Audited download request; always NOT_SUPPORTED (no public URL)',
  })
  async requestDownload(@Body() dto: IdentityObjectAccessDto, @Req() req: Request) {
    try {
      const data = await this.identities.requestIdentityDownload(
        req.auth!.tenantId,
        req.auth!.userId,
        req.auth!.role,
        dto.objectId,
        dto.purpose,
        dto.caseId,
      );
      return ok(data, req.requestId);
    } catch (error) {
      throw identityHttpException(error, req.requestId ?? 'unknown');
    }
  }

  @Post('cases/:caseId/kyc-submission')
  @ApiOperation({
    operationId: 'merchantIdentitySubmitKycCase',
    summary: 'Submit / supplement KYC evidence metadata (internal simulation only)',
  })
  async submitKyc(
    @Param('caseId') caseId: string,
    @Body() dto: KycSubmissionDto,
    @Req() req: Request,
  ) {
    try {
      const data = await this.identities.submitKycCase(
        req.auth!.tenantId,
        req.auth!.userId,
        req.auth!.role,
        caseId,
        dto.note,
      );
      return ok(data, req.requestId);
    } catch (error) {
      throw identityHttpException(error, req.requestId ?? 'unknown');
    }
  }

  @Post('cases/:caseId/appeal')
  @ApiOperation({
    operationId: 'merchantIdentityAppealCase',
    summary: 'Appeal a rejected review case back to PENDING (internal simulation only)',
  })
  async appeal(
    @Param('caseId') caseId: string,
    @Body() dto: IdentityAppealDto,
    @Req() req: Request,
  ) {
    try {
      const data = await this.identities.appealDecision(
        req.auth!.tenantId,
        req.auth!.userId,
        req.auth!.role,
        caseId,
        dto.reasonCode,
      );
      return ok(data, req.requestId);
    } catch (error) {
      throw identityHttpException(error, req.requestId ?? 'unknown');
    }
  }

  @Get('payout-eligibility')
  @ApiOperation({
    operationId: 'merchantIdentityPayoutEligibility',
    summary: 'Explicit statement that review state never derives payout eligibility',
  })
  async payoutEligibility(@Req() req: Request) {
    try {
      return ok(
        await this.identities.getReviewEligibility(req.auth!.tenantId, req.auth!.role),
        req.requestId,
      );
    } catch (error) {
      throw identityHttpException(error, req.requestId ?? 'unknown');
    }
  }
}

@ApiTags('Platform Identity Lifecycle')
@Controller('platform/identity/lifecycle')
@UseGuards(PlatformGuard)
export class PlatformIdentityLifecycleController {
  @Get('review-policy')
  @RequirePlatform('platform:merchant:read')
  @ApiOperation({
    operationId: 'platformIdentityReviewPolicy',
    summary: 'Platform review authority and payout separation (INTERNAL_SIMULATION)',
  })
  async reviewPolicy(@Req() req: Request) {
    return ok(
      {
        review_authority: 'PLATFORM_INTERNAL_SIMULATION',
        provider_verification: 'NOT_PERFORMED',
        cross_tenant_read_context: 'EXPLICIT_PLATFORM_REVIEW_GUC_ONLY',
        payout_eligibility: 'NOT_DERIVED_FROM_IDENTITY_REVIEW',
        note: 'Platform manual review only. No Provider verification and no payment capability is granted.',
      },
      req.requestId,
    );
  }
}
