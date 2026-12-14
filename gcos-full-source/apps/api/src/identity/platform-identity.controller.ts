import {
  Body,
  Controller,
  Get,
  Inject,
  Param,
  Post,
  Query,
  Req,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Request } from 'express';
import { ok } from '@gcos/shared';
import { apiError } from '../common/api-error';
import { PlatformGuard, RequirePlatform } from '../platform/platform.guard';
import { identityHttpException } from './identity.errors';
import { IDENTITY_PLATFORM_STEP_UP, type PlatformStepUpPort } from './identity-step-up';
import { PlatformIdentityDecisionDto } from './identity.dto';
import { IdentityService } from './identity.service';

/**
 * Platform manual review API. All responses are explicitly marked as an
 * internal simulation: no third-party KYC/KYB provider is contacted.
 * Authorization is server-side via the frozen PlatformGuard, RequirePlatform
 * metadata and password step-up on decisions.
 */
@ApiTags('Platform Identity Review')
@Controller('platform/identity')
@UseGuards(PlatformGuard)
export class PlatformIdentityController {
  constructor(
    @Inject(IdentityService) private readonly identities: IdentityService,
    @Inject(IDENTITY_PLATFORM_STEP_UP) private readonly stepUp: PlatformStepUpPort,
  ) {}

  private actor(req: Request): { userId: string; role: string } {
    const platform = req.platform;
    if (!platform?.userId || !platform.role) {
      throw new UnauthorizedException(
        JSON.stringify(
          apiError('PLATFORM_UNAUTHENTICATED', 'Platform actor required', req.requestId),
        ),
      );
    }
    return { userId: platform.userId, role: platform.role };
  }

  @Get('cases')
  @RequirePlatform('platform:merchant:read')
  @ApiOperation({
    operationId: 'platformIdentityCases',
    summary: 'Cross-tenant identity case index (INTERNAL_SIMULATION)',
  })
  async cases(@Req() req: Request, @Query('type') type?: 'KYB' | 'KYC') {
    this.actor(req);
    try {
      return ok(await this.identities.listPlatformCases(type, this.actor(req)), req.requestId);
    } catch (error) {
      throw identityHttpException(error, req.requestId ?? 'unknown');
    }
  }

  @Get('cases/:caseId/history')
  @RequirePlatform('platform:merchant:read')
  @ApiOperation({
    operationId: 'platformIdentityCaseHistory',
    summary: 'Append-only review history for a single case (INTERNAL_SIMULATION)',
  })
  async caseHistory(@Param('caseId') caseId: string, @Req() req: Request) {
    this.actor(req);
    try {
      return ok(
        await this.identities.listPlatformCaseHistory(caseId, this.actor(req)),
        req.requestId,
      );
    } catch (error) {
      throw identityHttpException(error, req.requestId ?? 'unknown');
    }
  }

  @Post('cases/:caseId/decision')
  @RequirePlatform('platform:merchant:suspend')
  @ApiOperation({
    operationId: 'platformIdentityCaseDecision',
    summary: 'Record an internal manual review decision after password step-up',
  })
  async decision(
    @Param('caseId') caseId: string,
    @Body() dto: PlatformIdentityDecisionDto,
    @Req() req: Request,
  ) {
    const actor = this.actor(req);
    await this.stepUp.verifyStepUp(actor.userId, dto.confirmPassword ?? '');
    try {
      const data = await this.identities.platformReviewDecision(
        actor,
        caseId,
        dto.outcome,
        dto.reasonCode ?? null,
      );
      return ok(data, req.requestId);
    } catch (error) {
      throw identityHttpException(error, req.requestId ?? 'unknown');
    }
  }
}
